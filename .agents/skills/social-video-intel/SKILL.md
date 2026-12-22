---
name: social-video-intel
description: Collects YouTube video metadata/transcripts, Reddit community threads and comments (including Romanian and European subreddits), and TikTok discovery links into raw JSON evidence with graceful fallbacks when yt-dlp or Reddit JSON APIs are unavailable.
license: MIT
compatibility: Requires Node.js >= 20; optionally uses yt-dlp if installed on PATH.
metadata:
  author: MarketQuarry
  version: "1.0"
allowed-tools: Bash Read
---

# Social & Video Intelligence Scraper

Gathers Voice of Customer (VoC), product review video hooks, and real buyer discussions into `data/runs/<runId>/raw/social_raw.json`.

## Execution

```bash
npx tsx scripts/scrape_social.ts \
  --runId "<runId>" \
  --slug "<slug>" \
  --query "<product or niche>" \
  --type "<physical|digital_saas>" \
  --region "<global|us|de|fr|it|es|ro>"
```

Or via skill wrapper:
```bash
npx tsx .agents/skills/social-video-intel/scripts/run_social.ts --query "<query>" --region "<region>"
```

## Sources & Graceful Fallbacks

1. **YouTube:** Uses `yt-dlp --dump-json --flat-playlist` when installed; automatically falls back to parsing `ytInitialData` from public YouTube search results when `yt-dlp` is absent.
2. **Reddit:** Queries Reddit public `.json` search and thread comments; automatically falls back to DuckDuckGo `site:reddit.com` (targeting country-specific subreddits for `ro`, `de`, `fr`, `it`, `es`) if Reddit returns `403` or `429`.
3. **TikTok:** Collects public TikTok video/creator discovery URLs and snippets via search index.

## Usage Guidelines

- Read `raw/social_raw.json` directly when synthesizing `painPoints` and `adHooks`.
- Only cite quotes and URLs actually present in `social_raw.json` or `commerce_raw.json`.
- Record source confidence (`high` for direct thread/transcript quotes, `medium`/`low` for fallback snippets).
