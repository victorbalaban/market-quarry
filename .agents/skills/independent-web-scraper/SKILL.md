---
name: independent-web-scraper
description: Discovers independent DTC storefronts across Google SERP pages 1–4 (minimum 2 pages, up to 4 pages, with DuckDuckGo/Bing fallbacks) across Romania, Europe, and the US, dismisses GDPR cookie overlays, runs a 4-tier Schema.org/Shopify/CTA/DOM product extractor, and fingerprints CMS platforms, ad tracking pixels, and local shipping signals without extra HTTP requests.
license: MIT
compatibility: Requires Node.js >= 20, Playwright, and local Chrome or Chromium binary.
metadata:
  author: MarketQuarry
  version: "1.1"
allowed-tools: Bash Read
---

# Independent Web (Google SERP Pages 1–4 DTC) Scraper

Discovers and extracts independent brand/retailer storefronts outside major marketplaces, saving verified product pricing, VAT metadata, CMS stacks, and ad pixel fingerprints into `data/runs/<runId>/raw/dtc_raw.json` (and merged into `commerce_raw.json` when `--include-dtc=true`).

## Pipeline Modules

- `scripts/lib/serp-discovery.ts`: Generates localized commercial queries (`RO`: `pret`, `DE`: `kaufen`, `FR`: `acheter`, `IT`: `acquistare`, `ES`: `comprar`, `US`: `buy price`), crawls Google SERP across at least 2 and up to 4 pages (`--minSerpPages`, `--maxSerpPages`, with paginated DuckDuckGo and Bing fallbacks), excludes marketplaces, review blogs, social sites, and PDFs, filters by query keyword relevance, and isolates up to 20 independent storefront URLs per region (max 2 per host).
- `scripts/lib/gdpr-dismiss.ts`: Dismisses OneTrust, Cookiebot, CookieYes, Didomi, and localized RO/DE/FR/EN consent overlays (`Acceptă toate`, `Alle akzeptieren`, `Accept all`) before DOM extraction.
- `scripts/scrape_independent_dtc.ts`: Executes the **4-Tier Product Extraction Waterfall**:
  1. **Tier 1:** `application/ld+json` (`Schema.org/Product`, `ItemList`, `Offer`, `AggregateRating`, `gtin13`/`sku`), extracting up to 5 relevant products on collection/category pages.
  2. **Tier 2:** Shopify `/products/<handle>.json` endpoint, OpenGraph `product:price:amount` / `og:price:amount`, and microdata `itemprop="price"`.
  3. **Tier 3:** Price + currency regex proximity to localized Add-to-Cart CTAs (`Adaugă în coș`, `Add to cart`, `In den Warenkorb`, `Ajouter au panier`).
  4. **Tier 4:** Rendered Playwright DOM fallback with shipping-fee string filtering.
- `scripts/lib/fingerprint.ts`: Detects CMS (`Shopify`, `WooCommerce`, `Gomag`, `MerchantPro`, `PrestaShop`, `OpenCart`, `Shopware`, `Magento`, `Custom`), ad/tracking stack via **HTML + runtime network requests (`page.on("request")` captured through GDPR dismissal)** (`Meta Pixel`, `TikTok Pixel`, `Google Ads / gtag`, `GA4`, `GTM`, `Klaviyo`, `Omnisend`, `Pinterest Tag`, `Snap Pixel`, `Microsoft Clarity`, `Hotjar`, `LinkedIn Insight`, `Shopify Web Pixels`), local shipping signals (`ramburs` COD, `easybox`/locker, free-shipping thresholds, stock), and builds a direct Meta Ad Library URL when Meta Pixel is active.
- **Shopify Bestseller Rank:** Probes `/collections/all?sort_by=best-selling` once per Shopify origin (cached, SSRF-safe) to populate `salesSignals.bestsellerRank` for extracted product handles.

## Execution

Standalone DTC extraction:
```bash
npx tsx scripts/scrape_independent_dtc.ts \
  --runId "<runId>" \
  --query "<product or niche>" \
  --regions "RO,DE,FR,IT,ES,US"
```

Or via skill wrapper:
```bash
npx tsx .agents/skills/independent-web-scraper/scripts/run_dtc.ts --query "<query>" --regions "RO,DE,FR,IT,ES,US"
```
