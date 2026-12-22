import { execFileSync } from "node:child_process";
import path from "node:path";
import type { QuoteEvidence, SocialSignalItem } from "../src/lib/schema";
import {
  detectProductType,
  detectRegion,
  ensureRunRawDir,
  isPublicHttpUrl,
  parseFlagArgs,
  parseLocalizedQueriesFlags,
  parseRegionsList,
  recordRunStage,
  safeFetchText,
  sanitizeUntrustedText,
  searchWebIndexWithFallback,
  slugifyQuery,
  writeJsonPretty,
  type MarketRegion,
} from "./lib/run-utils";

interface SocialDiagnostic {
  source: string;
  status: "ok" | "rate_limited" | "fallback" | "empty" | "error";
  count: number;
  note?: string;
}

function hasYtDlp(): boolean {
  try {
    execFileSync("which", ["yt-dlp"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

async function fetchRedditViaSearchFallback(
  query: string,
  region: MarketRegion
): Promise<{
  signals: SocialSignalItem[];
  rawQuotes: QuoteEvidence[];
  diagnostic: SocialDiagnostic;
}> {
  const regionalQuery =
    region === "ro"
      ? `(site:reddit.com/r/Romania OR site:reddit.com/r/CasualRO OR site:reddit.com/r/roFrugal OR site:reddit.com) ${query}`
      : region === "de"
        ? `(site:reddit.com/r/de OR site:reddit.com/r/Kaufberatung OR site:reddit.com) ${query}`
        : region === "fr"
          ? `(site:reddit.com/r/france OR site:reddit.com/r/vosfinances OR site:reddit.com) ${query}`
          : region === "it"
            ? `(site:reddit.com/r/italy OR site:reddit.com/r/ItalyPersonalFinance OR site:reddit.com) ${query}`
            : region === "es"
              ? `(site:reddit.com/r/spain OR site:reddit.com) ${query}`
              : `site:reddit.com ${query}`;
  const searchRes = await searchWebIndexWithFallback({
    query: regionalQuery,
    maxResults: 10,
    timeoutMs: 12000,
  });
  if (!searchRes.ok) {
    return {
      signals: [],
      rawQuotes: [],
      diagnostic: {
        source: "reddit_search_fallback",
        status: searchRes.blockedReason === "rate_limited_429" ? "rate_limited" : "error",
        count: 0,
        note: searchRes.blockedReason,
      },
    };
  }

  const signals: SocialSignalItem[] = [];
  const rawQuotes: QuoteEvidence[] = [];
  for (const hit of searchRes.results) {
    if (signals.length >= 5) break;
    const href = hit.url;
    if (!isPublicHttpUrl(href)) continue;
    let parsedHost = "";
    try {
      parsedHost = new URL(href).hostname.toLowerCase();
    } catch {
      continue;
    }
    if (!(parsedHost === "reddit.com" || parsedHost.endsWith(".reddit.com"))) continue;
    if (!href.includes("/r/")) continue;
    const title = sanitizeUntrustedText(hit.title, 200);
    const snippet = sanitizeUntrustedText(hit.snippet, 320);
    const subMatch = href.match(/reddit\.com\/r\/([^/]+)/);
    const subLabel = subMatch ? `r/${subMatch[1]}` : "reddit";
    const today = new Date().toISOString().slice(0, 10);

    const quotes: QuoteEvidence[] = snippet
      ? [
          {
            quote: snippet.slice(0, 260),
            author: subLabel,
            platform: "reddit",
            url: href,
            sentiment: "mixed",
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
      url: href,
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
        sourceUrls: [href],
        quotes,
        methodology:
          `Reddit JSON endpoint blocked (403/429); collected verified Reddit thread URLs and excerpts via ${searchRes.engine} fallback.`,
        sampleSize: Math.max(1, quotes.length),
      },
    });
  }

  return {
    signals,
    rawQuotes,
    diagnostic: {
      source: "reddit_search_fallback",
      status: signals.length > 0 ? "fallback" : "empty",
      count: signals.length,
      note: `Used ${searchRes.engine} site:reddit.com fallback`,
    },
  };
}

async function fetchRedditSignals(
  query: string,
  region: MarketRegion
): Promise<{
  signals: SocialSignalItem[];
  rawQuotes: QuoteEvidence[];
  diagnostic: SocialDiagnostic;
}> {
  const searchUrl = `https://www.reddit.com/search.json?q=${encodeURIComponent(
    region === "ro" ? `${query} Romania OR pareri` : query
  )}&sort=top&t=year&limit=8`;

  const res = await safeFetchText(searchUrl, 12000);
  if (!res.ok) {
    return fetchRedditViaSearchFallback(query, region);
  }

  try {
    const parsed = JSON.parse(res.text);
    const children: Array<{ data: Record<string, unknown> }> =
      parsed?.data?.children ?? [];

    const signals: SocialSignalItem[] = [];
    const rawQuotes: QuoteEvidence[] = [];

    const topPosts = children
      .map((c) => c.data)
      .filter((d) => d && typeof d.title === "string" && typeof d.permalink === "string")
      .slice(0, 5);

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

      // Fetch top comments for first 3 threads
      if (i < 3) {
        const commentsRes = await safeFetchText(
          `https://www.reddit.com${permalink}.json?limit=12&sort=top`,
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
              if (body.length < 30 || body === "[deleted]" || body === "[removed]") {
                continue;
              }
              const q: QuoteEvidence = {
                quote: sanitizeUntrustedText(body, 280),
                author: `u/${sanitizeUntrustedText(String(cData.author || "commenter"), 60)}`,
                platform: "reddit",
                url: threadUrl,
                sentiment: /issue|problem|hate|broken|leak|slow|expensive|fail|worst/i.test(
                  body
                )
                  ? "negative"
                  : /love|great|best|solid|recommend/i.test(body)
                    ? "positive"
                    : "mixed",
                publishedAt,
              };
              threadQuotes.push(q);
              rawQuotes.push(q);
              if (threadQuotes.length >= 3) break;
            }
          } catch {
            // Skip malformed comment JSON
          }
        }
      }

      if (threadQuotes.length === 0 && selfText.length >= 30) {
        const q: QuoteEvidence = {
          quote: selfText.replace(/\s+/g, " ").slice(0, 280),
          author,
          platform: "reddit",
          url: threadUrl,
          sentiment: "mixed",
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
            ? selfText.replace(/\s+/g, " ").slice(0, 240)
            : `Reddit discussion in r/${String(post.subreddit || "community")} with ${numComments} comments.`,
        keyHooks: threadQuotes.slice(0, 2).map((q) => q.quote.slice(0, 140)),
        quotes: threadQuotes,
        dataType: "verified",
        provenance: {
          dataType: "verified",
          confidence: "high",
          sourceUrls: [threadUrl],
          quotes: threadQuotes,
          methodology:
            "Fetched public Reddit search and thread JSON endpoints sorted by top score.",
          sampleSize: Math.max(1, threadQuotes.length),
        },
      });
    }

    return {
      signals,
      rawQuotes,
      diagnostic: {
        source: "reddit_json",
        status: signals.length > 0 ? "ok" : "empty",
        count: signals.length,
      },
    };
  } catch (err) {
    return {
      signals: [],
      rawQuotes: [],
      diagnostic: {
        source: "reddit_json",
        status: "error",
        count: 0,
        note: err instanceof Error ? err.message : "parse_error",
      },
    };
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

async function fetchYouTubeSignals(query: string, appendReview = true): Promise<{
  signals: SocialSignalItem[];
  diagnostic: SocialDiagnostic;
}> {
  const searchQuery = appendReview && !/\b(review|pareri|recenzie)\b/i.test(query)
    ? `${query} review`
    : query;
  if (hasYtDlp()) {
    try {
      const stdout = execFileSync(
        "yt-dlp",
        [
          "--dump-json",
          "--flat-playlist",
          "--no-warnings",
          `ytsearch5:${searchQuery}`,
        ],
        { encoding: "utf8", timeout: 20000 }
      );
      const lines = stdout
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line));

      const signals: SocialSignalItem[] = lines.slice(0, 5).map((v, i) => {
        const videoUrl =
          v.url && String(v.url).startsWith("http")
            ? String(v.url)
            : `https://www.youtube.com/watch?v=${v.id}`;
        const title = sanitizeUntrustedText(String(v.title || "YouTube Review"), 200);
        const author = sanitizeUntrustedText(String(v.uploader || v.channel || "YouTube Creator"), 80);
        return {
          id: `soc_yt_${i}_${String(v.id || i)}`,
          platform: "youtube",
          title,
          author,
          url: videoUrl,
          engagementCount: Number(v.view_count || 0),
          commentCount: Number(v.comment_count || 0),
          publishedAt: v.upload_date
            ? `${String(v.upload_date).slice(0, 4)}-${String(v.upload_date).slice(4, 6)}-${String(v.upload_date).slice(6, 8)}`
            : new Date().toISOString().slice(0, 10),
          summary: sanitizeUntrustedText(String(v.description || title), 240),
          keyHooks: [title],
          quotes: [],
          dataType: "verified",
          provenance: {
            dataType: "verified",
            confidence: "high",
            sourceUrls: [videoUrl],
            quotes: [],
            methodology: "Extracted via yt-dlp --dump-json search query.",
            sampleSize: 1,
          },
        };
      });

      return {
        signals,
        diagnostic: {
          source: "youtube_ytdlp",
          status: signals.length > 0 ? "ok" : "empty",
          count: signals.length,
        },
      };
    } catch {
      // Fall through to public YouTube HTML ytInitialData fallback
    }
  }

  // Fallback: public YouTube search HTML ytInitialData extraction
  const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    searchQuery
  )}`;
  const res = await safeFetchText(searchUrl, 12000);
  if (!res.ok) {
    return {
      signals: [],
      diagnostic: {
        source: "youtube_html_fallback",
        status: "error",
        count: 0,
        note: res.blockedReason || "yt-dlp unavailable and YouTube fetch failed",
      },
    };
  }

  const marker = "var ytInitialData = ";
  const start = res.text.indexOf(marker);
  if (start === -1) {
    return {
      signals: [],
      diagnostic: {
        source: "youtube_html_fallback",
        status: "empty",
        count: 0,
        note: "ytInitialData not found in response",
      },
    };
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
              sentiment: "mixed",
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
              "yt-dlp not installed; extracted verified video metadata and search snippet from YouTube ytInitialData.",
            sampleSize: 1,
          },
        });

        if (signals.length >= 4) break;
      }
      if (signals.length >= 4) break;
    }

    return {
      signals,
      diagnostic: {
        source: "youtube_html_fallback",
        status: signals.length > 0 ? "fallback" : "empty",
        count: signals.length,
        note: "Used ytInitialData fallback (yt-dlp not installed)",
      },
    };
  } catch (err) {
    return {
      signals: [],
      diagnostic: {
        source: "youtube_html_fallback",
        status: "error",
        count: 0,
        note: err instanceof Error ? err.message : "parse_error",
      },
    };
  }
}

async function fetchTikTokSignals(query: string): Promise<{
  signals: SocialSignalItem[];
  diagnostic: SocialDiagnostic;
}> {
  const searchRes = await searchWebIndexWithFallback({
    query: `site:tiktok.com ${query}`,
    maxResults: 6,
    timeoutMs: 10000,
  });
  if (!searchRes.ok) {
    return {
      signals: [],
      diagnostic: {
        source: "tiktok_search",
        status: searchRes.blockedReason === "rate_limited_429" ? "rate_limited" : "error",
        count: 0,
        note: searchRes.blockedReason,
      },
    };
  }

  const signals: SocialSignalItem[] = [];
  for (const hit of searchRes.results) {
    if (signals.length >= 3) break;
    if (!hit.url.includes("tiktok.com")) continue;
    const handleMatch = hit.url.match(/tiktok\.com\/(@[^/]+)/);
    const author = handleMatch ? handleMatch[1] : "@tiktok_creator";

    signals.push({
      id: `soc_tt_${signals.length}_${slugifyQuery(hit.title).slice(0, 20)}`,
      platform: "tiktok",
      title: hit.title,
      author,
      url: hit.url,
      engagementCount: 0,
      commentCount: 0,
      publishedAt: new Date().toISOString().slice(0, 10),
      summary: hit.snippet || hit.title,
      keyHooks: [hit.title.slice(0, 140)],
      quotes: hit.snippet
        ? [
            {
              quote: hit.snippet.slice(0, 240),
              author,
              platform: "tiktok",
              url: hit.url,
              sentiment: "mixed",
            },
          ]
        : [],
      dataType: "verified",
      provenance: {
        dataType: "verified",
        confidence: "low",
        sourceUrls: [hit.url],
        quotes: [],
        methodology:
          `Collected public TikTok discovery links via ${searchRes.engine} fallback (engagement counts/dates omitted where unexposed).`,
        sampleSize: 1,
      },
    });
  }

  return {
    signals,
    diagnostic: {
      source: "tiktok_search",
      status: signals.length > 0 ? "fallback" : "empty",
      count: signals.length,
      note: `Engine: ${searchRes.engine}`,
    },
  };
}

async function main() {
  const flags = parseFlagArgs(process.argv.slice(2));
  const query = flags.query;
  if (!query) {
    console.error(
      'Usage: npx tsx scripts/scrape_social.ts --query "<product or niche>" [--runId run_...] [--slug custom-slug]'
    );
    process.exit(1);
  }

  const slug = flags.slug ? slugifyQuery(flags.slug) : slugifyQuery(query);
  const runId = flags.runId || `run_${slug}_latest`;
  const productType = detectProductType(query, flags.type);
  const regionsList = parseRegionsList(flags.regions, flags.region, query);
  const localizedQueries = parseLocalizedQueriesFlags(flags);
  const includeDtc = flags["include-dtc"] !== "false" && flags.includeDtc !== "false";
  const hasRoDiacriticOrToken = /\b(lampa|lemn|pret|masiv|veioza|lustra|pentru|din|romania|pareri|cumpara)\b/i.test(query);
  const region: MarketRegion =
    regionsList.length === 1
      ? (regionsList[0].toLowerCase() as MarketRegion)
      : regionsList.includes("RO") && (hasRoDiacriticOrToken || Boolean(localizedQueries.RO))
        ? "ro"
        : detectRegion(query, flags.region);
  const rawDir = ensureRunRawDir(runId);

  recordRunStage({
    id: runId,
    slug,
    query,
    productType,
    regions: regionsList,
    includeDtc,
    status: "scraping_social",
    progressPercent: 48,
    stageMessage: `Collecting YouTube, Reddit, and TikTok buyer discussions (${region.toUpperCase()})...`,
  });

  const roSocialQuery = localizedQueries.RO || query;
  const socialQueryForRegion =
    region === "ro"
      ? roSocialQuery
      : region === "de"
        ? localizedQueries.DE || query
        : region === "fr"
          ? localizedQueries.FR || query
          : region === "it"
            ? localizedQueries.IT || query
            : region === "es"
              ? localizedQueries.ES || query
              : localizedQueries.US || query;
  const ytSuffix =
    region === "ro"
      ? " pareri"
      : region === "de"
        ? " erfahrung test"
        : region === "fr"
          ? " avis test"
          : region === "it"
            ? " recensione"
            : region === "es"
              ? " reseña opinion"
              : "";
  const ytQuery = `${socialQueryForRegion}${ytSuffix}`;
  const [reddit, youtube, tiktok] = await Promise.all([
    fetchRedditSignals(socialQueryForRegion, region),
    fetchYouTubeSignals(ytQuery, region === "us" || region === "global"),
    fetchTikTokSignals(socialQueryForRegion),
  ]);

  const signals = [...youtube.signals, ...reddit.signals, ...tiktok.signals];
  const diagnostics = [reddit.diagnostic, youtube.diagnostic, tiktok.diagnostic];

  const outPath = path.join(rawDir, "social_raw.json");
  writeJsonPretty(outPath, {
    runId,
    slug,
    query,
    scrapedAt: new Date().toISOString(),
    count: signals.length,
    diagnostics,
    signals,
    rawQuotes: reddit.rawQuotes,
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
    stageMessage: `Collected ${signals.length} social signals (${reddit.rawQuotes.length} verbatim quotes).`,
  });

  console.log(
    JSON.stringify(
      {
        rawFile: path.relative(process.cwd(), outPath),
        count: signals.length,
        quoteCount: reddit.rawQuotes.length,
        diagnostics,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("[scrape_social] Failed:", err);
  process.exit(1);
});
