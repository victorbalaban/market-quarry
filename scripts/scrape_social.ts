import { execFileSync } from "node:child_process";
import path from "node:path";
import { chromium, type Browser, type BrowserContext } from "playwright";
import type { QuoteEvidence, RegionCode, SocialSignalItem } from "../src/lib/schema";
import {
  detectAntiBotOrCaptcha,
  detectProductType,
  detectRegion,
  ensureRunRawDir,
  installPlaywrightSsrfGuard,
  isPublicHttpUrl,
  parseFlagArgs,
  parseLocalizedQueriesFlags,
  parseRegionsList,
  recordRunStage,
  safeFetchText,
  sanitizeUntrustedText,
  searchWebIndexWithFallback,
  searchWebIndexWithPlaywright,
  slugifyQuery,
  writeJsonPretty,
  type MarketRegion,
  type SearchIndexResult,
} from "./lib/run-utils";

const DEFAULT_LIMIT_PER_PLATFORM = 15;

interface SocialDiagnostic {
  source: string;
  status: "ok" | "rate_limited" | "fallback" | "empty" | "error";
  count: number;
  note?: string;
}

class SharedSearchBrowser {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private initFailed = false;

  async getContext(): Promise<BrowserContext | null> {
    if (this.context) return this.context;
    if (this.initFailed) return null;
    try {
      try {
        this.browser = await chromium.launch({
          channel: "chrome",
          headless: true,
          args: ["--disable-blink-features=AutomationControlled"],
        });
      } catch {
        this.browser = await chromium.launch({
          headless: true,
          args: ["--disable-blink-features=AutomationControlled"],
        });
      }
      this.context = await this.browser.newContext({
        userAgent:
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        viewport: { width: 1280, height: 800 },
        locale: "en-US",
      });
      await installPlaywrightSsrfGuard(this.context);
      return this.context;
    } catch {
      this.initFailed = true;
      return null;
    }
  }

  async close(): Promise<void> {
    if (this.context) await this.context.close().catch(() => {});
    if (this.browser) await this.browser.close().catch(() => {});
    this.context = null;
    this.browser = null;
  }
}

async function searchWithFetchThenPlaywright(
  sharedBrowser: SharedSearchBrowser,
  params: {
    query: string;
    kl?: string;
    maxResults: number;
    timeoutMs?: number;
  }
): Promise<{
  ok: boolean;
  engine: string;
  results: SearchIndexResult[];
  blockedReason?: string;
}> {
  const fetchRes = await searchWebIndexWithFallback({
    query: params.query,
    kl: params.kl,
    maxResults: params.maxResults,
    timeoutMs: params.timeoutMs ?? 12000,
  });
  if (fetchRes.ok && fetchRes.results.length > 0) {
    return fetchRes;
  }

  const ctx = await sharedBrowser.getContext();
  if (!ctx) {
    return fetchRes;
  }

  const pwRes = await searchWebIndexWithPlaywright(ctx, {
    query: params.query,
    kl: params.kl,
    maxResults: params.maxResults,
    timeoutMs: params.timeoutMs ?? 14000,
  });
  if (pwRes.ok && pwRes.results.length > 0) {
    return pwRes;
  }

  return {
    ok: false,
    engine: "none",
    results: [],
    blockedReason: `${fetchRes.blockedReason || "fetch_failed"} | ${pwRes.blockedReason || "pw_failed"}`,
  };
}

function normalizeUrlKey(raw: string): string {
  try {
    const u = new URL(raw);
    u.hash = "";
    for (const p of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "ref", "fbclid", "igshid"]) {
      u.searchParams.delete(p);
    }
    return u.toString().replace(/\/$/, "").toLowerCase();
  } catch {
    return raw.trim().toLowerCase();
  }
}

function hasYtDlp(): boolean {
  try {
    execFileSync("which", ["yt-dlp"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function regionKl(region: MarketRegion): string | undefined {
  switch (region) {
    case "ro":
      return "ro-ro";
    case "de":
      return "de-de";
    case "fr":
      return "fr-fr";
    case "it":
      return "it-it";
    case "es":
      return "es-es";
    case "us":
      return "us-en";
    default:
      return undefined;
  }
}

function regionToQuery(
  region: MarketRegion,
  baseQuery: string,
  localizedQueries: Partial<Record<RegionCode, string>>
): string {
  switch (region) {
    case "ro":
      return localizedQueries.RO || baseQuery;
    case "de":
      return localizedQueries.DE || baseQuery;
    case "fr":
      return localizedQueries.FR || baseQuery;
    case "it":
      return localizedQueries.IT || baseQuery;
    case "es":
      return localizedQueries.ES || baseQuery;
    case "us":
      return localizedQueries.US || baseQuery;
    default:
      return localizedQueries.US || baseQuery;
  }
}

function detectSentiment(text: string): "negative" | "mixed" | "positive" {
  if (/issue|problem|hate|broken|leak|slow|expensive|fail|worst|scratch|wobbl|return|bad|poor|cheap|break|crack/i.test(text)) {
    return "negative";
  }
  if (/love|great|best|solid|recommend|sturdy|perfect|easy|amazing|worth|quality/i.test(text)) {
    return "positive";
  }
  return "mixed";
}

function inferYoutubeSuffix(region: MarketRegion): string {
  switch (region) {
    case "ro":
      return "pareri";
    case "de":
      return "test erfahrung";
    case "fr":
      return "avis test";
    case "it":
      return "recensione";
    case "es":
      return "reseña opinion";
    default:
      return "review";
  }
}

function parseYouTubeViews(text: string): number {
  const m = text.replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*([KMB])?/i);
  if (!m) return 0;
  const num = Number(m[1]);
  const suffix = (m[2] || "").toUpperCase();
  if (suffix === "K") return Math.round(num * 1000);
  if (suffix === "M") return Math.round(num * 1_000_000);
  if (suffix === "B") return Math.round(num * 1_000_000_000);
  return Math.round(num);
}

function parseRelativePublishDate(raw: string | undefined): string {
  const fallback = new Date().toISOString().slice(0, 10);
  if (!raw) return fallback;
  const lower = raw.toLowerCase();
  const m = lower.match(/(\d+)\s*(second|sec|minute|min|hour|day|week|month|year|zi|zile|saptaman|lun|an)/i);
  if (!m) return fallback;
  const n = Number(m[1]);
  const unit = m[2];
  const d = new Date();
  if (unit.startsWith("year") || unit.startsWith("an")) d.setFullYear(d.getFullYear() - n);
  else if (unit.startsWith("month") || unit.startsWith("lun")) d.setMonth(d.getMonth() - n);
  else if (unit.startsWith("week") || unit.startsWith("sapt")) d.setDate(d.getDate() - n * 7);
  else if (unit.startsWith("day") || unit.startsWith("zi")) d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}

async function fetchYouTubeForQuery(
  searchQuery: string,
  maxItems: number,
  useYtDlp: boolean
): Promise<{
  signals: SocialSignalItem[];
  mode: "ytdlp" | "html" | "error";
  note?: string;
}> {
  if (useYtDlp) {
    try {
      const stdout = execFileSync(
        "yt-dlp",
        [
          "--dump-json",
          "--flat-playlist",
          "--no-warnings",
          `ytsearch${maxItems}:${searchQuery}`,
        ],
        { encoding: "utf8", timeout: 25000 }
      );
      const lines = stdout
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line));

      const signals: SocialSignalItem[] = lines.slice(0, maxItems).map((v, i) => {
        const videoUrl =
          v.url && String(v.url).startsWith("http")
            ? String(v.url)
            : `https://www.youtube.com/watch?v=${v.id}`;
        const title = sanitizeUntrustedText(String(v.title || "YouTube Review"), 200);
        const author = sanitizeUntrustedText(
          String(v.uploader || v.channel || "YouTube Creator"),
          80
        );
        const publishedAt = v.upload_date
          ? `${String(v.upload_date).slice(0, 4)}-${String(v.upload_date).slice(4, 6)}-${String(v.upload_date).slice(6, 8)}`
          : new Date().toISOString().slice(0, 10);
        const summary = sanitizeUntrustedText(String(v.description || title), 240);
        return {
          id: `soc_yt_${i}_${String(v.id || i)}`,
          platform: "youtube",
          title,
          author,
          url: videoUrl,
          engagementCount: Number(v.view_count || 0),
          commentCount: Number(v.comment_count || 0),
          publishedAt,
          summary,
          keyHooks: [title],
          quotes: summary
            ? [
                {
                  quote: summary.slice(0, 240),
                  author,
                  platform: "youtube",
                  url: videoUrl,
                  sentiment: detectSentiment(summary),
                  publishedAt,
                },
              ]
            : [],
          dataType: "verified",
          provenance: {
            dataType: "verified",
            confidence: "high",
            sourceUrls: [videoUrl],
            quotes: [],
            methodology: `Extracted via yt-dlp --dump-json (ytsearch${maxItems}).`,
            sampleSize: 1,
          },
        };
      });
      return { signals, mode: "ytdlp" };
    } catch {
      // Fall through to HTML ytInitialData
    }
  }

  const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    searchQuery
  )}`;
  const res = await safeFetchText(searchUrl, 12000);
  if (!res.ok) {
    return {
      signals: [],
      mode: "error",
      note: res.blockedReason || "yt-dlp unavailable and YouTube fetch failed",
    };
  }

  const marker = "var ytInitialData = ";
  const start = res.text.indexOf(marker);
  if (start === -1) {
    return { signals: [], mode: "error", note: "ytInitialData not found" };
  }

  try {
    const after = res.text.slice(start + marker.length);
    const end = after.indexOf(";</script>");
    const data = JSON.parse(after.slice(0, end));
    const sections =
      data?.contents?.twoColumnSearchResultsRenderer?.primaryContents
        ?.sectionListRenderer?.contents ?? [];

    const signals: SocialSignalItem[] = [];
    for (const sec of sections) {
      const items = sec?.itemSectionRenderer?.contents ?? [];
      for (const entry of items) {
        const vr = entry?.videoRenderer;
        if (!vr || !vr.videoId) continue;
        const videoUrl = `https://www.youtube.com/watch?v=${vr.videoId}`;
        const title = sanitizeUntrustedText(
          vr.title?.runs?.map((r: { text: string }) => r.text).join("") ||
            "YouTube Video",
          200
        );
        const author = sanitizeUntrustedText(
          vr.ownerText?.runs?.[0]?.text || "YouTube Creator",
          80
        );
        const viewText = vr.viewCountText?.simpleText || "0";
        const publishedText = vr.publishedTimeText?.simpleText || "";
        const publishedAt = parseRelativePublishDate(publishedText);
        const snippet = sanitizeUntrustedText(
          vr.detailedMetadataSnippets?.[0]?.snippetText?.runs
            ?.map((r: { text: string }) => r.text)
            .join("") || title,
          240
        );

        signals.push({
          id: `soc_yt_${signals.length}_${vr.videoId}`,
          platform: "youtube",
          title,
          author,
          url: videoUrl,
          engagementCount: parseYouTubeViews(viewText),
          commentCount: 0,
          publishedAt,
          summary: snippet.slice(0, 240),
          keyHooks: [title],
          quotes: [
            {
              quote: snippet.slice(0, 240),
              author,
              platform: "youtube",
              url: videoUrl,
              sentiment: detectSentiment(snippet),
              publishedAt,
            },
          ],
          dataType: "verified",
          provenance: {
            dataType: "verified",
            confidence: "medium",
            sourceUrls: [videoUrl],
            quotes: [],
            methodology:
              "Extracted verified video metadata and search snippet from YouTube ytInitialData.",
            sampleSize: 1,
          },
        });

        if (signals.length >= maxItems) break;
      }
      if (signals.length >= maxItems) break;
    }
    return { signals, mode: "html" };
  } catch (err) {
    return {
      signals: [],
      mode: "error",
      note: err instanceof Error ? err.message : "parse_error",
    };
  }
}

async function fetchYouTubeMultiRegion(
  querySpecs: Array<{ region: MarketRegion; query: string }>,
  limit: number
): Promise<{
  signals: SocialSignalItem[];
  diagnostic: SocialDiagnostic;
}> {
  const useYtDlp = hasYtDlp();
  const seen = new Set<string>();
  const merged: SocialSignalItem[] = [];
  const modes = new Set<string>();
  const errors: string[] = [];

  const perQuery = Math.max(
    6,
    Math.min(limit, Math.ceil((limit * 1.4) / Math.max(1, querySpecs.length)))
  );

  for (const spec of querySpecs) {
    if (merged.length >= limit) break;
    const suffix = inferYoutubeSuffix(spec.region);
    const fullQuery = /\b(review|pareri|recenzie|erfahrung|avis|reseña)\b/i.test(
      spec.query
    )
      ? spec.query
      : `${spec.query} ${suffix}`;
    const res = await fetchYouTubeForQuery(
      fullQuery,
      Math.max(perQuery, limit - merged.length),
      useYtDlp
    );
    if (res.mode === "error" && res.note) {
      errors.push(`${spec.region}:${res.note}`);
    } else {
      modes.add(res.mode);
    }
    for (const sig of res.signals) {
      const key = normalizeUrlKey(sig.url);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push({
        ...sig,
        id: `soc_yt_${merged.length}_${slugifyQuery(sig.id).slice(0, 20)}`,
      });
      if (merged.length >= limit) break;
    }
  }

  return {
    signals: merged,
    diagnostic: {
      source: modes.has("ytdlp") ? "youtube_ytdlp" : "youtube_html_fallback",
      status:
        merged.length > 0
          ? modes.has("ytdlp")
            ? "ok"
            : "fallback"
          : errors.length > 0
            ? "error"
            : "empty",
      count: merged.length,
      note:
        modes.has("ytdlp")
          ? `yt-dlp across ${querySpecs.length} region query(ies); limit=${limit}`
          : errors.length > 0
            ? `ytInitialData fallback (yt-dlp not installed); errors=${errors.join(", ")}`
            : `Used ytInitialData fallback across ${querySpecs.length} region query(ies); limit=${limit}`,
    },
  };
}

async function fetchRedditJson(
  query: string,
  region: MarketRegion,
  limit: number
): Promise<{
  ok: boolean;
  signals: SocialSignalItem[];
  rawQuotes: QuoteEvidence[];
  note?: string;
}> {
  const hosts = ["www.reddit.com", "old.reddit.com"];
  let lastNote = "reddit_unavailable";
  for (const host of hosts) {
    const searchUrl = `https://${host}/search.json?q=${encodeURIComponent(
      region === "ro" ? `${query} Romania OR pareri` : query
    )}&sort=relevance&t=all&limit=${Math.min(25, Math.max(limit, 15))}`;
    const res = await safeFetchText(searchUrl, 12000);
    if (!res.ok) {
      lastNote = `${host}:${res.blockedReason || "blocked"}`;
      continue;
    }
    try {
      const parsed = JSON.parse(res.text);
      const children: Array<{ data: Record<string, unknown> }> =
        parsed?.data?.children ?? [];
      const topPosts = children
        .map((c) => c.data)
        .filter((d) => d && typeof d.title === "string" && typeof d.permalink === "string")
        .slice(0, limit);

      const signals: SocialSignalItem[] = [];
      const rawQuotes: QuoteEvidence[] = [];

      for (let i = 0; i < topPosts.length; i++) {
        const post = topPosts[i];
        const permalink = String(post.permalink);
        const threadUrl = `https://www.reddit.com${permalink}`;
        const title = sanitizeUntrustedText(String(post.title), 200);
        const author = `u/${sanitizeUntrustedText(String(post.author || "redditor"), 60)}`;
        const score = Number(post.score || 0);
        const numComments = Number(post.num_comments || 0);
        const createdUtc = Number(post.created_utc || 0);
        const publishedAt = createdUtc
          ? new Date(createdUtc * 1000).toISOString().slice(0, 10)
          : new Date().toISOString().slice(0, 10);
        const selfText = String(post.selftext || "").trim();

        const threadQuotes: QuoteEvidence[] = [];
        if (i < 5) {
          const commentsRes = await safeFetchText(
            `https://${host}${permalink}.json?limit=15&sort=top`,
            10000
          );
          if (commentsRes.ok) {
            try {
              const threadJson = JSON.parse(commentsRes.text);
              const commentNodes = threadJson?.[1]?.data?.children ?? [];
              for (const cNode of commentNodes) {
                const cData = cNode?.data;
                if (!cData || typeof cData.body !== "string") continue;
                const body = cData.body.replace(/\s+/g, " ").trim();
                if (body.length < 25 || body === "[deleted]" || body === "[removed]") {
                  continue;
                }
                const q: QuoteEvidence = {
                  quote: sanitizeUntrustedText(body, 280),
                  author: `u/${sanitizeUntrustedText(String(cData.author || "commenter"), 60)}`,
                  platform: "reddit",
                  url: threadUrl,
                  sentiment: detectSentiment(body),
                  publishedAt,
                };
                threadQuotes.push(q);
                rawQuotes.push(q);
                if (threadQuotes.length >= 4) break;
              }
            } catch {
              // Skip malformed comment JSON
            }
          }
        }

        if (threadQuotes.length === 0 && selfText.length >= 25) {
          const q: QuoteEvidence = {
            quote: sanitizeUntrustedText(selfText.replace(/\s+/g, " "), 280),
            author,
            platform: "reddit",
            url: threadUrl,
            sentiment: detectSentiment(selfText),
            publishedAt,
          };
          threadQuotes.push(q);
          rawQuotes.push(q);
        }

        signals.push({
          id: `soc_reddit_${i}_${slugifyQuery(title).slice(0, 20)}`,
          platform: "reddit",
          title,
          author,
          url: threadUrl,
          engagementCount: Math.max(0, Math.round(score)),
          commentCount: Math.max(0, Math.round(numComments)),
          publishedAt,
          summary:
            selfText.length > 0
              ? sanitizeUntrustedText(selfText.replace(/\s+/g, " "), 240)
              : `Reddit discussion in r/${String(post.subreddit || "community")} with ${numComments} comments.`,
          keyHooks: threadQuotes.slice(0, 2).map((q) => q.quote.slice(0, 140)),
          quotes: threadQuotes,
          dataType: "verified",
          provenance: {
            dataType: "verified",
            confidence: "high",
            sourceUrls: [threadUrl],
            quotes: threadQuotes,
            methodology: `Fetched public Reddit JSON endpoint (${host}).`,
            sampleSize: Math.max(1, threadQuotes.length),
          },
        });
      }

      if (signals.length > 0) {
        return { ok: true, signals, rawQuotes, note: host };
      }
      lastNote = `${host}:empty`;
    } catch (err) {
      lastNote = `${host}:${err instanceof Error ? err.message : "parse_error"}`;
    }
  }
  return { ok: false, signals: [], rawQuotes: [], note: lastNote };
}

async function fetchRedditMultiRegion(
  sharedBrowser: SharedSearchBrowser,
  querySpecs: Array<{ region: MarketRegion; query: string }>,
  limit: number
): Promise<{
  signals: SocialSignalItem[];
  rawQuotes: QuoteEvidence[];
  diagnostic: SocialDiagnostic;
}> {
  const seen = new Set<string>();
  const signals: SocialSignalItem[] = [];
  const rawQuotes: QuoteEvidence[] = [];
  const notes: string[] = [];
  let usedFallback = false;

  // Try direct JSON first on the primary global/US query (or first query)
  const primarySpec =
    querySpecs.find((s) => s.region === "us" || s.region === "global") || querySpecs[0];
  if (primarySpec) {
    const jsonRes = await fetchRedditJson(primarySpec.query, primarySpec.region, limit);
    if (jsonRes.ok) {
      for (const s of jsonRes.signals) {
        const key = normalizeUrlKey(s.url);
        if (seen.has(key)) continue;
        seen.add(key);
        signals.push(s);
        if (signals.length >= limit) break;
      }
      rawQuotes.push(...jsonRes.rawQuotes);
      notes.push(`reddit_json:${jsonRes.note}`);
    } else if (jsonRes.note) {
      notes.push(jsonRes.note);
    }
  }

  // Fill remaining slots via search fallback (fetch -> Playwright)
  if (signals.length < limit) {
    const fallbackSpecs =
      querySpecs.length > 1 ? querySpecs.slice(0, 3) : querySpecs;
    for (const spec of fallbackSpecs) {
      if (signals.length >= limit) break;
      const regionalQuery =
        spec.region === "ro"
          ? `(site:reddit.com/r/Romania OR site:reddit.com/r/CasualRO OR site:reddit.com) ${spec.query}`
          : spec.region === "de"
            ? `(site:reddit.com/r/de OR site:reddit.com/r/Kaufberatung OR site:reddit.com) ${spec.query}`
            : spec.region === "fr"
              ? `(site:reddit.com/r/france OR site:reddit.com) ${spec.query}`
              : spec.region === "it"
                ? `(site:reddit.com/r/italy OR site:reddit.com) ${spec.query}`
                : spec.region === "es"
                  ? `(site:reddit.com/r/spain OR site:reddit.com) ${spec.query}`
                  : `site:reddit.com ${spec.query}`;

      const searchRes = await searchWithFetchThenPlaywright(sharedBrowser, {
        query: regionalQuery,
        kl: regionKl(spec.region),
        maxResults: limit,
        timeoutMs: 12000,
      });

      if (!searchRes.ok) {
        notes.push(`${spec.region}:${searchRes.blockedReason || "blocked"}`);
        continue;
      }
      usedFallback = true;
      notes.push(`${spec.region}:${searchRes.engine}`);

      for (const hit of searchRes.results) {
        if (signals.length >= limit) break;
        if (!isPublicHttpUrl(hit.url)) continue;
        let parsedHost = "";
        try {
          parsedHost = new URL(hit.url).hostname.toLowerCase();
        } catch {
          continue;
        }
        if (!(parsedHost === "reddit.com" || parsedHost.endsWith(".reddit.com"))) {
          continue;
        }
        if (!hit.url.includes("/comments/")) {
          continue;
        }
        if (!isRelevantSocialHit(hit.title, hit.snippet, hit.url, [spec.query, ...querySpecs.map((s) => s.query)])) {
          continue;
        }
        const key = normalizeUrlKey(hit.url);
        if (seen.has(key)) continue;
        seen.add(key);

        const title = sanitizeUntrustedText(hit.title, 200);
        const snippet = sanitizeUntrustedText(hit.snippet, 320);
        const subMatch = hit.url.match(/reddit\.com\/r\/([^/]+)/);
        const subLabel = subMatch ? `r/${subMatch[1]}` : "reddit";
        const today = new Date().toISOString().slice(0, 10);

        const quotes: QuoteEvidence[] = snippet
          ? [
              {
                quote: snippet.slice(0, 260),
                author: subLabel,
                platform: "reddit",
                url: hit.url,
                sentiment: detectSentiment(snippet),
                publishedAt: today,
              },
            ]
          : [];
        rawQuotes.push(...quotes);

        signals.push({
          id: `soc_reddit_fb_${signals.length}_${slugifyQuery(title).slice(0, 20)}`,
          platform: "reddit",
          title,
          author: subLabel,
          url: hit.url,
          engagementCount: 0,
          commentCount: 0,
          publishedAt: today,
          summary: snippet || title,
          keyHooks: snippet ? [snippet.slice(0, 140)] : [title.slice(0, 140)],
          quotes,
          dataType: "verified",
          provenance: {
            dataType: "verified",
            confidence: "medium",
            sourceUrls: [hit.url],
            quotes,
            methodology: `Collected verified Reddit thread URLs and excerpts via ${searchRes.engine} fallback.`,
            sampleSize: Math.max(1, quotes.length),
          },
        });
      }
    }
  }

  return {
    signals,
    rawQuotes,
    diagnostic: {
      source: usedFallback ? "reddit_search_fallback" : "reddit_json",
      status:
        signals.length > 0
          ? usedFallback
            ? "fallback"
            : "ok"
          : notes.some((n) => n.includes("429") || n.includes("202"))
            ? "rate_limited"
            : "empty",
      count: signals.length,
      note: notes.join(" | "),
    },
  };
}

const SOCIAL_STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "that",
  "this",
  "are",
  "was",
  "but",
  "not",
  "you",
  "your",
  "our",
  "can",
  "all",
  "best",
  "top",
  "review",
  "reviews",
  "forum",
  "community",
  "discussion",
  "thread",
  "pareri",
  "pentru",
  "din",
  "sau",
  "care",
  "cum",
  "pret",
  "site",
  "com",
  "org",
  "net",
  "der",
  "die",
  "das",
  "und",
  "fur",
  "mit",
  "les",
  "des",
  "pour",
  "dans",
  "una",
  "del",
  "los",
  "las",
  "con",
  "por",
  "para",
]);

/**
 * Domain-agnostic product modifiers & generic retail descriptors.
 * Matching these alone (e.g. "suport cani din lemn" or "SHEIN accesorii")
 * produces false positives when the core subject noun is absent.
 */
const GENERIC_MODIFIER_TOKENS = new Set([
  // EN
  "support",
  "supports",
  "holder",
  "holders",
  "stand",
  "stands",
  "rack",
  "racks",
  "mount",
  "mounts",
  "mounted",
  "wall",
  "floor",
  "ceiling",
  "wood",
  "wooden",
  "timber",
  "oak",
  "birch",
  "bamboo",
  "metal",
  "steel",
  "aluminum",
  "accessory",
  "accessories",
  "storage",
  "organizer",
  "shelf",
  "hook",
  "hanger",
  "home",
  "indoor",
  "outdoor",
  "garage",
  "apartment",
  "mini",
  "pro",
  "set",
  "kit",
  "pack",
  "smart",
  "design",
  "modern",
  "diy",
  "custom",
  "handmade",
  "price",
  "buy",
  "cheap",
  "ideas",
  "decor",
  // RO
  "suport",
  "suporturi",
  "lemn",
  "lemne",
  "masiv",
  "stejar",
  "accesorii",
  "accesoriu",
  "perete",
  "podea",
  "tavan",
  "otel",
  "casa",
  "interior",
  "exterior",
  "depozitare",
  "idei",
  "cadou",
  "decoratiuni",
  "mobilier",
  "raft",
  "etajera",
  "carlig",
  // DE
  "halter",
  "halterung",
  "wandhalterung",
  "wandhalter",
  "stander",
  "holz",
  "eiche",
  "birke",
  "zubehor",
  "wand",
  "boden",
  "metall",
  "stahl",
  "wohnung",
  "haus",
  "aufbewahrung",
  "test",
  "erfahrung",
  "kaufen",
  "regal",
  // FR
  "bois",
  "chene",
  "accessoire",
  "accessoires",
  "mural",
  "murale",
  "sol",
  "maison",
  "interieur",
  "exterieur",
  "avis",
  "acheter",
  "rangement",
  "etagere",
  // IT
  "supporto",
  "supporti",
  "legno",
  "rovere",
  "parete",
  "terra",
  "muro",
  "metallo",
  "interno",
  "recensione",
  "opinioni",
  "acquistare",
  "mensola",
  // ES
  "soporte",
  "soportes",
  "madera",
  "pared",
  "suelo",
  "resena",
  "opinion",
  "comprar",
  "estante",
]);

const COMPOUND_MODIFIER_SUFFIXES = [
  "wandhalterung",
  "wandhalter",
  "halterung",
  "halter",
  "stander",
  "rack",
  "mount",
  "holder",
  "supporto",
  "soporte",
];

const COMPOUND_MODIFIER_PREFIXES = ["porta", "suport", "support"];

function normalizeFolded(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stemToken(tok: string): string {
  if (tok.length >= 8) return tok.slice(0, 7);
  if (tok.length >= 6) return tok.slice(0, 5);
  if (tok.length >= 5 && tok.endsWith("s")) return tok.slice(0, -1);
  return tok;
}

function extractClassifiedTokens(rawQueries: string[]): {
  coreStems: string[];
  modifierStems: string[];
} {
  const core = new Set<string>();
  const mod = new Set<string>();

  for (const q of rawQueries) {
    const rawTokens = normalizeFolded(q)
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3 && !SOCIAL_STOP_WORDS.has(t));

    for (const tok of rawTokens) {
      if (GENERIC_MODIFIER_TOKENS.has(tok)) {
        mod.add(stemToken(tok));
        continue;
      }
      // Split German/Romance compound words (e.g. "Fahrradhalterung" -> "fahrrad" + "halterung")
      let splitFound = false;
      for (const suf of COMPOUND_MODIFIER_SUFFIXES) {
        if (tok.length > suf.length + 3 && tok.endsWith(suf)) {
          const head = tok.slice(0, tok.length - suf.length);
          if (!GENERIC_MODIFIER_TOKENS.has(head)) core.add(stemToken(head));
          mod.add(stemToken(suf));
          splitFound = true;
          break;
        }
      }
      if (!splitFound) {
        for (const pre of COMPOUND_MODIFIER_PREFIXES) {
          if (tok.length > pre.length + 3 && tok.startsWith(pre)) {
            const tail = tok.slice(pre.length);
            if (!GENERIC_MODIFIER_TOKENS.has(tail)) core.add(stemToken(tail));
            mod.add(stemToken(pre));
            splitFound = true;
            break;
          }
        }
      }
      if (!splitFound) {
        core.add(stemToken(tok));
      }
    }
  }

  // Fallback if query is composed solely of generic modifiers
  if (core.size === 0) {
    for (const m of mod) core.add(m);
  }
  return {
    coreStems: Array.from(core),
    modifierStems: Array.from(mod),
  };
}

function countStemMatch(haystack: string, stem: string): boolean {
  const re = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(stem)}`);
  return re.test(haystack);
}

function stripSearchBoilerplate(text: string): string {
  return text
    .replace(/Read Customer Service Reviews of\s+\S+/gi, "")
    .replace(/Bewertungen zu\s+\S+/gi, "")
    .replace(/Lesen Sie Kundenbewertungen.*?Trustpilot/gi, "")
    .replace(/Keywords:\s*/gi, "")
    .replace(/\s*\|\s*TikTok\b/gi, "")
    .replace(/\s*-\s*Instagram\b/gi, "")
    .replace(/\s*•\s*Instagram photos and videos\b/gi, "")
    .replace(/\s*-\s*Reddit\b/gi, "")
    .replace(/\s*-\s*Trustpilot\b/gi, "")
    .trim();
}

function scoreSocialHit(params: {
  title: string;
  snippet: string;
  url: string;
  queries: string[];
  requireModifierMatch?: boolean;
}): { relevant: boolean; score: number; coreHits: number; modHits: number } {
  const cleanTitle = stripSearchBoilerplate(params.title);
  const cleanSnippet = stripSearchBoilerplate(params.snippet);

  // Drop bare stub titles like "Instagram" / "TikTok" with very short snippets
  if (/^(instagram|tiktok|facebook|reddit|x|twitter|trustpilot)$/i.test(cleanTitle.trim())) {
    return { relevant: false, score: 0, coreHits: 0, modHits: 0 };
  }

  const titleHay = normalizeFolded(cleanTitle);
  const snippetHay = normalizeFolded(cleanSnippet);
  let urlHay = "";
  try {
    const u = new URL(params.url);
    urlHay = normalizeFolded(`${u.hostname} ${decodeURIComponent(u.pathname)}`);
  } catch {
    urlHay = normalizeFolded(params.url);
  }

  const { coreStems, modifierStems } = extractClassifiedTokens(params.queries);

  let coreHits = 0;
  let coreInTitleOrUrl = 0;
  let modHits = 0;
  let score = 0;

  for (const stem of coreStems) {
    let matchedAny = false;
    if (countStemMatch(titleHay, stem)) {
      score += 4;
      coreInTitleOrUrl++;
      matchedAny = true;
    }
    if (countStemMatch(urlHay, stem)) {
      score += 2;
      coreInTitleOrUrl++;
      matchedAny = true;
    }
    if (countStemMatch(snippetHay, stem)) {
      score += 1.5;
      matchedAny = true;
    }
    if (matchedAny) coreHits++;
  }

  for (const stem of modifierStems) {
    let matchedAny = false;
    if (countStemMatch(titleHay, stem)) {
      score += 1.5;
      matchedAny = true;
    }
    if (countStemMatch(urlHay, stem)) {
      score += 1;
      matchedAny = true;
    }
    if (countStemMatch(snippetHay, stem)) {
      score += 0.75;
      matchedAny = true;
    }
    if (matchedAny) modHits++;
  }

  const hasCore = coreHits >= 1;
  const hasContext =
    !params.requireModifierMatch || modHits >= 1 || coreInTitleOrUrl >= 2 || coreHits >= 2;
  const relevant = hasCore && hasContext && score >= 4;

  return { relevant, score: Number(score.toFixed(2)), coreHits, modHits };
}

function isRelevantSocialHit(
  title: string,
  snippet: string,
  url: string,
  queries: string[],
  _minMatches?: number
): boolean {
  return scoreSocialHit({
    title,
    snippet,
    url,
    queries,
    requireModifierMatch: true,
  }).relevant;
}

interface ScoredSignal {
  signal: SocialSignalItem;
  score: number;
  quotes: QuoteEvidence[];
}

async function fetchSearchPlatformSignals(params: {
  sharedBrowser: SharedSearchBrowser;
  platform: "tiktok" | "instagram" | "facebook" | "x" | "trustpilot" | "forum";
  sourceLabel: string;
  querySpecs: Array<{ region: MarketRegion; query: string }>;
  allQueries: string[];
  baseQuery: string;
  buildSearchQuery: (rawQuery: string) => string;
  matchUrl: (url: string, title?: string, snippet?: string) => boolean;
  extractAuthor: (url: string) => string;
  confidence: "high" | "medium" | "low";
  limit: number;
  maxRegions?: number;
  minScore?: number;
  requireModifierMatch?: boolean;
}): Promise<{
  signals: SocialSignalItem[];
  rawQuotes: QuoteEvidence[];
  diagnostic: SocialDiagnostic;
}> {
  const seen = new Set<string>();
  const scored: ScoredSignal[] = [];
  const enginesUsed: string[] = [];
  const errors: string[] = [];
  let filteredIrrelevant = 0;
  const today = new Date().toISOString().slice(0, 10);
  const minScore = params.minScore ?? 4.5;

  // Query multiple regions in balance so one region cannot monopolize all slots
  const specs = params.querySpecs.slice(0, params.maxRegions ?? 4);
  const perRegionSoftCap = Math.max(4, Math.ceil((params.limit * 1.2) / Math.min(3, specs.length)));

  for (const spec of specs) {
    const searchRes = await searchWithFetchThenPlaywright(params.sharedBrowser, {
      query: params.buildSearchQuery(spec.query),
      kl: regionKl(spec.region),
      maxResults: Math.max(params.limit * 2, 20),
      timeoutMs: 12000,
    });
    if (!searchRes.ok) {
      errors.push(`${spec.region}:${searchRes.blockedReason || "blocked"}`);
      continue;
    }
    enginesUsed.push(`${spec.region}:${searchRes.engine}`);

    let regionAdded = 0;
    for (const hit of searchRes.results) {
      if (regionAdded >= perRegionSoftCap) break;
      if (!isPublicHttpUrl(hit.url) || !params.matchUrl(hit.url, hit.title, hit.snippet)) {
        continue;
      }
      const key = normalizeUrlKey(hit.url);
      if (seen.has(key)) continue;

      const evalRes = scoreSocialHit({
        title: hit.title,
        snippet: hit.snippet,
        url: hit.url,
        queries: [spec.query, params.baseQuery, ...params.allQueries],
        requireModifierMatch: params.requireModifierMatch ?? true,
      });

      if (!evalRes.relevant || evalRes.score < minScore) {
        filteredIrrelevant++;
        continue;
      }
      seen.add(key);

      const title = sanitizeUntrustedText(hit.title, 200);
      const snippet = sanitizeUntrustedText(hit.snippet, 320);
      const author = params.extractAuthor(hit.url);
      const quotes: QuoteEvidence[] = snippet
        ? [
            {
              quote: snippet.slice(0, 260),
              author,
              platform: params.platform,
              url: hit.url,
              sentiment: detectSentiment(snippet),
              publishedAt: today,
            },
          ]
        : [];

      scored.push({
        score: evalRes.score,
        quotes,
        signal: {
          id: `soc_${params.platform}_${scored.length}_${slugifyQuery(title).slice(0, 20)}`,
          platform: params.platform,
          title,
          author,
          url: hit.url,
          engagementCount: 0,
          commentCount: 0,
          publishedAt: today,
          summary: snippet || title,
          keyHooks: snippet ? [snippet.slice(0, 140)] : [title.slice(0, 140)],
          quotes,
          dataType: "verified",
          provenance: {
            dataType: "verified",
            confidence: params.confidence,
            sourceUrls: [hit.url],
            quotes,
            methodology: `Collected via ${searchRes.engine} (region=${spec.region}, relevanceScore=${evalRes.score}, coreHits=${evalRes.coreHits}, modHits=${evalRes.modHits}).`,
            sampleSize: Math.max(1, quotes.length),
          },
        },
      });
      regionAdded++;
    }
  }

  // Sort globally by relevance score so the highest-precision items win across all regions
  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, params.limit);
  const signals = top.map((item, idx) => ({
    ...item.signal,
    id: `soc_${params.platform}_${idx}_${slugifyQuery(item.signal.title).slice(0, 20)}`,
  }));
  const rawQuotes = top.flatMap((item) => item.quotes);

  return {
    signals,
    rawQuotes,
    diagnostic: {
      source: params.sourceLabel,
      status:
        signals.length > 0
          ? "fallback"
          : errors.length > 0
            ? errors.some((e) => e.includes("429") || e.includes("202"))
              ? "rate_limited"
              : "error"
            : "empty",
      count: signals.length,
      note: [
        enginesUsed.length ? `engines=${enginesUsed.join(",")}` : "",
        `minScore=${minScore}`,
        filteredIrrelevant > 0 ? `filteredIrrelevant=${filteredIrrelevant}` : "",
        errors.length ? `errors=${errors.join(" | ")}` : "",
      ]
        .filter(Boolean)
        .join("; "),
    },
  };
}

async function fetchTrustpilotDirectFallback(
  query: string,
  limit: number
): Promise<{
  signals: SocialSignalItem[];
  rawQuotes: QuoteEvidence[];
  note?: string;
}> {
  const url = `https://www.trustpilot.com/search?query=${encodeURIComponent(query)}`;
  const res = await safeFetchText(url, 12000);
  if (!res.ok) {
    return { signals: [], rawQuotes: [], note: res.blockedReason || "trustpilot_fetch_failed" };
  }
  if (detectAntiBotOrCaptcha(res.text)) {
    return { signals: [], rawQuotes: [], note: "trustpilot_bot_gate" };
  }
  const today = new Date().toISOString().slice(0, 10);
  const signals: SocialSignalItem[] = [];
  const rawQuotes: QuoteEvidence[] = [];
  const seen = new Set<string>();
  const linkRegex = /href="(\/review\/[^"?#]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = linkRegex.exec(res.text)) !== null && signals.length < limit) {
    const fullUrl = `https://www.trustpilot.com${m[1]}`;
    const key = normalizeUrlKey(fullUrl);
    if (seen.has(key)) continue;
    seen.add(key);
    const domain = m[1].replace(/^\/review\//, "");
    const title = `Trustpilot reviews: ${domain}`;
    const quote: QuoteEvidence = {
      quote: `Public Trustpilot review page for ${domain} matched query "${query}".`,
      author: domain,
      platform: "trustpilot",
      url: fullUrl,
      sentiment: "mixed",
      publishedAt: today,
    };
    rawQuotes.push(quote);
    signals.push({
      id: `soc_trustpilot_dir_${signals.length}_${slugifyQuery(domain).slice(0, 20)}`,
      platform: "trustpilot",
      title,
      author: domain,
      url: fullUrl,
      engagementCount: 0,
      commentCount: 0,
      publishedAt: today,
      summary: quote.quote,
      keyHooks: [title],
      quotes: [quote],
      dataType: "verified",
      provenance: {
        dataType: "verified",
        confidence: "low",
        sourceUrls: [fullUrl],
        quotes: [quote],
        methodology: "Direct public Trustpilot search listing extraction.",
        sampleSize: 1,
      },
    });
  }
  return { signals, rawQuotes };
}

const FORUM_EXCLUDED_HOSTS = [
  "amazon.",
  "ebay.",
  "walmart.",
  "etsy.",
  "emag.",
  "compari.",
  "altex.",
  "idealo.",
  "youtube.com",
  "youtu.be",
  "reddit.com",
  "tiktok.com",
  "instagram.com",
  "facebook.com",
  "twitter.com",
  "x.com",
  "pinterest.",
  "linkedin.com",
  "trustpilot.com",
  "bing.com",
  "duckduckgo.com",
  "google.",
];

async function main() {
  const flags = parseFlagArgs(process.argv.slice(2));
  const query = flags.query;
  if (!query) {
    console.error(
      'Usage: npx tsx scripts/scrape_social.ts --query "<product or niche>" [--runId run_...] [--regions RO,DE,FR,IT,ES,US] [--limit 15]'
    );
    process.exit(1);
  }

  const limitRaw = Number(flags.limit || flags.limitPerPlatform || DEFAULT_LIMIT_PER_PLATFORM);
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(50, Math.floor(limitRaw)))
    : DEFAULT_LIMIT_PER_PLATFORM;

  const slug = flags.slug ? slugifyQuery(flags.slug) : slugifyQuery(query);
  const runId = flags.runId || `run_${slug}_latest`;
  const productType = detectProductType(query, flags.type);
  const regionsList = parseRegionsList(flags.regions, flags.region, query);
  const localizedQueries = parseLocalizedQueriesFlags(flags);
  const includeDtc = flags["include-dtc"] !== "false" && flags.includeDtc !== "false";
  const rawDir = ensureRunRawDir(runId);

  // Build ordered multi-region query specs (prioritize US/EN first for broader global VoC, then EU/RO)
  const regionOrder: MarketRegion[] = [];
  if (regionsList.includes("US")) regionOrder.push("us");
  for (const rc of regionsList) {
    const lower = rc.toLowerCase() as MarketRegion;
    if (!regionOrder.includes(lower)) regionOrder.push(lower);
  }
  if (regionOrder.length === 0) regionOrder.push(detectRegion(query, flags.region));

  const querySpecs = regionOrder.map((region) => ({
    region,
    query: regionToQuery(region, query, localizedQueries),
  }));
  const allLocalizedQueries = Array.from(
    new Set([query, ...querySpecs.map((s) => s.query)])
  );

  recordRunStage({
    id: runId,
    slug,
    query,
    productType,
    regions: regionsList,
    includeDtc,
    status: "scraping_social",
    progressPercent: 48,
    stageMessage: `Collecting VoC signals (limit ${limit}/platform) across YouTube, Reddit, TikTok, Trustpilot, forums, Instagram, Facebook & X...`,
  });

  const sharedBrowser = new SharedSearchBrowser();
  try {
    // Run YouTube and Reddit first (parallel), then search-index platforms sharing Playwright context sequentially
    const [youtube, reddit] = await Promise.all([
      fetchYouTubeMultiRegion(querySpecs, limit),
      fetchRedditMultiRegion(sharedBrowser, querySpecs, limit),
    ]);

    const tiktok = await fetchSearchPlatformSignals({
      sharedBrowser,
      platform: "tiktok",
      sourceLabel: "tiktok_search",
      querySpecs,
      allQueries: allLocalizedQueries,
      baseQuery: query,
      buildSearchQuery: (q) => `site:tiktok.com ${q}`,
      matchUrl: (url) =>
        url.toLowerCase().includes("tiktok.com/") &&
        !url.toLowerCase().includes("/discover/") &&
        !url.toLowerCase().includes("/tag/"),
      extractAuthor: (url) => {
        const m = url.match(/tiktok\.com\/(@[^/?#]+)/i);
        return m ? m[1] : "@tiktok_creator";
      },
      confidence: "low",
      limit,
      maxRegions: 4,
      minScore: 5.5,
      requireModifierMatch: true,
    });

    let trustpilot = await fetchSearchPlatformSignals({
      sharedBrowser,
      platform: "trustpilot",
      sourceLabel: "trustpilot_search",
      querySpecs,
      allQueries: allLocalizedQueries,
      baseQuery: query,
      buildSearchQuery: (q) => `site:trustpilot.com/review ${q}`,
      matchUrl: (url) => url.toLowerCase().includes("trustpilot.com/review/"),
      extractAuthor: (url) => {
        const m = url.match(/trustpilot\.com\/review\/([^/?#]+)/i);
        return m ? m[1] : "trustpilot";
      },
      confidence: "medium",
      limit,
      maxRegions: 4,
      minScore: 6.0,
      requireModifierMatch: true,
    });
    if (trustpilot.signals.length === 0) {
      const directTp = await fetchTrustpilotDirectFallback(querySpecs[0].query, limit);
      if (directTp.signals.length > 0) {
        trustpilot = {
          signals: directTp.signals,
          rawQuotes: directTp.rawQuotes,
          diagnostic: {
            source: "trustpilot_direct",
            status: "ok",
            count: directTp.signals.length,
            note: "Direct Trustpilot search fallback",
          },
        };
      }
    }

    const forum = await fetchSearchPlatformSignals({
      sharedBrowser,
      platform: "forum",
      sourceLabel: "forum_community_search",
      querySpecs,
      allQueries: allLocalizedQueries,
      baseQuery: query,
      buildSearchQuery: (q) =>
        `${q} (forum OR community OR discussion OR thread OR pareri OR erfahrung OR avis)`,
      matchUrl: (url, title = "", snippet = "") => {
        try {
          const parsed = new URL(url);
          const host = parsed.hostname.toLowerCase();
          if (FORUM_EXCLUDED_HOSTS.some((ex) => host.includes(ex))) return false;
          if (/\/(product|produs|produit|prodotto|producto|shop|store|cart|category|categorii)\b/i.test(parsed.pathname)) {
            return false;
          }
          if (/(decathlon\.|sportguru\.|eurostoc\.|unitrailer\.|leroymerlin\.|dedeman\.)/i.test(host)) {
            return false;
          }
          const combined = `${host}${parsed.pathname} ${title} ${snippet}`.toLowerCase();
          return /(forum|community|thread|topic|discus|pareri|erfahrung|avis|recension|opinion|quora|bikeradar|pinkbike|mtbr|softpedia|reddit)/i.test(
            combined
          );
        } catch {
          return false;
        }
      },
      extractAuthor: (url) => {
        try {
          return new URL(url).hostname.replace(/^www\./, "");
        } catch {
          return "community_forum";
        }
      },
      confidence: "medium",
      limit,
      maxRegions: 5,
      minScore: 5.0,
      requireModifierMatch: true,
    });

    const instagram = await fetchSearchPlatformSignals({
      sharedBrowser,
      platform: "instagram",
      sourceLabel: "instagram_search",
      querySpecs,
      allQueries: allLocalizedQueries,
      baseQuery: query,
      buildSearchQuery: (q) => `site:instagram.com ${q}`,
      matchUrl: (url) =>
        url.toLowerCase().includes("instagram.com/") &&
        !url.toLowerCase().includes("/explore/"),
      extractAuthor: (url) => {
        const m = url.match(/instagram\.com\/(?!p\/|reel\/|explore\/)([^/?#]+)/i);
        return m ? `@${m[1]}` : "@instagram";
      },
      confidence: "low",
      limit,
      maxRegions: 4,
      minScore: 5.5,
      requireModifierMatch: true,
    });

    const facebook = await fetchSearchPlatformSignals({
      sharedBrowser,
      platform: "facebook",
      sourceLabel: "facebook_search",
      querySpecs,
      allQueries: allLocalizedQueries,
      baseQuery: query,
      buildSearchQuery: (q) => `site:facebook.com -inurl:marketplace ${q}`,
      matchUrl: (url) =>
        url.toLowerCase().includes("facebook.com/") &&
        !url.toLowerCase().includes("/marketplace"),
      extractAuthor: (url) => {
        const m = url.match(/facebook\.com\/(groups\/[^/?#]+|[^/?#]+)/i);
        return m ? m[1] : "facebook";
      },
      confidence: "low",
      limit,
      maxRegions: 4,
      minScore: 5.5,
      requireModifierMatch: true,
    });

    const xSignals = await fetchSearchPlatformSignals({
      sharedBrowser,
      platform: "x",
      sourceLabel: "x_search",
      querySpecs,
      allQueries: allLocalizedQueries,
      baseQuery: query,
      buildSearchQuery: (q) => `(site:x.com OR site:twitter.com) ${q}`,
      matchUrl: (url) => {
        try {
          const parsed = new URL(url);
          const host = parsed.hostname.toLowerCase();
          if (host.startsWith("developer.") || host.startsWith("jf.") || host.startsWith("help.")) {
            return false;
          }
          if (!(host === "x.com" || host === "www.x.com" || host === "twitter.com" || host === "www.twitter.com")) {
            return false;
          }
          if (/^\/(hashtag|search|explore|i|home|login)\b/i.test(parsed.pathname)) {
            return false;
          }
          return true;
        } catch {
          return false;
        }
      },
      extractAuthor: (url) => {
        const m = url.match(/(?:x|twitter)\.com\/([^/?#]+)/i);
        return m && m[1] !== "search" ? `@${m[1]}` : "@x_user";
      },
      confidence: "low",
      limit,
      maxRegions: 4,
      minScore: 5.5,
      requireModifierMatch: true,
    });

    const signals = [
      ...youtube.signals,
      ...reddit.signals,
      ...tiktok.signals,
      ...trustpilot.signals,
      ...forum.signals,
      ...instagram.signals,
      ...facebook.signals,
      ...xSignals.signals,
    ];
    const rawQuotes = [
      ...reddit.rawQuotes,
      ...tiktok.rawQuotes,
      ...trustpilot.rawQuotes,
      ...forum.rawQuotes,
      ...instagram.rawQuotes,
      ...facebook.rawQuotes,
      ...xSignals.rawQuotes,
    ];
    const diagnostics = [
      youtube.diagnostic,
      reddit.diagnostic,
      tiktok.diagnostic,
      trustpilot.diagnostic,
      forum.diagnostic,
      instagram.diagnostic,
      facebook.diagnostic,
      xSignals.diagnostic,
    ];

    const byPlatform: Record<string, number> = {};
    for (const s of signals) {
      byPlatform[s.platform] = (byPlatform[s.platform] ?? 0) + 1;
    }

    const outPath = path.join(rawDir, "social_raw.json");
    writeJsonPretty(outPath, {
      runId,
      slug,
      query,
      scrapedAt: new Date().toISOString(),
      limitPerPlatform: limit,
      count: signals.length,
      byPlatform,
      diagnostics,
      signals,
      rawQuotes,
    });

    recordRunStage({
      id: runId,
      slug,
      query,
      productType,
      regions: regionsList,
      includeDtc,
      status: "scraping_social",
      progressPercent: 64,
      stageMessage: `Collected ${signals.length} VoC signals across ${Object.keys(byPlatform).length} platforms (${rawQuotes.length} quotes).`,
    });

    console.log(
      JSON.stringify(
        {
          rawFile: path.relative(process.cwd(), outPath),
          limitPerPlatform: limit,
          count: signals.length,
          byPlatform,
          quoteCount: rawQuotes.length,
          diagnostics,
        },
        null,
        2
      )
    );
  } finally {
    await sharedBrowser.close();
  }
}

main().catch((err) => {
  console.error("[scrape_social] Failed:", err);
  process.exit(1);
});
