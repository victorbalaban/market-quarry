import path from "node:path";
import { chromium, type Browser } from "playwright";
import type { ProductItem, RegionCode } from "../src/lib/schema";
import { loadFxRatesToUsd } from "./lib/currency";
import {
  scrapeAltexRoAdapter,
  scrapeAmazonAdapter,
  scrapeBolAndAllegroAndWalmartProxy,
  scrapeCompariRoAdapter,
  scrapeEbayAdapter,
  scrapeEmagAdapter,
  scrapeEtsyAdapter,
  scrapeIdealoDeAdapter,
  scrapeTrendyolRoAdapter,
  type SourceDiagnostic,
} from "./lib/marketplace-adapters";
import {
  buildProductDedupKey,
  detectProductType,
  ensureRunRawDir,
  installPlaywrightSsrfGuard,
  parseFlagArgs,
  parseLocalizedQueriesFlags,
  parseRegionsList,
  recordRunStage,
  slugifyQuery,
  writeJsonPretty,
} from "./lib/run-utils";
import { discoverIndependentStorefronts } from "./lib/serp-discovery";
import { scrapeSocialCommerceProducts } from "./lib/social-commerce-adapters";
import { scrapeIndependentDtcFromCandidates } from "./scrape_independent_dtc";

async function launchBrowser(): Promise<Browser> {
  try {
    return await chromium.launch({
      channel: "chrome",
      headless: true,
      args: ["--disable-blink-features=AutomationControlled"],
    });
  } catch {
    return await chromium.launch({
      headless: true,
      args: ["--disable-blink-features=AutomationControlled"],
    });
  }
}

async function main() {
  const flags = parseFlagArgs(process.argv.slice(2));
  const query = flags.query;
  if (!query) {
    console.error(
      'Usage: npx tsx scripts/scrape_commerce.ts --query "<product or niche>" [--runId run_...] [--regions=RO,EU,US] [--include-dtc=true|false]'
    );
    process.exit(1);
  }

  const slug = flags.slug ? slugifyQuery(flags.slug) : slugifyQuery(query);
  const runId = flags.runId || `run_${slug}_latest`;
  const productType = detectProductType(query, flags.type);
  const regions: RegionCode[] = parseRegionsList(flags.regions, flags.region, query);
  const localizedQueriesByRegion = parseLocalizedQueriesFlags(flags);
  const roQuery = localizedQueriesByRegion.RO || query;
  const euQuery = localizedQueriesByRegion.EU || query;
  const usQuery = localizedQueriesByRegion.US || query;
  const includeDtc = flags["include-dtc"] !== "false" && flags.includeDtc !== "false";
  const includeSocialCommerce =
    flags["include-social-commerce"] !== "false" &&
    flags.includeSocialCommerce !== "false";
  const maxPerRegion = flags.maxPerRegion ? Number(flags.maxPerRegion) : 20;
  const minSerpPages = flags.minSerpPages ? Number(flags.minSerpPages) : 2;
  const maxSerpPages = flags.maxSerpPages ? Number(flags.maxSerpPages) : 4;
  const rawDir = ensureRunRawDir(runId);
  const nowIso = new Date().toISOString();

  recordRunStage({
    id: runId,
    slug,
    query,
    productType,
    regions,
    includeDtc,
    status: "scraping_commerce",
    progressPercent: 22,
    stageMessage: `Scraping marketplaces (${regions.join(", ")})${includeDtc ? ` + SERP Pages 1–${maxSerpPages} Independent DTC storefronts` : ""
      }...`,
  });

  const fx = await loadFxRatesToUsd();
  const diagnostics: SourceDiagnostic[] = [];
  const collected: ProductItem[] = [];
  let serpDiagnostics: unknown[] = [];

  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      viewport: { width: 1280, height: 800 },
    });
    await installPlaywrightSsrfGuard(context);

    // Region-localized browser contexts to prevent geo-IP currency mismatch (e.g. RON on amazon.de/com)
    const roContext = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      viewport: { width: 1280, height: 800 },
      locale: "ro-RO",
      extraHTTPHeaders: { "Accept-Language": "ro-RO,ro;q=0.9,en;q=0.7" },
    });
    const euContext = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      viewport: { width: 1280, height: 800 },
      locale: "de-DE",
      extraHTTPHeaders: { "Accept-Language": "de-DE,de;q=0.9,en;q=0.7" },
    });
    const usContext = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      viewport: { width: 1280, height: 800 },
      locale: "en-US",
      extraHTTPHeaders: { "Accept-Language": "en-US,en;q=0.9" },
    });
    await Promise.all([
      installPlaywrightSsrfGuard(roContext),
      installPlaywrightSsrfGuard(euContext),
      installPlaywrightSsrfGuard(usContext),
    ]);

    // 1. ROMANIA (RO)
    if (regions.includes("RO") && productType === "physical") {
      const roPage = await roContext.newPage();
      try {
        for (const res of [
          await scrapeEmagAdapter(roPage, roQuery, fx, nowIso),
          await scrapeCompariRoAdapter(roPage, roQuery, fx, nowIso),
          await scrapeAltexRoAdapter(roPage, roQuery, fx, nowIso),
          await scrapeTrendyolRoAdapter(roPage, roQuery, fx, nowIso),
        ]) {
          collected.push(...res.items);
          diagnostics.push(res.diagnostic);
        }
      } finally {
        await roPage.close();
      }
    }

    // 2. EUROPE (EU / UK)
    if (regions.includes("EU") && productType === "physical") {
      const euPage = await euContext.newPage();
      try {
        for (const res of [
          await scrapeAmazonAdapter(
            euPage,
            {
              domain: "amazon.de",
              platform: "amazon_eu",
              regionCode: "EU",
              countryCode: "DE",
              defaultCurrency: "EUR",
              fulfillment: "Amazon DE / EU",
              idPrefix: "amzde",
              kl: "de-de",
            },
            euQuery,
            fx,
            nowIso
          ),
          await scrapeIdealoDeAdapter(euPage, euQuery, fx, nowIso),
          await scrapeEtsyAdapter(
            euPage,
            { regionCode: "EU", countryCode: "DE", defaultCurrency: "EUR", kl: "de-de" },
            euQuery,
            fx,
            nowIso
          ),
          await scrapeEbayAdapter(
            euPage,
            {
              domain: "ebay.de",
              regionCode: "EU",
              countryCode: "DE",
              defaultCurrency: "EUR",
              kl: "de-de",
            },
            euQuery,
            fx,
            nowIso
          ),
          await scrapeBolAndAllegroAndWalmartProxy(
            euPage,
            {
              siteDomain: "allegro.pl",
              platform: "allegro",
              regionCode: "EU",
              countryCode: "PL",
              defaultCurrency: "PLN",
              kl: "pl-pl",
              directUrl: `https://allegro.pl/listing?string=${encodeURIComponent(euQuery)}`,
              fulfillment: "Allegro PL",
            },
            euQuery,
            fx,
            nowIso
          ),
          await scrapeBolAndAllegroAndWalmartProxy(
            euPage,
            {
              siteDomain: "bol.com",
              platform: "bol",
              regionCode: "EU",
              countryCode: "NL",
              defaultCurrency: "EUR",
              kl: "nl-nl",
              directUrl: `https://www.bol.com/nl/nl/s/?searchtext=${encodeURIComponent(euQuery)}`,
              fulfillment: "Bol.com NL/BE",
            },
            euQuery,
            fx,
            nowIso
          ),
        ]) {
          collected.push(...res.items);
          diagnostics.push(res.diagnostic);
        }
      } finally {
        await euPage.close();
      }
    }

    // 3. UNITED STATES (US)
    if (regions.includes("US") && productType === "physical") {
      const usPage = await usContext.newPage();
      try {
        for (const res of [
          await scrapeAmazonAdapter(
            usPage,
            {
              domain: "amazon.com",
              platform: "amazon",
              regionCode: "US",
              countryCode: "US",
              defaultCurrency: "USD",
              fulfillment: "Amazon US Marketplace",
              idPrefix: "amz",
              kl: "us-en",
            },
            usQuery,
            fx,
            nowIso
          ),
          await scrapeEtsyAdapter(
            usPage,
            { regionCode: "US", countryCode: "US", defaultCurrency: "USD", kl: "us-en" },
            usQuery,
            fx,
            nowIso
          ),
          await scrapeEbayAdapter(
            usPage,
            {
              domain: "ebay.com",
              regionCode: "US",
              countryCode: "US",
              defaultCurrency: "USD",
              kl: "us-en",
            },
            usQuery,
            fx,
            nowIso
          ),
          await scrapeBolAndAllegroAndWalmartProxy(
            usPage,
            {
              siteDomain: "walmart.com",
              platform: "walmart",
              regionCode: "US",
              countryCode: "US",
              defaultCurrency: "USD",
              kl: "us-en",
              directUrl: `https://www.walmart.com/search?q=${encodeURIComponent(usQuery)}`,
              fulfillment: "Walmart US",
            },
            usQuery,
            fx,
            nowIso
          ),
        ]) {
          collected.push(...res.items);
          diagnostics.push(res.diagnostic);
        }
      } finally {
        await usPage.close();
      }
    }

    // 4. SERP PAGES 1-4 INDEPENDENT DTC STOREFRONTS
    if (includeDtc) {
      const discovery = await discoverIndependentStorefronts({
        context,
        query,
        localizedQueriesByRegion,
        regions,
        productType,
        maxPerRegion,
        minPages: minSerpPages,
        maxPages: maxSerpPages,
      });
      serpDiagnostics = discovery.diagnostics;

      const dtcRes = await scrapeIndependentDtcFromCandidates({
        context,
        candidates: discovery.candidates,
        query,
        productType,
        fxRates: fx.ratesFromEur,
        fxLabel: `${fx.source} ${fx.fetchedAt}`,
        nowIso,
      });

      collected.push(...dtcRes.items);
      diagnostics.push({
        source: "independent_dtc_serp",
        regionCode: regions[0] ?? "US",
        url: `serp_pages_${minSerpPages}_${maxSerpPages}`,
        status: dtcRes.items.length > 0 ? "ok" : "empty",
        extractedCount: dtcRes.items.length,
        note: `Attempted ${dtcRes.diagnostics.attempted} storefronts across ${regions.join(",")} (SERP pages ${minSerpPages}-${maxSerpPages}); skippedBlocked=${dtcRes.diagnostics.skippedBlocked}`,
      });

      writeJsonPretty(path.join(rawDir, "dtc_raw.json"), {
        runId,
        slug,
        query,
        regions,
        scrapedAt: nowIso,
        serpDiagnostics: discovery.diagnostics,
        extractionDiagnostics: dtcRes.diagnostics,
        count: dtcRes.items.length,
        products: dtcRes.items,
      });
    }

    if (includeSocialCommerce) {
      const socialComRes = await scrapeSocialCommerceProducts({
        context,
        query,
        regions,
        productType,
        maxPerRegion,
        fxRates: fx.ratesFromEur,
        fxLabel: `${fx.source} ${fx.fetchedAt}`,
        nowIso,
      });

      collected.push(...socialComRes.items);
      diagnostics.push(...socialComRes.diagnostics);

      writeJsonPretty(path.join(rawDir, "social_commerce_raw.json"), {
        runId,
        slug,
        query,
        regions,
        scrapedAt: nowIso,
        diagnostics: socialComRes.diagnostics,
        count: socialComRes.items.length,
        products: socialComRes.items,
      });
    }
  } finally {
    await browser.close();
  }

  // Deduplicate by canonicalized URL + normalized title
  const seen = new Set<string>();
  const deduped: ProductItem[] = [];
  for (const item of collected) {
    const key = buildProductDedupKey(item.url, item.title);
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(item);
    }
  }

  const outPath = path.join(rawDir, "commerce_raw.json");
  writeJsonPretty(outPath, {
    runId,
    slug,
    query,
    localizedQueriesByRegion,
    productType,
    regions,
    includeDtc,
    fxRates: fx,
    scrapedAt: nowIso,
    count: deduped.length,
    diagnostics,
    serpDiagnostics,
    products: deduped,
  });

  recordRunStage({
    id: runId,
    slug,
    query,
    productType,
    regions,
    includeDtc,
    status: "scraping_commerce",
    progressPercent: 40,
    stageMessage: `Collected ${deduped.length} listings (${deduped.filter((p) => p.channelType === "independent_dtc").length
      } independent DTC) across ${regions.join(", ")}.`,
  });

  console.log(
    JSON.stringify(
      {
        rawFile: path.relative(process.cwd(), outPath),
        regions,
        includeDtc,
        fxSource: fx.source,
        count: deduped.length,
        byRegion: {
          RO: deduped.filter((p) => p.regionCode === "RO").length,
          EU: deduped.filter((p) => p.regionCode === "EU").length,
          US: deduped.filter((p) => p.regionCode === "US").length,
        },
        byChannel: {
          marketplace: deduped.filter((p) => p.channelType === "marketplace").length,
          price_comparator: deduped.filter((p) => p.channelType === "price_comparator").length,
          independent_dtc: deduped.filter((p) => p.channelType === "independent_dtc").length,
          social_commerce: deduped.filter((p) => p.channelType === "social_commerce").length,
        },
        diagnostics,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("[scrape_commerce] Failed:", err);
  process.exit(1);
});
