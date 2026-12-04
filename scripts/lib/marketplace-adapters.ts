import type { Page } from "playwright";
import {
  inferCountryAndRegionFromUrlOrPlatform,
  normalizePriceWithVat,
} from "../../src/lib/fx-vat";
import type {
  ChannelType,
  ProductItem,
  ProductPlatform,
  RegionCode,
} from "../../src/lib/schema";
import { parseLocalizedPrice, type FxTable } from "./currency";
import { dismissGdprConsent } from "./gdpr-dismiss";
import { detectAntiBotOrCaptcha, safeFetchText, slugifyQuery } from "./run-utils";

export interface SourceDiagnostic {
  source: string;
  regionCode: RegionCode;
  url: string;
  status: "ok" | "fallback" | "blocked" | "rate_limited" | "empty" | "error";
  extractedCount: number;
  note?: string;
}

function parseCountInt(raw: string | number | null | undefined): number {
  if (typeof raw === "number") return Math.max(0, Math.round(raw));
  if (!raw) return 0;
  const match = String(raw).replace(/[.,\s]/g, "").match(/(\d+)/);
  return match ? Number(match[1]) : 0;
}

function parseRating(raw: string | number | null | undefined): number | null {
  if (typeof raw === "number") {
    return raw >= 0 && raw <= 5 ? Math.round(raw * 10) / 10 : null;
  }
  if (!raw) return null;
  const match = String(raw).replace(",", ".").match(/([0-4]\.\d|5\.0|[1-5])/);
  if (!match) return null;
  const val = Number(match[1]);
  return val >= 0 && val <= 5 ? val : null;
}

export function makeProductItem(params: {
  idPrefix: string;
  index: number;
  title: string;
  brand: string;
  platform: ProductPlatform;
  channelType: ChannelType;
  url: string;
  rawPrice: number;
  rawCurrency: string;
  regionCode?: RegionCode;
  countryCode?: string;
  rating: number | null;
  reviewCount: number;
  fulfillment: string;
  methodology: string;
  fx: FxTable;
  nowIso: string;
  confidence?: "high" | "medium" | "low";
}): ProductItem {
  const inferred = inferCountryAndRegionFromUrlOrPlatform(params.url, params.platform);
  const countryCode = params.countryCode || inferred.countryCode;
  const regionCode = params.regionCode || inferred.regionCode;

  const norm = normalizePriceWithVat({
    rawPrice: params.rawPrice,
    rawCurrency: params.rawCurrency,
    countryCode,
    fxRates: params.fx.ratesFromEur,
  });

  const slug = slugifyQuery(params.title).slice(0, 22);
  const specs: string[] = [];
  if (params.rawCurrency.toUpperCase() !== "USD") {
    specs.push(`Native: ${params.rawPrice.toFixed(2)} ${params.rawCurrency.toUpperCase()}`);
  }
  if (norm.vatIncluded && norm.vatRate > 0) {
    specs.push(`VAT ${Math.round(norm.vatRate * 100)}% incl.`);
  }

  return {
    id: `prod_${params.idPrefix}_${slug}_${params.index}`,
    title: params.title.slice(0, 160),
    brand: params.brand || "Marketplace",
    platform: params.platform,
    url: params.url,
    price: norm.priceUsd,
    currency: "USD",
    nativePrice:
      params.rawCurrency.toUpperCase() !== "USD" ? params.rawPrice : undefined,
    nativeCurrency:
      params.rawCurrency.toUpperCase() !== "USD"
        ? params.rawCurrency.toUpperCase()
        : undefined,
    regionCode,
    countryCode,
    channelType: params.channelType,
    cmsPlatform: "Marketplace",
    gtinEan: null,
    rawPrice: params.rawPrice,
    rawCurrency: params.rawCurrency.toUpperCase(),
    vatIncluded: norm.vatIncluded,
    vatRate: norm.vatRate,
    netPriceEur: norm.netPriceEur,
    grossPriceEur: norm.grossPriceEur,
    trackingPixels: [],
    metaAdLibraryUrl: null,
    rating: params.rating,
    reviewCount: params.reviewCount,
    reviewVelocityMonthly:
      params.reviewCount > 0 ? Math.max(1, Math.round(params.reviewCount / 24)) : null,
    pricingModel: "one_time",
    fulfillmentOrDelivery: params.fulfillment,
    specs,
    dataType: "verified",
    confidence: params.confidence ?? (params.rating !== null ? "high" : "medium"),
    provenance: {
      dataType: "verified",
      confidence: params.confidence ?? (params.rating !== null ? "high" : "medium"),
      sourceUrls: [params.url],
      quotes: [],
      methodology: `${params.methodology} FX=${params.fx.source} (${params.fx.fetchedAt}).`,
      sampleSize: 1,
    },
    scrapedAt: params.nowIso,
  };
}

/**
 * Fallback search-snippet proxy when a marketplace returns CAPTCHA/DataDome/403.
 * Never bypasses anti-bot gates; queries public search index snippets instead.
 */
async function fallbackMarketplaceSearchProxy(params: {
  siteDomain: string;
  platform: ProductPlatform;
  channelType: ChannelType;
  regionCode: RegionCode;
  countryCode: string;
  defaultCurrency: string;
  kl: string;
  query: string;
  fx: FxTable;
  nowIso: string;
  idPrefix: string;
  fulfillment: string;
  reason: string;
}): Promise<{ items: ProductItem[]; diagnostic: SourceDiagnostic }> {
  const searchQ = `site:${params.siteDomain} ${params.query}`;
  const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(
    searchQ
  )}&kl=${params.kl}`;

  const res = await safeFetchText(ddgUrl, 10000);
  if (!res.ok) {
    return {
      items: [],
      diagnostic: {
        source: params.siteDomain,
        regionCode: params.regionCode,
        url: ddgUrl,
        status: "blocked",
        extractedCount: 0,
        note: `${params.reason}; search fallback also blocked (${res.blockedReason || "error"}).`,
      },
    };
  }

  const items: ProductItem[] = [];
  const regex =
    /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>)?/g;
  let m: RegExpExecArray | null;
  let idx = 0;
  while ((m = regex.exec(res.text)) !== null && items.length < 6) {
    let href = m[1];
    if (href.includes("uddg=")) {
      const u = href.match(/uddg=([^&]+)/);
      if (u) href = decodeURIComponent(u[1]);
    }
    if (!href.includes(params.siteDomain)) continue;
    const title = m[2].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    const snippet = (m[3] || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    const tokenMatch = `${title} ${snippet}`.match(
      /((?:\$|€|£)\s*\d+(?:[.,]\d{1,2})?|\d{2,5}(?:[.,]\d{1,2})?\s*(?:RON|Lei|EUR|€|USD|PLN|zł|GBP|£))/i
    );
    if (!tokenMatch) continue;
    const parsed = parseLocalizedPrice(tokenMatch[1], params.defaultCurrency);
    if (!parsed) continue;

    items.push(
      makeProductItem({
        idPrefix: `${params.idPrefix}fb`,
        index: idx++,
        title,
        brand: title.split(/\s+/)[0] || params.siteDomain,
        platform: params.platform,
        channelType: params.channelType,
        url: href.split("?")[0],
        rawPrice: parsed.amount,
        rawCurrency: parsed.currency,
        regionCode: params.regionCode,
        countryCode: params.countryCode,
        rating: null,
        reviewCount: 0,
        fulfillment: `${params.fulfillment} (Search Snippet Fallback)`,
        methodology: `Direct marketplace gated (${params.reason}); extracted price from public search snippet.`,
        fx: params.fx,
        nowIso: params.nowIso,
        confidence: "low",
      })
    );
  }

  return {
    items,
    diagnostic: {
      source: params.siteDomain,
      regionCode: params.regionCode,
      url: ddgUrl,
      status: items.length > 0 ? "fallback" : "blocked",
      extractedCount: items.length,
      note: `${params.reason}; used search snippet fallback`,
    },
  };
}

export async function scrapeAmazonAdapter(
  page: Page,
  opts: {
    domain: string;
    platform: "amazon" | "amazon_eu";
    regionCode: RegionCode;
    countryCode: string;
    defaultCurrency: string;
    fulfillment: string;
    idPrefix: string;
    kl: string;
  },
  query: string,
  fx: FxTable,
  nowIso: string
): Promise<{ items: ProductItem[]; diagnostic: SourceDiagnostic }> {
  const url = `https://www.${opts.domain}/s?k=${encodeURIComponent(query)}`;
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 16000 });
    await dismissGdprConsent(page);
    await page.waitForTimeout(1000);
    const html = await page.content();

    if (detectAntiBotOrCaptcha(html)) {
      return fallbackMarketplaceSearchProxy({
        siteDomain: opts.domain,
        platform: opts.platform,
        channelType: "marketplace",
        regionCode: opts.regionCode,
        countryCode: opts.countryCode,
        defaultCurrency: opts.defaultCurrency,
        kl: opts.kl,
        query,
        fx,
        nowIso,
        idPrefix: opts.idPrefix,
        fulfillment: opts.fulfillment,
        reason: "captcha_gate",
      });
    }

    const rawCards = await page.evaluate(() => {
      const nodes = Array.from(
        document.querySelectorAll('[data-component-type="s-search-result"][data-asin]')
      );
      return nodes.slice(0, 10).map((el) => {
        const asin = el.getAttribute("data-asin") || "";
        const titleEl =
          el.querySelector("h2 a span") ||
          el.querySelector("h2 span") ||
          el.querySelector("h2");
        const priceWhole = el.querySelector(".a-price .a-offscreen")?.textContent?.trim() || "";
        const ratingText =
          el
            .querySelector(
              '[aria-label*="out of 5 stars"], [aria-label*="von 5 Sternen"], [aria-label*="sur 5"]'
            )
            ?.getAttribute("aria-label") ||
          el.querySelector(".a-icon-alt")?.textContent?.trim() ||
          "";
        const reviewText =
          el
            .querySelector('[aria-label*="ratings"], [aria-label*="Bewertungen"]')
            ?.getAttribute("aria-label") ||
          el.querySelector('a[href*="#customerReviews"] span, span.a-size-base.s-underline-text')
            ?.textContent?.trim() ||
          "";
        const brandText = el.querySelector("h5 .a-size-base-plus")?.textContent?.trim() || "";
        return {
          asin,
          title: titleEl?.textContent?.trim() || "",
          priceWhole,
          ratingText,
          reviewText,
          brandText,
        };
      });
    });

    const items: ProductItem[] = [];
    for (let i = 0; i < rawCards.length; i++) {
      const c = rawCards[i];
      if (!c.title || !c.asin) continue;
      const parsedPrice = parseLocalizedPrice(c.priceWhole, opts.defaultCurrency);
      if (!parsedPrice) continue;
      items.push(
        makeProductItem({
          idPrefix: opts.idPrefix,
          index: i,
          title: c.title,
          brand: c.brandText || c.title.split(/\s+/)[0] || "Amazon",
          platform: opts.platform,
          channelType: "marketplace",
          url: `https://www.${opts.domain}/dp/${c.asin}`,
          rawPrice: parsedPrice.amount,
          rawCurrency: parsedPrice.currency,
          regionCode: opts.regionCode,
          countryCode: opts.countryCode,
          rating: parseRating(c.ratingText),
          reviewCount: parseCountInt(c.reviewText),
          fulfillment: opts.fulfillment,
          methodology: `Scraped ${opts.domain} search DOM.`,
          fx,
          nowIso,
        })
      );
    }

    return {
      items,
      diagnostic: {
        source: opts.domain,
        regionCode: opts.regionCode,
        url,
        status: items.length > 0 ? "ok" : "empty",
        extractedCount: items.length,
      },
    };
  } catch (err) {
    return {
      items: [],
      diagnostic: {
        source: opts.domain,
        regionCode: opts.regionCode,
        url,
        status: "error",
        extractedCount: 0,
        note: err instanceof Error ? err.message : "unknown_error",
      },
    };
  }
}

export async function scrapeEmagAdapter(
  page: Page,
  query: string,
  fx: FxTable,
  nowIso: string
): Promise<{ items: ProductItem[]; diagnostic: SourceDiagnostic }> {
  const url = `https://www.emag.ro/search/${encodeURIComponent(query)}`;
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 16000 });
    await dismissGdprConsent(page);
    await page.waitForTimeout(1000);
    const html = await page.content();

    if (detectAntiBotOrCaptcha(html)) {
      return fallbackMarketplaceSearchProxy({
        siteDomain: "emag.ro",
        platform: "emag",
        channelType: "marketplace",
        regionCode: "RO",
        countryCode: "RO",
        defaultCurrency: "RON",
        kl: "ro-ro",
        query,
        fx,
        nowIso,
        idPrefix: "emag",
        fulfillment: "eMAG Romania",
        reason: "captcha_gate",
      });
    }

    const rawCards = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll(".card-item[data-name], .card-v2"));
      return nodes.slice(0, 10).map((el) => {
        const titleEl = el.querySelector("a.card-v2-title, a.product-title, h2 a");
        const title = el.getAttribute("data-name") || titleEl?.textContent?.trim() || "";
        const href = (titleEl as HTMLAnchorElement | null)?.href || "";
        const priceEl = el.querySelector(".product-new-price");
        let priceStr = "";
        if (priceEl) {
          const supText = priceEl.querySelector("sup")?.textContent?.trim() || "";
          const clone = priceEl.cloneNode(true) as HTMLElement;
          clone.querySelectorAll("sup").forEach((s) => s.remove());
          const mainText = clone.textContent?.replace(/Lei/gi, "").trim() || "";
          priceStr = supText ? `${mainText},${supText} RON` : `${mainText} RON`;
        }
        const ratingText =
          el.querySelector(".average-rating, .star-rating-text")?.textContent?.trim() || "";
        const reviewText =
          el.querySelector(".star-rating-text .hidden-xs, .rating-count")?.textContent?.trim() ||
          "";
        return { title, href, priceStr, ratingText, reviewText };
      });
    });

    const items: ProductItem[] = [];
    for (let i = 0; i < rawCards.length; i++) {
      const c = rawCards[i];
      if (!c.title || !c.href.startsWith("http")) continue;
      const parsed = parseLocalizedPrice(c.priceStr, "RON");
      if (!parsed) continue;
      items.push(
        makeProductItem({
          idPrefix: "emag",
          index: i,
          title: c.title,
          brand: c.title.split(/\s+/)[0] || "eMAG",
          platform: "emag",
          channelType: "marketplace",
          url: c.href.split("?")[0],
          rawPrice: parsed.amount,
          rawCurrency: parsed.currency,
          regionCode: "RO",
          countryCode: "RO",
          rating: parseRating(c.ratingText),
          reviewCount: parseCountInt(c.reviewText),
          fulfillment: "eMAG Romania / easybox",
          methodology: "Scraped eMAG.ro search results.",
          fx,
          nowIso,
        })
      );
    }

    return {
      items,
      diagnostic: {
        source: "emag.ro",
        regionCode: "RO",
        url,
        status: items.length > 0 ? "ok" : "empty",
        extractedCount: items.length,
      },
    };
  } catch (err) {
    return {
      items: [],
      diagnostic: {
        source: "emag.ro",
        regionCode: "RO",
        url,
        status: "error",
        extractedCount: 0,
        note: err instanceof Error ? err.message : "unknown_error",
      },
    };
  }
}

export async function scrapeCompariRoAdapter(
  page: Page,
  query: string,
  fx: FxTable,
  nowIso: string
): Promise<{ items: ProductItem[]; diagnostic: SourceDiagnostic }> {
  const url = `https://www.compari.ro/CategorySearch.php?st=${encodeURIComponent(query)}`;
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 });
    await dismissGdprConsent(page);
    await page.waitForTimeout(900);
    const html = await page.content();

    if (detectAntiBotOrCaptcha(html)) {
      return fallbackMarketplaceSearchProxy({
        siteDomain: "compari.ro",
        platform: "compari_ro",
        channelType: "price_comparator",
        regionCode: "RO",
        countryCode: "RO",
        defaultCurrency: "RON",
        kl: "ro-ro",
        query,
        fx,
        nowIso,
        idPrefix: "compari",
        fulfillment: "Compari.ro Comparator",
        reason: "captcha_gate",
      });
    }

    const rawCards = await page.evaluate(() => {
      const nodes = Array.from(
        document.querySelectorAll(".product-box, .product-box-container")
      );
      return nodes.slice(0, 10).map((el) => {
        const titleEl = el.querySelector("h2 a, .name a, a.product-name");
        const title = titleEl?.textContent?.trim() || "";
        const href = (titleEl as HTMLAnchorElement | null)?.href || "";
        const priceStr = el.querySelector(".price, a.price")?.textContent?.trim() || "";
        const reviewText =
          el.querySelector(".review-box, .rating-count, .opinions")?.textContent?.trim() || "";
        const offerCount = el.querySelector(".offer-num, .shops")?.textContent?.trim() || "";
        return { title, href, priceStr, reviewText, offerCount };
      });
    });

    const items: ProductItem[] = [];
    for (let i = 0; i < rawCards.length; i++) {
      const c = rawCards[i];
      if (!c.title || !c.href.startsWith("http")) continue;
      const parsed = parseLocalizedPrice(c.priceStr, "RON");
      if (!parsed) continue;
      items.push(
        makeProductItem({
          idPrefix: "compari",
          index: i,
          title: c.title,
          brand: c.title.split(/\s+/)[0] || "RO Retailer",
          platform: "compari_ro",
          channelType: "price_comparator",
          url: c.href,
          rawPrice: parsed.amount,
          rawCurrency: parsed.currency,
          regionCode: "RO",
          countryCode: "RO",
          rating: null,
          reviewCount: parseCountInt(c.reviewText),
          fulfillment: c.offerCount
            ? `Compari.ro (${c.offerCount})`
            : "Compari.ro Price Comparator",
          methodology: "Scraped Compari.ro lowest Romanian retail offer.",
          fx,
          nowIso,
        })
      );
    }

    return {
      items,
      diagnostic: {
        source: "compari.ro",
        regionCode: "RO",
        url,
        status: items.length > 0 ? "ok" : "empty",
        extractedCount: items.length,
      },
    };
  } catch (err) {
    return {
      items: [],
      diagnostic: {
        source: "compari.ro",
        regionCode: "RO",
        url,
        status: "error",
        extractedCount: 0,
        note: err instanceof Error ? err.message : "unknown_error",
      },
    };
  }
}

export async function scrapeAltexRoAdapter(
  page: Page,
  query: string,
  fx: FxTable,
  nowIso: string
): Promise<{ items: ProductItem[]; diagnostic: SourceDiagnostic }> {
  const url = `https://altex.ro/cauta/?q=${encodeURIComponent(query)}`;
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 14000 });
    await dismissGdprConsent(page);
    await page.waitForTimeout(1000);
    const html = await page.content();

    if (detectAntiBotOrCaptcha(html)) {
      return fallbackMarketplaceSearchProxy({
        siteDomain: "altex.ro",
        platform: "altex",
        channelType: "marketplace",
        regionCode: "RO",
        countryCode: "RO",
        defaultCurrency: "RON",
        kl: "ro-ro",
        query,
        fx,
        nowIso,
        idPrefix: "altex",
        fulfillment: "Altex Romania",
        reason: "cloudflare_or_captcha",
      });
    }

    const rawCards = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll("li.Products-item, [data-product-id]"));
      return nodes.slice(0, 8).map((el) => {
        const linkEl = el.querySelector("a.Product-name, h2 a, a[href*='/cpd/']") as HTMLAnchorElement | null;
        const title = linkEl?.textContent?.trim() || "";
        const href = linkEl?.href || "";
        const priceStr =
          el.querySelector(".Price-int, .Price-current, [class*='Price']")?.textContent?.trim() ||
          "";
        return { title, href, priceStr };
      });
    });

    const items: ProductItem[] = [];
    for (let i = 0; i < rawCards.length; i++) {
      const c = rawCards[i];
      if (!c.title || !c.href.startsWith("http")) continue;
      const parsed = parseLocalizedPrice(c.priceStr, "RON");
      if (!parsed) continue;
      items.push(
        makeProductItem({
          idPrefix: "altex",
          index: i,
          title: c.title,
          brand: c.title.split(/\s+/)[0] || "Altex",
          platform: "altex",
          channelType: "marketplace",
          url: c.href.split("?")[0],
          rawPrice: parsed.amount,
          rawCurrency: parsed.currency,
          regionCode: "RO",
          countryCode: "RO",
          rating: null,
          reviewCount: 0,
          fulfillment: "Altex Romania Retail",
          methodology: "Scraped Altex.ro search listings.",
          fx,
          nowIso,
        })
      );
    }

    if (items.length === 0) {
      return fallbackMarketplaceSearchProxy({
        siteDomain: "altex.ro",
        platform: "altex",
        channelType: "marketplace",
        regionCode: "RO",
        countryCode: "RO",
        defaultCurrency: "RON",
        kl: "ro-ro",
        query,
        fx,
        nowIso,
        idPrefix: "altex",
        fulfillment: "Altex Romania",
        reason: "empty_csr_shell",
      });
    }

    return {
      items,
      diagnostic: {
        source: "altex.ro",
        regionCode: "RO",
        url,
        status: "ok",
        extractedCount: items.length,
      },
    };
  } catch {
    return fallbackMarketplaceSearchProxy({
      siteDomain: "altex.ro",
      platform: "altex",
      channelType: "marketplace",
      regionCode: "RO",
      countryCode: "RO",
      defaultCurrency: "RON",
      kl: "ro-ro",
      query,
      fx,
      nowIso,
      idPrefix: "altex",
      fulfillment: "Altex Romania",
      reason: "timeout_or_error",
    });
  }
}

export async function scrapeTrendyolRoAdapter(
  page: Page,
  query: string,
  fx: FxTable,
  nowIso: string
): Promise<{ items: ProductItem[]; diagnostic: SourceDiagnostic }> {
  const url = `https://www.trendyol.com/ro/sr?q=${encodeURIComponent(query)}`;
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 14000 });
    await dismissGdprConsent(page);
    await page.waitForTimeout(1000);
    const html = await page.content();

    if (detectAntiBotOrCaptcha(html)) {
      return fallbackMarketplaceSearchProxy({
        siteDomain: "trendyol.com",
        platform: "trendyol",
        channelType: "marketplace",
        regionCode: "RO",
        countryCode: "RO",
        defaultCurrency: "RON",
        kl: "ro-ro",
        query,
        fx,
        nowIso,
        idPrefix: "trendyol",
        fulfillment: "Trendyol Romania",
        reason: "anti_bot_gate",
      });
    }

    const rawCards = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll(".p-card-wrppr, [data-id]"));
      return nodes.slice(0, 8).map((el) => {
        const linkEl = el.querySelector("a") as HTMLAnchorElement | null;
        const brand = el.querySelector(".prdct-desc-cntnr-ttl")?.textContent?.trim() || "";
        const name = el.querySelector(".prdct-desc-cntnr-name")?.textContent?.trim() || "";
        const priceStr = el.querySelector(".prc-box-dscntd, .price-item")?.textContent?.trim() || "";
        return {
          title: `${brand} ${name}`.trim(),
          brand,
          href: linkEl?.href || "",
          priceStr,
        };
      });
    });

    const items: ProductItem[] = [];
    for (let i = 0; i < rawCards.length; i++) {
      const c = rawCards[i];
      if (!c.title || !c.href.startsWith("http")) continue;
      const parsed = parseLocalizedPrice(c.priceStr, "RON");
      if (!parsed) continue;
      items.push(
        makeProductItem({
          idPrefix: "trendyol",
          index: i,
          title: c.title,
          brand: c.brand || "Trendyol",
          platform: "trendyol",
          channelType: "marketplace",
          url: c.href.split("?")[0],
          rawPrice: parsed.amount,
          rawCurrency: parsed.currency,
          regionCode: "RO",
          countryCode: "RO",
          rating: null,
          reviewCount: 0,
          fulfillment: "Trendyol RO",
          methodology: "Scraped Trendyol Romania search cards.",
          fx,
          nowIso,
        })
      );
    }

    if (items.length === 0) {
      return fallbackMarketplaceSearchProxy({
        siteDomain: "trendyol.com",
        platform: "trendyol",
        channelType: "marketplace",
        regionCode: "RO",
        countryCode: "RO",
        defaultCurrency: "RON",
        kl: "ro-ro",
        query,
        fx,
        nowIso,
        idPrefix: "trendyol",
        fulfillment: "Trendyol Romania",
        reason: "empty_dom",
      });
    }

    return {
      items,
      diagnostic: {
        source: "trendyol.ro",
        regionCode: "RO",
        url,
        status: "ok",
        extractedCount: items.length,
      },
    };
  } catch {
    return fallbackMarketplaceSearchProxy({
      siteDomain: "trendyol.com",
      platform: "trendyol",
      channelType: "marketplace",
      regionCode: "RO",
      countryCode: "RO",
      defaultCurrency: "RON",
      kl: "ro-ro",
      query,
      fx,
      nowIso,
      idPrefix: "trendyol",
      fulfillment: "Trendyol Romania",
      reason: "timeout_or_error",
    });
  }
}

export async function scrapeEtsyAdapter(
  page: Page,
  opts: { regionCode: "EU" | "US"; countryCode: string; defaultCurrency: string; kl: string },
  query: string,
  fx: FxTable,
  nowIso: string
): Promise<{ items: ProductItem[]; diagnostic: SourceDiagnostic }> {
  const url =
    opts.regionCode === "EU"
      ? `https://www.etsy.com/de-en/search?q=${encodeURIComponent(query)}`
      : `https://www.etsy.com/search?q=${encodeURIComponent(query)}`;

  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 14000 });
    await dismissGdprConsent(page);
    await page.waitForTimeout(1000);
    const html = await page.content();

    if (detectAntiBotOrCaptcha(html) || html.includes("captcha-delivery.com")) {
      return fallbackMarketplaceSearchProxy({
        siteDomain: "etsy.com",
        platform: "etsy",
        channelType: "marketplace",
        regionCode: opts.regionCode,
        countryCode: opts.countryCode,
        defaultCurrency: opts.defaultCurrency,
        kl: opts.kl,
        query,
        fx,
        nowIso,
        idPrefix: `etsy_${opts.regionCode.toLowerCase()}`,
        fulfillment: `Etsy ${opts.regionCode}`,
        reason: "datadome_gate",
      });
    }

    const rawCards = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll("[data-listing-id], .wt-list-unstyled li"));
      return nodes.slice(0, 8).map((el) => {
        const linkEl = el.querySelector("a.listing-link, a[href*='/listing/']") as HTMLAnchorElement | null;
        const title =
          el.querySelector("h3")?.textContent?.trim() ||
          linkEl?.getAttribute("title") ||
          "";
        const priceStr =
          el.querySelector(".currency-value")?.textContent?.trim() ||
          el.querySelector("[class*='price']")?.textContent?.trim() ||
          "";
        const sym = el.querySelector(".currency-symbol")?.textContent?.trim() || "";
        return {
          title,
          href: linkEl?.href || "",
          priceStr: `${sym}${priceStr}`.trim(),
        };
      });
    });

    const items: ProductItem[] = [];
    for (let i = 0; i < rawCards.length; i++) {
      const c = rawCards[i];
      if (!c.title || !c.href.includes("/listing/")) continue;
      const parsed = parseLocalizedPrice(c.priceStr, opts.defaultCurrency);
      if (!parsed) continue;
      items.push(
        makeProductItem({
          idPrefix: `etsy_${opts.regionCode.toLowerCase()}`,
          index: i,
          title: c.title,
          brand: "Etsy Seller",
          platform: "etsy",
          channelType: "marketplace",
          url: c.href.split("?")[0],
          rawPrice: parsed.amount,
          rawCurrency: parsed.currency,
          regionCode: opts.regionCode,
          countryCode: opts.countryCode,
          rating: null,
          reviewCount: 0,
          fulfillment: `Etsy ${opts.regionCode} Marketplace`,
          methodology: `Scraped Etsy ${opts.regionCode} search cards.`,
          fx,
          nowIso,
        })
      );
    }

    if (items.length === 0) {
      return fallbackMarketplaceSearchProxy({
        siteDomain: "etsy.com",
        platform: "etsy",
        channelType: "marketplace",
        regionCode: opts.regionCode,
        countryCode: opts.countryCode,
        defaultCurrency: opts.defaultCurrency,
        kl: opts.kl,
        query,
        fx,
        nowIso,
        idPrefix: `etsy_${opts.regionCode.toLowerCase()}`,
        fulfillment: `Etsy ${opts.regionCode}`,
        reason: "empty_or_gated",
      });
    }

    return {
      items,
      diagnostic: {
        source: `etsy.com (${opts.regionCode})`,
        regionCode: opts.regionCode,
        url,
        status: "ok",
        extractedCount: items.length,
      },
    };
  } catch {
    return fallbackMarketplaceSearchProxy({
      siteDomain: "etsy.com",
      platform: "etsy",
      channelType: "marketplace",
      regionCode: opts.regionCode,
      countryCode: opts.countryCode,
      defaultCurrency: opts.defaultCurrency,
      kl: opts.kl,
      query,
      fx,
      nowIso,
      idPrefix: `etsy_${opts.regionCode.toLowerCase()}`,
      fulfillment: `Etsy ${opts.regionCode}`,
      reason: "timeout_or_error",
    });
  }
}

export async function scrapeIdealoDeAdapter(
  page: Page,
  query: string,
  fx: FxTable,
  nowIso: string
): Promise<{ items: ProductItem[]; diagnostic: SourceDiagnostic }> {
  const url = `https://www.idealo.de/preisvergleich/MainSearchProductCategory.html?q=${encodeURIComponent(
    query
  )}`;
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 });
    await dismissGdprConsent(page);
    await page.waitForTimeout(1000);
    const html = await page.content();

    if (detectAntiBotOrCaptcha(html)) {
      return fallbackMarketplaceSearchProxy({
        siteDomain: "idealo.de",
        platform: "idealo",
        channelType: "price_comparator",
        regionCode: "EU",
        countryCode: "DE",
        defaultCurrency: "EUR",
        kl: "de-de",
        query,
        fx,
        nowIso,
        idPrefix: "idealo",
        fulfillment: "Idealo.de Comparator",
        reason: "captcha_gate",
      });
    }

    const rawCards = await page.evaluate(() => {
      const nodes = Array.from(
        document.querySelectorAll('[data-testid="resultItem"], .sr-resultItemTile')
      );
      return nodes.slice(0, 10).map((el) => {
        const titleEl = el.querySelector(
          '[data-testid="productSummary__title"], .sr-productSummary__title, a'
        );
        const linkEl = el.querySelector("a[href]") as HTMLAnchorElement | null;
        const priceEl = el.querySelector(
          '[data-testid="detailedPriceInfo__price"], .sr-detailedPriceInfo__price'
        );
        return {
          title: titleEl?.textContent?.trim() || "",
          href: linkEl?.href || "",
          priceStr: priceEl?.textContent?.trim() || "",
        };
      });
    });

    const items: ProductItem[] = [];
    for (let i = 0; i < rawCards.length; i++) {
      const c = rawCards[i];
      if (!c.title || !c.href.startsWith("http")) continue;
      const parsed = parseLocalizedPrice(c.priceStr, "EUR");
      if (!parsed) continue;
      items.push(
        makeProductItem({
          idPrefix: "idealo",
          index: i,
          title: c.title,
          brand: c.title.split(/\s+/)[0] || "EU Retailer",
          platform: "idealo",
          channelType: "price_comparator",
          url: c.href,
          rawPrice: parsed.amount,
          rawCurrency: parsed.currency,
          regionCode: "EU",
          countryCode: "DE",
          rating: null,
          reviewCount: 0,
          fulfillment: "Idealo.de EU Comparator",
          methodology: "Scraped Idealo.de lowest-offer price.",
          fx,
          nowIso,
        })
      );
    }

    return {
      items,
      diagnostic: {
        source: "idealo.de",
        regionCode: "EU",
        url,
        status: items.length > 0 ? "ok" : "empty",
        extractedCount: items.length,
      },
    };
  } catch {
    return fallbackMarketplaceSearchProxy({
      siteDomain: "idealo.de",
      platform: "idealo",
      channelType: "price_comparator",
      regionCode: "EU",
      countryCode: "DE",
      defaultCurrency: "EUR",
      kl: "de-de",
      query,
      fx,
      nowIso,
      idPrefix: "idealo",
      fulfillment: "Idealo.de Comparator",
      reason: "timeout_or_error",
    });
  }
}

export async function scrapeEbayAdapter(
  page: Page,
  opts: {
    domain: "ebay.com" | "ebay.de" | "ebay.co.uk";
    regionCode: RegionCode;
    countryCode: string;
    defaultCurrency: string;
    kl: string;
  },
  query: string,
  fx: FxTable,
  nowIso: string
): Promise<{ items: ProductItem[]; diagnostic: SourceDiagnostic }> {
  const url = `https://www.${opts.domain}/sch/i.html?_nkw=${encodeURIComponent(
    query
  )}&LH_BIN=1`;
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 });
    await dismissGdprConsent(page);
    await page.waitForTimeout(1000);
    const html = await page.content();

    if (detectAntiBotOrCaptcha(html)) {
      return fallbackMarketplaceSearchProxy({
        siteDomain: opts.domain,
        platform: "ebay",
        channelType: "marketplace",
        regionCode: opts.regionCode,
        countryCode: opts.countryCode,
        defaultCurrency: opts.defaultCurrency,
        kl: opts.kl,
        query,
        fx,
        nowIso,
        idPrefix: `ebay_${opts.countryCode.toLowerCase()}`,
        fulfillment: `${opts.domain} Buy-It-Now`,
        reason: "captcha_gate",
      });
    }

    const rawCards = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll("li.s-item, li.s-card"));
      return nodes.slice(0, 12).map((el) => {
        const title =
          el.querySelector(".s-item__title, .s-card__title")?.textContent?.trim() || "";
        const priceText =
          el.querySelector(".s-item__price, .s-card__price")?.textContent?.trim() || "";
        const href =
          (el.querySelector("a.s-item__link, a.s-card__link") as HTMLAnchorElement | null)
            ?.href || "";
        return { title, priceText, href };
      });
    });

    const items: ProductItem[] = [];
    for (let i = 0; i < rawCards.length; i++) {
      const c = rawCards[i];
      if (!c.title || /shop on ebay/i.test(c.title) || !c.href.startsWith("http")) {
        continue;
      }
      const parsed = parseLocalizedPrice(c.priceText, opts.defaultCurrency);
      if (!parsed || parsed.amount < 3) continue;
      items.push(
        makeProductItem({
          idPrefix: `ebay_${opts.countryCode.toLowerCase()}`,
          index: i,
          title: c.title.replace(/^New Listing\s*/i, ""),
          brand: c.title.split(/\s+/)[0] || "eBay",
          platform: "ebay",
          channelType: "marketplace",
          url: c.href.split("?")[0],
          rawPrice: parsed.amount,
          rawCurrency: parsed.currency,
          regionCode: opts.regionCode,
          countryCode: opts.countryCode,
          rating: null,
          reviewCount: 0,
          fulfillment: `${opts.domain} Buy-It-Now`,
          methodology: `Scraped ${opts.domain} Buy-It-Now listings.`,
          fx,
          nowIso,
        })
      );
    }

    return {
      items,
      diagnostic: {
        source: opts.domain,
        regionCode: opts.regionCode,
        url,
        status: items.length > 0 ? "ok" : "empty",
        extractedCount: items.length,
      },
    };
  } catch {
    return fallbackMarketplaceSearchProxy({
      siteDomain: opts.domain,
      platform: "ebay",
      channelType: "marketplace",
      regionCode: opts.regionCode,
      countryCode: opts.countryCode,
      defaultCurrency: opts.defaultCurrency,
      kl: opts.kl,
      query,
      fx,
      nowIso,
      idPrefix: `ebay_${opts.countryCode.toLowerCase()}`,
      fulfillment: `${opts.domain} Buy-It-Now`,
      reason: "timeout_or_error",
    });
  }
}

export async function scrapeBolAndAllegroAndWalmartProxy(
  page: Page,
  opts: {
    siteDomain: "allegro.pl" | "bol.com" | "walmart.com";
    platform: ProductPlatform;
    regionCode: RegionCode;
    countryCode: string;
    defaultCurrency: string;
    kl: string;
    directUrl: string;
    fulfillment: string;
  },
  query: string,
  fx: FxTable,
  nowIso: string
): Promise<{ items: ProductItem[]; diagnostic: SourceDiagnostic }> {
  try {
    await page.goto(opts.directUrl, { waitUntil: "domcontentloaded", timeout: 13000 });
    await dismissGdprConsent(page);
    await page.waitForTimeout(900);
    const html = await page.content();

    if (
      detectAntiBotOrCaptcha(html) ||
      html.includes("datadome") ||
      html.includes("Robot or human")
    ) {
      return fallbackMarketplaceSearchProxy({
        siteDomain: opts.siteDomain,
        platform: opts.platform,
        channelType: "marketplace",
        regionCode: opts.regionCode,
        countryCode: opts.countryCode,
        defaultCurrency: opts.defaultCurrency,
        kl: opts.kl,
        query,
        fx,
        nowIso,
        idPrefix: opts.platform,
        fulfillment: opts.fulfillment,
        reason: "anti_bot_gate",
      });
    }

    // Attempt generic JSON-LD ItemList / Product extraction on marketplace page
    const jsonLdBlocks = await page.evaluate(() =>
      Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map(
        (s) => s.textContent || ""
      )
    );

    const items: ProductItem[] = [];
    for (const block of jsonLdBlocks) {
      try {
        const parsed = JSON.parse(block);
        const list = parsed?.itemListElement ?? (Array.isArray(parsed) ? parsed : []);
        if (!Array.isArray(list)) continue;
        for (let i = 0; i < Math.min(8, list.length); i++) {
          const entry = list[i]?.item || list[i];
          const offers = Array.isArray(entry?.offers) ? entry.offers[0] : entry?.offers;
          const p = parseLocalizedPrice(
            offers?.price ?? offers?.lowPrice,
            offers?.priceCurrency || opts.defaultCurrency
          );
          if (!entry?.name || !p) continue;
          const itemUrl =
            typeof entry.url === "string" && entry.url.startsWith("http")
              ? entry.url
              : opts.directUrl;
          items.push(
            makeProductItem({
              idPrefix: opts.platform,
              index: items.length,
              title: String(entry.name),
              brand: String(entry.brand?.name || entry.brand || opts.siteDomain),
              platform: opts.platform,
              channelType: "marketplace",
              url: itemUrl,
              rawPrice: p.amount,
              rawCurrency: p.currency,
              regionCode: opts.regionCode,
              countryCode: opts.countryCode,
              rating: parseRating(entry.aggregateRating?.ratingValue),
              reviewCount: parseCountInt(entry.aggregateRating?.reviewCount),
              fulfillment: opts.fulfillment,
              methodology: `Extracted ${opts.siteDomain} JSON-LD catalog listings.`,
              fx,
              nowIso,
            })
          );
        }
      } catch {
        // Continue to next block
      }
    }

    if (items.length === 0) {
      return fallbackMarketplaceSearchProxy({
        siteDomain: opts.siteDomain,
        platform: opts.platform,
        channelType: "marketplace",
        regionCode: opts.regionCode,
        countryCode: opts.countryCode,
        defaultCurrency: opts.defaultCurrency,
        kl: opts.kl,
        query,
        fx,
        nowIso,
        idPrefix: opts.platform,
        fulfillment: opts.fulfillment,
        reason: "no_jsonld_or_csr_shell",
      });
    }

    return {
      items,
      diagnostic: {
        source: opts.siteDomain,
        regionCode: opts.regionCode,
        url: opts.directUrl,
        status: "ok",
        extractedCount: items.length,
      },
    };
  } catch {
    return fallbackMarketplaceSearchProxy({
      siteDomain: opts.siteDomain,
      platform: opts.platform,
      channelType: "marketplace",
      regionCode: opts.regionCode,
      countryCode: opts.countryCode,
      defaultCurrency: opts.defaultCurrency,
      kl: opts.kl,
      query,
      fx,
      nowIso,
      idPrefix: opts.platform,
      fulfillment: opts.fulfillment,
      reason: "timeout_or_error",
    });
  }
}
