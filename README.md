<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/logo-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="public/logo.svg" />
    <img src="public/logo.svg" alt="MarketQuarry Logo" width="112" height="112" />
  </picture>

  <h1>MarketQuarry</h1>

  <p>
    <strong>Local-first, zero-API-key Market &amp; Product Intelligence workbench.</strong><br />
    Multi-region e-commerce product scraping (RO, DE, FR, IT, ES, US + independent DTC), deterministic FX/VAT analytics, Voice-of-Customer mining, and unit economics—running directly inside your AI coding editor (<strong>Google Antigravity</strong>, <strong>Claude Code</strong>, <strong>Codex</strong>, <strong>Cursor</strong>) using your existing subscription.
  </p>

  <p>
    <a href="https://victorbalaban.com/market-quarry/"><strong>Website &amp; Interactive Demo</strong></a> ·
    <a href="https://victorbalaban.com/market-quarry/llms.txt"><code>llms.txt</code></a>
  </p>

  [![CI](https://github.com/victorbalaban/market-quarry/actions/workflows/ci.yml/badge.svg)](https://github.com/victorbalaban/market-quarry/actions/workflows/ci.yml)
  [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
  [![Next.js 15](https://img.shields.io/badge/Next.js-15-black?logo=next.js)](https://nextjs.org/)
  [![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
  [![SQLite](https://img.shields.io/badge/SQLite-Local--First-003B57?logo=sqlite&logoColor=white)](https://www.sqlite.org/)
  [![Playwright](https://img.shields.io/badge/Playwright-Multi--Region-2EAD33?logo=playwright&logoColor=white)](https://playwright.dev/)
</div>

---

## Why MarketQuarry?

Most market research and product-scraping tools are either locked behind expensive SaaS subscriptions, rely on brittle single-region scripts, or wrap an LLM that hallucinates pricing and margin math.

**MarketQuarry** separates **deterministic data collection & math** from **AI synthesis**:

- **Zero External LLM API Keys:** All qualitative synthesis happens inside your AI coding editor session using your existing subscription. The Next.js dashboard is a fast, deterministic local viewer and unit-economics sandbox.
- **Multi-Region & Cross-Border Ready:** Scrapes marketplaces and SERP pages 1–4 independent DTC storefronts across **Romania (RO)**, **Germany (DE)**, **France (FR)**, **Italy (IT)**, **Spain (ES)**, and the **United States (US)**, stripping regional VAT and normalizing to Gross & Net `EUR`, `RON`, and `USD` via cached Frankfurter/ECB FX rates.
- **Verified vs. Estimated Provenance:** Every scraped listing and verbatim quote is tagged `verified`; modeled outputs (revenue bands, saturation, HHI, arbitrage scores) are tagged `estimated` with explicit formulas, confidence levels, and source URLs.
- **Local-First SQLite Storage:** All runs, FX caches, and raw scrapes stay on your machine in `data/market.db` and `data/runs/`.

---

## Supported Regions & Data Sources

| Region / Channel | Sources | Normalization & Signals |
| :--- | :--- | :--- |
| **Romania (RO)** | `emag.ro`, `compari.ro`, `altex.ro`, `trendyol.ro` | Native `RON` preserved; 21% VAT stripped for Net EUR/USD comparison |
| **Germany (DE)** | `amazon.de`, `idealo.de`, `etsy.com/de-en`, `ebay.de` | `EUR` normalized via ECB FX; strips 19% DE MwSt |
| **France (FR)** | `amazon.fr`, `idealo.fr`, `etsy.com/fr`, `ebay.fr` | `EUR` normalized via ECB FX; strips 20% FR TVA |
| **Italy (IT)** | `amazon.it`, `idealo.it`, `etsy.com/it`, `ebay.it` | `EUR` normalized via ECB FX; strips 22% IT IVA |
| **Spain (ES)** | `amazon.es`, `idealo.es`, `etsy.com/es`, `ebay.es` | `EUR` normalized via ECB FX; strips 21% ES IVA |
| **United States (US)** | `amazon.com`, `etsy.com`, `walmart.com`, `ebay.com` | Native `USD` (0% VAT baseline) |
| **Independent DTC** | SERP pages 1–4 localized storefronts (`dtc_raw.json`) | 4-tier Schema.org / Shopify / CTA / DOM extractor, CMS, runtime network ad-pixel detection, Shopify bestseller rank, local shipping signals |
| **Sales Signals** | Amazon, eBay, Etsy, eMAG, Trendyol & Shopify | Localized `"X+ bought in past month"`, BSR, eBay `sold`/`watching`, Etsy `in cart`/shop sales, scarcity badges, `product_snapshots` longitudinal velocity |
| **Search Trends & SEO** | Google Trends, Google/YouTube/Bing/Amazon Suggest, web SERP | 12-month relative 0–100 curves (multi-region comparison + rising/breakout terms), cross-engine autocomplete consensus, AI/question prompts, SERP citation share-of-voice |
| **Paid Ads & Hooks** | Meta Ad Library, Google Ads Transparency, YouTube | Active Meta ads ranked by `daysActive` longevity, 1-click competitor transparency links, high-engagement YouTube hook benchmarks |
| **Social & VoC** | YouTube, Reddit (incl. country-specific subreddits), TikTok | Video transcripts/metadata, community threads, verbatim buyer pain points & ad hooks |

---

## Architecture & Pipeline

```mermaid
flowchart LR
  A["/marketquarry query"] --> B["init_run.ts\nSQLite + Run Dir"]
  B --> C["scrape_commerce.ts\nRO / DE / FR / IT / ES / US + DTC + Sales Badges"]
  B --> D["scrape_social.ts\nYouTube / Reddit / TikTok"]
  B --> S["scrape_search_trends.ts\nTrends + Autocomplete + SERP"]
  C --> AD["scrape_ads.ts\nMeta Ads + Transparency + Hooks"]
  D --> AD
  C --> E["compute_stats.ts\nECB FX + VAT + Quartiles + Velocity"]
  D --> F["Editor AI Synthesis\nsynthesis.json"]
  S --> F
  AD --> F
  E --> F
  E --> G["validate_and_commit.ts\nZod -> SQLite + product_snapshots"]
  S --> G
  AD --> G
  F --> G
  G --> H["Next.js Dashboard\n6 Tabs · localhost:3000/runs/slug"]
```

### Stack
- **Frontend & Server:** Next.js 15 (App Router), TypeScript, Tailwind CSS v4, shadcn/ui, Recharts, TanStack Table v9.
- **Database & Contracts:** Local SQLite (`better-sqlite3` + Drizzle ORM) at `data/market.db` (including `product_snapshots` for cross-run historical tracking), strictly validated against shared Zod schemas in [`src/lib/schema.ts`](src/lib/schema.ts).
- **Scraping & Analytics:** Playwright (`scripts/scrape_commerce.ts`), localized sales signals (`scripts/lib/sales-signals.ts`), runtime pixel fingerprinting (`scripts/lib/fingerprint.ts`), social VoC collector (`scripts/scrape_social.ts`), search trends & autocomplete collector (`scripts/scrape_search_trends.ts`), Meta Ad Library & hook auditor (`scripts/scrape_ads.ts`), deterministic FX/VAT engine (`scripts/compute_stats.ts`), and atomic validator (`scripts/validate_and_commit.ts`).

---

## Quick Start

### Prerequisites
- **Node.js** `>= 20` and `npm`
- **Playwright browsers** (installed automatically or via `npx playwright install chromium`)
- An AI coding editor (**Google Antigravity**, **Claude Code**, **Codex**, or **Cursor**) for running `/marketquarry` workflows

### Installation

```bash
git clone https://github.com/victorbalaban/market-quarry.git
cd market-quarry

npm install
npm run setup           # Installs Playwright Chromium, seeds demo DB, and links AI editor skills
npm run dev             # Starts http://localhost:3000
```

Open `http://localhost:3000` to browse runs, or jump straight to the seeded demo:  
`http://localhost:3000/runs/portable-espresso-maker-travel-camping`

---

## Usage Inside Your AI Coding Editor

Run a full multi-region research pipeline directly from your editor chat:

```text
/marketquarry "portable espresso maker for travel and camping"
```

With optional flags:

```text
/marketquarry "espressor portabil" --regions=RO,DE,FR --include-dtc=true
/marketquarry "ergonomic vertical mouse" --regions=DE,IT,ES,US --type=physical
/marketquarry "invoice automation for freelancers" --type=digital_saas
```

### Pipeline Stages

1. **Initialize:** Creates a tracked run in `data/market.db` and `data/runs/<run-id>/raw/` via `scripts/init_run.ts`.
2. **Commerce, Sales Signals & DTC Scrape:** Runs Playwright across regional marketplaces (capturing localized bought/sold/cart/BSR/scarcity badges) and SERP pages 1–4 independent DTC storefronts with runtime pixel detection and Shopify bestseller rank (`scripts/scrape_commerce.ts`).
3. **Social & VoC Scrape:** Collects YouTube, Reddit, and TikTok discussions and verbatim buyer quotes (`scripts/scrape_social.ts`).
4. **Search Trends, Autocomplete & SERP Citations:** Fetches multi-region Google Trends 12-month curves (0–100 + rising/breakout terms), Google/YouTube/Bing/Amazon autocomplete consensus + AI-style question prompts, and SERP domain share-of-voice (`scripts/scrape_search_trends.ts`).
5. **Competitor Paid Ads & Hooks:** Audits top brands/DTC domains on public Meta Ad Library (active creatives + `daysActive` longevity), builds Google Ads Transparency links, and extracts verified YouTube hook benchmarks (`scripts/scrape_ads.ts`).
6. **Deterministic Stats:** Computes exact quartiles, HHI concentration, saturation, EAN SKU spreads, cross-region arbitrage, `verifiedPricingTiers`, `verifiedPositioningPoints`, and sales-badge-anchored revenue bounds via `scripts/compute_stats.ts`.
7. **Grounded Synthesis:** Your editor agent synthesizes buyer pain points, ad hooks, SEO clusters, and a *Build vs. Beat* blueprint from the raw evidence into `synthesis.json`.
8. **Validate, Snapshot & Commit:** `scripts/validate_and_commit.ts` enforces `MarketRunPayloadSchema`, commits atomically to SQLite (including `product_snapshots` for longitudinal Δ price and review/sales velocity across re-runs), and returns `http://localhost:3000/runs/<slug>`.

### Enriching an Existing Run

You can also run the live search-trend and ad collectors directly against any completed run without re-scraping marketplaces:

```bash
npx tsx scripts/scrape_search_trends.ts \
  --runId "<runId>" --query "wooden bike rack" \
  --query-ro "suport bicicleta lemn" --query-de "fahrradhalterung holz" \
  --commit true

npx tsx scripts/scrape_ads.ts --runId "<runId>" --maxBrands 6 --commit true
```

---

## Dashboard Preview

| Overview & Cross-Region Arbitrage | Products & CMS/Pixel Fingerprinting |
| :---: | :---: |
| ![MarketQuarry Overview](docs/screenshots/dashboard-overview.png) | ![Products & Competitors Table](docs/screenshots/products-table.png) |

| Voice of Customer & Social | Marketing, Ad Hooks & SEO Clusters |
| :---: | :---: |
| ![Voice of Customer & Social](docs/screenshots/voc-social.png) | ![Marketing & Sales](docs/screenshots/marketing-sales.png) |

**Build vs. Beat Blueprint & Localized Unit Economics Sandbox**

![Build Blueprint & Margin Sandbox](docs/screenshots/blueprint-sandbox.png)

---

## Dashboard Views

1. **Overview (`1`):** Verified KPI strip, Price Distribution histogram, Price vs. Rating opportunity scatter plot, Saturation & HHI concentration breakdown, and regional currency/VAT splits.
2. **Products & Competitors (`2`):** Searchable, multi-filter TanStack Table with native currency display, CMS/pixel signals, provenance drawers, and RFC-4180 CSV export.
3. **Voice of Customer & Social (`3`):** Ranked buyer pain points, unmet feature requests, and filterable YouTube/Reddit/TikTok evidence cards.
4. **Sales & Demand (`4`, `?tab=sales`):** 5-card Signal Coverage KPI grid (`Verified Modules X/7`, direct sales signals, monthly bought floor, rated coverage, DTC ad pixels), Product Sales & Demand leaderboard, quartile-verified Pricing Tier Analysis (with Strategic toggle), and **Historical Snapshot Velocity** (`product_snapshots` longitudinal Δ price & measured rev/mo across re-runs).
5. **Marketing & Growth (`5`, `?tab=marketing`):** Two focused sub-tabs:
   - **Search & Trends:** Multi-region Google Trends 12-month line chart with clickable color map, SERP & AI citation share-of-voice (with cohort fallback), live autocomplete & conversational AI prompts (top 15 + expand), and synthesized SEO keyword clusters.
   - **Ads & Positioning:** Live Meta Ad Library creatives ranked by `daysActive` longevity, verified YouTube hook benchmarks, 1-click Meta & Google Ads Transparency audit matrix, synthesized ad hook swipe file, and Competitive Positioning Matrix (Data-Backed vs. Strategic toggle).
6. **Build Blueprint & Margin Sandbox (`6`, `?tab=blueprint`):** Actionable *Build vs. Beat* product spec plus an interactive Unit Economics calculator benchmarked against the scraped market median.
7. **Provenance Sheet & Live Polling:** Transparent audit trail distinguishing **Verified** scraped facts from **Estimated** models with formulas, confidence levels, and source URLs.

---

## Cross-Editor & MCP Setup

- **Claude Code compatibility:** `npm run setup:agents` creates `.claude/skills -> ../.agents/skills` and `CLAUDE.md -> AGENTS.md`.
- **Optional Playwright MCP:** Copy [`mcp_config.example.json`](mcp_config.example.json) into your editor's MCP configuration if you also want interactive browser MCP tools alongside the CLI scripts.
- **Custom DB Path:** Set `MARKETQUARRY_DB_PATH` in your environment to override the default `data/market.db` location.

---

## Data Integrity & Anti-Bot Compliance

- **No Hallucinated Numbers:** Statistics are never computed in AI prose; all medians, IQRs, HHI scores, quartile tiers, positioning baselines, and FX/VAT conversions come from `scripts/compute_stats.ts` and `src/lib/marketing-metrics.ts`.
- **Verified vs. Estimated Transparency:** Relative Google Trends (0–100), cross-engine autocomplete consensus, sales badges, and Meta Ad Library creatives are tagged `verified`. Absolute monthly Google search volumes are not publicly exposed without a paid keyword API and remain `estimated`, alongside modeled revenue and margin ranges.
- **No Anti-Bot / CAPTCHA Bypass:** MarketQuarry never solves, clicks through, or bypasses CAPTCHAs or login/bot challenges. Blocked sources are logged transparently in `diagnostics` and gracefully skipped in favor of accessible sources.

---

## Scripts Reference

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start Next.js local server on `http://localhost:3000` |
| `npm run build` | Build production Next.js bundle |
| `npm run typecheck` | Run `tsc --noEmit` across app and scripts |
| `npm run lint` | Run ESLint |
| `npm run db:seed` | Seed demo run into `data/market.db` |
| `npm run setup:agents` | Create `.claude/skills` and `CLAUDE.md` symlinks |
| `npx tsx scripts/scrape_search_trends.ts --runId "<id>" --commit true` | Collect Google Trends, autocomplete & SERP citations |
| `npx tsx scripts/scrape_ads.ts --runId "<id>" --commit true` | Audit Meta Ad Library, transparency links, YouTube hooks & baseline snapshots |

---

## Contributing

Contributions are welcome—especially new regional marketplace adapters, social collectors, and dashboard improvements. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) before opening a pull request.

## Security

See [SECURITY.md](SECURITY.md) for reporting vulnerabilities.

## License

Released under the [MIT License](LICENSE).
