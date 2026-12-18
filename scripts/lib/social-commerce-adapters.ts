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
  safeFetchText,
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
    region === "RO" ? "pret OR lei OR ron" : region === "EU" ? "eur OR price" : "price";

  const pinterestDomain =
    region === "RO"
      ? "site:ro.pinterest.com/pin"
      : region === "EU"
        ? "(site:pinterest.de/pin OR site:pinterest.fr/pin OR site:pinterest.com/pin)"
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

      const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q.dork)}`;
      const res = await safeFetchText(ddgUrl, 12000);
      if (!res.ok) {
        diagnostics.push({
          source: `social_commerce_serp_${q.platform}`,
          regionCode: region,
          url: ddgUrl,
          status: res.blockedReason === "rate_limited_429" ? "rate_limited" : "blocked",
          extractedCount: 0,
          note: res.blockedReason || "DuckDuckGo SERP unavailable",
        });
        continue;
      }

      const regex =
        /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>)?/g;
      let match: RegExpExecArray | null;
      let foundForQuery = 0;

      while ((match = regex.exec(res.text)) !== null && foundForQuery < 4) {
        let href = match[1];
        if (href.includes("uddg=")) {
          const u = href.match(/uddg=([^&]+)/);
          if (u) href = decodeURIComponent(u[1]);
        }
        const detected = detectSocialPlatformFromUrl(href);
        if (!detected || detected !== q.platform) continue;

        const cleanUrl = href.split("#")[0];
        if (seenUrls.has(cleanUrl)) continue;

        const title = match[2].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
        const snippet = (match[3] || "")
          .replace(/<[^>]+>/g, "")
          .replace(/\s+/g, " ")
          .trim();

        if (!isRelevantToQuery(query, title, cleanUrl, snippet)) continue;

        seenUrls.add(cleanUrl);
        candidates.push({
          platform: detected,
          regionCode: region,
          url: cleanUrl,
          title,
          snippet,
        });
        foundForQuery++;
        regionCount++;
      }

      diagnostics.push({
        source: `social_commerce_serp_${q.platform}`,
        regionCode: region,
        url: ddgUrl,
        status: foundForQuery > 0 ? "ok" : "empty",
        extractedCount: foundForQuery,
      });
    }
  }

  return { candidates, diagnostics };
}

function extractVerifiedPriceFromText(
  text: string,
  preferredRegion: RegionCode
): { rawPrice: number; rawCurrency: string } | null {
  const defaultCur =
    preferredRegion === "RO" ? "RON" : preferredRegion === "EU" ? "EUR" : "USD";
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
  if (upper === "EUR") return { regionCode: "EU", countryCode: "DE" };
  if (upper === "PLN") return { regionCode: "EU", countryCode: "PL" };
  if (upper === "GBP") return { regionCode: "EU", countryCode: "GB" };
  if (fallbackRegion === "RO") return { regionCode: "RO", countryCode: "RO" };
  if (fallbackRegion === "EU") return { regionCode: "EU", countryCode: "DE" };
  return { regionCode: "US", countryCode: "US" };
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
  const raw = await page.evaluate(() => {
    const meta = (nameOrProp: string): string | null => {
      const el =
        document.querySelector(`meta[property="${nameOrProp}"]`) ||
        document.querySelector(`meta[name="${nameOrProp}"]`);
      return el?.getAttribute("content")?.trim() || null;
    };

    const jsonLdScripts = Array.from(
      document.querySelectorAll('script[type="application/ld+json"]')
    ).map((el) => el.textContent || "");

    const rehydrationEl =
      document.querySelector("#__UNIVERSAL_DATA_FOR_REHYDRATION__") ||
      document.querySelector("#SIGI_STATE");
    const hydrationText = rehydrationEl?.textContent || "";

    return {
      ogTitle: meta("og:title") || document.title || null,
      ogBrand: meta("product:brand") || meta("og:site_name") || null,
      metaPrice:
        meta("product:price:amount") ||
        meta("og:price:amount") ||
        meta("twitter:data1") ||
        null,
      metaCurrency:
        meta("product:price:currency") || meta("og:price:currency") || null,
      jsonLdScripts,
      hydrationText: hydrationText.slice(0, 180_000),
    };
  });

  const defaultCur =
    fallbackRegion === "RO" ? "RON" : fallbackRegion === "EU" ? "EUR" : "USD";

  // Tier 1: Schema.org Product JSON-LD
  for (const script of raw.jsonLdScripts) {
    try {
      const parsed = JSON.parse(script);
      const nodes = Array.isArray(parsed) ? parsed : [parsed];
      for (const node of nodes) {
        if (!node || typeof node !== "object") continue;
        const types = Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]];
        if (!types.some((t) => String(t).toLowerCase() === "product")) continue;
        const offers = Array.isArray(node.offers) ? node.offers[0] : node.offers;
        const priceVal = offers?.price ?? offers?.lowPrice;
        const curVal = offers?.priceCurrency || defaultCur;
        const parsedPrice = parseLocalizedPrice(String(priceVal ?? ""), String(curVal));
        if (parsedPrice && parsedPrice.amount > 0) {
          const agg = node.aggregateRating;
          const rating = agg?.ratingValue ? Number(agg.ratingValue) : null;
          const reviewCount = agg?.reviewCount ? Number(agg.reviewCount) : 0;
          return {
            title: String(node.name || raw.ogTitle || "").trim() || null,
            brand:
              typeof node.brand === "string"
                ? node.brand
                : node.brand?.name
                  ? String(node.brand.name)
                  : raw.ogBrand,
            rawPrice: parsedPrice.amount,
            rawCurrency: parsedPrice.currency,
            rating: rating !== null && !Number.isNaN(rating) && rating <= 5 ? rating : null,
            reviewCount: !Number.isNaN(reviewCount) ? Math.max(0, Math.round(reviewCount)) : 0,
            gtinEan: node.gtin13 || node.gtin || node.ean || null,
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
        const bodyText = (await page.evaluate(() => document.body?.innerText || "")).slice(
          0,
          5000
        );

        const isLoginGated = LOGIN_WALL_PATTERNS.some(
          (re) => re.test(finalUrl) || re.test(bodyText)
        );
        const isAntiBot = detectAntiBotOrCaptcha(bodyText);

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
