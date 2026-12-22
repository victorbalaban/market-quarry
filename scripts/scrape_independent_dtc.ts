import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import {
  getDefaultCurrencyForCountry,
  inferCountryAndRegionFromUrlOrPlatform,
  isSupportedCurrency,
  normalizePriceWithVat,
  type FxRatesFromEur,
} from "../src/lib/fx-vat";
import { REGION_CODES, type ProductItem, type ProductType, type RegionCode, type SalesSignals } from "../src/lib/schema";
import { loadFxRatesToUsd, parseLocalizedPrice } from "./lib/currency";
import { fingerprintStorefront } from "./lib/fingerprint";
import { dismissGdprConsent } from "./lib/gdpr-dismiss";
import {
  assertSafePublicUrlWithDns,
  detectAntiBotOrCaptcha,
  detectProductType,
  ensureRunRawDir,
  installPlaywrightSsrfGuard,
  parseFlagArgs,
  parseLocalizedQueriesFlags,
  parseRegionsList,
  safeFetchText,
  sanitizeUntrustedText,
  slugifyQuery,
  writeJsonPretty,
} from "./lib/run-utils";
import { emptySalesSignals } from "./lib/sales-signals";
import {
  discoverIndependentStorefronts,
  isRelevantToQuery,
  type SerpCandidate,
} from "./lib/serp-discovery";

const ADD_TO_CART_CTAS = [
  "adaugă în coș",
  "adauga in cos",
  "add to cart",
  "add to bag",
  "buy now",
  "in den warenkorb",
  "jetzt kaufen",
  "ajouter au panier",
  "acheter maintenant",
  "aggiungi al carrello",
  "acquista ora",
  "compra ora",
  "añadir al carrito",
  "anadir al carrito",
  "agregar al carrito",
  "comprar ahora",
  "kup teraz",
  "in winkelwagen",
];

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

interface TierExtractionResult {
  tier: "tier1_jsonld" | "tier2_shopify_meta" | "tier3_atc_proximity" | "tier4_dom_fallback";
  title: string;
  brand: string;
  productUrl?: string;
  rawPrice: number;
  rawCurrency: string;
  rating: number | null;
  reviewCount: number;
  gtinEan: string | null;
  availability: string | null;
  confidence: "high" | "medium" | "low";
  matchText?: string;
}

export interface DtcCandidateDiagnostic {
  regionCode: RegionCode;
  url: string;
  serpPage: number;
  engine: string;
  status: "extracted" | "blocked_captcha" | "http_error" | "not_found_page" | "no_price_found" | "filtered_irrelevant" | "error";
  extractedCount: number;
  tier?: string;
  note?: string;
}

function isErrorPageTitle(title: string): boolean {
  const lower = title.toLowerCase();
  return (
    lower.includes("nu am găsit pagina") ||
    lower.includes("nu am gasit pagina") ||
    lower.includes("pagina nu a fost găsită") ||
    lower.includes("pagina nu a fost gasita") ||
    lower.includes("page not found") ||
    lower.includes("seite nicht gefunden") ||
    lower.includes("page introuvable") ||
    /\b404\b/.test(lower)
  );
}

function flattenJsonLdNodes(parsed: unknown): Record<string, unknown>[] {
  const queue: unknown[] = Array.isArray(parsed) ? [...parsed] : [parsed];
  const out: Record<string, unknown>[] = [];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (!cur || typeof cur !== "object") continue;
    const obj = cur as Record<string, unknown>;
    if (Array.isArray(obj["@graph"])) {
      queue.push(...obj["@graph"]);
    }
    if (Array.isArray(obj.itemListElement)) {
      for (const el of obj.itemListElement) {
        if (el && typeof el === "object") {
          const elObj = el as Record<string, unknown>;
          queue.push(elObj.item ?? elObj);
        }
      }
    }
    out.push(obj);
  }
  return out;
}

const VALID_GTIN_RE = /^(?:\d{8}|\d{12,14})$/;

function extractValidGtin(node: Record<string, unknown>): string | null {
  const candidates = [node.gtin13, node.gtin, node.gtin12, node.gtin14, node.gtin8];
  for (const c of candidates) {
    if (!c) continue;
    const cleaned = String(c).trim().replace(/[\s-]/g, "");
    if (VALID_GTIN_RE.test(cleaned)) return cleaned;
  }
  return null;
}

function isLikelyCategoryUrl(rawUrl: string): boolean {
  try {
    const p = new URL(rawUrl).pathname.toLowerCase();
    return (
      p === "/" ||
      /\/(categorie|category|product-category|collections|categorie-produs|catalog|lampi|lampadare|search|cautare|kategorie|suche|produkte|recherche|boutique|produits|categoria|ricerca|prodotti|buscar|productos|tienda|c)\b/.test(p)
    );
  } catch {
    return false;
  }
}

async function fetchJsonFollowingSafeRedirects(url: string, timeoutMs = 4500): Promise<unknown | null> {
  let cur = url;
  for (let hop = 0; hop < 3; hop++) {
    await assertSafePublicUrlWithDns(cur);
    const res = await fetch(cur, {
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "manual",
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) return null;
      cur = new URL(loc, cur).toString();
      continue;
    }
    if (!res.ok) return null;
    return await res.json();
  }
  return null;
}

function tryTier1JsonLdAll(
  jsonLdBlocks: string[],
  fallbackTitle: string,
  defaultCurrency: string,
  maxProducts = 5
): TierExtractionResult[] {
  const results: TierExtractionResult[] = [];
  const seenTitles = new Set<string>();

  for (const rawJson of jsonLdBlocks) {
    try {
      const parsed = JSON.parse(rawJson);
      const nodes = flattenJsonLdNodes(parsed);

      for (const node of nodes) {
        if (results.length >= maxProducts) break;
        const typeVal = String(node["@type"] || "").toLowerCase();
        if (!typeVal.includes("product") && !typeVal.includes("softwareapplication")) {
          continue;
        }
        const offersRaw = Array.isArray(node.offers) ? node.offers[0] : node.offers;
        const offerObj =
          offersRaw && typeof offersRaw === "object"
            ? (offersRaw as Record<string, unknown>)
            : undefined;
        const priceSpecRaw = offerObj?.priceSpecification;
        const priceSpecObj = Array.isArray(priceSpecRaw)
          ? (priceSpecRaw[0] as Record<string, unknown> | undefined)
          : priceSpecRaw && typeof priceSpecRaw === "object"
            ? (priceSpecRaw as Record<string, unknown>)
            : undefined;
        const cur = String(
          offerObj?.priceCurrency || priceSpecObj?.priceCurrency || defaultCurrency
        ).slice(0, 3);
        const parsedPrice = parseLocalizedPrice(
          (offerObj?.price ??
            offerObj?.lowPrice ??
            offerObj?.highPrice ??
            priceSpecObj?.price ??
            priceSpecObj?.minPrice) as string | number | undefined,
          cur
        );
        if (!parsedPrice) continue;

        const title = String(node.name || fallbackTitle).trim();
        const titleKey = title.toLowerCase();
        if (!title || seenTitles.has(titleKey)) continue;
        seenTitles.add(titleKey);

        const gtin = extractValidGtin(node);
        const agg =
          node.aggregateRating && typeof node.aggregateRating === "object"
            ? (node.aggregateRating as Record<string, unknown>)
            : undefined;
        const brandObj =
          node.brand && typeof node.brand === "object"
            ? (node.brand as Record<string, unknown>)
            : undefined;
        const brand =
          typeof node.brand === "string"
            ? node.brand
            : brandObj?.name
              ? String(brandObj.name)
              : "";

        results.push({
          tier: "tier1_jsonld",
          title,
          brand: brand.trim(),
          rawPrice: parsedPrice.amount,
          rawCurrency: parsedPrice.currency,
          rating: agg ? parseRating(agg.ratingValue as string | number | undefined) : null,
          reviewCount: agg
            ? parseCountInt((agg.reviewCount ?? agg.ratingCount) as string | number | undefined)
            : 0,
          gtinEan: gtin ? String(gtin).slice(0, 32) : null,
          availability: offerObj?.availability ? String(offerObj.availability) : null,
          confidence: agg ? "high" : "medium",
        });
      }
    } catch {
      // Ignore invalid JSON-LD block
    }
  }
  return results;
}

async function tryTier2ShopifyAndMeta(
  page: Page,
  url: string,
  html: string,
  fallbackTitle: string,
  defaultCurrency: string,
  maxProducts = 5
): Promise<TierExtractionResult[]> {
  const lowerHtml = html.toLowerCase();
  const isShopify =
    lowerHtml.includes("cdn.shopify.com") ||
    lowerHtml.includes("window.shopify") ||
    lowerHtml.includes("shopify-section");

  if (isShopify) {
    try {
      const parsedUrl = new URL(url);
      const isProductUrl = parsedUrl.pathname.includes("/products/");
      const collectionMatch = parsedUrl.pathname.match(/\/collections\/([^/?#]+)/);
      const handleMatch = parsedUrl.pathname.match(/\/products\/([^/?#]+)/);

      // Detect Shopify active currency before parsing /products.json (which omits currency codes)
      const shopifyCurMatch =
        html.match(/"currency"\s*:\s*\{\s*"active"\s*:\s*"([A-Z]{3})"/) ||
        html.match(/meta[^>]+property=["'](?:product:)?price:currency["'][^>]+content=["']([A-Z]{3})["']/i) ||
        html.match(/Shopify\.currency\s*=\s*\{[^}]*"active"\s*:\s*"([A-Z]{3})"/);
      const shopifyCurrency = shopifyCurMatch?.[1]?.toUpperCase() || defaultCurrency;

      if (isProductUrl && handleMatch) {
        const jsonUrl = `${parsedUrl.origin}/products/${handleMatch[1]}.json`;
        const data = (await fetchJsonFollowingSafeRedirects(jsonUrl, 4500)) as {
          product?: {
            title?: string;
            vendor?: string;
            handle?: string;
            product_type?: string;
            tags?: string[] | string;
            variants?: Array<{ price?: string; sku?: string; available?: boolean }>;
          };
        } | null;
        const prod = data?.product;
        const variant = prod?.variants?.[0];
        const p = parseLocalizedPrice(variant?.price, shopifyCurrency);
        if (prod && p) {
          const tagsStr = Array.isArray(prod.tags) ? prod.tags.join(" ") : prod.tags || "";
          return [
            {
              tier: "tier2_shopify_meta",
              title: prod.title || fallbackTitle,
              brand: prod.vendor || "",
              productUrl: prod.handle ? `${parsedUrl.origin}/products/${prod.handle}` : url,
              rawPrice: p.amount,
              rawCurrency: p.currency,
              rating: null,
              reviewCount: 0,
              gtinEan: null,
              availability: variant?.available ? "InStock" : "OutOfStock",
              confidence: "high",
              matchText: `${prod.title || ""} ${prod.handle || ""} ${prod.product_type || ""} ${tagsStr}`,
            },
          ];
        }
      } else {
        const catalogUrl = collectionMatch
          ? `${parsedUrl.origin}/collections/${collectionMatch[1]}/products.json?limit=15`
          : `${parsedUrl.origin}/products.json?limit=15`;
        const data = (await fetchJsonFollowingSafeRedirects(catalogUrl, 4500)) as {
          products?: Array<{
            title?: string;
            vendor?: string;
            handle?: string;
            product_type?: string;
            tags?: string[] | string;
            variants?: Array<{ price?: string; sku?: string; available?: boolean }>;
          }>;
        } | null;
        const out: TierExtractionResult[] = [];
        for (const prod of data?.products ?? []) {
          if (out.length >= maxProducts * 2) break;
          const variant = prod.variants?.find((v) => v.available) ?? prod.variants?.[0];
          const p = parseLocalizedPrice(variant?.price, shopifyCurrency);
          if (!prod.title || !p) continue;
          const tagsStr = Array.isArray(prod.tags) ? prod.tags.join(" ") : prod.tags || "";
          out.push({
            tier: "tier2_shopify_meta",
            title: prod.title.trim(),
            brand: (prod.vendor || "").trim(),
            productUrl: prod.handle ? `${parsedUrl.origin}/products/${prod.handle}` : url,
            rawPrice: p.amount,
            rawCurrency: p.currency,
            rating: null,
            reviewCount: 0,
            gtinEan: null,
            availability: variant?.available ? "InStock" : "OutOfStock",
            confidence: "high",
            matchText: `${prod.title} ${prod.handle || ""} ${prod.product_type || ""} ${tagsStr}`,
          });
        }
        if (out.length > 0) return out;
      }
    } catch {
      // Continue to OG/Microdata checks
    }
  }

  // OpenGraph & Microdata tags (avoid inner named functions so tsx/esbuild __name helper isn't injected)
  const meta = await page.evaluate(() => {
    const ogTitleEl = document.querySelector('meta[property="og:title"]');
    const priceAmtEl =
      document.querySelector('meta[property="product:price:amount"]') ||
      document.querySelector('meta[property="og:price:amount"]') ||
      document.querySelector('[itemprop="price"]');
    const priceCurEl =
      document.querySelector('meta[property="product:price:currency"]') ||
      document.querySelector('meta[property="og:price:currency"]') ||
      document.querySelector('[itemprop="priceCurrency"]');
    const brandEl = document.querySelector('[itemprop="brand"]');
    return {
      ogTitle: ogTitleEl?.getAttribute("content") || ogTitleEl?.textContent || "",
      priceAmt: priceAmtEl?.getAttribute("content") || priceAmtEl?.textContent || "",
      priceCur: priceCurEl?.getAttribute("content") || priceCurEl?.textContent || "",
      brand: brandEl?.getAttribute("content") || brandEl?.textContent || "",
    };
  });

  const parsedMetaPrice = parseLocalizedPrice(
    meta.priceAmt,
    meta.priceCur || defaultCurrency
  );
  if (parsedMetaPrice) {
    return [
      {
        tier: "tier2_shopify_meta",
        title: (meta.ogTitle || fallbackTitle).trim(),
        brand: meta.brand.trim(),
        rawPrice: parsedMetaPrice.amount,
        rawCurrency: parsedMetaPrice.currency,
        rating: null,
        reviewCount: 0,
        gtinEan: null,
        availability: null,
        confidence: "medium",
      },
    ];
  }

  return [];
}

function tryTier3AtcProximity(
  bodyText: string,
  fallbackTitle: string,
  defaultCurrency: string
): TierExtractionResult | null {
  const lower = bodyText.toLowerCase();
  for (const cta of ADD_TO_CART_CTAS) {
    const idx = lower.indexOf(cta);
    if (idx === -1) continue;
    const windowText = bodyText
      .slice(Math.max(0, idx - 320), Math.min(bodyText.length, idx + 160))
      .replace(
        /(?:livrare|transport|shipping|delivery|versand|livraison|spedizione|env[íi]o)[^.\n]{0,30}\d+(?:[.,]\d{1,2})?\s*(?:RON|Lei|EUR|€|\$|£)/gi,
        ""
      );
    const match = windowText.match(
      /((?:\$|€|£)\s*(?:\d{1,3}(?:[.,\s]\d{3})+(?!\d)(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)|(?:\d{1,3}(?:[.,\s]\d{3})+(?!\d)(?:[.,]\d{1,2})?|\d{2,5}(?:[.,]\d{1,2})?)\s*(?:RON|Lei|EUR|€|USD|PLN|zł))/i
    );
    if (match) {
      const parsed = parseLocalizedPrice(match[1], defaultCurrency);
      if (parsed && parsed.amount >= 5) {
        return {
          tier: "tier3_atc_proximity",
          title: fallbackTitle,
          brand: "",
          rawPrice: parsed.amount,
          rawCurrency: parsed.currency,
          rating: null,
          reviewCount: 0,
          gtinEan: null,
          availability: "InStock",
          confidence: "medium",
        };
      }
    }
  }
  return null;
}

async function tryTier4ProductCards(
  page: Page,
  pageUrl: string,
  defaultCurrency: string,
  maxProducts = 5
): Promise<TierExtractionResult[]> {
  const cards = await page.evaluate(() => {
    const cardSelectors = [
      "li.product",
      ".product-item-info",
      ".product-item",
      ".product-box",
      ".plp-fragment-wrapper",
      "article.product",
      "[data-product-id]",
      "[data-product-sku]",
      "[class*='product-card']",
      "[class*='product-tile']",
      "[class*='productCard']",
      ".grid__item",
    ];
    const seen = new Set<Element>();
    const results: Array<{ title: string; priceText: string; href: string }> = [];

    for (const sel of cardSelectors) {
      const nodes = Array.from(document.querySelectorAll(sel));
      for (const node of nodes) {
        if (seen.has(node)) continue;
        if (
          node.closest(
            "header, nav, footer, .cart, .minicart, .mini-cart, .widget_shopping_cart, .smile-es-range-slider, [class*='filter' i]"
          )
        ) {
          continue;
        }
        seen.add(node);

        const titleEl = node.querySelector(
          ".woocommerce-loop-product__title, .product-item-link, .product-name, .product-title, .plp-price-module__product-name, h2 a, h3 a, h2, h3, [class*='product-name'], [class*='product-title'], [class*='productName']"
        );
        const title = (titleEl?.textContent || "").replace(/\s+/g, " ").trim();
        if (!title || title.length < 3 || title.length > 180) continue;

        const priceSelectors = [
          ".special-price .price",
          ".special-price",
          "ins .woocommerce-Price-amount",
          ".lw-price__price",
          "[data-price-amount]",
          ".plp-price__integer",
          ".price-container .price",
          ".woocommerce-Price-amount",
          ".product-price",
          "[class*='price-gross']",
          ".price",
        ];
        let priceText = "";
        for (const ps of priceSelectors) {
          const pEl = node.querySelector(ps);
          if (!pEl) continue;
          if (pEl.closest("del, s, .old-price, .rrp, .smile-es-range-slider")) continue;
          const attrPrice = pEl.getAttribute("data-price-amount");
          const txt = (attrPrice || pEl.textContent || "").replace(/\s+/g, " ").trim();
          if (txt && txt.length <= 60 && /\d/.test(txt)) {
            priceText = txt;
            break;
          }
        }
        if (!priceText) continue;

        const linkEl =
          (titleEl?.tagName === "A" ? (titleEl as HTMLAnchorElement) : null) ??
          node.querySelector("a[href]");
        const rawHref = linkEl?.getAttribute("href") || "";
        const href =
          rawHref &&
          !rawHref.startsWith("#") &&
          !rawHref.startsWith("javascript:") &&
          !/\/(wishlist|compare|cart|cos|checkout)\b/i.test(rawHref)
            ? rawHref
            : "";
        results.push({ title, priceText, href });
        if (results.length >= 16) return results;
      }
      if (results.length >= 4) break;
    }
    return results;
  });

  const out: TierExtractionResult[] = [];
  const seenTitles = new Set<string>();
  for (const card of cards) {
    if (out.length >= maxProducts * 2) break;
    if (/livrare|transport|shipping|versand|livraison|spedizione|env[íi]o|de la|pan[ăa] la|à partir de|desde\s|\bab\s+\d|rrp\s*-?\d+%/i.test(card.priceText)) {
      continue;
    }
    const parsed = parseLocalizedPrice(card.priceText, defaultCurrency);
    if (!parsed || parsed.amount < 8) continue;
    const key = card.title.toLowerCase();
    if (seenTitles.has(key)) continue;
    seenTitles.add(key);

    let productUrl = pageUrl;
    if (card.href) {
      try {
        const resolved = new URL(card.href, pageUrl).toString();
        if (resolved.startsWith("http")) productUrl = resolved;
      } catch {
        // Keep pageUrl
      }
    }

    out.push({
      tier: "tier4_dom_fallback",
      title: card.title,
      brand: "",
      productUrl,
      rawPrice: parsed.amount,
      rawCurrency: parsed.currency,
      rating: null,
      reviewCount: 0,
      gtinEan: null,
      availability: null,
      confidence: "medium",
      matchText: `${card.title} ${productUrl}`,
    });
  }
  return out;
}

async function tryTier4DomFallback(
  page: Page,
  fallbackTitle: string,
  defaultCurrency: string
): Promise<TierExtractionResult | null> {
  const candidates = await page.evaluate(() => {
    const selectors = [
      ".special-price .price",
      "ins .woocommerce-Price-amount",
      ".woocommerce-Price-amount",
      ".lw-price__price",
      ".product-price",
      ".price--main",
      "[data-product-price]",
      "[class*='product'] [class*='price']",
      ".price",
    ];
    const texts: string[] = [];
    for (const sel of selectors) {
      document.querySelectorAll(sel).forEach((el) => {
        if (
          el.closest(
            "header, nav, footer, del, s, .old-price, .cart, .minicart, .mini-cart, .widget_shopping_cart, .smile-es-range-slider, [class*='filter' i], [class*='badge' i], [class*='coupon' i], [class*='discount' i], [class*='promo' i]"
          )
        ) {
          return;
        }
        const t = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (t && t.length <= 45) texts.push(t);
      });
      if (texts.length >= 6) break;
    }
    return texts;
  });

  for (const raw of candidates) {
    if (/livrare|transport|shipping|versand|livraison|spedizione|env[íi]o|rate|de la|pan[ăa] la|à partir de|desde\s/i.test(raw)) continue;
    // Require an explicit currency symbol/code in fallback DOM text so bare numbers
    // (like "-50%" or filter/coupon badges) are never misread as prices.
    if (!/(?:\bron\b|\blei\b|\beur\b|€|\$|£|zł|\bpln\b|\busd\b)/i.test(raw)) continue;
    const parsed = parseLocalizedPrice(raw, defaultCurrency);
    if (parsed && parsed.amount >= 8) {
      return {
        tier: "tier4_dom_fallback",
        title: fallbackTitle,
        brand: "",
        rawPrice: parsed.amount,
        rawCurrency: parsed.currency,
        rating: null,
        reviewCount: 0,
        gtinEan: null,
        availability: null,
        confidence: "low",
      };
    }
  }
  return null;
}

export async function scrapeIndependentDtcFromCandidates(params: {
  context: BrowserContext;
  contextsByRegion?: Partial<Record<RegionCode, BrowserContext>>;
  candidates: SerpCandidate[];
  query?: string;
  productType: ProductType;
  fxRates: FxRatesFromEur["rates"];
  fxLabel: string;
  nowIso: string;
}): Promise<{
  items: ProductItem[];
  diagnostics: {
    attempted: number;
    extracted: number;
    skippedBlocked: number;
    byRegion: Partial<Record<RegionCode, { attempted: number; extracted: number }>>;
    candidates: DtcCandidateDiagnostic[];
  };
}> {
  const items: ProductItem[] = [];
  const candidateLogs: DtcCandidateDiagnostic[] = [];
  const byRegion: Partial<Record<RegionCode, { attempted: number; extracted: number }>> = {};
  let attempted = 0;
  let skippedBlocked = 0;
  const pageCache = new Map<BrowserContext, Page>();
  const getPageForRegion = async (region: RegionCode): Promise<Page> => {
    const ctx = params.contextsByRegion?.[region] ?? params.context;
    const existing = pageCache.get(ctx);
    if (existing) return existing;
    const created = await ctx.newPage();
    pageCache.set(ctx, created);
    return created;
  };

  const shopifyBestsellerCache = new Map<string, Map<string, number>>();
  const getShopifyBestsellerRanks = async (origin: string): Promise<Map<string, number>> => {
    const cached = shopifyBestsellerCache.get(origin);
    if (cached) return cached;
    const ranks = new Map<string, number>();
    try {
      const res = await safeFetchText(
        `${origin}/collections/all?sort_by=best-selling`,
        6000
      );
      if (res.ok && res.text) {
        const re = /href=["'](?:https?:\/\/[^"'\/]+)?\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:collections\/[^"'\/]+\/)?products\/([a-z0-9][a-z0-9_-]{2,80})/gi;
        let match: RegExpExecArray | null;
        let rank = 1;
        while ((match = re.exec(res.text)) !== null && rank <= 30) {
          const handle = match[1].toLowerCase();
          if (!ranks.has(handle)) {
            ranks.set(handle, rank++);
          }
        }
      }
    } catch {
      // Best-effort only
    }
    shopifyBestsellerCache.set(origin, ranks);
    return ranks;
  };

  try {
    for (let i = 0; i < params.candidates.length; i++) {
      const candidate = params.candidates[i];
      const page = await getPageForRegion(candidate.regionCode);
      const capturedNetworkUrls: string[] = [];
      const onRequest = (req: { url(): string }) => {
        if (capturedNetworkUrls.length < 300) {
          capturedNetworkUrls.push(req.url());
        }
      };
      page.on("request", onRequest);
      attempted++;
      const regStats = byRegion[candidate.regionCode] ?? { attempted: 0, extracted: 0 };
      regStats.attempted++;
      byRegion[candidate.regionCode] = regStats;
      try {
        const response = await page.goto(candidate.url, {
          waitUntil: "domcontentloaded",
          timeout: 12000,
        });
        if (response && response.status() >= 400) {
          candidateLogs.push({
            regionCode: candidate.regionCode,
            url: candidate.url,
            serpPage: candidate.serpPage ?? 1,
            engine: candidate.engine ?? "serp",
            status: "http_error",
            extractedCount: 0,
            note: `HTTP ${response.status()}`,
          });
          continue;
        }
        await dismissGdprConsent(page);
        await page.waitForTimeout(900);

        const pageTitle = await page.title().catch(() => "");
        if (isErrorPageTitle(pageTitle)) {
          candidateLogs.push({
            regionCode: candidate.regionCode,
            url: candidate.url,
            serpPage: candidate.serpPage ?? 1,
            engine: candidate.engine ?? "serp",
            status: "not_found_page",
            extractedCount: 0,
            note: pageTitle.slice(0, 80),
          });
          continue;
        }

        const html = await page.content();
        if (detectAntiBotOrCaptcha(html)) {
          skippedBlocked++;
          candidateLogs.push({
            regionCode: candidate.regionCode,
            url: candidate.url,
            serpPage: candidate.serpPage ?? 1,
            engine: candidate.engine ?? "serp",
            status: "blocked_captcha",
            extractedCount: 0,
          });
          continue;
        }

        const bodyText = await page.evaluate(
          () => document.body?.innerText?.slice(0, 14000) || ""
        );
        const jsonLdBlocks = await page.evaluate(() =>
          Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map(
            (s) => s.textContent || ""
          )
        );

        const inferredForUrl = inferCountryAndRegionFromUrlOrPlatform(
          candidate.url,
          "shopify_dtc"
        );
        const effectiveCountry =
          inferredForUrl.countryCode !== "US"
            ? inferredForUrl.countryCode
            : candidate.countryCode;
        const effectiveDefaultCurrency =
          inferredForUrl.countryCode !== "US"
            ? getDefaultCurrencyForCountry(inferredForUrl.countryCode)
            : candidate.defaultCurrency;

        let extractedList = tryTier1JsonLdAll(
          jsonLdBlocks,
          candidate.title,
          effectiveDefaultCurrency,
          5
        );
        if (extractedList.length === 0) {
          extractedList = await tryTier2ShopifyAndMeta(
            page,
            candidate.url,
            html,
            candidate.title,
            effectiveDefaultCurrency,
            5
          );
        }
        if (extractedList.length === 0) {
          extractedList = await tryTier4ProductCards(
            page,
            candidate.url,
            effectiveDefaultCurrency,
            5
          );
        }
        // Avoid mislabeling category/listing pages with a single fallback price + category title
        if (extractedList.length === 0 && !isLikelyCategoryUrl(candidate.url)) {
          const single =
            tryTier3AtcProximity(
              bodyText,
              candidate.title,
              effectiveDefaultCurrency
            ) ??
            (await tryTier4DomFallback(
              page,
              candidate.title,
              effectiveDefaultCurrency
            ));
          if (single) extractedList = [single];
        }
        if (extractedList.length === 0) {
          candidateLogs.push({
            regionCode: candidate.regionCode,
            url: candidate.url,
            serpPage: candidate.serpPage ?? 1,
            engine: candidate.engine ?? "serp",
            status: "no_price_found",
            extractedCount: 0,
          });
          continue;
        }

        const productMatchQuery = candidate.baseMatchQuery || params.query;
        const relevantList = (() => {
          if (!productMatchQuery) return extractedList.slice(0, 5);
          const strict = extractedList.filter((ex) =>
            isRelevantToQuery(
              productMatchQuery,
              ex.matchText ?? ex.title,
              ex.productUrl ?? candidate.url,
              ""
            )
          );
          if (strict.length > 0) return strict.slice(0, 5);
          // On a storefront/category page that already passed strict query relevance,
          // accept items whose own title/URL matches at least 1 query token (e.g. handles
          // specifying oak/walnut or lamp subtype without repeating both words).
          const loose = extractedList.filter((ex) => {
            const hay = `${ex.matchText ?? ex.title} ${ex.productUrl ?? ""}`.toLowerCase();
            const norm = hay.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
            return productMatchQuery
              .toLowerCase()
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "")
              .split(/[^a-z0-9]+/)
              .filter((t) => t.length >= 3)
              .some((tok) => {
                const stem = tok.length >= 5 ? tok.slice(0, tok.length - 1) : tok;
                return norm.includes(tok) || (stem.length >= 4 && norm.includes(stem));
              });
          });
          return loose.slice(0, 5);
        })();
        if (relevantList.length === 0) {
          candidateLogs.push({
            regionCode: candidate.regionCode,
            url: candidate.url,
            serpPage: candidate.serpPage ?? 1,
            engine: candidate.engine ?? "serp",
            status: "filtered_irrelevant",
            extractedCount: 0,
            tier: extractedList[0]?.tier,
            note: `Filtered ${extractedList.length} extracted items not matching query`,
          });
          continue;
        }

        const countryCode = effectiveCountry;
        const regionCode: RegionCode = (REGION_CODES as readonly string[]).includes(
          countryCode
        )
          ? (countryCode as RegionCode)
          : candidate.regionCode;

        const hostBrand = new URL(candidate.url).hostname
          .replace(/^www\./, "")
          .split(".")[0];

        let skippedUnknownFx = 0;
        for (let prodIdx = 0; prodIdx < relevantList.length; prodIdx++) {
          const extracted = relevantList[prodIdx];
          if (!isSupportedCurrency(extracted.rawCurrency, params.fxRates)) {
            skippedUnknownFx++;
            continue;
          }
          const itemUrl = extracted.productUrl || candidate.url;
          const norm = normalizePriceWithVat({
            rawPrice: extracted.rawPrice,
            rawCurrency: extracted.rawCurrency,
            countryCode,
            fxRates: params.fxRates,
          });

          const fingerprint = fingerprintStorefront({
            html,
            bodyText,
            url: itemUrl,
            countryCode,
            jsonLdAvailability: extracted.availability,
            networkUrls: capturedNetworkUrls,
          });

          let bestsellerRank: number | null = null;
          if (fingerprint.cmsPlatform === "Shopify") {
            try {
              const parsedItemUrl = new URL(itemUrl);
              const handleMatch = parsedItemUrl.pathname.match(/\/products\/([a-z0-9][a-z0-9_-]{2,80})/i);
              if (handleMatch) {
                const rankMap = await getShopifyBestsellerRanks(parsedItemUrl.origin);
                bestsellerRank = rankMap.get(handleMatch[1].toLowerCase()) ?? null;
              }
            } catch {
              bestsellerRank = null;
            }
          }

          const salesSignals: SalesSignals | undefined =
            bestsellerRank !== null || extracted.reviewCount > 0
              ? {
                  ...emptySalesSignals(),
                  bestsellerRank,
                  badges: bestsellerRank !== null && bestsellerRank <= 5 ? [`Store #${bestsellerRank} Bestseller`] : [],
                  velocitySource:
                    extracted.reviewCount > 0
                      ? "review_count_36mo_fallback"
                      : bestsellerRank !== null
                        ? "shopify_bestseller"
                        : "none",
                }
              : undefined;

          const cleanBrand =
            extracted.brand ||
            hostBrand.charAt(0).toUpperCase() + hostBrand.slice(1);

          const specs: string[] = [
            `CMS: ${fingerprint.cmsPlatform}`,
            `Native: ${extracted.rawPrice.toFixed(2)} ${extracted.rawCurrency}`,
          ];
          if (fingerprint.shippingSignals.codAvailable) specs.push("COD / Ramburs");
          if (fingerprint.shippingSignals.parcelLockerAvailable) specs.push("Parcel Locker");
          if (bestsellerRank !== null) specs.push(`Store Bestseller #${bestsellerRank}`);
          if (fingerprint.trackingPixels.length > 0) {
            specs.push(`Pixels: ${fingerprint.trackingPixels.slice(0, 2).join(", ")}`);
          }

          items.push({
            id: `prod_dtc_${regionCode.toLowerCase()}_${slugifyQuery(hostBrand).slice(0, 14)}_${i}_${prodIdx}`,
            title: sanitizeUntrustedText(extracted.title, 160),
            brand: sanitizeUntrustedText(cleanBrand, 80),
            platform: params.productType === "physical" ? "shopify_dtc" : "direct_saas",
            url: itemUrl,
            price: norm.priceUsd,
            currency: "USD",
            nativePrice:
              extracted.rawCurrency !== "USD" ? extracted.rawPrice : undefined,
            nativeCurrency:
              extracted.rawCurrency !== "USD" ? extracted.rawCurrency : undefined,
            regionCode,
            countryCode,
            channelType: "independent_dtc",
            cmsPlatform: fingerprint.cmsPlatform,
            gtinEan: extracted.gtinEan,
            rawPrice: extracted.rawPrice,
            rawCurrency: extracted.rawCurrency,
            vatIncluded: norm.vatIncluded,
            vatRate: norm.vatRate,
            netPriceEur: norm.netPriceEur,
            grossPriceEur: norm.grossPriceEur,
            trackingPixels: fingerprint.trackingPixels,
            shippingSignals: fingerprint.shippingSignals,
            salesSignals,
            metaAdLibraryUrl: fingerprint.metaAdLibraryUrl,
            rating: extracted.rating,
            reviewCount: extracted.reviewCount,
            reviewVelocityMonthly:
              extracted.reviewCount > 0
                ? Math.min(120, Math.max(1, Math.round(extracted.reviewCount / 36)))
                : null,
            pricingModel:
              params.productType === "physical" ? "one_time" : "subscription_monthly",
            fulfillmentOrDelivery: `${countryCode} Independent DTC (${fingerprint.cmsPlatform})`,
            specs,
            dataType: "verified",
            confidence: extracted.confidence,
            provenance: {
              dataType: "verified",
              confidence: extracted.confidence,
              sourceUrls: [itemUrl],
              quotes: [],
              methodology: `SERP (Page ${candidate.serpPage ?? 1}, ${candidate.engine ?? "serp"}) independent storefront via ${extracted.tier}; CMS=${fingerprint.cmsPlatform}; VAT=${Math.round(norm.vatRate * 100)}%; FX=${params.fxLabel}.`,
              sampleSize: 1,
            },
            scrapedAt: params.nowIso,
          });
        }
        const extractedForCandidate = Math.max(0, relevantList.length - skippedUnknownFx);
        const regStatsAfter = byRegion[candidate.regionCode] ?? { attempted: 0, extracted: 0 };
        regStatsAfter.extracted += extractedForCandidate;
        byRegion[candidate.regionCode] = regStatsAfter;
        candidateLogs.push({
          regionCode: candidate.regionCode,
          url: candidate.url,
          serpPage: candidate.serpPage ?? 1,
          engine: candidate.engine ?? "serp",
          status: extractedForCandidate > 0 ? "extracted" : "no_price_found",
          extractedCount: extractedForCandidate,
          tier: relevantList[0]?.tier,
          ...(skippedUnknownFx > 0 ? { note: `Skipped ${skippedUnknownFx} item(s) with unsupported FX currency` } : {}),
        });
      } catch (err) {
        candidateLogs.push({
          regionCode: candidate.regionCode,
          url: candidate.url,
          serpPage: candidate.serpPage ?? 1,
          engine: candidate.engine ?? "serp",
          status: "error",
          extractedCount: 0,
          note: err instanceof Error ? err.message.slice(0, 120) : "unknown_error",
        });
      } finally {
        page.off("request", onRequest);
      }
    }
  } finally {
    await Promise.allSettled(
      Array.from(pageCache.values()).map((p) => p.close())
    );
  }

  return {
    items,
    diagnostics: {
      attempted,
      extracted: items.length,
      skippedBlocked,
      byRegion,
      candidates: candidateLogs,
    },
  };
}

async function launchBrowser(): Promise<Browser> {
  try {
    return await chromium.launch({
      channel: "chrome",
      headless: true,
      args: ["--disable-blink-features=AutomationControlled"],
    });
  } catch {
    return await chromium.launch({
      headless: true,
      args: ["--disable-blink-features=AutomationControlled"],
    });
  }
}

async function main() {
  const flags = parseFlagArgs(process.argv.slice(2));
  const query = flags.query;
  if (!query) {
    console.error(
      'Usage: npx tsx scripts/scrape_independent_dtc.ts --query "<query>" [--regions=RO,DE,FR,IT,ES,US] [--runId run_...]'
    );
    process.exit(1);
  }

  const slug = flags.slug ? slugifyQuery(flags.slug) : slugifyQuery(query);
  const runId = flags.runId || `run_${slug}_latest`;
  const productType = detectProductType(query, flags.type);
  const regions: RegionCode[] = parseRegionsList(flags.regions, flags.region, query);
  const localizedQueriesByRegion = parseLocalizedQueriesFlags(flags);
  const maxPerRegion = flags.maxPerRegion ? Number(flags.maxPerRegion) : 20;
  const minSerpPages = flags.minSerpPages ? Number(flags.minSerpPages) : 2;
  const maxSerpPages = flags.maxSerpPages ? Number(flags.maxSerpPages) : 4;
  const rawDir = ensureRunRawDir(runId);
  const nowIso = new Date().toISOString();

  const fx = await loadFxRatesToUsd();
  const browser = await launchBrowser();
  try {
    const userAgent =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    const makeCtx = (locale?: string, acceptLanguage?: string) =>
      browser.newContext({
        userAgent,
        viewport: { width: 1280, height: 800 },
        ...(locale ? { locale } : {}),
        ...(acceptLanguage ? { extraHTTPHeaders: { "Accept-Language": acceptLanguage } } : {}),
      });
    const [context, roContext, deContext, frContext, itContext, esContext, usContext] =
      await Promise.all([
        makeCtx(),
        makeCtx("ro-RO", "ro-RO,ro;q=0.9,en;q=0.7"),
        makeCtx("de-DE", "de-DE,de;q=0.9,en;q=0.7"),
        makeCtx("fr-FR", "fr-FR,fr;q=0.9,en;q=0.7"),
        makeCtx("it-IT", "it-IT,it;q=0.9,en;q=0.7"),
        makeCtx("es-ES", "es-ES,es;q=0.9,en;q=0.7"),
        makeCtx("en-US", "en-US,en;q=0.9"),
      ]);
    await Promise.all([
      installPlaywrightSsrfGuard(context),
      installPlaywrightSsrfGuard(roContext),
      installPlaywrightSsrfGuard(deContext),
      installPlaywrightSsrfGuard(frContext),
      installPlaywrightSsrfGuard(itContext),
      installPlaywrightSsrfGuard(esContext),
      installPlaywrightSsrfGuard(usContext),
    ]);
    const contextsByRegion: Partial<Record<RegionCode, BrowserContext>> = {
      RO: roContext,
      DE: deContext,
      FR: frContext,
      IT: itContext,
      ES: esContext,
      US: usContext,
    };
    const discovery = await discoverIndependentStorefronts({
      context,
      contextsByRegion,
      query,
      localizedQueriesByRegion,
      regions,
      productType,
      maxPerRegion,
      minPages: minSerpPages,
      maxPages: maxSerpPages,
    });
    const res = await scrapeIndependentDtcFromCandidates({
      context,
      contextsByRegion,
      candidates: discovery.candidates,
      query,
      productType,
      fxRates: fx.ratesFromEur,
      fxLabel: `${fx.source} ${fx.fetchedAt}`,
      nowIso,
    });

    const outPath = path.join(rawDir, "dtc_raw.json");
    writeJsonPretty(outPath, {
      runId,
      slug,
      query,
      regions,
      scrapedAt: nowIso,
      serpDiagnostics: discovery.diagnostics,
      extractionDiagnostics: res.diagnostics,
      count: res.items.length,
      products: res.items,
    });

    console.log(
      JSON.stringify(
        {
          rawFile: path.relative(process.cwd(), outPath),
          regions,
          candidatesFound: discovery.candidates.length,
          extractedCount: res.items.length,
          extractionDiagnostics: res.diagnostics,
        },
        null,
        2
      )
    );
  } finally {
    await browser.close();
  }
}

const isDirectExecution =
  typeof process !== "undefined" &&
  process.argv[1] &&
  process.argv[1].endsWith("scrape_independent_dtc.ts");

if (isDirectExecution) {
  main().catch((err) => {
    console.error("[scrape_independent_dtc] Failed:", err);
    process.exit(1);
  });
}
