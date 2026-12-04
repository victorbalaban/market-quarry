---
name: independent-web-scraper
description: Discovers SERP page-1 independent DTC storefronts across Romania, Europe, and the US, dismisses GDPR cookie overlays, runs a 4-tier Schema.org/Shopify/CTA/DOM product extractor, and fingerprints CMS platforms, ad tracking pixels, and local shipping signals without extra HTTP requests.
license: MIT
compatibility: Requires Node.js >= 20, Playwright, and local Chrome or Chromium binary.
metadata:
  author: MarketQuarry
  version: "1.0"
allowed-tools: Bash Read
---

# Independent Web (SERP Page-1 DTC) Scraper

Discovers and extracts independent brand/retailer storefronts outside major marketplaces, saving verified product pricing, VAT metadata, CMS stacks, and ad pixel fingerprints into `data/runs/<runId>/raw/dtc_raw.json` (and merged into `commerce_raw.json` when `--include-dtc=true`).

## Pipeline Modules

- `scripts/lib/serp-discovery.ts`: Generates localized commercial queries (`RO`: `pret cumpara magazin site:.ro`, `EU`: `kaufen preis` / `acheter prix`, `US`: `buy online price store`), excludes marketplaces, review blogs, social sites, and PDFs, and isolates up to 10–15 independent storefront URLs per region.
- `scripts/lib/gdpr-dismiss.ts`: Dismisses OneTrust, Cookiebot, CookieYes, Didomi, and localized RO/DE/FR/EN consent overlays (`Acceptă toate`, `Alle akzeptieren`, `Accept all`) before DOM extraction.
- `scripts/scrape_independent_dtc.ts`: Executes the **4-Tier Product Extraction Waterfall**:
  1. **Tier 1:** `application/ld+json` (`Schema.org/Product`, `Offer`, `AggregateRating`, `gtin13`/`sku`).
  2. **Tier 2:** Shopify `/products/<handle>.json` endpoint, OpenGraph `product:price:amount` / `og:price:amount`, and microdata `itemprop="price"`.
  3. **Tier 3:** Price + currency regex proximity to localized Add-to-Cart CTAs (`Adaugă în coș`, `Add to cart`, `In den Warenkorb`, `Ajouter au panier`).
  4. **Tier 4:** Rendered Playwright DOM fallback with shipping-fee string filtering.
- `scripts/lib/fingerprint.ts`: Detects CMS (`Shopify`, `WooCommerce`, `Gomag`, `MerchantPro`, `PrestaShop`, `OpenCart`, `Shopware`, `Magento`, `Custom`), ad stack (`Meta Pixel`, `TikTok Pixel`, `Google Ads / gtag`, `Klaviyo`), local shipping signals (`ramburs` COD, `easybox`/locker, free-shipping thresholds, stock), and builds a direct Meta Ad Library URL when Meta Pixel is active.

## Execution

Standalone DTC extraction:
```bash
npx tsx scripts/scrape_independent_dtc.ts \
  --runId "<runId>" \
  --query "<product or niche>" \
  --regions "RO,EU,US"
```

Or via skill wrapper:
```bash
npx tsx .agents/skills/independent-web-scraper/scripts/run_dtc.ts --query "<query>" --regions "RO,EU,US"
```
