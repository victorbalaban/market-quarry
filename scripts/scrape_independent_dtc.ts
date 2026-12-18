import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import {
  inferCountryAndRegionFromUrlOrPlatform,
  normalizePriceWithVat,
  type FxRatesFromEur,
} from "../src/lib/fx-vat";
import type { ProductItem, ProductType, RegionCode } from "../src/lib/schema";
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
  parseRegionsList,
  sanitizeUntrustedText,
  slugifyQuery,
  writeJsonPretty,
} from "./lib/run-utils";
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
  rawPrice: number;
  rawCurrency: string;
  rating: number | null;
  reviewCount: number;
  gtinEan: string | null;
  availability: string | null;
  confidence: "high" | "medium" | "low";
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
        const cur = String(offerObj?.priceCurrency || defaultCurrency).slice(0, 3);
        const parsedPrice = parseLocalizedPrice(
          (offerObj?.price ?? offerObj?.lowPrice ?? offerObj?.highPrice) as
            | string
            | number
            | undefined,
          cur
        );
        if (!parsedPrice) continue;

        const title = String(node.name || fallbackTitle).trim();
        const titleKey = title.toLowerCase();
        if (!title || seenTitles.has(titleKey)) continue;
        seenTitles.add(titleKey);

        const gtin = node.gtin13 || node.gtin || node.gtin12 || node.gtin14 || node.sku || null;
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
  defaultCurrency: string
): Promise<TierExtractionResult | null> {
  // Check Shopify /products/<handle>.json if product URL on Shopify store
  try {
    const parsedUrl = new URL(url);
    if (
      parsedUrl.pathname.includes("/products/") &&
      (html.toLowerCase().includes("shopify") || html.toLowerCase().includes("cdn.shopify"))
    ) {
      const handleMatch = parsedUrl.pathname.match(/\/products\/([^/?#]+)/);
      if (handleMatch) {
        const jsonUrl = `${parsedUrl.origin}/products/${handleMatch[1]}.json`;
        await assertSafePublicUrlWithDns(jsonUrl);
        const res = await fetch(jsonUrl, {
          signal: AbortSignal.timeout(4000),
          redirect: "manual",
        });
        if (res.ok) {
          const data = (await res.json()) as {
            product?: {
              title?: string;
              vendor?: string;
              variants?: Array<{ price?: string; sku?: string; available?: boolean }>;
            };
          };
          const prod = data.product;
          const variant = prod?.variants?.[0];
          const p = parseLocalizedPrice(variant?.price, defaultCurrency);
          if (prod && p) {
            return {
              tier: "tier2_shopify_meta",
              title: prod.title || fallbackTitle,
              brand: prod.vendor || "",
              rawPrice: p.amount,
              rawCurrency: p.currency,
              rating: null,
              reviewCount: 0,
              gtinEan: variant?.sku ? String(variant.sku) : null,
              availability: variant?.available ? "InStock" : "OutOfStock",
              confidence: "high",
            };
          }
        }
      }
    }
  } catch {
    // Continue to OG/Microdata checks
  }

  // OpenGraph & Microdata tags
  const meta = await page.evaluate(() => {
    const getMeta = (sel: string) =>
      document.querySelector(sel)?.getAttribute("content") ||
      document.querySelector(sel)?.textContent ||
      "";
    const ogTitle = getMeta('meta[property="og:title"]');
    const priceAmt =
      getMeta('meta[property="product:price:amount"]') ||
      getMeta('meta[property="og:price:amount"]') ||
      getMeta('[itemprop="price"]');
    const priceCur =
      getMeta('meta[property="product:price:currency"]') ||
      getMeta('meta[property="og:price:currency"]') ||
      getMeta('[itemprop="priceCurrency"]');
    const brand = getMeta('[itemprop="brand"]');
    return { ogTitle, priceAmt, priceCur, brand };
  });

  const parsedMetaPrice = parseLocalizedPrice(
    meta.priceAmt,
    meta.priceCur || defaultCurrency
  );
  if (parsedMetaPrice) {
    return {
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
    };
  }

  return null;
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
        /(?:livrare|transport|shipping|delivery)[^.\n]{0,30}\d+(?:[.,]\d{1,2})?\s*(?:RON|Lei|EUR|€|\$|£)/gi,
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

async function tryTier4DomFallback(
  page: Page,
  fallbackTitle: string,
  defaultCurrency: string
): Promise<TierExtractionResult | null> {
  const candidates = await page.evaluate(() => {
    const selectors = [
      ".woocommerce-Price-amount",
      ".product-price",
      ".price--main",
      "[data-product-price]",
      "[class*='product'] [class*='price']",
      ".price",
    ];
    const texts: string[] = [];
    for (const sel of selectors) {
      document.querySelectorAll(sel).forEach((el) => {
        const t = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (t && t.length <= 40) texts.push(t);
      });
      if (texts.length >= 4) break;
    }
    return texts;
  });

  for (const raw of candidates) {
    if (/livrare|transport|shipping|rate/i.test(raw)) continue;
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
  candidates: SerpCandidate[];
  query?: string;
  productType: ProductType;
  fxRates: FxRatesFromEur["rates"];
  fxLabel: string;
  nowIso: string;
}): Promise<{
  items: ProductItem[];
  diagnostics: { attempted: number; extracted: number; skippedBlocked: number };
}> {
  const items: ProductItem[] = [];
  let attempted = 0;
  let skippedBlocked = 0;
  const page = await params.context.newPage();

  try {
    for (let i = 0; i < params.candidates.length; i++) {
      const candidate = params.candidates[i];
      attempted++;
      try {
        await page.goto(candidate.url, {
          waitUntil: "domcontentloaded",
          timeout: 11000,
        });
        await dismissGdprConsent(page);
        await page.waitForTimeout(400);

        const html = await page.content();
        if (detectAntiBotOrCaptcha(html)) {
          skippedBlocked++;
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

        let extractedList = tryTier1JsonLdAll(
          jsonLdBlocks,
          candidate.title,
          candidate.defaultCurrency,
          5
        );
        if (extractedList.length === 0) {
          const single =
            (await tryTier2ShopifyAndMeta(
              page,
              candidate.url,
              html,
              candidate.title,
              candidate.defaultCurrency
            )) ??
            tryTier3AtcProximity(
              bodyText,
              candidate.title,
              candidate.defaultCurrency
            ) ??
            (await tryTier4DomFallback(
              page,
              candidate.title,
              candidate.defaultCurrency
            ));
          if (single) extractedList = [single];
        }
        if (extractedList.length === 0) continue;

        const relevantList = params.query
          ? extractedList.filter((ex) =>
              isRelevantToQuery(params.query!, ex.title, candidate.url, candidate.title)
            )
          : extractedList;
        if (relevantList.length === 0) continue;

        const inferred = inferCountryAndRegionFromUrlOrPlatform(
          candidate.url,
          "shopify_dtc"
        );
        const countryCode =
          inferred.countryCode !== "US" ? inferred.countryCode : candidate.countryCode;
        const regionCode =
          countryCode === "RO"
            ? "RO"
            : countryCode === "US"
              ? "US"
              : "EU";

        const hostBrand = new URL(candidate.url).hostname
          .replace(/^www\./, "")
          .split(".")[0];

        for (let prodIdx = 0; prodIdx < relevantList.length; prodIdx++) {
          const extracted = relevantList[prodIdx];
          const norm = normalizePriceWithVat({
            rawPrice: extracted.rawPrice,
            rawCurrency: extracted.rawCurrency,
            countryCode,
            fxRates: params.fxRates,
          });

          const fingerprint = fingerprintStorefront({
            html,
            bodyText,
            url: candidate.url,
            countryCode,
            jsonLdAvailability: extracted.availability,
          });

          const cleanBrand =
            extracted.brand ||
            hostBrand.charAt(0).toUpperCase() + hostBrand.slice(1);

          const specs: string[] = [
            `CMS: ${fingerprint.cmsPlatform}`,
            `Native: ${extracted.rawPrice.toFixed(2)} ${extracted.rawCurrency}`,
          ];
          if (fingerprint.shippingSignals.codAvailable) specs.push("COD / Ramburs");
          if (fingerprint.shippingSignals.parcelLockerAvailable) specs.push("Parcel Locker");

          items.push({
            id: `prod_dtc_${regionCode.toLowerCase()}_${slugifyQuery(hostBrand).slice(0, 14)}_${i}_${prodIdx}`,
            title: sanitizeUntrustedText(extracted.title, 160),
            brand: sanitizeUntrustedText(cleanBrand, 80),
            platform: params.productType === "physical" ? "shopify_dtc" : "direct_saas",
            url: candidate.url,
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
            metaAdLibraryUrl: fingerprint.metaAdLibraryUrl,
            rating: extracted.rating,
            reviewCount: extracted.reviewCount,
            reviewVelocityMonthly:
              extracted.reviewCount > 0
                ? Math.max(1, Math.round(extracted.reviewCount / 24))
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
              sourceUrls: [candidate.url],
              quotes: [],
              methodology: `SERP (Page ${candidate.serpPage ?? 1}, ${candidate.engine ?? "serp"}) independent storefront via ${extracted.tier}; CMS=${fingerprint.cmsPlatform}; VAT=${Math.round(norm.vatRate * 100)}%; FX=${params.fxLabel}.`,
              sampleSize: 1,
            },
            scrapedAt: params.nowIso,
          });
        }
      } catch {
        // Skip slow or unreachable domains gracefully
      }
    }
  } finally {
    await page.close();
  }

  return {
    items,
    diagnostics: {
      attempted,
      extracted: items.length,
      skippedBlocked,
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
      'Usage: npx tsx scripts/scrape_independent_dtc.ts --query "<query>" [--regions=RO,EU,US] [--runId run_...]'
    );
    process.exit(1);
  }

  const slug = flags.slug ? slugifyQuery(flags.slug) : slugifyQuery(query);
  const runId = flags.runId || `run_${slug}_latest`;
  const productType = detectProductType(query, flags.type);
  const regions: RegionCode[] = parseRegionsList(flags.regions, flags.region, query);
  const maxPerRegion = flags.maxPerRegion ? Number(flags.maxPerRegion) : 20;
  const minSerpPages = flags.minSerpPages ? Number(flags.minSerpPages) : 2;
  const maxSerpPages = flags.maxSerpPages ? Number(flags.maxSerpPages) : 4;
  const rawDir = ensureRunRawDir(runId);
  const nowIso = new Date().toISOString();

  const fx = await loadFxRatesToUsd();
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      viewport: { width: 1280, height: 800 },
    });
    await installPlaywrightSsrfGuard(context);
    const discovery = await discoverIndependentStorefronts({
      context,
      query,
      regions,
      productType,
      maxPerRegion,
      minPages: minSerpPages,
      maxPages: maxSerpPages,
    });
    const res = await scrapeIndependentDtcFromCandidates({
      context,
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
