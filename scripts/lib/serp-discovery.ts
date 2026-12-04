import type { BrowserContext } from "playwright";
import type { RegionCode } from "../../src/lib/schema";

export interface SerpCandidate {
  title: string;
  url: string;
  snippet: string;
  regionCode: RegionCode;
  countryCode: string;
  defaultCurrency: string;
  localizedQuery: string;
}

const EXCLUDED_DOMAINS = [
  "amazon.",
  "emag.ro",
  "compari.ro",
  "altex.ro",
  "flanco.ro",
  "trendyol.",
  "etsy.com",
  "idealo.",
  "allegro.pl",
  "bol.com",
  "ebay.",
  "walmart.com",
  "target.com",
  "bestbuy.com",
  "aliexpress.",
  "temu.com",
  "olx.",
  "okazii.ro",
  "skroutz.",
  "price.ro",
  "ceneo.pl",
  "duckduckgo.com",
  "bing.com",
  "microsoft.com",
  "google.",
  "youtube.com",
  "youtu.be",
  "reddit.com",
  "tiktok.com",
  "facebook.com",
  "instagram.com",
  "pinterest.",
  "linkedin.com",
  "twitter.com",
  "x.com",
  "wikipedia.org",
  "medium.com",
  "forbes.com",
  "nytimes.com",
  "wirecutter",
  "rtings.com",
  "techradar.com",
  "tomshardware.com",
  "cnet.com",
  "trustpilot.com",
  "analizat.ro",
  "arenait.ro",
];

export function isIndependentStorefrontUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const lowerPath = u.pathname.toLowerCase();
    if (lowerPath.endsWith(".pdf") || lowerPath.endsWith(".doc")) return false;
    const host = u.hostname.toLowerCase();
    if (EXCLUDED_DOMAINS.some((ex) => host.includes(ex))) return false;
    return true;
  } catch {
    return false;
  }
}

export function buildLocalizedCommercialQueries(
  baseQuery: string,
  regions: RegionCode[],
  productType: "physical" | "digital_saas"
): Array<{
  regionCode: RegionCode;
  countryCode: string;
  defaultCurrency: string;
  kl: string;
  localizedQuery: string;
}> {
  const configs: Array<{
    regionCode: RegionCode;
    countryCode: string;
    defaultCurrency: string;
    kl: string;
    localizedQuery: string;
  }> = [];

  if (regions.includes("RO")) {
    configs.push({
      regionCode: "RO",
      countryCode: "RO",
      defaultCurrency: "RON",
      kl: "ro-ro",
      localizedQuery:
        productType === "physical"
          ? `${baseQuery} pret`
          : `${baseQuery} pret romania`,
    });
  }

  if (regions.includes("EU")) {
    configs.push({
      regionCode: "EU",
      countryCode: "DE",
      defaultCurrency: "EUR",
      kl: "de-de",
      localizedQuery:
        productType === "physical"
          ? `${baseQuery} kaufen`
          : `${baseQuery} preise`,
    });
    configs.push({
      regionCode: "EU",
      countryCode: "FR",
      defaultCurrency: "EUR",
      kl: "fr-fr",
      localizedQuery:
        productType === "physical"
          ? `${baseQuery} acheter`
          : `${baseQuery} tarif`,
    });
  }

  if (regions.includes("US")) {
    configs.push({
      regionCode: "US",
      countryCode: "US",
      defaultCurrency: "USD",
      kl: "us-en",
      localizedQuery:
        productType === "physical"
          ? `${baseQuery} buy price`
          : `${baseQuery} pricing`,
    });
  }

  return configs;
}

function decodeBingTrackingUrl(rawHref: string): string {
  try {
    const u = new URL(rawHref);
    if (u.hostname.includes("bing.com") && u.pathname.startsWith("/ck/a")) {
      const encoded = u.searchParams.get("u");
      if (encoded && encoded.startsWith("a1")) {
        const b64 = encoded.slice(2).replace(/-/g, "+").replace(/_/g, "/");
        const decoded = Buffer.from(b64, "base64").toString("utf8");
        if (decoded.startsWith("http")) return decoded;
      }
    }
  } catch {
    // Fall back to raw href
  }
  return rawHref;
}

export async function discoverIndependentStorefronts(params: {
  context: BrowserContext;
  query: string;
  regions: RegionCode[];
  productType: "physical" | "digital_saas";
  maxPerRegion?: number;
}): Promise<{
  candidates: SerpCandidate[];
  diagnostics: Array<{
    regionCode: RegionCode;
    localizedQuery: string;
    engine: string;
    status: "ok" | "blocked" | "empty";
    foundCount: number;
    note?: string;
  }>;
}> {
  const maxPerRegion = params.maxPerRegion ?? 10;
  const queries = buildLocalizedCommercialQueries(
    params.query,
    params.regions,
    params.productType
  );

  const candidates: SerpCandidate[] = [];
  const seenHosts = new Set<string>();
  const diagnostics: Array<{
    regionCode: RegionCode;
    localizedQuery: string;
    engine: string;
    status: "ok" | "blocked" | "empty";
    foundCount: number;
    note?: string;
  }> = [];

  const page = await params.context.newPage();
  try {
    for (const qCfg of queries) {
      let added = 0;
      let engineUsed = "duckduckgo_serp";

      try {
        const ddgUrl = `https://duckduckgo.com/?q=${encodeURIComponent(
          qCfg.localizedQuery
        )}&kl=${qCfg.kl}&ia=web`;
        await page.goto(ddgUrl, { waitUntil: "domcontentloaded", timeout: 12000 });
        await page.waitForTimeout(2200);

        const rawLinks = await page.evaluate(() =>
          Array.from(document.querySelectorAll('a[href^="http"]')).map((a) => ({
            href: (a as HTMLAnchorElement).href,
            title: (a.textContent || "").replace(/\s+/g, " ").trim(),
          }))
        );

        for (const link of rawLinks) {
          if (added >= maxPerRegion) break;
          if (!isIndependentStorefrontUrl(link.href)) continue;
          const host = new URL(link.href).hostname.replace(/^www\./, "").toLowerCase();
          if (seenHosts.has(host)) continue;
          // Prefer titles that aren't just the breadcrumb URL
          if (link.title.startsWith("http")) continue;
          seenHosts.add(host);

          candidates.push({
            title: link.title || host,
            url: link.href,
            snippet: "",
            regionCode: qCfg.regionCode,
            countryCode: qCfg.countryCode,
            defaultCurrency: qCfg.defaultCurrency,
            localizedQuery: qCfg.localizedQuery,
          });
          added++;
        }
      } catch {
        // Fall through to Bing fallback
      }

      if (added === 0) {
        engineUsed = "bing_serp_fallback";
        try {
          const bingQ =
            qCfg.regionCode === "RO"
              ? `${qCfg.localizedQuery} site:.ro`
              : qCfg.localizedQuery;
          const bingUrl = `https://www.bing.com/search?q=${encodeURIComponent(bingQ)}`;
          await page.goto(bingUrl, { waitUntil: "domcontentloaded", timeout: 12000 });
          await page.waitForTimeout(1400);

          const bingLinks = await page.evaluate(() =>
            Array.from(document.querySelectorAll(".b_algo h2 a")).map((a) => ({
              href: (a as HTMLAnchorElement).href,
              title: (a.textContent || "").replace(/\s+/g, " ").trim(),
            }))
          );

          for (const link of bingLinks) {
            if (added >= maxPerRegion) break;
            const resolvedUrl = decodeBingTrackingUrl(link.href);
            if (!isIndependentStorefrontUrl(resolvedUrl)) continue;
            const host = new URL(resolvedUrl).hostname
              .replace(/^www\./, "")
              .toLowerCase();
            if (seenHosts.has(host)) continue;
            seenHosts.add(host);

            candidates.push({
              title: link.title || host,
              url: resolvedUrl,
              snippet: "",
              regionCode: qCfg.regionCode,
              countryCode: qCfg.countryCode,
              defaultCurrency: qCfg.defaultCurrency,
              localizedQuery: qCfg.localizedQuery,
            });
            added++;
          }
        } catch {
          // Non-fatal
        }
      }

      diagnostics.push({
        regionCode: qCfg.regionCode,
        localizedQuery: qCfg.localizedQuery,
        engine: engineUsed,
        status: added > 0 ? "ok" : "empty",
        foundCount: added,
      });
    }
  } finally {
    await page.close();
  }

  return { candidates, diagnostics };
}
