---
name: market-stats-engine
description: Runs deterministic market analytics over scraped commerce and DTC listings, caching daily Frankfurter/ECB FX rates, stripping regional VAT (RO 21%, DE 19%, FR 20%, IT 22%, ES 21%, US 0%), and computing Net/Gross EUR medians, IQR, HHI, saturation, EAN spreads, and cross-region arbitrage scores.
license: MIT
compatibility: Requires Node.js >= 20 and tsx.
metadata:
  author: MarketQuarry
  version: "1.2"
allowed-tools: Bash Read
---

# Market Stats Engine

Never compute medians, quartiles, VAT adjustments, HHI, or revenue bands manually in prose. Always run the deterministic TypeScript analytics engine over `raw/commerce_raw.json` (and `raw/dtc_raw.json` when present).

## Execution

```bash
npx tsx scripts/compute_stats.ts --runId "<runId>"
```

Or via skill wrapper:
```bash
npx tsx .agents/skills/market-stats-engine/scripts/run_stats.ts --runId "<runId>"
```

## Currency & VAT Normalization

- **Daily FX Cache (`data/fx-cache.json`):** Fetches `https://api.frankfurter.app/latest?from=EUR` once per day and falls back to `FALLBACK_EUR_RATES` when offline.
- **VAT Rules (`src/lib/fx-vat.ts`):**
  - **US:** `vatIncluded: false`, `vatRate: 0`.
  - **RO:** `vatIncluded: true`, `vatRate: 0.21` (21% standard VAT; `0.11` reduced rate constant available).
  - **DE / FR / IT / ES:** `vatIncluded: true`, `DE: 0.19`, `FR: 0.20`, `IT: 0.22`, `ES: 0.21` (other European countries detected by TLD keep exact country VAT rates, e.g. `GB/AT: 0.20`, `NL/BE/CZ: 0.21`, `PL: 0.23`, `SE: 0.25`, `HU: 0.27`).
- Normalizes every listing into `netPriceEur`, `grossPriceEur`, and `price` (USD).

## Computed Outputs (`data/runs/<runId>/analytics.json`)

- **Descriptive & Distribution (`statsProvenance.dataType = "verified"`):** `minPrice`, `maxPrice`, `meanPrice`, `p25Price`, `medianPrice`, `p75Price`, `iqrPrice`, `medianNetEur`, `medianGrossEur`, `weightedRating`, `priceHistogram`, `scatterPoints`.
- **Cross-Region & Channel Analytics:**
  - `regionalBreakdown`: `RO`, `DE`, `FR`, `IT`, `ES`, and `US` listing counts, median Net/Gross EUR, P25/P75, avg rating, and DTC vs. Marketplace counts.
  - `channelSpread`: `marketplaceMedianNetEur`, `independentDtcMedianNetEur`, `priceComparatorMedianNetEur`, `dtcPremiumPercent`.
  - `eanSkuSpreads`: Price dispersion across identical `gtinEan` SKUs.
  - `crossRegionArbitrage`: `opportunityScore` (`0–100`), `netSpreadEur`, `spreadPercent`, and provenance.
- **Sales Velocity, Deterministic Tiers & Positioning (`src/lib/marketing-metrics.ts`, browser-safe):**
  - `salesVelocitySummary`: Counts listings with direct sales signals, `totalMonthlyBoughtFloor`, `totalCumulativeSold`, DTC pixel coverage (`pixelDetectedDtcCount`, `pixelCounts`), and `topSellers` leaderboard.
  - `verifiedPricingTiers`: Quartile-anchored bands (`P0–P25`, `P25–P50`, `P50–P75`, `P75–P100`) with exact `listingCount`, `sharePercent`, `medianRating`, `avgReviewVelocityMonthly`, `monthlyBoughtFloor`, and `verified` provenance.
  - `verifiedPositioningPoints`: Objective X/Y positioning scores (P5–P95 price percentile vs. rating/review/sales depth) with `verified` provenance.
- **Saturation & Revenue Band:** `hhiConcentration`, `top3BrandSharePercent`, `saturationScore`, and transparent `estimatedMarketRevenue` band anchored on `monthlyBoughtMin * price` (`[1.0x..2.2x]`) where observed sales badges exist, falling back to `reviewVelocityMonthly` bounds otherwise.
- **Module Boundary:** Keep pure browser-safe analytics in `src/lib/marketing-metrics.ts` so client components never pull in `fx-vat.ts` (`node:fs`).
