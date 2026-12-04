---
name: web-commerce-scraper
description: Extracts product listings, prices, currencies, VAT metadata, ratings, and Schema.org JSON-LD across Romania (eMAG, Compari.ro, Altex, Trendyol), Europe (Etsy EU, Amazon.de, Idealo.de, Allegro, Bol, eBay.de), US (Amazon, Etsy, Walmart, eBay), and SERP page-1 independent DTC storefronts.
license: MIT
compatibility: Requires Node.js >= 20, Playwright, and local Chrome or Chromium binary.
metadata:
  author: MarketQuarry
  version: "1.1"
allowed-tools: Bash Read
---

# Web Commerce Scraper

Deterministically scrapes multi-region marketplace, comparator, and independent DTC listings into `data/runs/<runId>/raw/commerce_raw.json`.

## Supported Marketplaces by Region

- **`RO` (Romania):** `emag.ro`, `compari.ro`, `altex.ro`, `trendyol.ro`
- **`EU` (Europe / UK):** `amazon.de`, `idealo.de`, `etsy.com` (EU), `ebay.de`, `allegro.pl`, `bol.com`
- **`US` (United States):** `amazon.com`, `etsy.com` (US), `ebay.com`, `walmart.com`
- **`--include-dtc=true` (default):** Invokes `.agents/skills/independent-web-scraper/` to discover and extract SERP page-1 independent brand/retailer storefronts (`dtc_raw.json`), merging them into `commerce_raw.json`.

## Execution

```bash
npx tsx scripts/scrape_commerce.ts \
  --runId "<runId>" \
  --slug "<slug>" \
  --query "<product or niche>" \
  --type "<physical|digital_saas>" \
  --regions "RO,EU,US" \
  --include-dtc true
```

Or via skill wrapper:
```bash
npx tsx .agents/skills/web-commerce-scraper/scripts/run_commerce.ts --query "<query>" --regions "RO,EU,US"
```

## Anti-Bot Resilience & FX/VAT

- **3-Tier Fallback:** Playwright DOM with GDPR dismissal (`dismissGdprConsent`) -> public search-snippet proxy (`site:<marketplace>`) when DataDome/Cloudflare/CAPTCHA gates appear. Never bypasses CAPTCHAs.
- **Currency & VAT:** Parses European and US price strings (`449,99 Lei`, `1.299,99 €`, `399,00 zł`, `$149.99`), converts via cached Frankfurter/ECB rates, and computes `netPriceEur` and `grossPriceEur`.
