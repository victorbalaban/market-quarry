# Changelog

All notable changes to **MarketQuarry** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-04

### Added
- **Local-First Next.js 15 Dashboard:** Runs index (`/`) and 6-view run report (`/runs/[slug]`) covering Overview, Products & Competitors, Voice of Customer & Social, Marketing & Sales, Build Blueprint & Margin Sandbox, and Provenance Sheet.
- **Multi-Region Scraping Pipeline:** Playwright commerce scrapers across Romania (`emag.ro`, `compari.ro`, `altex.ro`, `trendyol.ro`), Europe (`amazon.de`, `idealo.de`, `etsy.com`, `allegro.pl`, `bol.com`, `ebay.de`), United States (`amazon.com`, `etsy.com`, `walmart.com`, `ebay.com`), and SERP page-1 independent DTC storefronts.
- **Social & VoC Intelligence:** YouTube, Reddit, and TikTok evidence collection with graceful fallbacks.
- **Deterministic FX/VAT Engine:** Cached Frankfurter/ECB FX rates (`data/fx-cache.json`), regional VAT stripping, Gross/Net `EUR`, `RON`, and `USD` normalization, IQR, HHI concentration, saturation scores, EAN SKU spreads, and cross-region arbitrage.
- **AI Editor Integration (`/marketquarry`):** Modular `.agents/skills/` workflow compatible with Google Antigravity, Claude Code, Codex, and Cursor—requiring zero external LLM API keys in the webapp.
- **Strict Data Integrity & Validation:** Shared Zod contract (`src/lib/schema.ts`), SQLite persistence (`data/market.db`), and explicit `verified` vs. `estimated` provenance tracking.
- **Open-Source Governance:** `README.md`, `LICENSE` (MIT), `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, GitHub Actions CI, and issue/PR templates.
