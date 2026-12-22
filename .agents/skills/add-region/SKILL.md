---
name: add-region
description: Step-by-step guide and parity verifier for adding a new country/market region to MarketQuarry (using Romania/RO as the reference benchmark). Covers schema, DB, FX/VAT, localized browser contexts, marketplace & price-comparator adapters, SERP DTC discovery, GDPR dismissal, CTA/shipping fingerprinting, social commerce & VoC, dashboard UI presets, docs, and verification.
license: MIT
compatibility: Designed for Google Antigravity, Claude Code, Codex, and Cursor with Node.js >= 20 and tsx.
metadata:
  author: MarketQuarry
  version: "1.0"
allowed-tools: Bash Read Write Edit
---

# Add a New Region / Market (`add-region`)

Use this skill whenever adding a new country market (e.g., `PL`, `NL`, `GB`, `PT`, `AT`, `SE`, `HU`, `CZ`) to MarketQuarry so that the new region gets a **separate, complete, apples-to-apples scrape** across marketplaces, price comparators, independent DTC storefronts, social VoC, VAT/FX analytics, and dashboard UI.

## Core Rules

1. **Countries Only (No Macro-Blocs):** Always add individual ISO country codes (e.g., `PL`, `NL`, `GB`), never broad blocs like `EU` that overlap with member countries like `RO`, `DE`, `FR`, `IT`, or `ES`.
2. **Preserve Exact `countryCode` for VAT:** Never conflate `regionCode` with a wrong country's VAT rate.
3. **Never Bypass Anti-Bot / CAPTCHA Walls:** Use Playwright DOM extraction with `dismissGdprConsent()` and fall back to locale-scoped search snippet proxies (`searchWebIndexWithFallback({ query, kl })`) when blocked.
4. **Always Exclude Local Marketplaces from DTC Discovery:** Every local marketplace and price comparator you add must also be added to `EXCLUDED_DOMAINS` in `scripts/lib/serp-discovery.ts` so it is never misclassified as an independent DTC storefront.

## Reference Benchmark: Romania (`RO`)

Use Romania (`RO`) as the completeness blueprint when implementing any new region:

| Layer | Romania (`RO`) Reference Implementation |
| --- | --- |
| **Region / Locale / Currency** | `RO` · `ro-RO` · `RON` · standard VAT `0.21` (reduced `0.11`) |
| **Browser Context** | `makeLocalizedContext("ro-RO", "ro-RO,ro;q=0.9,en;q=0.7")` in `scrape_commerce.ts` and `scrape_independent_dtc.ts` |
| **Marketplaces** | `emag.ro`, `altex.ro`, `trendyol.ro` (dedicated Playwright adapters + search fallback) |
| **Price Comparator** | `compari.ro` (`channelType: "price_comparator"`) |
| **SERP DTC Queries** | 2 commercial queries (`<base> pret`, `<base>`) + automatic `site:.ro <base>` boost pass when `< 3` local-TLD hits |
| **Local TLD Scoping** | `LOCAL_TLDS_BY_REGION.RO = [".ro"]`, `STRICT_COUNTRY_TLDS` entry, `PRIMARY_COUNTRY_TLD_BY_REGION.RO = ".ro"` |
| **DTC Exclusion List** | `emag.ro`, `compari.ro`, `altex.ro`, `flanco.ro`, `trendyol.`, `olx.`, `okazii.ro`, `breslo.ro`, `favi.ro`, `price.ro` |
| **GDPR Dismissal** | `acceptă toate`, `acceptă tot`, `sunt de acord` (`scripts/lib/gdpr-dismiss.ts`) |
| **Tier-3 ATC CTAs** | `adaugă în coș`, `adauga in cos` (`scripts/scrape_independent_dtc.ts`) |
| **Category URL & Shipping Filters** | `categorie`, `categorie-produs`, `cautare`; exclude `livrare`, `transport`, `de la`, `pană la` |
| **Storefront Fingerprinting** | CMS (`Gomag`, `MerchantPro`), COD (`ramburs`, `plata la livrare`), lockers (`easybox`, `sameday locker`, `fanbox`), free shipping (`livrare gratuita`), stock (`în stoc` / `stoc epuizat`) |
| **Social VoC (`scrape_social.ts`)** | Subreddits (`r/Romania`, `r/CasualRO`, `r/roFrugal`) + YouTube suffix `pareri` + `--query-ro` |
| **Social Commerce** | `klForRegion("RO") = "ro-ro"`, `pret OR lei OR ron`, `site:ro.pinterest.com/pin` |
| **FX/VAT & Stats** | `COUNTRY_STANDARD_VAT.RO = 0.21`, `COUNTRY_DEFAULT_CURRENCY.RO = "RON"`, `FALLBACK_EUR_RATES.RON` |
| **UI Presets & Copy** | `PHYSICAL_REGION_PRESETS.RO` & `SAAS_REGION_PRESETS.RO` in `BlueprintSandboxView.tsx`; VAT subtitle in `OverviewView.tsx` |

## Complete Implementation Checklist

Let `<CODE>` be the uppercase ISO code (e.g., `PL`), `<code>` lowercase (`pl`), `<kl>` DuckDuckGo locale (`pl-pl`), `<locale>` BCP-47 (`pl-PL`), `<tld>` primary TLD (`.pl`), and `<CUR>` currency (`PLN`).

### 1. Shared Schema & Database Layer
- **`src/lib/schema.ts`**: Append `"<CODE>"` to `REGION_CODES`. `RegionCodeSchema` and `MarketRunPayloadSchema.regions` derive from it automatically.
- **`src/db/schema.ts`** & **`src/db/index.ts`**: Update default `regions_json` comment/value if changing default regions for new runs (do not break existing stored runs).
- **`src/db/repository.ts`**: Confirm `parseStoredRegions()` reads `<CODE>` via `REGION_CODES` (automatic when using `REGION_CODES`).

### 2. Currency, FX & VAT Normalization
- **`src/lib/fx-vat.ts`**:
  - Verify `<CODE>` is in `COUNTRY_STANDARD_VAT` with the verified standard VAT rate (e.g., `PL: 0.23`).
  - Verify `<CODE>` is in `COUNTRY_DEFAULT_CURRENCY` (`<CUR>`).
  - Verify `<CUR>` exists in `FALLBACK_EUR_RATES` and in the Frankfurter API query string inside `getDailyFxRatesFromEur()`.
  - Ensure `inferCountryAndRegionFromUrlOrPlatform()` returns `{ regionCode: "<CODE>", countryCode: "<CODE>" }` for `.<tld>` and every new marketplace `platform` name — **check country TLDs before any generic multi-country platform fallback** (like `amazon_eu`).
- **`scripts/lib/currency.ts`**:
  - Verify `detectCurrencyFromText()` recognizes the local symbol/code (e.g., `zł`/`PLN`, `Ft`/`HUF`, `Kč`/`CZK`).
  - Verify `<CUR>` is in `EURO_DOT_THOUSANDS_CURRENCIES` if it uses comma decimals (`1.299,99`).
- **`src/lib/stats.ts`**:
  - Add `"<code> retailer"` to `GENERIC_PLACEHOLDER_BRANDS`.
  - Update the VAT methodology string in `crossRegionArbitrage.provenance.methodology`.

### 3. CLI Flags & Locale Hints
- **`scripts/lib/run-utils.ts`**:
  - Add `"<code>"` to `MarketRegion`.
  - Add `<CODE>_REGION_HINTS` (country name, major marketplaces, `.tld`) and wire it into `detectRegion()`.
  - Handle `if (single === "<code>") return ["<CODE>"];` in `parseRegionsList()`.
  - Add `localeHintsFromKl()` case for `"<kl>"` returning `{ acceptLanguage, cc: "<CODE>", setlang: "<lang>" }` so DuckDuckGo and Bing HTML fallbacks stay localized.
  - Add `--query-<code>` / `query<Code>` parsing in `parseLocalizedQueriesFlags()`.

### 4. Marketplaces & Price Comparators
- **`src/lib/schema.ts`** (`ProductPlatformSchema`): Add any new platform enum values if not already present (e.g., `allegro`, `bol`, `ceneo`, `skroutz`).
- **`scripts/lib/marketplace-adapters.ts`**:
  - Reuse `scrapeAmazonAdapter` / `scrapeEbayAdapter` / `scrapeEtsyAdapter` / `scrapeIdealoAdapter` where available:
    - Add localized Amazon rating/review aria-labels (`out of 5 stars`, `von 5 Sternen`, `sur 5`, `su 5 stelle`, `de 5 estrellas`, etc.).
    - Add Etsy path mapping in `etsyPathByRegion`.
    - Add eBay domain to `scrapeEbayAdapter`'s `domain` union and localized `"New Listing"` prefix stripper.
    - Add Idealo domain to `scrapeIdealoAdapter` if applicable (verify URL path: `/preisvergleich/MainSearchProductCategory.html` vs `/MainSearchProductCategory.html`).
  - For country-specific marketplaces/comparators (analogous to `emag.ro`, `compari.ro`, `altex.ro`, `trendyol.ro`):
    - Wait for product cards briefly (`waitForSelector(..., { timeout: 3000-3500 }).catch(() => {})`) for CSR sites.
    - Include JSON-LD `ItemList`/`Product` fallback before falling back to search snippet proxy.
    - On anti-bot/CAPTCHA/empty DOM, return `fallbackMarketplaceSearchProxy({ ..., kl: "<kl>", regionCode: "<CODE>", countryCode: "<CODE>", defaultCurrency: "<CUR>" })`.
- **`scripts/scrape_commerce.ts`**:
  - Create a localized Playwright context (`makeLocalizedContext("<locale>", "<lang>-<CODE>,<lang>;q=0.9,en;q=0.7")`), run `installPlaywrightSsrfGuard()`, and add `<CODE>` to `contextsByRegion`.
  - Add a dedicated `if (regions.includes("<CODE>") && productType === "physical")` block invoking the region's marketplaces and price comparator.
  - Verify `regionCoverage` logs `status: "ok"` (requires both marketplace/comparator AND independent DTC when `--include-dtc=true`).

### 5. Independent DTC Discovery (`scripts/lib/serp-discovery.ts`)
- Add every local marketplace & comparator domain to **`EXCLUDED_DOMAINS`**.
- Add local commercial words (`buy`, `shop`, `price`, etc.) and common prepositions to **`STOP_WORDS`**.
- Add **`buildLocalizedCommercialQueries()`** branch for `<CODE>` with **2 localized commercial queries** for `physical` products (e.g., `<base> <buy_word>` and `<base> <shop_word>`) and 1 for `digital_saas`.
- Add `<CODE>` to **`LOCAL_TLDS_BY_REGION`**, **`STRICT_COUNTRY_TLDS`**, and **`PRIMARY_COUNTRY_TLD_BY_REGION`** so:
  - Foreign country-specific TLDs are never mislabeled as `<CODE>`.
  - `<CODE>` automatically gets the `site:<tld> <base>` boost pass when `< 3` local-TLD hits are found.
  - Local-TLD storefronts are sorted first before global `.com` candidates.

### 6. DTC Extraction, GDPR & Storefront Fingerprinting
- **`scripts/lib/gdpr-dismiss.ts`**: Add localized consent accept button patterns to `CONSENT_TEXT_PATTERNS`.
- **`scripts/scrape_independent_dtc.ts`**:
  - Add localized Add-to-Cart / Buy Now phrases to `ADD_TO_CART_CTAS`.
  - Add localized category/search path tokens to `isLikelyCategoryUrl()`.
  - Add localized shipping/range words to the exclusion regexes in `tryTier3AtcProximity()`, `tryTier4ProductCards()`, and `tryTier4DomFallback()`.
  - Add `<CODE>` localized context in standalone `main()` (`contextsByRegion`).
- **`scripts/lib/fingerprint.ts`**:
  - Add dominant local CMS platforms if applicable (e.g., `Gomag`/`MerchantPro` for `RO`, `Shopware` for `DE`).
  - Add localized COD terms, parcel-locker networks, free-shipping threshold/generic patterns, and in-stock/out-of-stock terms to `extractShippingSignals()`.
  - (`buildMetaAdLibraryUrl()` already accepts `countryCode`.)

### 7. Social Commerce & Voice-of-Customer
- **`scripts/lib/social-commerce-adapters.ts`**:
  - Add `<CODE>: "<kl>"` to `klForRegion()`.
  - Add localized price/buy keywords and local Pinterest subdomain (e.g., `site:pl.pinterest.com/pin`) in `buildSocialSerpQueries()`.
  - Update `defaultCurrencyForRegion()` and `inferSocialRegionAndCountry()` if `<CUR>` is not `EUR`.
- **`scripts/scrape_social.ts`**:
  - Add `case "<code>"` / branch in `fetchRedditViaSearchFallback()` with 2–3 active local subreddits.
  - Add `socialQueryForRegion` and a localized YouTube review suffix (`ytSuffix`, matching RO's `pareri`).

### 8. Dashboard UI & Unit Economics
- **`src/components/dashboard/BlueprintSandboxView.tsx`**: Add `<CODE>` VAT + return/churn preset to both `PHYSICAL_REGION_PRESETS` and `SAAS_REGION_PRESETS`.
- **`src/components/dashboard/OverviewView.tsx`**: Update the VAT subtitle to include `<CODE> (<vat>%)`.
- **`src/components/DashboardHomeClient.tsx`**: Update example `/marketquarry` commands and empty-state copy if promoting `<CODE>` as a default region.
- **`src/components/dashboard/RunDashboardClient.tsx`** & **`RunDashboardSkeleton.tsx`**: Derive region filter pills dynamically from `REGION_CODES` (no manual edit needed).

### 9. Documentation, Seed Data & Skills
- Update `AGENTS.md`, `README.md`, `PRODUCT.md`, `package.json` description, `.agents/skills/marketquarry/SKILL.md`, `.agents/skills/web-commerce-scraper/SKILL.md`, `.agents/skills/independent-web-scraper/SKILL.md`, `.agents/skills/market-stats-engine/SKILL.md`, and `.agents/skills/social-video-intel/SKILL.md`.
- Keep `src/db/seed-data.ts` passing `MarketRunPayloadSchema`.

## Verification

Run the automated parity verifier script for the new region (or all regions) compared against the `RO` benchmark:

```bash
# Verify a single new region against RO standards
npx tsx .agents/skills/add-region/scripts/verify_region.ts --region PL

# Verify all registered regions in REGION_CODES
npx tsx .agents/skills/add-region/scripts/verify_region.ts --all
```

Then run static checks:
```bash
npm run typecheck
npm run lint
npm run build
```

Finally, run a real smoke scrape for just the new region with a localized query and inspect `regionCoverage` in stdout:
```bash
npx tsx scripts/scrape_commerce.ts --query "<localized query>" --query-<code> "<localized query>" --regions "<CODE>" --include-dtc true
```
Confirm:
- `regionCoverage.<CODE>.status` is `"ok"` (or inspect exact diagnostic `note` for anti-bot blocks / query relevance issues).
- Zero foreign-country TLD leakage inside `products` for `<CODE>`.
- Valid `netPriceEur`, `grossPriceEur`, `vatRate`, and `rawCurrency` for every extracted item.
