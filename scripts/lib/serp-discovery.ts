import type { BrowserContext, Page } from "playwright";
import type { RegionCode } from "../../src/lib/schema";
import { dismissGdprConsent } from "./gdpr-dismiss";
import { detectAntiBotOrCaptcha, isPublicHttpUrl } from "./run-utils";

export interface SerpCandidate {
  title: string;
  url: string;
  snippet: string;
  regionCode: RegionCode;
  countryCode: string;
  defaultCurrency: string;
  localizedQuery: string;
  baseMatchQuery?: string;
  serpPage?: number;
  engine?: string;
}

export interface SerpQueryDiagnostic {
  regionCode: RegionCode;
  localizedQuery: string;
  engine: string;
  status: "ok" | "blocked" | "empty";
  foundCount: number;
  pagesChecked: number;
  note?: string;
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
  "breslo.ro",
  "favi.ro",
  "skroutz.",
  "price.ro",
  "ceneo.pl",
  "fnac.",
  "cdiscount.com",
  "darty.com",
  "boulanger.com",
  "leboncoin.fr",
  "manomano.",
  "rakuten.",
  "leroymerlin.",
  "mediamarkt.",
  "mediaworld.it",
  "otto.de",
  "kaufland.",
  "geizhals.",
  "check24.",
  "subito.it",
  "trovaprezzi.it",
  "eprice.it",
  "elcorteingles.es",
  "pccomponentes.com",
  "wallapop.com",
  "carrefour.",
  "duckduckgo.com",
  "bing.com",
  "microsoft.com",
  "google.",
  "gstatic.com",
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

const STOP_WORDS = new Set([
  "pret",
  "preturi",
  "cumpara",
  "magazin",
  "romania",
  "kaufen",
  "preis",
  "preise",
  "acheter",
  "prix",
  "tarif",
  "boutique",
  "france",
  "acquistare",
  "comprare",
  "prezzo",
  "prezzi",
  "negozio",
  "italia",
  "comprar",
  "precio",
  "precios",
  "tienda",
  "espana",
  "buy",
  "price",
  "pricing",
  "store",
  "shop",
  "online",
  "best",
  "top",
  "review",
  "reviews",
  "for",
  "with",
  "and",
  "the",
  "from",
  "pentru",
  "din",
  "sau",
  "fara",
  "mit",
  "und",
  "der",
  "die",
  "das",
  "fur",
  "fuer",
  "pour",
  "avec",
  "les",
  "des",
  "dans",
  "sur",
  "de",
  "di",
  "per",
  "con",
  "del",
  "della",
  "degli",
  "delle",
  "para",
  "las",
  "los",
  "una",
  "uno",
  "che",
  "por",
]);

export function normalizeAsciiLower(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function extractQueryKeywords(query: string): string[] {
  return normalizeAsciiLower(query)
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length >= 2 && !STOP_WORDS.has(tok));
}

export function isRelevantToQuery(
  query: string,
  title: string,
  url: string,
  snippet = ""
): boolean {
  const keywords = extractQueryKeywords(query);
  if (keywords.length === 0) return true;

  const haystack = normalizeAsciiLower(`${title} ${url} ${snippet}`);
  const tokens = haystack.split(/[^a-z0-9]+/).filter(Boolean);
  let matches = 0;
  for (const kw of keywords) {
    // Improved multi-language stemmer (handles RO lampa/lampi, EN wooden/wood, lighting/light)
    let stem = kw;
    if (kw.endsWith("ing") && kw.length >= 6) stem = kw.slice(0, -3);
    else if (kw.endsWith("en") && kw.length >= 6) stem = kw.slice(0, -2);
    else if (kw.length >= 5) stem = kw.slice(0, -1);

    const matched = tokens.some(
      (tok) =>
        tok === kw ||
        (stem.length >= 4 && (tok.startsWith(stem) || (tok.length >= 4 && kw.startsWith(tok))))
    );
    if (matched) matches++;
  }

  const required = keywords.length >= 2 ? 2 : 1;
  return matches >= required;
}

export function isIndependentStorefrontUrl(rawUrl: string): boolean {
  if (!isPublicHttpUrl(rawUrl)) return false;
  try {
    const u = new URL(rawUrl);
    const lowerPath = u.pathname.toLowerCase();
    if (lowerPath.endsWith(".pdf") || lowerPath.endsWith(".doc") || lowerPath.endsWith(".xml")) {
      return false;
    }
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
  productType: "physical" | "digital_saas",
  localizedQueriesByRegion?: Partial<Record<RegionCode, string>>
): Array<{
  regionCode: RegionCode;
  countryCode: string;
  defaultCurrency: string;
  kl: string;
  hl: string;
  gl: string;
  baseMatchQuery: string;
  localizedQuery: string;
}> {
  const configs: Array<{
    regionCode: RegionCode;
    countryCode: string;
    defaultCurrency: string;
    kl: string;
    hl: string;
    gl: string;
    baseMatchQuery: string;
    localizedQuery: string;
  }> = [];

  if (regions.includes("RO")) {
    const roBase = localizedQueriesByRegion?.RO || baseQuery;
    configs.push({
      regionCode: "RO",
      countryCode: "RO",
      defaultCurrency: "RON",
      kl: "ro-ro",
      hl: "ro",
      gl: "ro",
      baseMatchQuery: roBase,
      localizedQuery:
        productType === "physical"
          ? `${roBase} pret`
          : `${roBase} pret romania`,
    });
    if (productType === "physical") {
      configs.push({
        regionCode: "RO",
        countryCode: "RO",
        defaultCurrency: "RON",
        kl: "ro-ro",
        hl: "ro",
        gl: "ro",
        baseMatchQuery: roBase,
        localizedQuery: roBase,
      });
    }
  }

  if (regions.includes("DE")) {
    const deBase = localizedQueriesByRegion?.DE || baseQuery;
    configs.push({
      regionCode: "DE",
      countryCode: "DE",
      defaultCurrency: "EUR",
      kl: "de-de",
      hl: "de",
      gl: "de",
      baseMatchQuery: deBase,
      localizedQuery:
        productType === "physical"
          ? `${deBase} kaufen`
          : `${deBase} preise`,
    });
    if (productType === "physical") {
      configs.push({
        regionCode: "DE",
        countryCode: "DE",
        defaultCurrency: "EUR",
        kl: "de-de",
        hl: "de",
        gl: "de",
        baseMatchQuery: deBase,
        localizedQuery: `${deBase} shop`,
      });
    }
  }

  if (regions.includes("FR")) {
    const frBase = localizedQueriesByRegion?.FR || baseQuery;
    configs.push({
      regionCode: "FR",
      countryCode: "FR",
      defaultCurrency: "EUR",
      kl: "fr-fr",
      hl: "fr",
      gl: "fr",
      baseMatchQuery: frBase,
      localizedQuery:
        productType === "physical"
          ? `${frBase} acheter`
          : `${frBase} tarif`,
    });
    if (productType === "physical") {
      configs.push({
        regionCode: "FR",
        countryCode: "FR",
        defaultCurrency: "EUR",
        kl: "fr-fr",
        hl: "fr",
        gl: "fr",
        baseMatchQuery: frBase,
        localizedQuery: `${frBase} boutique`,
      });
    }
  }

  if (regions.includes("IT")) {
    const itBase = localizedQueriesByRegion?.IT || baseQuery;
    configs.push({
      regionCode: "IT",
      countryCode: "IT",
      defaultCurrency: "EUR",
      kl: "it-it",
      hl: "it",
      gl: "it",
      baseMatchQuery: itBase,
      localizedQuery:
        productType === "physical"
          ? `${itBase} acquistare`
          : `${itBase} prezzo`,
    });
    if (productType === "physical") {
      configs.push({
        regionCode: "IT",
        countryCode: "IT",
        defaultCurrency: "EUR",
        kl: "it-it",
        hl: "it",
        gl: "it",
        baseMatchQuery: itBase,
        localizedQuery: `${itBase} negozio`,
      });
    }
  }

  if (regions.includes("ES")) {
    const esBase = localizedQueriesByRegion?.ES || baseQuery;
    configs.push({
      regionCode: "ES",
      countryCode: "ES",
      defaultCurrency: "EUR",
      kl: "es-es",
      hl: "es",
      gl: "es",
      baseMatchQuery: esBase,
      localizedQuery:
        productType === "physical"
          ? `${esBase} comprar`
          : `${esBase} precio`,
    });
    if (productType === "physical") {
      configs.push({
        regionCode: "ES",
        countryCode: "ES",
        defaultCurrency: "EUR",
        kl: "es-es",
        hl: "es",
        gl: "es",
        baseMatchQuery: esBase,
        localizedQuery: `${esBase} tienda`,
      });
    }
  }

  if (regions.includes("US")) {
    const usBase = localizedQueriesByRegion?.US || baseQuery;
    configs.push({
      regionCode: "US",
      countryCode: "US",
      defaultCurrency: "USD",
      kl: "us-en",
      hl: "en",
      gl: "us",
      baseMatchQuery: usBase,
      localizedQuery:
        productType === "physical"
          ? `${usBase} buy`
          : `${usBase} pricing`,
    });
    if (productType === "physical") {
      configs.push({
        regionCode: "US",
        countryCode: "US",
        defaultCurrency: "USD",
        kl: "us-en",
        hl: "en",
        gl: "us",
        baseMatchQuery: usBase,
        localizedQuery: `${usBase} shop`,
      });
    }
  }

  return configs;
}

function decodeGoogleRedirectUrl(rawHref: string): string {
  try {
    const u = new URL(rawHref, "https://www.google.com");
    if (u.hostname.includes("google.") && u.pathname === "/url") {
      const target = u.searchParams.get("q") || u.searchParams.get("url");
      if (target && target.startsWith("http")) return target;
    }
  } catch {
    // Fall back to raw href
  }
  return rawHref;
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

function canonicalUrlKey(rawUrl: string): { urlKey: string; host: string } | null {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.replace(/^www\./, "").toLowerCase();
    const path = u.pathname.replace(/\/+$/, "") || "/";
    return { urlKey: `${host}${path}`, host };
  } catch {
    return null;
  }
}

async function dismissGoogleConsentIfPresent(page: Page): Promise<void> {
  try {
    const acceptBtn = page.locator("button#L2AGLb, form[action*='consent.google'] button").first();
    if ((await acceptBtn.count()) > 0 && (await acceptBtn.isVisible({ timeout: 400 }))) {
      await Promise.allSettled([
        page.waitForLoadState("domcontentloaded", { timeout: 6000 }),
        acceptBtn.click({ timeout: 1200 }),
      ]);
      await page.waitForTimeout(800);
      return;
    }
  } catch {
    // Fall through to generic GDPR consent handler
  }
  await dismissGdprConsent(page);
}

const LOCAL_TLDS_BY_REGION: Record<RegionCode, string[]> = {
  RO: [".ro"],
  DE: [".de", ".at", ".ch"],
  FR: [".fr", ".be"],
  IT: [".it"],
  ES: [".es", ".pt"],
  US: [".com", ".us"],
};

const STRICT_COUNTRY_TLDS: Array<{ tld: string; region: RegionCode }> = [
  { tld: ".ro", region: "RO" },
  { tld: ".de", region: "DE" },
  { tld: ".fr", region: "FR" },
  { tld: ".it", region: "IT" },
  { tld: ".es", region: "ES" },
];

const PRIMARY_COUNTRY_TLD_BY_REGION: Partial<Record<RegionCode, string>> = {
  RO: ".ro",
  DE: ".de",
  FR: ".fr",
  IT: ".it",
  ES: ".es",
};

function isLocalTldForRegion(host: string, region: RegionCode): boolean {
  const lower = host.toLowerCase();
  return LOCAL_TLDS_BY_REGION[region].some((tld) => lower.endsWith(tld));
}

function isForeignCountryTldForRegion(host: string, region: RegionCode): boolean {
  const lower = host.toLowerCase();
  return STRICT_COUNTRY_TLDS.some(
    (entry) => entry.region !== region && lower.endsWith(entry.tld)
  );
}

export async function discoverIndependentStorefronts(params: {
  context: BrowserContext;
  contextsByRegion?: Partial<Record<RegionCode, BrowserContext>>;
  query: string;
  localizedQueriesByRegion?: Partial<Record<RegionCode, string>>;
  regions: RegionCode[];
  productType: "physical" | "digital_saas";
  maxPerRegion?: number;
  maxPerHost?: number;
  minPages?: number;
  maxPages?: number;
}): Promise<{
  candidates: SerpCandidate[];
  diagnostics: SerpQueryDiagnostic[];
}> {
  const maxPerRegion = params.maxPerRegion ?? 20;
  const maxPerHost = params.maxPerHost ?? 2;
  const minPages = Math.max(1, Math.min(4, params.minPages ?? 2));
  const maxPages = Math.max(minPages, Math.min(4, params.maxPages ?? 4));

  const queries = buildLocalizedCommercialQueries(
    params.query,
    params.regions,
    params.productType,
    params.localizedQueriesByRegion
  );

  const candidates: SerpCandidate[] = [];
  const seenUrlKeys = new Set<string>();
  const hostCounts = new Map<string, number>();
  const regionCounts = new Map<RegionCode, number>();
  const regionLocalCounts = new Map<RegionCode, number>();
  const diagnostics: SerpQueryDiagnostic[] = [];
  let googleGloballyBlocked = false;

  const tryAddLink = (opts: {
    href: string;
    title: string;
    snippet: string;
    qCfg: (typeof queries)[number];
    serpPage: number;
    engine: string;
  }): number => {
    const curRegionCount = regionCounts.get(opts.qCfg.regionCode) ?? 0;
    if (curRegionCount >= maxPerRegion) return 0;
    if (!opts.title || opts.title.startsWith("http")) return 0;
    if (!isIndependentStorefrontUrl(opts.href)) return 0;
    if (!isRelevantToQuery(opts.qCfg.baseMatchQuery, opts.title, opts.href, opts.snippet)) return 0;

    const keyInfo = canonicalUrlKey(opts.href);
    if (!keyInfo) return 0;
    // Prevent a country-specific storefront (e.g. .fr) from being mislabeled under another country (e.g. DE)
    if (isForeignCountryTldForRegion(keyInfo.host, opts.qCfg.regionCode)) return 0;
    if (seenUrlKeys.has(keyInfo.urlKey)) return 0;
    const countForHost = hostCounts.get(keyInfo.host) ?? 0;
    if (countForHost >= maxPerHost) return 0;

    seenUrlKeys.add(keyInfo.urlKey);
    hostCounts.set(keyInfo.host, countForHost + 1);
    regionCounts.set(opts.qCfg.regionCode, curRegionCount + 1);
    if (isLocalTldForRegion(keyInfo.host, opts.qCfg.regionCode)) {
      regionLocalCounts.set(
        opts.qCfg.regionCode,
        (regionLocalCounts.get(opts.qCfg.regionCode) ?? 0) + 1
      );
    }

    candidates.push({
      title: opts.title || keyInfo.host,
      url: opts.href,
      snippet: opts.snippet,
      regionCode: opts.qCfg.regionCode,
      countryCode: opts.qCfg.countryCode,
      defaultCurrency: opts.qCfg.defaultCurrency,
      localizedQuery: opts.qCfg.localizedQuery,
      baseMatchQuery: opts.qCfg.baseMatchQuery,
      serpPage: opts.serpPage,
      engine: opts.engine,
    });
    return 1;
  };

  const pageCache = new Map<BrowserContext, Page>();
  const getPageForRegion = async (region: RegionCode): Promise<Page> => {
    const ctx = params.contextsByRegion?.[region] ?? params.context;
    const existing = pageCache.get(ctx);
    if (existing) return existing;
    const created = await ctx.newPage();
    pageCache.set(ctx, created);
    return created;
  };

  const runSerpQuery = async (qCfg: (typeof queries)[number]) => {
    const page = await getPageForRegion(qCfg.regionCode);
    let added = 0;
    let pagesChecked = 0;
    let engineUsed = "google_serp";
    let googleBlocked = googleGloballyBlocked;
    let note: string | undefined;

    // 1. Primary: Google SERP (skipped immediately if already gated earlier in this run)
    if (!googleGloballyBlocked) {
      for (let pageIdx = 0; pageIdx < maxPages; pageIdx++) {
        if (pageIdx >= minPages && added >= maxPerRegion) break;
        const start = pageIdx * 10;
        const googleUrl = `https://www.google.com/search?q=${encodeURIComponent(
          qCfg.localizedQuery
        )}&hl=${qCfg.hl}&gl=${qCfg.gl}&start=${start}`;

        try {
          await page.goto(googleUrl, { waitUntil: "domcontentloaded", timeout: 14000 });
          await dismissGoogleConsentIfPresent(page);
          await page.waitForTimeout(1600);
          pagesChecked++;

          const currentUrl = page.url();
          const html = await page.content();
          if (currentUrl.includes("/sorry/") || detectAntiBotOrCaptcha(html)) {
            googleBlocked = true;
            googleGloballyBlocked = true;
            note = `Google SERP gated by anti-bot/CAPTCHA on page ${pageIdx + 1}; falling back.`;
            break;
          }

          const { links, hasNextPage } = await page.evaluate(() => {
            const out: Array<{ href: string; title: string; snippet: string }> = [];
            const anchors = Array.from(
              document.querySelectorAll("div#search a[href], div#rso a[href]")
            );
            for (const a of anchors) {
              const h3 = a.querySelector("h3");
              if (!h3) continue;
              const href = (a as HTMLAnchorElement).href;
              const title = (h3.textContent || "").replace(/\s+/g, " ").trim();
              const container = a.closest("div.g, div.MjjYud, div[data-hveid]");
              const snippet = (container?.textContent || "")
                .replace(/\s+/g, " ")
                .trim()
                .slice(0, 260);
              if (href && title) out.push({ href, title, snippet });
            }
            const nextBtn = document.querySelector("a#pnnext");
            return { links: out, hasNextPage: Boolean(nextBtn) };
          });

          let pageAdded = 0;
          for (const link of links) {
            const resolved = decodeGoogleRedirectUrl(link.href);
            const inc = tryAddLink({
              href: resolved,
              title: link.title,
              snippet: link.snippet,
              qCfg,
              serpPage: pageIdx + 1,
              engine: "google_serp",
            });
            added += inc;
            pageAdded += inc;
          }

          if (pageIdx + 1 >= minPages && (!hasNextPage || (pageAdded === 0 && added > 0))) {
            break;
          }
          if (links.length === 0 && !hasNextPage) {
            break;
          }
        } catch {
          break;
        }
      }
    } else {
      note = "Skipped Google SERP (gated earlier in run); used fallback engine.";
    }

    // 2. Fallback 1: DuckDuckGo SERP (locale-scoped via kl, paginated up to maxPages)
    if (added === 0 && (regionCounts.get(qCfg.regionCode) ?? 0) < maxPerRegion) {
      engineUsed = "duckduckgo_serp";
      let ddgPages = 0;
      try {
        const ddgUrl = `https://duckduckgo.com/?q=${encodeURIComponent(
          qCfg.localizedQuery
        )}&kl=${qCfg.kl}&ia=web`;
        await page.goto(ddgUrl, { waitUntil: "domcontentloaded", timeout: 12000 });
        await page.waitForTimeout(2000);

        for (let pageIdx = 0; pageIdx < maxPages; pageIdx++) {
          ddgPages++;
          const rawLinks = await page.evaluate(() => {
            const anchors = Array.from(
              document.querySelectorAll(
                'a[data-testid="result-title-a"], article h2 a, a.result__a'
              )
            );
            return anchors.map((a) => {
              const container = a.closest("article, li, div.result");
              const snippetEl = container?.querySelector(
                '[data-result="snippet"], .result__snippet, [class*="snippet"]'
              );
              return {
                href: (a as HTMLAnchorElement).href,
                title: (a.textContent || "").replace(/\s+/g, " ").trim(),
                snippet: (snippetEl?.textContent || "")
                  .replace(/\s+/g, " ")
                  .trim()
                  .slice(0, 260),
              };
            });
          });

          for (const link of rawLinks) {
            added += tryAddLink({
              href: link.href,
              title: link.title,
              snippet: link.snippet,
              qCfg,
              serpPage: pageIdx + 1,
              engine: "duckduckgo_serp",
            });
          }

          if (pageIdx + 1 >= minPages && (regionCounts.get(qCfg.regionCode) ?? 0) >= maxPerRegion) break;
          const moreBtn = page.locator("button#more-results, a.result--more__btn").first();
          if ((await moreBtn.count()) > 0 && (await moreBtn.isVisible({ timeout: 500 }))) {
            await moreBtn.click({ timeout: 1500 });
            await page.waitForTimeout(1600);
          } else {
            break;
          }
        }
      } catch {
        // Fall through to Bing fallback
      }
      pagesChecked = Math.max(pagesChecked, ddgPages);
    }

    // 3. Fallback 2: Bing SERP (locale-scoped via cc/setlang, paginated up to maxPages)
    if (added === 0 && (regionCounts.get(qCfg.regionCode) ?? 0) < maxPerRegion) {
      engineUsed = "bing_serp_fallback";
      let bingPages = 0;
      const bingQ = qCfg.localizedQuery;

      for (let pageIdx = 0; pageIdx < maxPages; pageIdx++) {
        if (pageIdx >= minPages && (regionCounts.get(qCfg.regionCode) ?? 0) >= maxPerRegion) break;
        const first = pageIdx * 10 + 1;
        try {
          const bingUrl = `https://www.bing.com/search?q=${encodeURIComponent(
            bingQ
          )}&cc=${qCfg.gl.toUpperCase()}&setlang=${qCfg.hl}&first=${first}`;
          await page.goto(bingUrl, { waitUntil: "domcontentloaded", timeout: 12000 });
          await page.waitForTimeout(1400);
          bingPages++;

          const bingLinks = await page.evaluate(() =>
            Array.from(document.querySelectorAll(".b_algo")).map((el) => {
              const a = el.querySelector("h2 a") as HTMLAnchorElement | null;
              const p = el.querySelector(".b_caption p, p");
              return {
                href: a?.href || "",
                title: (a?.textContent || "").replace(/\s+/g, " ").trim(),
                snippet: (p?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 260),
              };
            })
          );

          let pageAdded = 0;
          for (const link of bingLinks) {
            if (!link.href) continue;
            const resolvedUrl = decodeBingTrackingUrl(link.href);
            const inc = tryAddLink({
              href: resolvedUrl,
              title: link.title,
              snippet: link.snippet,
              qCfg,
              serpPage: pageIdx + 1,
              engine: "bing_serp_fallback",
            });
            added += inc;
            pageAdded += inc;
          }

          if (bingLinks.length === 0) break;
          if (pageIdx + 1 >= minPages && pageAdded === 0 && added > 0) break;
        } catch {
          break;
        }
      }
      pagesChecked = Math.max(pagesChecked, bingPages);
    }

    diagnostics.push({
      regionCode: qCfg.regionCode,
      localizedQuery: qCfg.localizedQuery,
      engine: engineUsed,
      status: added > 0 ? "ok" : googleBlocked ? "blocked" : "empty",
      foundCount: added,
      pagesChecked,
      ...(note ? { note } : {}),
    });
  };

  try {
    for (const qCfg of queries) {
      await runSerpQuery(qCfg);
    }

    // 4. Local-TLD boost pass: ensure country regions with <3 local-TLD DTC hits run a targeted site:.tld query
    if (params.productType === "physical") {
      for (const region of params.regions) {
        const tld = PRIMARY_COUNTRY_TLD_BY_REGION[region];
        if (!tld) continue;
        if ((regionLocalCounts.get(region) ?? 0) >= 3) continue;
        if ((regionCounts.get(region) ?? 0) >= maxPerRegion) continue;
        const baseForRegion = params.localizedQueriesByRegion?.[region] || params.query;
        const tldQuery = `site:${tld} ${baseForRegion}`;
        const proto = queries.find((q) => q.regionCode === region);
        if (!proto) continue;
        await runSerpQuery({
          ...proto,
          baseMatchQuery: baseForRegion,
          localizedQuery: tldQuery,
        });
      }
    }
  } finally {
    await Promise.allSettled(
      Array.from(pageCache.values()).map((p) => p.close())
    );
  }

  // Prioritize local-TLD storefronts first within each region so local DTC is always scraped before global .com fallbacks
  candidates.sort((a, b) => {
    if (a.regionCode !== b.regionCode) return 0;
    const aLocal = (() => {
      try {
        return isLocalTldForRegion(new URL(a.url).hostname, a.regionCode) ? 0 : 1;
      } catch {
        return 1;
      }
    })();
    const bLocal = (() => {
      try {
        return isLocalTldForRegion(new URL(b.url).hostname, b.regionCode) ? 0 : 1;
      } catch {
        return 1;
      }
    })();
    return aLocal - bLocal;
  });

  return { candidates, diagnostics };
}
