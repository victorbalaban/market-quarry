import type { BrowserContext } from "playwright";
import {
  inferCountryAndRegionFromUrlOrPlatform,
  normalizePriceWithVat,
} from "../../src/lib/fx-vat";
import type {
  ProductItem,
  ProductPlatform,
  ProductType,
  RegionCode,
} from "../../src/lib/schema";
import { parseLocalizedPrice } from "./currency";
import { dismissGdprConsent } from "./gdpr-dismiss";
import type { SourceDiagnostic } from "./marketplace-adapters";
import {
  detectAntiBotOrCaptcha,
  searchWebIndexWithFallback,
  slugifyQuery,
} from "./run-utils";
import { isRelevantToQuery } from "./serp-discovery";

type SocialCommercePlatform =
  | "tiktok_shop"
  | "pinterest_shop"
  | "instagram_shop"
  | "facebook_shop";

interface SocialSerpCandidate {
  platform: SocialCommercePlatform;
  regionCode: RegionCode;
  url: string;
  title: string;
  snippet: string;
}

const LOGIN_WALL_PATTERNS = [
  /\/accounts\/login/i,
  /\/login\b/i,
  /log in to facebook/i,
  /log into facebook/i,
  /sign up • instagram/i,
  /login • instagram/i,
];

function isExcludedSocialUrl(url: string): boolean {
  const lower = url.toLowerCase();
  // Exclude Facebook Marketplace (typically second-hand C2C listings)
  if (lower.includes("facebook.com/marketplace")) return true;
  if (/\/marketplace(\/|\?|$)/i.test(lower)) return true;
  // Exclude ad library or help/policy pages
  if (lower.includes("facebook.com/ads/library")) return true;
  if (lower.includes("/help/") || lower.includes("/policies/")) return true;
  return false;
}

function detectSocialPlatformFromUrl(url: string): SocialCommercePlatform | null {
  const lower = url.toLowerCase();
  if (isExcludedSocialUrl(lower)) return null;
  if (lower.includes("tiktok.com")) return "tiktok_shop";
  if (lower.includes("pinterest.")) return "pinterest_shop";
  if (lower.includes("instagram.com")) return "instagram_shop";
  if (lower.includes("facebook.com")) return "facebook_shop";
  return null;
}

function buildSocialSerpQueries(
  query: string,
  region: RegionCode
): Array<{ platform: SocialCommercePlatform; dork: string }> {
  const regionHint =
    region === "RO"
      ? "pret OR lei OR ron"
      : region === "DE"
        ? "kaufen OR preis OR eur"
        : region === "FR"
          ? "acheter OR prix OR eur"
          : region === "IT"
            ? "acquistare OR prezzo OR eur"
            : region === "ES"
              ? "comprar OR precio OR eur"
              : "price";

  const pinterestDomain =
    region === "RO"
      ? "site:ro.pinterest.com/pin"
      : region === "DE"
        ? "site:pinterest.de/pin"
        : region === "FR"
          ? "site:pinterest.fr/pin"
          : region === "IT"
            ? "site:pinterest.it/pin"
            : region === "ES"
              ? "site:pinterest.es/pin"
              : "site:pinterest.com/pin";

  return [
    {
      platform: "tiktok_shop",
      dork: `(site:tiktok.com/shop OR site:shop.tiktok.com OR (site:tiktok.com "TikTok Shop")) ${query}`,
    },
    {
      platform: "pinterest_shop",
      dork: `${pinterestDomain} ${query} ${regionHint}`,
    },
    {
      platform: "instagram_shop",
      dork: `(site:instagram.com/p OR site:instagram.com/shop) ${query} ${regionHint}`,
    },
    {
      platform: "facebook_shop",
      dork: `(site:facebook.com/commerce/products OR site:facebook.com/shop) -inurl:marketplace ${query} ${regionHint}`,
    },
  ];
}

function klForRegion(region: RegionCode): string {
  switch (region) {
    case "RO":
      return "ro-ro";
    case "DE":
      return "de-de";
    case "FR":
      return "fr-fr";
    case "IT":
      return "it-it";
    case "ES":
      return "es-es";
    case "US":
      return "us-en";
  }
}

async function discoverSocialCommerceCandidates(
  query: string,
  regions: RegionCode[],
  maxPerRegion: number
): Promise<{
  candidates: SocialSerpCandidate[];
  diagnostics: SourceDiagnostic[];
}> {
  const candidates: SocialSerpCandidate[] = [];
  const diagnostics: SourceDiagnostic[] = [];
  const seenUrls = new Set<string>();

  for (const region of regions) {
    const queries = buildSocialSerpQueries(query, region);
    let regionCount = 0;

    for (const q of queries) {
      if (regionCount >= Math.min(maxPerRegion, 12)) break;

      const searchRes = await searchWebIndexWithFallback({
        query: q.dork,
        kl: klForRegion(region),
        maxResults: 8,
        timeoutMs: 12000,
      });
      if (!searchRes.ok) {
        diagnostics.push({
          source: `social_commerce_serp_${q.platform}`,
          regionCode: region,
          url: `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q.dork)}`,
          status: searchRes.blockedReason === "rate_limited_429" ? "rate_limited" : "blocked",
          extractedCount: 0,
          note: searchRes.blockedReason || "Search index unavailable",
        });
        continue;
      }

      let foundForQuery = 0;
      for (const hit of searchRes.results) {
        if (foundForQuery >= 4) break;
        const detected = detectSocialPlatformFromUrl(hit.url);
        if (!detected || detected !== q.platform) continue;

        const cleanUrl = hit.url.split("#")[0];
        if (seenUrls.has(cleanUrl)) continue;
        if (!isRelevantToQuery(query, hit.title, cleanUrl, hit.snippet)) continue;

        seenUrls.add(cleanUrl);
        candidates.push({
          platform: detected,
          regionCode: region,
          url: cleanUrl,
          title: hit.title,
          snippet: hit.snippet,
        });
        foundForQuery++;
        regionCount++;
      }

      diagnostics.push({
        source: `social_commerce_serp_${q.platform}`,
        regionCode: region,
        url: `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q.dork)}`,
        status: foundForQuery > 0 ? "ok" : "empty",
        extractedCount: foundForQuery,
        note: `Engine: ${searchRes.engine}`,
      });
    }
  }

  return { candidates, diagnostics };
}

function defaultCurrencyForRegion(region: RegionCode): string {
  if (region === "RO") return "RON";
  if (region === "US") return "USD";
  return "EUR";
}

function extractVerifiedPriceFromText(
  text: string,
  preferredRegion: RegionCode
): { rawPrice: number; rawCurrency: string } | null {
  const defaultCur = defaultCurrencyForRegion(preferredRegion);
  const match = text.match(
    /(?:[$€£]|USD|EUR|RON|LEI|GBP|PLN)\s*\d[\d.,]*|\d[\d.,]*\s*(?:[$€£]|USD|EUR|RON|lei|GBP|PLN)/i
  );
  if (!match) return null;
  const parsed = parseLocalizedPrice(match[0], defaultCur);
  if (!parsed || parsed.amount <= 0) return null;
  return { rawPrice: parsed.amount, rawCurrency: parsed.currency };
}

function inferSocialRegionAndCountry(
  url: string,
  currency: string,
  fallbackRegion: RegionCode
): { regionCode: RegionCode; countryCode: string } {
  const fromUrl = inferCountryAndRegionFromUrlOrPlatform(url);
  if (fromUrl.countryCode !== "US") return fromUrl;

  const upper = currency.toUpperCase();
  if (upper === "RON") return { regionCode: "RO", countryCode: "RO" };
  if (upper === "EUR") {
    if (
      fallbackRegion === "DE" ||
      fallbackRegion === "FR" ||
      fallbackRegion === "IT" ||
      fallbackRegion === "ES"
    ) {
      return { regionCode: fallbackRegion, countryCode: fallbackRegion };
    }
    return { regionCode: "DE", countryCode: "DE" };
  }
  if (upper === "PLN") return { regionCode: "DE", countryCode: "PL" };
  if (upper === "GBP") return { regionCode: "DE", countryCode: "GB" };
  return {
    regionCode: fallbackRegion,
    countryCode: fallbackRegion,
  };
}

async function extractDomSocialProduct(
  page: import("playwright").Page,
  fallbackRegion: RegionCode
): Promise<{
  title: string | null;
  brand: string | null;
  rawPrice: number;
  rawCurrency: string;
  rating: number | null;
  reviewCount: number;
  gtinEan: string | null;
  method: string;
  confidence: "high" | "medium";
} | null> {
  // Avoid inner named functions inside page.evaluate() (tsx/esbuild __name injection bug)
  const raw = await page.evaluate(() => {
    const ogTitleEl =
      document.querySelector('meta[property="og:title"]') ||
      document.querySelector('meta[name="og:title"]');
    const ogBrandEl =
      document.querySelector('meta[property="product:brand"]') ||
      document.querySelector('meta[property="og:site_name"]');
    const metaPriceEl =
      document.querySelector('meta[property="product:price:amount"]') ||
      document.querySelector('meta[property="og:price:amount"]') ||
      document.querySelector('meta[name="twitter:data1"]');
    const metaCurrencyEl =
      document.querySelector('meta[property="product:price:currency"]') ||
      document.querySelector('meta[property="og:price:currency"]');

    const jsonLdScripts = Array.from(
      document.querySelectorAll('script[type="application/ld+json"]')
    ).map((el) => el.textContent || "");

    const rehydrationEl =
      document.querySelector("#__UNIVERSAL_DATA_FOR_REHYDRATION__") ||
      document.querySelector("#SIGI_STATE");
    const hydrationText = rehydrationEl?.textContent || "";

    return {
      ogTitle: ogTitleEl?.getAttribute("content")?.trim() || document.title || null,
      ogBrand: ogBrandEl?.getAttribute("content")?.trim() || null,
      metaPrice: metaPriceEl?.getAttribute("content")?.trim() || null,
      metaCurrency: metaCurrencyEl?.getAttribute("content")?.trim() || null,
      jsonLdScripts,
      hydrationText: hydrationText.slice(0, 180_000),
    };
  });

  const defaultCur = defaultCurrencyForRegion(fallbackRegion);

  // Tier 1: Schema.org Product JSON-LD (flattens @graph and itemListElement)
  for (const script of raw.jsonLdScripts) {
    try {
      const parsed = JSON.parse(script);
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
      for (const node of nodes) {
        const types = Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]];
        if (!types.some((t) => String(t).toLowerCase().includes("product"))) continue;
        const offersRaw = Array.isArray(node.offers) ? node.offers[0] : node.offers;
        const offers = offersRaw && typeof offersRaw === "object" ? (offersRaw as Record<string, unknown>) : undefined;
        const specRaw = offers?.priceSpecification;
        const specObj = Array.isArray(specRaw)
          ? (specRaw[0] as Record<string, unknown> | undefined)
          : specRaw && typeof specRaw === "object"
            ? (specRaw as Record<string, unknown>)
            : undefined;
        const priceVal = offers?.price ?? offers?.lowPrice ?? specObj?.price;
        const curVal = offers?.priceCurrency || specObj?.priceCurrency || defaultCur;
        const parsedPrice = parseLocalizedPrice(String(priceVal ?? ""), String(curVal));
        if (parsedPrice && parsedPrice.amount > 0) {
          const agg = node.aggregateRating && typeof node.aggregateRating === "object"
            ? (node.aggregateRating as Record<string, unknown>)
            : undefined;
          const rating = agg?.ratingValue ? Number(agg.ratingValue) : null;
          const reviewCount = agg?.reviewCount ? Number(agg.reviewCount) : 0;
          const brandObj = node.brand && typeof node.brand === "object"
            ? (node.brand as Record<string, unknown>)
            : undefined;
          const rawGtin = String(node.gtin13 || node.gtin || node.ean || "").trim().replace(/[\s-]/g, "");
          return {
            title: String(node.name || raw.ogTitle || "").trim() || null,
            brand:
              typeof node.brand === "string"
                ? node.brand
                : brandObj?.name
                  ? String(brandObj.name)
                  : raw.ogBrand,
            rawPrice: parsedPrice.amount,
            rawCurrency: parsedPrice.currency,
            rating: rating !== null && !Number.isNaN(rating) && rating <= 5 ? rating : null,
            reviewCount: !Number.isNaN(reviewCount) ? Math.max(0, Math.round(reviewCount)) : 0,
            gtinEan: /^(?:\d{8}|\d{12,14})$/.test(rawGtin) ? rawGtin : null,
            method: "json_ld_product",
            confidence: "high",
          };
        }
      }
    } catch {
      // ignore invalid JSON-LD
    }
  }

  // Tier 2: OpenGraph / Product Meta tags
  if (raw.metaPrice) {
    const parsed = parseLocalizedPrice(
      raw.metaPrice,
      raw.metaCurrency || defaultCur
    );
    if (parsed && parsed.amount > 0) {
      return {
        title: raw.ogTitle,
        brand: raw.ogBrand,
        rawPrice: parsed.amount,
        rawCurrency: raw.metaCurrency || parsed.currency,
        rating: null,
        reviewCount: 0,
        gtinEan: null,
        method: "opengraph_product_meta",
        confidence: "medium",
      };
    }
  }

  // Tier 3: TikTok Shop hydration JSON
  if (raw.hydrationText) {
    const priceMatch = raw.hydrationText.match(
      /"(?:sale_price|original_price|min_price|price)"\s*:\s*"?(\d+(?:[.,]\d+)?)"?/i
    );
    const curMatch = raw.hydrationText.match(
      /"currency"\s*:\s*"([A-Z]{3})"/
    );
    if (priceMatch) {
      const amount = Number(priceMatch[1].replace(",", "."));
      if (Number.isFinite(amount) && amount > 0) {
        return {
          title: raw.ogTitle,
          brand: raw.ogBrand,
          rawPrice: amount,
          rawCurrency: curMatch?.[1] || defaultCur,
          rating: null,
          reviewCount: 0,
          gtinEan: null,
          method: "tiktok_hydration_json",
          confidence: "medium",
        };
      }
    }
  }

  return null;
}

export async function scrapeSocialCommerceProducts(params: {
  context: BrowserContext;
  query: string;
  regions: RegionCode[];
  productType: ProductType;
  maxPerRegion: number;
  fxRates: Record<string, number>;
  fxLabel: string;
  nowIso: string;
}): Promise<{
  items: ProductItem[];
  diagnostics: SourceDiagnostic[];
}> {
  const discovery = await discoverSocialCommerceCandidates(
    params.query,
    params.regions,
    params.maxPerRegion
  );
  const diagnostics: SourceDiagnostic[] = [...discovery.diagnostics];
  const items: ProductItem[] = [];
  const page = await params.context.newPage();

  try {
    for (let i = 0; i < discovery.candidates.length; i++) {
      const cand = discovery.candidates[i];
      let extracted: {
        title: string | null;
        brand: string | null;
        rawPrice: number;
        rawCurrency: string;
        rating: number | null;
        reviewCount: number;
        gtinEan: string | null;
        method: string;
        confidence: "high" | "medium" | "low";
      } | null = null;

      try {
        await page.goto(cand.url, { waitUntil: "domcontentloaded", timeout: 14000 });
        await dismissGdprConsent(page);
        const finalUrl = page.url();
        const html = await page.content();
        const bodyText = (await page.evaluate(() => document.body?.innerText || "")).slice(
          0,
          5000
        );

        const isLoginGated = LOGIN_WALL_PATTERNS.some(
          (re) => re.test(finalUrl) || re.test(bodyText)
        );
        const isAntiBot = detectAntiBotOrCaptcha(html);

        if (isLoginGated || isAntiBot) {
          // Only fall back to SERP snippet if an explicit verified price is in the snippet
          const snippetPrice = extractVerifiedPriceFromText(
            `${cand.title} ${cand.snippet}`,
            cand.regionCode
          );
          if (snippetPrice) {
            extracted = {
              title: cand.title,
              brand: null,
              rawPrice: snippetPrice.rawPrice,
              rawCurrency: snippetPrice.rawCurrency,
              rating: null,
              reviewCount: 0,
              gtinEan: null,
              method: isLoginGated ? "serp_snippet_login_fallback" : "serp_snippet_antibot_fallback",
              confidence: "low",
            };
          } else {
            diagnostics.push({
              source: cand.platform,
              regionCode: cand.regionCode,
              url: cand.url,
              status: "blocked",
              extractedCount: 0,
              note: isLoginGated
                ? "Login wall encountered; no verified price in SERP snippet"
                : "Anti-bot/CAPTCHA encountered; skipped per integrity policy",
            });
            continue;
          }
        } else {
          const domRes = await extractDomSocialProduct(page, cand.regionCode);
          if (domRes) {
            extracted = domRes;
          } else {
            const snippetPrice = extractVerifiedPriceFromText(
              `${cand.title} ${cand.snippet}`,
              cand.regionCode
            );
            if (snippetPrice) {
              extracted = {
                title: cand.title,
                brand: null,
                rawPrice: snippetPrice.rawPrice,
                rawCurrency: snippetPrice.rawCurrency,
                rating: null,
                reviewCount: 0,
                gtinEan: null,
                method: "serp_snippet_price",
                confidence: "low",
              };
            }
          }
        }
      } catch (err) {
        diagnostics.push({
          source: cand.platform,
          regionCode: cand.regionCode,
          url: cand.url,
          status: "error",
          extractedCount: 0,
          note: err instanceof Error ? err.message : "Navigation error",
        });
        continue;
      }

      if (!extracted || !extracted.title) continue;

      const geo = inferSocialRegionAndCountry(
        cand.url,
        extracted.rawCurrency,
        cand.regionCode
      );
      const norm = normalizePriceWithVat({
        rawPrice: extracted.rawPrice,
        rawCurrency: extracted.rawCurrency,
        countryCode: geo.countryCode,
        fxRates: params.fxRates,
      });

      const cleanBrand =
        extracted.brand?.trim() ||
        cand.platform.replace("_shop", "").replace("_", " ").toUpperCase();

      items.push({
        id: `prod_social_${cand.platform}_${geo.regionCode.toLowerCase()}_${i}_${slugifyQuery(extracted.title).slice(0, 14)}`,
        title: extracted.title.slice(0, 160),
        brand: cleanBrand,
        platform: cand.platform as ProductPlatform,
        url: cand.url,
        price: norm.priceUsd,
        currency: "USD",
        nativePrice:
          extracted.rawCurrency !== "USD" ? extracted.rawPrice : undefined,
        nativeCurrency:
          extracted.rawCurrency !== "USD" ? extracted.rawCurrency : undefined,
        regionCode: geo.regionCode,
        countryCode: geo.countryCode,
        channelType: "social_commerce",
        gtinEan: extracted.gtinEan,
        rawPrice: extracted.rawPrice,
        rawCurrency: extracted.rawCurrency,
        vatIncluded: norm.vatIncluded,
        vatRate: norm.vatRate,
        netPriceEur: norm.netPriceEur,
        grossPriceEur: norm.grossPriceEur,
        trackingPixels: [],
        rating: extracted.rating,
        reviewCount: extracted.reviewCount,
        reviewVelocityMonthly: null,
        pricingModel:
          params.productType === "physical" ? "one_time" : "subscription_monthly",
        fulfillmentOrDelivery: `${geo.countryCode} Social Commerce (${cand.platform})`,
        specs: [
          `Channel: social_commerce`,
          `Platform: ${cand.platform}`,
          `Native: ${extracted.rawPrice.toFixed(2)} ${extracted.rawCurrency}`,
        ],
        dataType: "verified",
        confidence: extracted.confidence,
        provenance: {
          dataType: "verified",
          confidence: extracted.confidence,
          sourceUrls: [cand.url],
          quotes: [],
          methodology: `Social commerce (${cand.platform}, excluding Facebook Marketplace) via ${extracted.method}; VAT=${Math.round(norm.vatRate * 100)}%; FX=${params.fxLabel}.`,
          sampleSize: 1,
        },
        scrapedAt: params.nowIso,
      });
    }
  } finally {
    await page.close();
  }

  diagnostics.push({
    source: "social_commerce_summary",
    regionCode: params.regions[0] ?? "US",
    url: "social_commerce",
    status: items.length > 0 ? "ok" : "empty",
    extractedCount: items.length,
    note: `Discovered ${discovery.candidates.length} social-commerce candidates (TikTok Shop, Pinterest, Instagram Shop, Facebook Shop; Facebook Marketplace excluded).`,
  });

  return { items, diagnostics };
}
