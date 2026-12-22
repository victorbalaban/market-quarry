---
name: run-validator
description: Validates assembled multi-region MarketQuarry run artifacts (commerce, independent DTC, social, FX/VAT analytics, and synthesis) against MarketRunPayloadSchema and atomically commits to SQLite (data/market.db).
license: MIT
compatibility: Requires Node.js >= 20, tsx, and better-sqlite3.
metadata:
  author: MarketQuarry
  version: "1.2"
allowed-tools: Bash Read
---

# Run Validator & SQLite Commit

Validates `manifest.json`, `raw/commerce_raw.json`, optional `raw/dtc_raw.json`, optional `raw/social_raw.json`, optional `raw/search_trends.json`, optional `raw/ad_intel.json`, `analytics.json`, and `synthesis.json` against `MarketRunPayloadSchema` (`src/lib/schema.ts`) before persisting to `data/market.db`.

## Execution

```bash
npx tsx scripts/validate_and_commit.ts --runId "<runId>"
```

Or via skill wrapper:
```bash
npx tsx .agents/skills/run-validator/scripts/run_validate.ts --runId "<runId>"
```

## Behavior

- **Merge & Deduplicate:** Combines `raw/commerce_raw.json` and `raw/dtc_raw.json` (if present) by normalized URL/title and preserves `regions` and `includeDtc` flags from `manifest.json`.
- **Validation Gate:** On Zod validation failure, prints exact field paths + error messages, records failure diagnostics in SQLite, and exits with code `1`.
- **Atomic SQLite Commit:** Replaces/upserts rows transactionally across `runs` (including `search_intel_json` and `ad_intel_json`), `products` (including VAT/EUR, CMS, runtime pixels, shipping signals, `sales_signals_json`, and Meta Ad Library URLs), `pain_points`, `social_signals`, and `gtm_assets`, then prints `reportUrl` (`http://localhost:3000/runs/<slug>`).
- **Longitudinal Snapshot Tracking (`product_snapshots`):** Automatically archives canonical URL snapshots (`price_usd`, `net_price_eur`, `rating`, `review_count`, `monthly_bought_min`, `sold_count_cumulative`, `bsr_rank`, `in_stock`, `captured_at`) on every commit so future re-runs compute real cross-run Δ price and review/sales velocity via `computeHistoricalVelocityForProducts()`.
