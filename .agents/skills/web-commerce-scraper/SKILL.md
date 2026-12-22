---
name: web-commerce-scraper
description: Extracts product listings, prices, currencies, VAT metadata, ratings, and Schema.org JSON-LD across Romania (eMAG, Compari.ro, Altex, Trendyol), Germany (Amazon.de, Idealo.de, Etsy DE, eBay.de), France (Amazon.fr, Etsy FR, eBay.fr), Italy (Amazon.it, Etsy IT, eBay.it), Spain (Amazon.es, Etsy ES, eBay.es), US (Amazon, Etsy, Walmart, eBay), and SERP pages 1–4 independent DTC storefronts.
license: MIT
compatibility: Requires Node.js >= 20, Playwright, and local Chrome or Chromium binary.
metadata:
  author: MarketQuarry
  version: "1.2"
allowed-tools: Bash Read
---

# Web Commerce Scraper

Deterministically scrapes multi-region marketplace, comparator, and independent DTC listings into `data/runs/<runId>/raw/commerce_raw.json`.

## Supported Marketplaces by Region

- **`RO` (Romania):** `emag.ro`, `compari.ro`, `altex.ro`, `trendyol.ro`
- **`DE` (Germany):** `amazon.de`, `idealo.de`, `etsy.com` (`/de-en`), `ebay.de`
- **`FR` (France):** `amazon.fr`, `idealo.fr`, `etsy.com` (`/fr`), `ebay.fr`
- **`IT` (Italy):** `amazon.it`, `idealo.it`, `etsy.com` (`/it`), `ebay.it`
- **`ES` (Spain):** `amazon.es`, `idealo.es`, `etsy.com` (`/es`), `ebay.es`
- **`US` (United States):** `amazon.com`, `etsy.com` (US), `ebay.com`, `walmart.com`
- **`--include-dtc=true` (default):** Invokes `.agents/skills/independent-web-scraper/` to discover and extract SERP page-1 independent brand/retailer storefronts (`dtc_raw.json`), merging them into `commerce_raw.json`.

## Execution

```bash
npx tsx scripts/scrape_commerce.ts \
  --runId "<runId>" \
  --slug "<slug>" \
  --query "<product or niche>" \
  --type "<physical|digital_saas>" \
  --regions "RO,DE,FR,IT,ES,US" \
  --include-dtc true
```

Or via skill wrapper:
```bash
npx tsx .agents/skills/web-commerce-scraper/scripts/run_commerce.ts --query "<query>" --regions "RO,DE,FR,IT,ES,US"
```

## Anti-Bot Resilience & FX/VAT

- **3-Tier Fallback:** Playwright DOM with GDPR dismissal (`dismissGdprConsent`) -> public search-snippet proxy (`site:<marketplace>`) when DataDome/Cloudflare/CAPTCHA gates appear. Never bypasses CAPTCHAs.
- **Currency & VAT:** Parses European and US price strings (`449,99 Lei`, `1.299,99 €`, `399,00 zł`, `$149.99`), converts via cached Frankfurter/ECB rates, and computes `netPriceEur` and `grossPriceEur`.
- **Localized Sales & Demand Signals (`scripts/lib/sales-signals.ts`):** Extracts `salesSignals` directly from marketplace search cards and tracks `velocitySource`:
  - **Amazon (US/DE/FR/IT/ES):** Localized `"X+ bought in past month"` (`monthlyBoughtMin`), BSR rank/category, badges (`Best Seller`, `Amazon's Choice`, `Overall Pick`, `Limited Deal`), and stock scarcity.
  - **eBay:** Cumulative `"X sold"` (`soldCountCumulative`), `"X watching"` (`watcherCount`), `Top Rated` / low-stock badges.
  - **Etsy:** `"X in cart"` (`inCartCount`), shop total sales (`shopTotalSales`), `Bestseller` / `Star Seller` / `Popular Now` / `Etsy's Pick`, plus ratings/review counts.
  - **eMAG / Trendyol:** Stock scarcity (`Ultimele X produse`, `son X ürün`), favorite/order counters, and seller badges.
