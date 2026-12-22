import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type BrowserContext } from "playwright";
import { eq } from "drizzle-orm";
import { getDb } from "../src/db/index";
import { runs } from "../src/db/schema";
import {
  REGION_CODES,
  SearchIntelSchema,
  type AutocompleteKeyword,
  type CitedDomainStat,
  type RegionCode,
  type RelatedSearchTerm,
  type SearchIntel,
  type SearchIntelDiagnostic,
  type SearchTrendPoint,
  type SearchTrendSeries,
  type SerpAiSnapshot,
} from "../src/lib/schema";
import {
  ensureRunRawDir,
  installPlaywrightSsrfGuard,
  parseFlagArgs,
  parseLocalizedQueriesFlags,
  parseRegionsList,
  resolveRunDir,
  safeFetchText,
  sanitizeUntrustedText,
  searchWebIndexWithFallback,
  searchWebIndexWithPlaywright,
  slugifyQuery,
  writeJsonPretty,
} from "./lib/run-utils";
import { isIndependentStorefrontUrl } from "./lib/serp-discovery";

interface RegionSearchConfig {
  regionCode: RegionCode;
  hl: string;
  gl: string;
  mkt: string;
  kl: string;
  acceptLang: string;
  amazon?: { domain: string; mid: string };
  modifiers: string[];
}

const REGION_SEARCH_CONFIGS: Record<RegionCode, RegionSearchConfig> = {
  RO: {
    regionCode: "RO",
    hl: "ro",
    gl: "RO",
    mkt: "ro-RO",
    kl: "ro-ro",
    acceptLang: "ro-RO,ro;q=0.9,en;q=0.7",
    modifiers: ["", "pret", "pareri", "cel mai bun", "vs", "alternativa"],
  },
  DE: {
    regionCode: "DE",
    hl: "de",
    gl: "DE",
    mkt: "de-DE",
    kl: "de-de",
    acceptLang: "de-DE,de;q=0.9,en;q=0.7",
    amazon: { domain: "completion.amazon.de", mid: "A1PA6795UKMFR9" },
    modifiers: ["", "test", "beste", "erfahrung", "vs", "alternative"],
  },
  FR: {
    regionCode: "FR",
    hl: "fr",
    gl: "FR",
    mkt: "fr-FR",
    kl: "fr-fr",
    acceptLang: "fr-FR,fr;q=0.9,en;q=0.7",
    amazon: { domain: "completion.amazon.fr", mid: "A13V1IB3VIYZZH" },
    modifiers: ["", "avis", "meilleur", "prix", "vs", "comment"],
  },
  IT: {
    regionCode: "IT",
    hl: "it",
    gl: "IT",
    mkt: "it-IT",
    kl: "it-it",
    acceptLang: "it-IT,it;q=0.9,en;q=0.7",
    amazon: { domain: "completion.amazon.it", mid: "APJ6JRA9NG5V4" },
    modifiers: ["", "migliore", "recensioni", "prezzo", "vs", "come"],
  },
  ES: {
    regionCode: "ES",
    hl: "es",
    gl: "ES",
    mkt: "es-ES",
    kl: "es-es",
    acceptLang: "es-ES,es;q=0.9,en;q=0.7",
    amazon: { domain: "completion.amazon.es", mid: "A1RKKUPIHCS9HS" },
    modifiers: ["", "mejor", "opiniones", "precio", "vs", "como"],
  },
  US: {
    regionCode: "US",
    hl: "en",
    gl: "US",
    mkt: "en-US",
    kl: "us-en",
    acceptLang: "en-US,en;q=0.9",
    amazon: { domain: "completion.amazon.com", mid: "ATVPDKIKX0DER" },
    modifiers: ["", "best", "review", "vs", "alternative", "how to"],
  },
};

const MARKETPLACE_DOMAINS = [
  "amazon.",
  "ebay.",
  "etsy.",
  "walmart.",
  "emag.",
  "compari.",
  "altex.",
  "trendyol.",
  "idealo.",
  "allegro.",
  "bol.com",
  "aliexpress.",
  "temu.",
  "cdiscount.",
  "fnac.",
  "leroymerlin.",
  "decathlon.",
  "ikea.",
];

const COMMUNITY_DOMAINS = [
  "reddit.com",
  "youtube.com",
  "youtu.be",
  "tiktok.com",
  "pinterest.",
  "quora.com",
  "instagram.com",
  "facebook.com",
  "x.com",
  "twitter.com",
  "forum",
  "trustpilot.",
];

const EDITORIAL_HINTS = [
  "wirecutter",
  "techradar",
  "cnet",
  "forbes",
  "nytimes",
  "theverge",
  "bikeradar",
  "cyclingnews",
  "cyclingweekly",
  "review",
  "guide",
  "blog",
  "magazin",
  "wikipedia.org",
  "goodhousekeeping",
  "gearpatrol",
  "outdoorgearlab",
];

function classifyDomainChannel(urlStr: string): "marketplace" | "dtc" | "community" | "editorial" {
  try {
    const host = new URL(urlStr).hostname.replace(/^www\./, "").toLowerCase();
    if (MARKETPLACE_DOMAINS.some((d) => host.includes(d))) return "marketplace";
    if (COMMUNITY_DOMAINS.some((d) => host.includes(d))) return "community";
    if (EDITORIAL_HINTS.some((d) => host.includes(d))) return "editorial";
    if (isIndependentStorefrontUrl(urlStr)) return "dtc";
    return "editorial";
  } catch {
    return "editorial";
  }
}

function classifyKeywordIntent(
  kw: string
): "commercial" | "transactional" | "informational" | "comparison" {
  const lower = kw.toLowerCase();
  if (/\b(vs|versus|or|oder|sau|alternativ|compare|vergleich|comparatif|confronto|comparativa)\b/.test(lower)) {
    return "comparison";
  }
  if (/\b(buy|price|cheap|shop|order|sale|deal|pret|cumpara|kaufen|preis|prix|acheter|prezzo|comprare|precio|comprar|amazon|emag|etsy|ikea|near me)\b/.test(lower)) {
    return "transactional";
  }
  if (/\b(how|what|why|when|diy|build|make|install|mount|plan|ideas|cum|ce|de ce|wie|was|comment|pourquoi|come|como|que)\b/.test(lower)) {
    return "informational";
  }
  return "commercial";
}

function isQuestionStylePrompt(kw: string): boolean {
  const lower = kw.trim().toLowerCase();
  return (
    lower.endsWith("?") ||
    /^(how|what|why|which|where|when|is|are|can|does|should|best|cum|ce|care|unde|wie|welche|was|comment|quel|come|quale|como|cual)\b/.test(
      lower
    ) ||
    /\b(vs|versus|worth it|alternative|for apartment|for renters|for small)\b/.test(lower)
  );
}

function stripTrendsPrefix(text: string): string {
  return text.replace(/^\)\]\}',?\s*/, "").trim();
}

async function fetchGoogleOrYoutubeSuggest(
  seed: string,
  cfg: RegionSearchConfig,
  ds: "" | "yt"
): Promise<string[]> {
  const params = new URLSearchParams({
    client: "firefox",
    hl: cfg.hl,
    gl: cfg.gl,
    q: seed,
  });
  if (ds) params.set("ds", ds);
  const url = `https://suggestqueries.google.com/complete/search?${params.toString()}`;
  const res = await safeFetchText(url, 8000, cfg.acceptLang);
  if (!res.ok || !res.text) return [];
  try {
    const json = JSON.parse(res.text);
    if (Array.isArray(json) && Array.isArray(json[1])) {
      return json[1]
        .filter((s: unknown): s is string => typeof s === "string")
        .map((s) => sanitizeUntrustedText(s, 100).trim())
        .filter((s) => s.length >= 2);
    }
  } catch {
    return [];
  }
  return [];
}

async function fetchAmazonSuggest(
  seed: string,
  cfg: RegionSearchConfig
): Promise<string[]> {
  if (!cfg.amazon) return [];
  const params = new URLSearchParams({
    mid: cfg.amazon.mid,
    alias: "aps",
    prefix: seed,
  });
  const url = `https://${cfg.amazon.domain}/api/2017/suggestions?${params.toString()}`;
  const res = await safeFetchText(url, 8000, cfg.acceptLang);
  if (!res.ok || !res.text) return [];
  try {
    const json = JSON.parse(res.text);
    const list = Array.isArray(json?.suggestions) ? json.suggestions : [];
    return list
      .map((s: { value?: unknown }) => (typeof s?.value === "string" ? s.value : ""))
      .map((s: string) => sanitizeUntrustedText(s, 100).trim())
      .filter((s: string) => s.length >= 2);
  } catch {
    return [];
  }
}

async function fetchBingSuggest(
  seed: string,
  cfg: RegionSearchConfig
): Promise<string[]> {
  const params = new URLSearchParams({
    query: seed,
    market: cfg.mkt,
  });
  const url = `https://api.bing.com/osjson.aspx?${params.toString()}`;
  const res = await safeFetchText(url, 8000, cfg.acceptLang);
  if (!res.ok || !res.text) return [];
  try {
    const json = JSON.parse(res.text);
    if (Array.isArray(json) && Array.isArray(json[1])) {
      return json[1]
        .filter((s: unknown): s is string => typeof s === "string")
        .map((s) => sanitizeUntrustedText(s, 100).trim())
        .filter((s) => s.length >= 2);
    }
  } catch {
    return [];
  }
  return [];
}

async function collectAutocompleteForRegion(
  keyword: string,
  cfg: RegionSearchConfig
): Promise<{
  keywords: AutocompleteKeyword[];
  diagnostics: SearchIntelDiagnostic[];
}> {
  const agg = new Map<string, { display: string; sources: Set<string> }>();
  const sourceTotals: Record<string, number> = {
    google: 0,
    youtube: 0,
    bing: 0,
  };
  if (cfg.amazon) sourceTotals[`amazon_${cfg.regionCode.toLowerCase()}`] = 0;

  const record = (source: string, list: string[]) => {
    sourceTotals[source] = (sourceTotals[source] ?? 0) + list.length;
    for (const raw of list) {
      const clean = raw.toLowerCase().replace(/\s+/g, " ").trim();
      if (!clean || clean.length < 3) continue;
      const entry = agg.get(clean) ?? { display: raw.trim(), sources: new Set<string>() };
      entry.sources.add(source);
      agg.set(clean, entry);
    }
  };

  // Query base keyword on all 4 engines + modifiers on Google/YouTube/Amazon
  for (let i = 0; i < cfg.modifiers.length; i++) {
    const mod = cfg.modifiers[i];
    const seed = mod ? `${keyword} ${mod}` : keyword;
    const isBase = i === 0;
    const tasks: Promise<void>[] = [
      fetchGoogleOrYoutubeSuggest(seed, cfg, "").then((r) => record("google", r)),
    ];
    if (i <= 2) {
      tasks.push(fetchGoogleOrYoutubeSuggest(seed, cfg, "yt").then((r) => record("youtube", r)));
    }
    if (cfg.amazon && i <= 2) {
      const amzKey = `amazon_${cfg.regionCode.toLowerCase()}`;
      tasks.push(fetchAmazonSuggest(seed, cfg).then((r) => record(amzKey, r)));
    }
    if (isBase || i === 1) {
      tasks.push(fetchBingSuggest(seed, cfg).then((r) => record("bing", r)));
    }
    await Promise.allSettled(tasks);
  }

  const keywords: AutocompleteKeyword[] = Array.from(agg.values())
    .map((entry) => {
      const sources = Array.from(entry.sources);
      return {
        keyword: entry.display,
        regionCode: cfg.regionCode,
        intent: classifyKeywordIntent(entry.display),
        sources,
        sourceCount: sources.length,
        isQuestionPrompt: isQuestionStylePrompt(entry.display),
      };
    })
    .sort((a, b) => {
      if (b.sourceCount !== a.sourceCount) return b.sourceCount - a.sourceCount;
      if (a.isQuestionPrompt !== b.isQuestionPrompt) return a.isQuestionPrompt ? -1 : 1;
      return a.keyword.localeCompare(b.keyword);
    })
    .slice(0, 35);

  const diagnostics: SearchIntelDiagnostic[] = Object.entries(sourceTotals).map(
    ([src, count]) => ({
      source: `autocomplete_${src}`,
      regionCode: cfg.regionCode,
      status: count > 0 ? "ok" : "empty",
      count,
    })
  );

  return { keywords, diagnostics };
}

async function warmGoogleTrendsCookie(): Promise<string> {
  try {
    const res = await fetch("https://trends.google.com/trends/?geo=US", {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(8000),
    });
    const setCookies =
      typeof res.headers.getSetCookie === "function"
        ? res.headers.getSetCookie()
        : (res.headers.get("set-cookie") ? [res.headers.get("set-cookie")!] : []);
    return setCookies.map((c) => c.split(";")[0]).filter(Boolean).join("; ");
  } catch {
    return "";
  }
}

async function fetchTrendsWithCookie(
  url: string,
  cookie: string,
  acceptLang: string
): Promise<{ ok: boolean; status: number; text: string; blockedReason?: string }> {
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept-Language": acceptLang,
        Accept: "application/json, text/plain, */*",
        Referer: "https://trends.google.com/trends/explore",
        ...(cookie ? { Cookie: cookie } : {}),
      },
      signal: AbortSignal.timeout(10000),
    });
    const text = await res.text();
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        text: "",
        blockedReason: res.status === 429 ? "rate_limited_429" : `http_${res.status}`,
      };
    }
    return { ok: true, status: res.status, text };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      text: "",
      blockedReason: err instanceof Error ? err.message.slice(0, 60) : "fetch_error",
    };
  }
}

async function fetchGoogleTrendsSeries(
  keyword: string,
  cfg: RegionSearchConfig,
  trendsCookie: string
): Promise<SearchTrendSeries> {
  const timeframe = "today 12-m";
  const sourceUrl = `https://trends.google.com/trends/explore?date=${encodeURIComponent(
    timeframe
  )}&geo=${encodeURIComponent(cfg.regionCode)}&q=${encodeURIComponent(keyword)}`;

  try {
    const exploreReq = {
      comparisonItem: [{ keyword, geo: cfg.regionCode, time: timeframe }],
      category: 0,
      property: "",
    };
    const exploreUrl = `https://trends.google.com/trends/api/explore?hl=${encodeURIComponent(
      cfg.hl
    )}&tz=0&req=${encodeURIComponent(JSON.stringify(exploreReq))}`;

    const exploreRes = await fetchTrendsWithCookie(exploreUrl, trendsCookie, cfg.acceptLang);
    if (!exploreRes.ok || exploreRes.status === 429 || exploreRes.status === 403) {
      return {
        regionCode: cfg.regionCode,
        keyword,
        timeframe,
        points: [],
        latestInterest: 0,
        avgInterest: 0,
        peakMonth: null,
        peakValue: 0,
        trendChangePercent: null,
        trendDirection: "unknown",
        relatedTop: [],
        relatedRising: [],
        sourceUrl,
        status: exploreRes.status === 429 || exploreRes.status === 403 ? "blocked" : "error",
        note: `HTTP ${exploreRes.status || 0} ${exploreRes.blockedReason ?? ""}`.trim(),
      };
    }

    const exploreJson = JSON.parse(stripTrendsPrefix(exploreRes.text));
    const widgets: Array<{ id?: string; token?: string; request?: unknown }> =
      Array.isArray(exploreJson?.widgets) ? exploreJson.widgets : [];

    const timelineWidget = widgets.find((w) => w.id === "TIMESERIES");
    const relatedWidget = widgets.find((w) => w.id === "RELATED_QUERIES");

    let points: SearchTrendPoint[] = [];
    if (timelineWidget?.token && timelineWidget?.request) {
      const multiUrl = `https://trends.google.com/trends/api/widgetdata/multiline?hl=${encodeURIComponent(
        cfg.hl
      )}&tz=0&req=${encodeURIComponent(JSON.stringify(timelineWidget.request))}&token=${encodeURIComponent(
        timelineWidget.token
      )}`;
      const multiRes = await fetchTrendsWithCookie(multiUrl, trendsCookie, cfg.acceptLang);
      if (multiRes.ok && multiRes.text) {
        const multiJson = JSON.parse(stripTrendsPrefix(multiRes.text));
        const rawData: Array<{
          formattedTime?: string;
          formattedAxisTime?: string;
          value?: number[];
          hasData?: boolean[];
        }> = Array.isArray(multiJson?.default?.timelineData)
          ? multiJson.default.timelineData
          : [];
        points = rawData
          .filter((d) => Array.isArray(d.value) && typeof d.value[0] === "number")
          .map((d) => ({
            date: String(d.formattedAxisTime || d.formattedTime || ""),
            value: Math.max(0, Math.min(100, Math.round(d.value![0]))),
          }));
      }
    }

    const relatedTop: RelatedSearchTerm[] = [];
    const relatedRising: RelatedSearchTerm[] = [];
    if (relatedWidget?.token && relatedWidget?.request) {
      const relUrl = `https://trends.google.com/trends/api/widgetdata/relatedsearches?hl=${encodeURIComponent(
        cfg.hl
      )}&tz=0&req=${encodeURIComponent(JSON.stringify(relatedWidget.request))}&token=${encodeURIComponent(
        relatedWidget.token
      )}`;
      const relRes = await fetchTrendsWithCookie(relUrl, trendsCookie, cfg.acceptLang);
      if (relRes.ok && relRes.text) {
        const relJson = JSON.parse(stripTrendsPrefix(relRes.text));
        const rankedLists = Array.isArray(relJson?.default?.rankedList)
          ? relJson.default.rankedList
          : [];
        const topList = rankedLists[0]?.rankedKeyword ?? [];
        const risingList = rankedLists[1]?.rankedKeyword ?? [];

        for (const item of topList.slice(0, 10)) {
          if (item?.query) {
            relatedTop.push({
              query: sanitizeUntrustedText(String(item.query), 80),
              value: String(item.formattedValue || item.value || ""),
              isBreakout: false,
            });
          }
        }
        for (const item of risingList.slice(0, 10)) {
          if (item?.query) {
            const valStr = String(item.formattedValue || item.value || "");
            relatedRising.push({
              query: sanitizeUntrustedText(String(item.query), 80),
              value: valStr,
              isBreakout: /breakout/i.test(valStr),
            });
          }
        }
      }
    }

    if (points.length === 0) {
      return {
        regionCode: cfg.regionCode,
        keyword,
        timeframe,
        points: [],
        latestInterest: 0,
        avgInterest: 0,
        peakMonth: null,
        peakValue: 0,
        trendChangePercent: null,
        trendDirection: "unknown",
        relatedTop,
        relatedRising,
        sourceUrl,
        status: "empty",
        note: "Google Trends returned zero timeline points for this query.",
      };
    }

    const avgInterest = Math.round(
      points.reduce((sum, p) => sum + p.value, 0) / points.length
    );
    const latestInterest = points[points.length - 1].value;
    let peak = points[0];
    for (const p of points) {
      if (p.value > peak.value) peak = p;
    }

    // Compare recent 12 weeks vs prior 12 weeks (or first half vs second half)
    const sliceLen = Math.max(4, Math.min(12, Math.floor(points.length / 2)));
    const recentSlice = points.slice(-sliceLen);
    const priorSlice = points.slice(0, sliceLen);
    const recentAvg = recentSlice.reduce((s, p) => s + p.value, 0) / recentSlice.length;
    const priorAvg = priorSlice.reduce((s, p) => s + p.value, 0) / priorSlice.length;
    const trendChangePercent =
      priorAvg > 0 ? Math.round(((recentAvg - priorAvg) / priorAvg) * 1000) / 10 : null;
    const trendDirection: SearchTrendSeries["trendDirection"] =
      trendChangePercent === null
        ? "unknown"
        : trendChangePercent >= 12
          ? "rising"
          : trendChangePercent <= -12
            ? "declining"
            : "stable";

    return {
      regionCode: cfg.regionCode,
      keyword,
      timeframe,
      points,
      latestInterest,
      avgInterest,
      peakMonth: peak.date || null,
      peakValue: peak.value,
      trendChangePercent,
      trendDirection,
      relatedTop,
      relatedRising,
      sourceUrl,
      status: "ok",
    };
  } catch (err) {
    return {
      regionCode: cfg.regionCode,
      keyword,
      timeframe,
      points: [],
      latestInterest: 0,
      avgInterest: 0,
      peakMonth: null,
      peakValue: 0,
      trendChangePercent: null,
      trendDirection: "unknown",
      relatedTop: [],
      relatedRising: [],
      sourceUrl,
      status: "error",
      note: err instanceof Error ? err.message.slice(0, 120) : "trends_error",
    };
  }
}

async function collectSerpAiSnapshot(
  keyword: string,
  cfg: RegionSearchConfig,
  getPwContext: () => Promise<BrowserContext | null>
): Promise<SerpAiSnapshot> {
  let res: {
    ok: boolean;
    engine: string;
    results: Array<{ url: string; title: string; snippet?: string }>;
    blockedReason?: string;
  } = await searchWebIndexWithFallback({
    query: keyword,
    kl: cfg.kl,
    maxResults: 12,
    timeoutMs: 10000,
  });

  if (!res.ok || res.results.length === 0) {
    const ctx = await getPwContext();
    if (ctx) {
      const pwRes = await searchWebIndexWithPlaywright(ctx, {
        query: keyword,
        kl: cfg.kl,
        maxResults: 12,
        timeoutMs: 12000,
      });
      if (pwRes.ok && pwRes.results.length > 0) {
        res = pwRes;
      } else if (pwRes.blockedReason && !res.blockedReason) {
        res.blockedReason = pwRes.blockedReason;
      }
    }
  }

  if (!res.ok || res.results.length === 0) {
    return {
      keyword,
      regionCode: cfg.regionCode,
      engine: res.engine || "none",
      totalResultsSampled: 0,
      marketplaceSharePercent: 0,
      dtcSharePercent: 0,
      communitySharePercent: 0,
      editorialSharePercent: 0,
      hasAnswerBoxOrAiOverview: false,
      citedDomains: [],
      peopleAlsoAsk: [],
      topUrls: [],
      status: res.blockedReason ? "blocked" : "empty",
      note: res.blockedReason || "No public SERP results returned",
    };
  }

  let mp = 0;
  let dtc = 0;
  let comm = 0;
  let edit = 0;
  const domainMap = new Map<
    string,
    { count: number; channel: "marketplace" | "dtc" | "community" | "editorial" }
  >();
  const topUrls: string[] = [];
  const questionSnippets = new Set<string>();

  for (const r of res.results) {
    if (!r.url.startsWith("http")) continue;
    topUrls.push(r.url);
    const channel = classifyDomainChannel(r.url);
    if (channel === "marketplace") mp++;
    else if (channel === "dtc") dtc++;
    else if (channel === "community") comm++;
    else edit++;

    try {
      const domain = new URL(r.url).hostname.replace(/^www\./, "").toLowerCase();
      const prev = domainMap.get(domain) ?? { count: 0, channel };
      prev.count++;
      domainMap.set(domain, prev);
    } catch {
      // Ignore malformed host
    }

    if (r.title && (r.title.includes("?") || isQuestionStylePrompt(r.title))) {
      questionSnippets.add(sanitizeUntrustedText(r.title, 120));
    }
  }

  const total = Math.max(1, mp + dtc + comm + edit);
  const citedDomains: CitedDomainStat[] = Array.from(domainMap.entries())
    .map(([domain, info]) => ({ domain, count: info.count, channel: info.channel }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  return {
    keyword,
    regionCode: cfg.regionCode,
    engine: res.engine,
    totalResultsSampled: mp + dtc + comm + edit,
    marketplaceSharePercent: Math.round((mp / total) * 1000) / 10,
    dtcSharePercent: Math.round((dtc / total) * 1000) / 10,
    communitySharePercent: Math.round((comm / total) * 1000) / 10,
    editorialSharePercent: Math.round((edit / total) * 1000) / 10,
    hasAnswerBoxOrAiOverview: false,
    citedDomains,
    peopleAlsoAsk: Array.from(questionSnippets).slice(0, 8),
    topUrls: topUrls.slice(0, 10),
    status: "ok",
  };
}

async function main() {
  const flags = parseFlagArgs(process.argv.slice(2));
  const shouldCommit = flags.commit === "true" || flags.commit === "1";

  let runId = flags.runId || "";
  let query = flags.query || "";
  let regions: RegionCode[] = parseRegionsList(flags.regions);
  let localizedOverrides = parseLocalizedQueriesFlags(flags);

  if (runId) {
    const runDir = resolveRunDir(runId);
    const manifestPath = path.join(runDir, "manifest.json");
    if (fs.existsSync(manifestPath)) {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      if (!query) query = manifest.query || "";
      if (!flags.regions && Array.isArray(manifest.regions) && manifest.regions.length > 0) {
        regions = manifest.regions.filter((r: string): r is RegionCode =>
          (REGION_CODES as readonly string[]).includes(r)
        );
      }
      if (manifest.localizedQueries && typeof manifest.localizedQueries === "object") {
        localizedOverrides = { ...manifest.localizedQueries, ...localizedOverrides };
      }
    }
  }

  if (!query) {
    console.error(
      'Usage: npx tsx scripts/scrape_search_trends.ts --runId <runId> [--query "<q>"] [--regions RO,DE,FR,IT,ES,US] [--commit true]'
    );
    process.exit(1);
  }
  if (!runId) {
    runId = `run_${slugifyQuery(query).slice(0, 24)}_${Date.now()}`;
  }

  const rawDir = ensureRunRawDir(runId);
  const queriesUsed: Record<string, string> = {};
  const trends: SearchTrendSeries[] = [];
  const allAutocomplete: AutocompleteKeyword[] = [];
  const serpAiSnapshots: SerpAiSnapshot[] = [];
  const diagnostics: SearchIntelDiagnostic[] = [];

  const trendsCookie = await warmGoogleTrendsCookie();
  let pwBrowser: Browser | null = null;
  let pwContext: BrowserContext | null = null;
  let pwInitFailed = false;
  const getPwContext = async (): Promise<BrowserContext | null> => {
    if (pwContext) return pwContext;
    if (pwInitFailed) return null;
    try {
      try {
        pwBrowser = await chromium.launch({
          channel: "chrome",
          headless: true,
          args: ["--disable-blink-features=AutomationControlled"],
        });
      } catch {
        pwBrowser = await chromium.launch({
          headless: true,
          args: ["--disable-blink-features=AutomationControlled"],
        });
      }
      pwContext = await pwBrowser.newContext({
        userAgent:
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        viewport: { width: 1280, height: 800 },
        locale: "en-US",
      });
      await installPlaywrightSsrfGuard(pwContext);
      return pwContext;
    } catch {
      pwInitFailed = true;
      return null;
    }
  };

  try {
    for (const region of regions) {
      const cfg = REGION_SEARCH_CONFIGS[region];
      const regionQuery = localizedOverrides[region] || query;
      queriesUsed[region] = regionQuery;

      // 1. Multi-engine autocomplete mining (Google + YouTube + Amazon + Bing)
      const ac = await collectAutocompleteForRegion(regionQuery, cfg);
      allAutocomplete.push(...ac.keywords);
      diagnostics.push(...ac.diagnostics);

      // 2. Google Trends 12-month interest curve & rising/breakout queries
      const trend = await fetchGoogleTrendsSeries(regionQuery, cfg, trendsCookie);
      trends.push(trend);
      diagnostics.push({
        source: "google_trends",
        regionCode: region,
        status: trend.status,
        count: trend.points.length,
        ...(trend.note ? { note: trend.note } : {}),
      });
      await new Promise((r) => setTimeout(r, 450));

      // 3. Public SERP citation share-of-voice & question extraction (with Playwright fallback)
      const serp = await collectSerpAiSnapshot(regionQuery, cfg, getPwContext);
      serpAiSnapshots.push(serp);
      diagnostics.push({
        source: `serp_citations_${serp.engine}`,
        regionCode: region,
        status: serp.status,
        count: serp.totalResultsSampled,
        ...(serp.note ? { note: serp.note } : {}),
      });
    }
  } finally {
    if (pwContext) await (pwContext as BrowserContext).close().catch(() => {});
    if (pwBrowser) await (pwBrowser as Browser).close().catch(() => {});
  }

  const okTrendsCount = trends.filter((t) => t.status === "ok").length;
  const okSerpCount = serpAiSnapshots.filter((s) => s.status === "ok").length;
  const uniqueSources = new Set(allAutocomplete.flatMap((k) => k.sources));
  const sourceUrls = Array.from(
    new Set([
      ...trends.filter((t) => t.status === "ok").map((t) => t.sourceUrl),
      ...serpAiSnapshots.flatMap((s) => s.topUrls),
    ])
  ).slice(0, 12);

  const hasVerifiedData =
    okTrendsCount > 0 || allAutocomplete.length > 0 || okSerpCount > 0;
  const confidence =
    okTrendsCount > 0 && uniqueSources.size >= 2
      ? "high"
      : allAutocomplete.length >= 10 || okTrendsCount > 0 || okSerpCount > 0
        ? "medium"
        : "low";

  const payload: SearchIntel = SearchIntelSchema.parse({
    collectedAt: new Date().toISOString(),
    queriesUsed,
    trends,
    autocompleteKeywords: allAutocomplete,
    serpAiSnapshots,
    diagnostics,
    provenance: {
      dataType: hasVerifiedData ? "verified" : "estimated",
      confidence,
      sourceUrls,
      quotes: [],
      formula:
        "Cross-engine consensus count across Google/YouTube/Amazon/Bing Suggest; Google Trends relative index 0–100; SERP domain share = channelCount / totalSampled.",
      methodology: `Collected ${allAutocomplete.length} real autocomplete terms from ${uniqueSources.size} engine(s), ${okTrendsCount}/${trends.length} Google Trends 12-month series, and ${okSerpCount}/${serpAiSnapshots.length} SERP citation snapshots. Note: relative 0–100 trend index is verified; absolute monthly Google search volumes are not publicly exposed without a paid keyword API and remain estimated.`,
      sampleSize: allAutocomplete.length + okTrendsCount + okSerpCount,
    },
  });

  const outPath = path.join(rawDir, "search_trends.json");
  writeJsonPretty(outPath, payload);

  if (shouldCommit) {
    const { db } = getDb();
    db.update(runs)
      .set({
        searchIntelJson: JSON.stringify(payload),
        updatedAt: new Date().toISOString(),
      })
      .where(eq(runs.id, runId))
      .run();
  }

  console.log(
    JSON.stringify(
      {
        searchTrendsFile: path.relative(process.cwd(), outPath),
        committedToDb: shouldCommit,
        regions,
        autocompleteCount: allAutocomplete.length,
        uniqueEngines: Array.from(uniqueSources),
        trendsOk: okTrendsCount,
        trendsTotal: trends.length,
        serpOk: okSerpCount,
        confidence: payload.provenance.confidence,
        dataType: payload.provenance.dataType,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("[scrape_search_trends] Failed:", err);
  process.exit(1);
});
