import type { Page } from "playwright";
import {
  getDefaultCurrencyForCountry,
  inferCountryAndRegionFromUrlOrPlatform,
  isSupportedCurrency,
  normalizePriceWithVat,
} from "../../src/lib/fx-vat";
import type {
  ChannelType,
  ProductItem,
  ProductPlatform,
  RegionCode,
  SalesSignals,
} from "../../src/lib/schema";
import { parseLocalizedPrice, type FxTable } from "./currency";
import { dismissGdprConsent } from "./gdpr-dismiss";
import {
  canonicalizeProductUrl,
  detectAntiBotOrCaptcha,
  searchWebIndexWithFallback,
  slugifyQuery,
} from "./run-utils";
import {
  parseAmazonSalesSignals,
  parseEbaySalesSignals,
  parseEtsySalesSignals,
  parseLocalRetailerSalesSignals,
  resolveVelocityFromSignals,
} from "./sales-signals";
import { isRelevantToQuery } from "./serp-discovery";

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
  const str = String(raw).replace(/\u00a0/g, " ").trim();
  // Prefer parenthesized counts like "4.8 (15)" or explicit K/M suffix like "1.2K"
  const paren = str.match(/\((\d+(?:[.,]\d+)?)\s*([KMB])?\)/i);
  if (paren) {
    const val = Number(paren[1].replace(/,/g, ""));
    const mult = paren[2] ? ({ K: 1000, M: 1_000_000, B: 1_000_000_000 }[paren[2].toUpperCase()] ?? 1) : 1;
    if (Number.isFinite(val)) return Math.max(0, Math.round(val * mult));
  }
  // Strip rating prefixes like "4.8 out of 5 stars" / "4,8 din 5"
  const stripped = str.replace(/[0-5][.,]\d\s*(?:out of|din|von|sur|\/)\s*5(?:\s*(?:stars|stele|sternen))?/gi, " ");
  const km = stripped.match(/(\d+(?:[.,]\d+)?)\s*([KMB])\b/i);
  if (km) {
    const val = Number(km[1].replace(",", "."));
    const mult = { K: 1000, M: 1_000_000, B: 1_000_000_000 }[km[2].toUpperCase()] ?? 1;
    if (Number.isFinite(val)) return Math.max(0, Math.round(val * mult));
  }
  const intMatch = stripped.match(/(\d{1,3}(?:[.,\s]\d{3})+|\d+)/);
  if (!intMatch) return 0;
  const num = Number(intMatch[1].replace(/[.,\s]/g, ""));
  return Number.isFinite(num) ? Math.max(0, Math.round(num)) : 0;
}

function parseRating(raw: string | number | null | undefined): number | null {
  if (typeof raw === "number") {
    return raw >= 0 && raw <= 5 ? Math.round(raw * 10) / 10 : null;
  }
  if (!raw) return null;
  const str = String(raw).replace(",", ".");
  const explicit = str.match(/([0-4]\.\d|5\.0|[1-5](?:\.0)?)\s*(?:out of|din|von|sur|\/)\s*5/i);
  const match = explicit ?? str.match(/\b([0-4]\.\d|5\.0)\b/) ?? str.match(/^([1-5])$/);
  if (!match) return null;
  const val = Number(match[1]);
  return val >= 0 && val <= 5 ? val : null;
}

const GENERIC_TITLE_FIRST_WORDS = new Set([
  "lampa",
  "lamp",
  "lampi",
  "lampadar",
  "veioza",
  "lustra",
  "aplica",
  "pendul",
  "plafoniera",
  "candelabru",
  "set",
  "mini",
  "smart",
  "led",
  "rgb",
  "usb",
  "modern",
  "vintage",
  "retro",
  "classic",
  "rustic",
  "wooden",
  "wood",
  "cordless",
  "portable",
  "reading",
  "white",
  "black",
  "warm",
  "new",
  "table",
  "floor",
  "wall",
  "desk",
  "bedside",
  "corner",
]);

function extractCleanBrand(explicitBrand: string | undefined | null, title: string, fallback: string): string {
  const cleanedExplicit = (explicitBrand || "").trim();
  if (cleanedExplicit.length >= 2 && !/^\d/.test(cleanedExplicit)) {
    return cleanedExplicit.slice(0, 80);
  }
  const firstToken = title.trim().split(/\s+/)[0]?.replace(/[^a-zA-Z0-9\u00C0-\u024F-]/g, "") || "";
  if (
    firstToken.length >= 3 &&
    !/^\d/.test(firstToken) &&
    !GENERIC_TITLE_FIRST_WORDS.has(firstToken.toLowerCase())
  ) {
    return firstToken.slice(0, 80);
  }
  return fallback;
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
  salesSignals?: SalesSignals;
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
  const canonicalUrl = canonicalizeProductUrl(params.url);
  const expectedCur = getDefaultCurrencyForCountry(countryCode);
  const specs: string[] = [];
  if (params.rawCurrency.toUpperCase() !== "USD") {
    specs.push(`Native: ${params.rawPrice.toFixed(2)} ${params.rawCurrency.toUpperCase()}`);
  }
  if (norm.vatIncluded && norm.vatRate > 0) {
    specs.push(`VAT ${Math.round(norm.vatRate * 100)}% incl.`);
  }
  if (params.rawCurrency.toUpperCase() !== expectedCur) {
    specs.push(`Geo-FX (${params.rawCurrency.toUpperCase()} on ${countryCode} store)`);
  }
  if (params.salesSignals?.monthlyBoughtMin) {
    specs.push(`${params.salesSignals.monthlyBoughtMin.toLocaleString()}+/mo bought`);
  }
  if (params.salesSignals?.soldCountCumulative) {
    specs.push(`${params.salesSignals.soldCountCumulative.toLocaleString()} sold`);
  }
  if (params.salesSignals?.inCartCount) {
    specs.push(`${params.salesSignals.inCartCount.toLocaleString()} in cart`);
  }
  if (params.salesSignals?.badges?.length) {
    specs.push(params.salesSignals.badges[0]);
  }

  const vel = resolveVelocityFromSignals(params.reviewCount, params.salesSignals);
  const finalSalesSignals: SalesSignals | undefined = params.salesSignals
    ? {
        ...params.salesSignals,
        velocitySource: vel.velocitySource,
      }
    : vel.velocitySource !== "none"
      ? {
          monthlyBoughtMin: null,
          monthlyBoughtLabel: null,
          bsrRank: null,
          bsrCategory: null,
          soldCountCumulative: null,
          watcherCount: null,
          inCartCount: null,
          shopTotalSales: null,
          bestsellerRank: null,
          stockScarcityLabel: null,
          badges: [],
          recentReviewVelocityMonthly: null,
          velocitySource: vel.velocitySource,
        }
      : undefined;

  const hasObservedSales = Boolean(
    params.salesSignals?.monthlyBoughtMin ||
      params.salesSignals?.soldCountCumulative ||
      params.salesSignals?.inCartCount ||
      params.salesSignals?.bestsellerRank
  );
  const velocityNote =
    vel.velocitySource === "observed_monthly_bought"
      ? `Observed Amazon bought badge (${params.salesSignals?.monthlyBoughtLabel ?? `${params.salesSignals?.monthlyBoughtMin}+/mo`}).`
      : vel.velocitySource === "ebay_sold"
        ? `Observed eBay cumulative sold (${params.salesSignals?.soldCountCumulative}).`
        : vel.velocitySource === "etsy_cart_sales"
          ? `Observed Etsy cart/shop-sales signal.`
          : vel.velocitySource === "review_count_36mo_fallback"
            ? `Velocity assumes capped 36-mo baseline.`
            : `No review velocity signal observed.`;

  return {
    id: `prod_${params.idPrefix}_${slug}_${params.index}`,
    title: params.title.slice(0, 160),
    brand: extractCleanBrand(params.brand, params.title, "Unbranded"),
    platform: params.platform,
    url: canonicalUrl,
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
    salesSignals: finalSalesSignals,
    metaAdLibraryUrl: null,
    rating: params.rating,
    reviewCount: params.reviewCount,
    reviewVelocityMonthly: vel.reviewVelocityMonthly,
    pricingModel: "one_time",
    fulfillmentOrDelivery: params.fulfillment,
    specs,
    dataType: "verified",
    confidence:
      params.confidence ??
      (params.rawCurrency.toUpperCase() !== expectedCur
        ? "medium"
        : params.rating !== null || hasObservedSales
          ? "high"
          : "medium"),
    provenance: {
      dataType: "verified",
      confidence:
        params.confidence ??
        (params.rawCurrency.toUpperCase() !== expectedCur
          ? "medium"
          : params.rating !== null || hasObservedSales
            ? "high"
            : "medium"),
      sourceUrls: [canonicalUrl],
      quotes: [],
      methodology: `${params.methodology} FX=${params.fx.source} (${params.fx.fetchedAt}). ${velocityNote}`,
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

  const searchRes = await searchWebIndexWithFallback({
    query: searchQ,
    kl: params.kl,
    maxResults: 10,
    timeoutMs: 10000,
  });
  if (!searchRes.ok) {
    return {
      items: [],
      diagnostic: {
        source: params.siteDomain,
        regionCode: params.regionCode,
        url: ddgUrl,
        status: "blocked",
        extractedCount: 0,
        note: `${params.reason}; search fallback also blocked (${searchRes.blockedReason || "error"}).`,
      },
    };
  }

  const items: ProductItem[] = [];
  let idx = 0;
  for (const hit of searchRes.results) {
    if (items.length >= 6) break;
    if (!hit.url.includes(params.siteDomain)) continue;
    if (!isRelevantToQuery(params.query, hit.title, hit.url, hit.snippet)) continue;
    const tokenMatch = `${hit.title} ${hit.snippet}`.match(
      /((?:\$|€|£)\s*\d+(?:[.,]\d{1,2})?|\d{2,5}(?:[.,]\d{1,2})?\s*(?:RON|Lei|EUR|€|USD|PLN|zł|GBP|£))/i
    );
    if (!tokenMatch) continue;
    const parsed = parseLocalizedPrice(tokenMatch[1], params.defaultCurrency);
    if (!parsed || !isSupportedCurrency(parsed.currency, params.fx.ratesFromEur)) continue;

    items.push(
      makeProductItem({
        idPrefix: `${params.idPrefix}fb`,
        index: idx++,
        title: hit.title,
        brand: "",
        platform: params.platform,
        channelType: params.channelType,
        url: hit.url,
        rawPrice: parsed.amount,
        rawCurrency: parsed.currency,
        regionCode: params.regionCode,
        countryCode: params.countryCode,
        rating: null,
        reviewCount: 0,
        fulfillment: `${params.fulfillment} (Search Snippet Fallback)`,
        methodology: `Direct marketplace gated (${params.reason}); extracted price from ${searchRes.engine} snippet.`,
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
      note: `${params.reason}; used ${searchRes.engine} fallback`,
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
  const url = `https://www.${opts.domain}/s?k=${encodeURIComponent(query)}&currency=${encodeURIComponent(opts.defaultCurrency)}`;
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
              '[aria-label*="out of 5 stars"], [aria-label*="von 5 Sternen"], [aria-label*="sur 5"], [aria-label*="su 5 stelle"], [aria-label*="de 5 estrellas"]'
            )
            ?.getAttribute("aria-label") ||
          el.querySelector(".a-icon-alt")?.textContent?.trim() ||
          "";
        const reviewText =
          el
            .querySelector(
              '[aria-label*="ratings"], [aria-label*="Bewertungen"], [aria-label*="évaluations"], [aria-label*="valutazioni"], [aria-label*="valoraciones"]'
            )
            ?.getAttribute("aria-label") ||
          el.querySelector('a[href*="#customerReviews"] span, span.a-size-base.s-underline-text')
            ?.textContent?.trim() ||
          "";
        const brandText = el.querySelector("h5 .a-size-base-plus")?.textContent?.trim() || "";
        const cardText = (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 1200);
        return {
          asin,
          title: titleEl?.textContent?.trim() || "",
          priceWhole,
          ratingText,
          reviewText,
          brandText,
          cardText,
        };
      });
    });

    const items: ProductItem[] = [];
    let filteredIrrelevant = 0;
    let geoFxCount = 0;
    for (let i = 0; i < rawCards.length; i++) {
      const c = rawCards[i];
      if (!c.title || !c.asin) continue;
      if (!isRelevantToQuery(query, c.title, "", c.brandText)) {
        filteredIrrelevant++;
        continue;
      }
      const parsedPrice = parseLocalizedPrice(c.priceWhole, opts.defaultCurrency);
      if (!parsedPrice || !isSupportedCurrency(parsedPrice.currency, fx.ratesFromEur)) continue;
      if (parsedPrice.currency.toUpperCase() !== opts.defaultCurrency) geoFxCount++;
      const salesSignals = parseAmazonSalesSignals(c.cardText);
      items.push(
        makeProductItem({
          idPrefix: opts.idPrefix,
          index: i,
          title: c.title,
          brand: c.brandText,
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
          salesSignals,
          fx,
          nowIso,
        })
      );
    }

    if (items.length === 0 && filteredIrrelevant === 0) {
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
        reason: "empty_dom",
      });
    }

    const notes: string[] = [];
    if (filteredIrrelevant > 0) notes.push(`filteredIrrelevant=${filteredIrrelevant}`);
    if (items.length === 0 && filteredIrrelevant > 0) {
      notes.push(`try --query-${opts.regionCode.toLowerCase()} with a localized query`);
    }
    if (geoFxCount > 0) notes.push(`geoCurrencyMismatch=${geoFxCount}`);

    return {
      items,
      diagnostic: {
        source: opts.domain,
        regionCode: opts.regionCode,
        url,
        status: items.length > 0 ? "ok" : "empty",
        extractedCount: items.length,
        ...(notes.length > 0 ? { note: notes.join("; ") } : {}),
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
        const cardText = (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 900);
        return { title, href, priceStr, ratingText, reviewText, cardText };
      });
    });

    const items: ProductItem[] = [];
    let filteredIrrelevant = 0;
    for (let i = 0; i < rawCards.length; i++) {
      const c = rawCards[i];
      if (!c.title || !c.href.startsWith("http")) continue;
      if (!isRelevantToQuery(query, c.title, c.href, "")) {
        filteredIrrelevant++;
        continue;
      }
      const parsed = parseLocalizedPrice(c.priceStr, "RON");
      if (!parsed || !isSupportedCurrency(parsed.currency, fx.ratesFromEur)) continue;
      items.push(
        makeProductItem({
          idPrefix: "emag",
          index: i,
          title: c.title,
          brand: "",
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
          salesSignals: parseLocalRetailerSalesSignals(c.cardText),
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
        ...(filteredIrrelevant > 0 ? { note: `filteredIrrelevant=${filteredIrrelevant}` } : {}),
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
    let filteredIrrelevant = 0;
    for (let i = 0; i < rawCards.length; i++) {
      const c = rawCards[i];
      if (!c.title || !c.href.startsWith("http")) continue;
      if (!isRelevantToQuery(query, c.title, c.href, "")) {
        filteredIrrelevant++;
        continue;
      }
      const parsed = parseLocalizedPrice(c.priceStr, "RON");
      if (!parsed || !isSupportedCurrency(parsed.currency, fx.ratesFromEur)) continue;
      items.push(
        makeProductItem({
          idPrefix: "compari",
          index: i,
          title: c.title,
          brand: "",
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
        ...(filteredIrrelevant > 0 ? { note: `filteredIrrelevant=${filteredIrrelevant}` } : {}),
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
    await page
      .waitForSelector("li.Products-item, [data-product-id], article[data-testid]", {
        timeout: 3500,
      })
      .catch(() => {});
    await page.waitForTimeout(800);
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
      const nodes = Array.from(
        document.querySelectorAll("li.Products-item, [data-product-id], article[data-testid]")
      );
      const fromDom = nodes.slice(0, 10).map((el) => {
        const linkEl = el.querySelector(
          "a.Product-name, h2 a, a[href*='/cpd/'], a[href*='/pd/']"
        ) as HTMLAnchorElement | null;
        const title = linkEl?.textContent?.trim() || "";
        const href = linkEl?.href || "";
        const priceInt = el.querySelector(".Price-int")?.textContent?.replace(/[^\d]/g, "") || "";
        const priceDec = el.querySelector(".Price-dec")?.textContent?.replace(/[^\d]/g, "") || "";
        const priceStr = priceInt
          ? `${priceInt}${priceDec ? `,${priceDec}` : ""} RON`
          : el.querySelector(".Price-current, [class*='Price']")?.textContent?.trim() || "";
        return { title, href, priceStr };
      });
      if (fromDom.some((c) => c.title && c.priceStr)) return fromDom;

      // Fallback: Schema.org JSON-LD ItemList/Product embedded in SSR payload
      const jsonLdOut: Array<{ title: string; href: string; priceStr: string }> = [];
      const scripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
      for (const s of scripts) {
        try {
          const parsed = JSON.parse(s.textContent || "");
          const list = Array.isArray(parsed?.itemListElement) ? parsed.itemListElement : [parsed];
          for (const entry of list) {
            const prod = entry?.item || entry;
            if (!prod || prod["@type"] !== "Product") continue;
            const offers = Array.isArray(prod.offers) ? prod.offers[0] : prod.offers;
            const price = offers?.price ?? offers?.lowPrice;
            const cur = offers?.priceCurrency || "RON";
            if (prod.name && price !== undefined) {
              jsonLdOut.push({
                title: String(prod.name),
                href: String(prod.url || offers?.url || ""),
                priceStr: `${price} ${cur}`,
              });
            }
          }
        } catch {
          // Skip invalid JSON-LD
        }
      }
      return jsonLdOut.slice(0, 10);
    });

    const items: ProductItem[] = [];
    for (let i = 0; i < rawCards.length; i++) {
      const c = rawCards[i];
      if (!c.title || !c.href.startsWith("http")) continue;
      if (!isRelevantToQuery(query, c.title, c.href, "")) continue;
      const parsed = parseLocalizedPrice(c.priceStr, "RON");
      if (!parsed || !isSupportedCurrency(parsed.currency, fx.ratesFromEur)) continue;
      items.push(
        makeProductItem({
          idPrefix: "altex",
          index: i,
          title: c.title,
          brand: "",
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
    await page
      .waitForSelector('.p-card-wrppr, [data-id], [data-testid="product-card"]', {
        timeout: 3000,
      })
      .catch(() => {});
    await page.waitForTimeout(800);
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
      const nodes = Array.from(
        document.querySelectorAll('.p-card-wrppr, [data-id], [data-testid="product-card"]')
      );
      return nodes.slice(0, 10).map((el) => {
        const linkEl = el.querySelector("a") as HTMLAnchorElement | null;
        const brand =
          el.querySelector(".prdct-desc-cntnr-ttl, [class*='brand']")?.textContent?.trim() || "";
        const name =
          el.querySelector(".prdct-desc-cntnr-name, [class*='product-name']")?.textContent?.trim() || "";
        const priceStr =
          el.querySelector(".prc-box-dscntd, .price-item, [class*='price']")?.textContent?.trim() || "";
        const cardText = (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 900);
        return {
          title: `${brand} ${name}`.trim(),
          brand,
          href: linkEl?.href || "",
          priceStr,
          cardText,
        };
      });
    });

    const items: ProductItem[] = [];
    for (let i = 0; i < rawCards.length; i++) {
      const c = rawCards[i];
      if (!c.title || !c.href.startsWith("http")) continue;
      if (!isRelevantToQuery(query, c.title, c.href, c.brand)) continue;
      const parsed = parseLocalizedPrice(c.priceStr, "RON");
      if (!parsed || !isSupportedCurrency(parsed.currency, fx.ratesFromEur)) continue;
      items.push(
        makeProductItem({
          idPrefix: "trendyol",
          index: i,
          title: c.title,
          brand: c.brand,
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
          salesSignals: parseLocalRetailerSalesSignals(c.cardText),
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
  opts: { regionCode: RegionCode; countryCode: string; defaultCurrency: string; kl: string },
  query: string,
  fx: FxTable,
  nowIso: string
): Promise<{ items: ProductItem[]; diagnostic: SourceDiagnostic }> {
  const etsyPathByRegion: Record<RegionCode, string> = {
    RO: "search",
    DE: "de-en/search",
    FR: "fr/search",
    IT: "it/search",
    ES: "es/search",
    US: "search",
  };
  const url = `https://www.etsy.com/${etsyPathByRegion[opts.regionCode] ?? "search"}?q=${encodeURIComponent(query)}`;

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
        const ratingVal =
          el.querySelector('[data-rating], input[name="rating"]')?.getAttribute("value") ||
          el.querySelector('[aria-label*="out of 5"], [aria-label*="von 5"], [aria-label*="sur 5"], [aria-label*="su 5"], [aria-label*="de 5"]')?.getAttribute("aria-label") ||
          "";
        const reviewStr =
          el.querySelector('[class*="rating-count"], .wt-text-caption')?.textContent?.trim() || "";
        const cardText = (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 900);
        return {
          title,
          href: linkEl?.href || "",
          priceStr: `${sym}${priceStr}`.trim(),
          ratingVal,
          reviewStr,
          cardText,
        };
      });
    });

    const items: ProductItem[] = [];
    for (let i = 0; i < rawCards.length; i++) {
      const c = rawCards[i];
      if (!c.title || !c.href.includes("/listing/")) continue;
      if (!isRelevantToQuery(query, c.title, c.href, "")) continue;
      const parsed = parseLocalizedPrice(c.priceStr, opts.defaultCurrency);
      if (!parsed || !isSupportedCurrency(parsed.currency, fx.ratesFromEur)) continue;
      items.push(
        makeProductItem({
          idPrefix: `etsy_${opts.regionCode.toLowerCase()}`,
          index: i,
          title: c.title,
          brand: "",
          platform: "etsy",
          channelType: "marketplace",
          url: c.href.split("?")[0],
          rawPrice: parsed.amount,
          rawCurrency: parsed.currency,
          regionCode: opts.regionCode,
          countryCode: opts.countryCode,
          rating: parseRating(c.ratingVal),
          reviewCount: parseCountInt(c.reviewStr),
          fulfillment: `Etsy ${opts.regionCode} Marketplace`,
          methodology: `Scraped Etsy ${opts.regionCode} search cards.`,
          salesSignals: parseEtsySalesSignals(c.cardText),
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

export async function scrapeIdealoAdapter(
  page: Page,
  opts: {
    domain: "idealo.de" | "idealo.fr" | "idealo.it" | "idealo.es";
    regionCode: RegionCode;
    countryCode: string;
    kl: string;
  },
  query: string,
  fx: FxTable,
  nowIso: string
): Promise<{ items: ProductItem[]; diagnostic: SourceDiagnostic }> {
  const pathPrefix = opts.domain === "idealo.de" ? "/preisvergleich" : "";
  const url = `https://www.${opts.domain}${pathPrefix}/MainSearchProductCategory.html?q=${encodeURIComponent(
    query
  )}`;
  const idPrefix = `idealo_${opts.countryCode.toLowerCase()}`;
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 });
    await dismissGdprConsent(page);
    await page
      .waitForSelector('[data-testid="resultItem"], .sr-resultItemTile', {
        timeout: 3000,
      })
      .catch(() => {});
    await page.waitForTimeout(800);
    const html = await page.content();

    if (detectAntiBotOrCaptcha(html)) {
      return fallbackMarketplaceSearchProxy({
        siteDomain: opts.domain,
        platform: "idealo",
        channelType: "price_comparator",
        regionCode: opts.regionCode,
        countryCode: opts.countryCode,
        defaultCurrency: "EUR",
        kl: opts.kl,
        query,
        fx,
        nowIso,
        idPrefix,
        fulfillment: `${opts.domain} Comparator`,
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
      if (!isRelevantToQuery(query, c.title, c.href, "")) continue;
      const parsed = parseLocalizedPrice(c.priceStr, "EUR");
      if (!parsed || !isSupportedCurrency(parsed.currency, fx.ratesFromEur)) continue;
      items.push(
        makeProductItem({
          idPrefix,
          index: i,
          title: c.title,
          brand: "",
          platform: "idealo",
          channelType: "price_comparator",
          url: c.href,
          rawPrice: parsed.amount,
          rawCurrency: parsed.currency,
          regionCode: opts.regionCode,
          countryCode: opts.countryCode,
          rating: null,
          reviewCount: 0,
          fulfillment: `${opts.domain} ${opts.regionCode} Comparator`,
          methodology: `Scraped ${opts.domain} lowest-offer price.`,
          fx,
          nowIso,
        })
      );
    }

    if (items.length === 0) {
      return fallbackMarketplaceSearchProxy({
        siteDomain: opts.domain,
        platform: "idealo",
        channelType: "price_comparator",
        regionCode: opts.regionCode,
        countryCode: opts.countryCode,
        defaultCurrency: "EUR",
        kl: opts.kl,
        query,
        fx,
        nowIso,
        idPrefix,
        fulfillment: `${opts.domain} Comparator`,
        reason: "empty_dom",
      });
    }

    return {
      items,
      diagnostic: {
        source: opts.domain,
        regionCode: opts.regionCode,
        url,
        status: "ok",
        extractedCount: items.length,
      },
    };
  } catch {
    return fallbackMarketplaceSearchProxy({
      siteDomain: opts.domain,
      platform: "idealo",
      channelType: "price_comparator",
      regionCode: opts.regionCode,
      countryCode: opts.countryCode,
      defaultCurrency: "EUR",
      kl: opts.kl,
      query,
      fx,
      nowIso,
      idPrefix,
      fulfillment: `${opts.domain} Comparator`,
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
  return scrapeIdealoAdapter(
    page,
    { domain: "idealo.de", regionCode: "DE", countryCode: "DE", kl: "de-de" },
    query,
    fx,
    nowIso
  );
}

export async function scrapeEbayAdapter(
  page: Page,
  opts: {
    domain: "ebay.com" | "ebay.de" | "ebay.fr" | "ebay.it" | "ebay.es" | "ebay.co.uk";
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
    await page
      .waitForSelector("ul.srp-results li.s-item, ul.srp-results li.s-card, li.s-item", {
        timeout: 3000,
      })
      .catch(() => {});
    await page.waitForTimeout(800);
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
      const nodes = Array.from(
        document.querySelectorAll(
          "ul.srp-results li.s-item, ul.srp-results li.s-card, li.s-item, li.s-card"
        )
      );
      return nodes.slice(0, 14).map((el) => {
        const title =
          el.querySelector(".s-item__title, .s-card__title, [role='heading']")?.textContent?.trim() ||
          "";
        const priceText =
          el.querySelector(".s-item__price, .s-card__price")?.textContent?.trim() || "";
        const href =
          (el.querySelector("a.s-item__link, a.s-card__link, a[href*='/itm/']") as HTMLAnchorElement | null)
            ?.href || "";
        const cardText = (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 900);
        return { title, priceText, href, cardText };
      });
    });

    const items: ProductItem[] = [];
    for (let i = 0; i < rawCards.length; i++) {
      const c = rawCards[i];
      if (!c.title || /shop on ebay|bei ebay einkaufen|acheter sur ebay/i.test(c.title) || !c.href.startsWith("http")) {
        continue;
      }
      const cleanTitle = c.title
        .replace(/^(New Listing|Neues Angebot|Nouvelle annonce|Nuova inserzione|Nuevo anuncio)\s*/i, "")
        .trim();
      if (!isRelevantToQuery(query, cleanTitle, c.href, "")) continue;
      const parsed = parseLocalizedPrice(c.priceText, opts.defaultCurrency);
      if (!parsed || parsed.amount < 3 || !isSupportedCurrency(parsed.currency, fx.ratesFromEur)) continue;
      items.push(
        makeProductItem({
          idPrefix: `ebay_${opts.countryCode.toLowerCase()}`,
          index: i,
          title: cleanTitle,
          brand: "",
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
          salesSignals: parseEbaySalesSignals(c.cardText),
          fx,
          nowIso,
        })
      );
    }

    if (items.length === 0) {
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
        reason: "empty_dom",
      });
    }

    return {
      items,
      diagnostic: {
        source: opts.domain,
        regionCode: opts.regionCode,
        url,
        status: "ok",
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
        // Flatten @graph and itemListElement recursively
        const queue: unknown[] = Array.isArray(parsed) ? [...parsed] : [parsed];
        const nodes: Record<string, unknown>[] = [];
        while (queue.length > 0) {
          const cur = queue.shift();
          if (!cur || typeof cur !== "object") continue;
          const obj = cur as Record<string, unknown>;
          if (Array.isArray(obj["@graph"])) queue.push(...obj["@graph"]);
          if (Array.isArray(obj.itemListElement)) {
            for (const el of obj.itemListElement) {
              if (el && typeof el === "object") {
                const eObj = el as Record<string, unknown>;
                queue.push(eObj.item ?? eObj);
              }
            }
          }
          nodes.push(obj);
        }
        for (const entry of nodes) {
          if (items.length >= 8) break;
          const typeStr = String(entry["@type"] || "").toLowerCase();
          if (!typeStr.includes("product")) continue;
          const offersRaw = Array.isArray(entry.offers) ? entry.offers[0] : entry.offers;
          const offers = offersRaw && typeof offersRaw === "object" ? (offersRaw as Record<string, unknown>) : undefined;
          const specRaw = offers?.priceSpecification;
          const specObj = Array.isArray(specRaw)
            ? (specRaw[0] as Record<string, unknown> | undefined)
            : specRaw && typeof specRaw === "object"
              ? (specRaw as Record<string, unknown>)
              : undefined;
          const p = parseLocalizedPrice(
            (offers?.price ?? offers?.lowPrice ?? specObj?.price) as string | number | undefined,
            String(offers?.priceCurrency || specObj?.priceCurrency || opts.defaultCurrency)
          );
          if (!entry.name || !p || !isSupportedCurrency(p.currency, fx.ratesFromEur)) continue;
          const itemTitle = String(entry.name);
          const itemUrl =
            typeof entry.url === "string" && entry.url.startsWith("http")
              ? entry.url
              : opts.directUrl;
          if (!isRelevantToQuery(query, itemTitle, itemUrl, "")) continue;
          const agg = entry.aggregateRating && typeof entry.aggregateRating === "object"
            ? (entry.aggregateRating as Record<string, unknown>)
            : undefined;
          const brandObj = entry.brand && typeof entry.brand === "object"
            ? (entry.brand as Record<string, unknown>)
            : undefined;
          items.push(
            makeProductItem({
              idPrefix: opts.platform,
              index: items.length,
              title: itemTitle,
              brand: typeof entry.brand === "string" ? entry.brand : String(brandObj?.name || ""),
              platform: opts.platform,
              channelType: "marketplace",
              url: itemUrl,
              rawPrice: p.amount,
              rawCurrency: p.currency,
              regionCode: opts.regionCode,
              countryCode: opts.countryCode,
              rating: parseRating(agg?.ratingValue as string | number | undefined),
              reviewCount: parseCountInt(agg?.reviewCount as string | number | undefined),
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
