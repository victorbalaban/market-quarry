# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Solo e-commerce & DTC sellers** researching physical product niches, competitor pricing, and cross-border arbitrage across Romania (RO), Germany (DE), France (FR), Italy (IT), Spain (ES), and the US.
- **Indie SaaS & digital product builders** evaluating competitors, feature gaps, and pricing tiers (`digital_saas` runs).
- **Growth & marketing analysts** conducting structured market teardowns, Voice-of-Customer (VoC) mining, and ad-hook research.
- **Operating mode:** Internal personal research workbench for the owner's own research.

## Product Purpose

MarketQuarry turns raw multi-region marketplace listings, SERP page-1 independent DTC storefronts, and social VoC discussions (YouTube, Reddit, TikTok) into a local, audit-ready market intelligence dashboard. Success means making high-confidence product, pricing, positioning, and margin decisions grounded in verified scraped evidence rather than guesswork or unverified AI summaries.

## Positioning

A local-first, zero-API-key market intelligence workbench that runs directly inside AI coding editors (Google Antigravity, Claude Code, Codex, Cursor) using the user's existing AI subscription. Unlike cloud SaaS research tools or generic LLM wrappers, MarketQuarry separates deterministic FX/VAT math and Playwright scraping from AI synthesis, enforces strict Zod contracts (`src/lib/schema.ts`), and distinguishes **Verified** scraped facts from **Estimated** models with explicit formulas, confidence levels, and source URLs.

## Operating Context

- **Environment:** Strictly local personal workbench running Next.js on `http://localhost:3000` backed by local SQLite (`data/market.db`).
- **Primary workflow:** Triggered via `/marketquarry "<query>" [--regions=RO,DE,FR,IT,ES,US] [--include-dtc=true] [--type=physical|digital_saas]` inside the AI coding editor, which orchestrates:
  1. Run initialization (`scripts/init_run.ts`)
  2. Multi-region marketplace & SERP page-1 DTC scraping (`scripts/scrape_commerce.ts`)
  3. Social & VoC collection (`scripts/scrape_social.ts`)
  4. Deterministic FX/VAT normalization & stats (`scripts/compute_stats.ts` using cached Frankfurter/ECB rates in `data/fx-cache.json`)
  5. Grounded synthesis (`synthesis.json`)
  6. Schema validation & atomic SQLite commit (`scripts/validate_and_commit.ts`)
- **Dashboard surfaces:** Research Runs index (`/`), plus 6 run report views (`/runs/[slug]`): Overview, Products & Competitors, Voice of Customer & Social, Marketing & Sales, Build Blueprint & Margin Sandbox, and Provenance Sheet & Live Polling.

## Capabilities and Constraints

- **Multi-region & multi-currency:** Supports RO (`emag.ro`, `compari.ro`, `altex.ro`, `trendyol.ro`), DE (`amazon.de`, `idealo.de`, `etsy.com/de-en`, `ebay.de`), FR (`amazon.fr`, `idealo.fr`, `etsy.com/fr`, `ebay.fr`), IT (`amazon.it`, `idealo.it`, `etsy.com/it`, `ebay.it`), ES (`amazon.es`, `idealo.es`, `etsy.com/es`, `ebay.es`), US (`amazon.com`, `etsy.com`, `walmart.com`, `ebay.com`), and localized independent DTC storefronts; strips regional VAT and normalizes to Gross/Net EUR, RON, and USD while preserving native price and currency.
- **Zero external LLM API keys in the webapp:** All synthesis happens in the editor agent session; the web UI is purely a deterministic viewer, filterable table, and unit-economics sandbox.
- **Strict data integrity:** Every metric must distinguish `verified` scraped data from `estimated` models with provenance. Never calculate statistics in AI prose; all quartiles, HHI, saturation, and revenue bands come from `scripts/compute_stats.ts`.
- **Anti-bot compliance:** Never solve, click through, or bypass CAPTCHAs or bot challenges; log blocked sources in `diagnostics` and fall back to accessible sources.
- **Shared contract:** `src/lib/schema.ts` is the single source of truth across Next.js UI, SQLite repository (`src/db/repository.ts`), and CLI scripts.

## Brand Commitments

- **Product name:** MarketQuarry.
- **Voice:** Analytical, factual, transparent, and audit-oriented—clarity and data provenance take precedence over marketing fluff.

## Evidence on Hand

- Seeded demo run in `data/market.db` (`/runs/portable-espresso-maker-travel-camping`) via `npm run db:seed`.
- Project documentation and agent rules in `README.md` and `AGENTS.md`.
- Shared Zod contracts in `src/lib/schema.ts`.
- No external customer testimonials, press, or third-party benchmarks exist; future work must not fabricate them.

## Product Principles

1. **Verified before estimated:** Never blur scraped facts with modeled estimates; always expose formulas, confidence levels, and source URLs.
2. **Deterministic math, grounded synthesis:** Let scripts compute every number and let the AI editor synthesize only what is grounded in scraped raw files.
3. **Local-first & zero-lock-in:** Keep all runs, FX caches, and scraped evidence in local SQLite and JSON files with no external LLM keys required.
4. **Cross-border comparability:** Normalize currencies and strip regional VAT consistently so RO, DE, FR, IT, ES, and US listings can be compared apples-to-apples.
5. **Operator speed:** Surface high-signal pricing spreads, saturation, VoC pain points, and margin math without clutter.
