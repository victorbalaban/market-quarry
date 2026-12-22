import path from "node:path";
import { chromium, type Browser } from "playwright";
import { REGION_CODES, type ProductItem, type RegionCode } from "../src/lib/schema";
import { loadFxRatesToUsd } from "./lib/currency";
import {
  scrapeAltexRoAdapter,
  scrapeAmazonAdapter,
  scrapeBolAndAllegroAndWalmartProxy,
  scrapeCompariRoAdapter,
  scrapeEbayAdapter,
  scrapeEmagAdapter,
  scrapeEtsyAdapter,
  scrapeIdealoAdapter,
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
      'Usage: npx tsx scripts/scrape_commerce.ts --query "<product or niche>" [--runId run_...] [--regions=RO,DE,FR,IT,ES,US] [--include-dtc=true|false]'
    );
    process.exit(1);
  }

  const slug = flags.slug ? slugifyQuery(flags.slug) : slugifyQuery(query);
  const runId = flags.runId || `run_${slug}_latest`;
  const productType = detectProductType(query, flags.type);
  const regions: RegionCode[] = parseRegionsList(flags.regions, flags.region, query);
  const localizedQueriesByRegion = parseLocalizedQueriesFlags(flags);
  const roQuery = localizedQueriesByRegion.RO || query;
  const deQuery = localizedQueriesByRegion.DE || query;
  const frQuery = localizedQueriesByRegion.FR || query;
  const itQuery = localizedQueriesByRegion.IT || query;
  const esQuery = localizedQueriesByRegion.ES || query;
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

    // Region-localized browser contexts to prevent geo-IP currency mismatch (e.g. RON on amazon.de/fr/it/es/com)
    const userAgent =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    const makeLocalizedContext = (locale: string, acceptLanguage: string) =>
      browser.newContext({
        userAgent,
        viewport: { width: 1280, height: 800 },
        locale,
        extraHTTPHeaders: { "Accept-Language": acceptLanguage },
      });
    const [roContext, deContext, frContext, itContext, esContext, usContext] =
      await Promise.all([
        makeLocalizedContext("ro-RO", "ro-RO,ro;q=0.9,en;q=0.7"),
        makeLocalizedContext("de-DE", "de-DE,de;q=0.9,en;q=0.7"),
        makeLocalizedContext("fr-FR", "fr-FR,fr;q=0.9,en;q=0.7"),
        makeLocalizedContext("it-IT", "it-IT,it;q=0.9,en;q=0.7"),
        makeLocalizedContext("es-ES", "es-ES,es;q=0.9,en;q=0.7"),
        makeLocalizedContext("en-US", "en-US,en;q=0.9"),
      ]);
    await Promise.all([
      installPlaywrightSsrfGuard(roContext),
      installPlaywrightSsrfGuard(deContext),
      installPlaywrightSsrfGuard(frContext),
      installPlaywrightSsrfGuard(itContext),
      installPlaywrightSsrfGuard(esContext),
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

    // 2. GERMANY (DE)
    if (regions.includes("DE") && productType === "physical") {
      const dePage = await deContext.newPage();
      try {
        for (const res of [
          await scrapeAmazonAdapter(
            dePage,
            {
              domain: "amazon.de",
              platform: "amazon_eu",
              regionCode: "DE",
              countryCode: "DE",
              defaultCurrency: "EUR",
              fulfillment: "Amazon DE Marketplace",
              idPrefix: "amzde",
              kl: "de-de",
            },
            deQuery,
            fx,
            nowIso
          ),
          await scrapeIdealoAdapter(
            dePage,
            {
              domain: "idealo.de",
              regionCode: "DE",
              countryCode: "DE",
              kl: "de-de",
            },
            deQuery,
            fx,
            nowIso
          ),
          await scrapeEtsyAdapter(
            dePage,
            { regionCode: "DE", countryCode: "DE", defaultCurrency: "EUR", kl: "de-de" },
            deQuery,
            fx,
            nowIso
          ),
          await scrapeEbayAdapter(
            dePage,
            {
              domain: "ebay.de",
              regionCode: "DE",
              countryCode: "DE",
              defaultCurrency: "EUR",
              kl: "de-de",
            },
            deQuery,
            fx,
            nowIso
          ),
        ]) {
          collected.push(...res.items);
          diagnostics.push(res.diagnostic);
        }
      } finally {
        await dePage.close();
      }
    }

    // 3. FRANCE (FR)
    if (regions.includes("FR") && productType === "physical") {
      const frPage = await frContext.newPage();
      try {
        for (const res of [
          await scrapeAmazonAdapter(
            frPage,
            {
              domain: "amazon.fr",
              platform: "amazon_eu",
              regionCode: "FR",
              countryCode: "FR",
              defaultCurrency: "EUR",
              fulfillment: "Amazon FR Marketplace",
              idPrefix: "amzfr",
              kl: "fr-fr",
            },
            frQuery,
            fx,
            nowIso
          ),
          await scrapeIdealoAdapter(
            frPage,
            {
              domain: "idealo.fr",
              regionCode: "FR",
              countryCode: "FR",
              kl: "fr-fr",
            },
            frQuery,
            fx,
            nowIso
          ),
          await scrapeEtsyAdapter(
            frPage,
            { regionCode: "FR", countryCode: "FR", defaultCurrency: "EUR", kl: "fr-fr" },
            frQuery,
            fx,
            nowIso
          ),
          await scrapeEbayAdapter(
            frPage,
            {
              domain: "ebay.fr",
              regionCode: "FR",
              countryCode: "FR",
              defaultCurrency: "EUR",
              kl: "fr-fr",
            },
            frQuery,
            fx,
            nowIso
          ),
        ]) {
          collected.push(...res.items);
          diagnostics.push(res.diagnostic);
        }
      } finally {
        await frPage.close();
      }
    }

    // 4. ITALY (IT)
    if (regions.includes("IT") && productType === "physical") {
      const itPage = await itContext.newPage();
      try {
        for (const res of [
          await scrapeAmazonAdapter(
            itPage,
            {
              domain: "amazon.it",
              platform: "amazon_eu",
              regionCode: "IT",
              countryCode: "IT",
              defaultCurrency: "EUR",
              fulfillment: "Amazon IT Marketplace",
              idPrefix: "amzit",
              kl: "it-it",
            },
            itQuery,
            fx,
            nowIso
          ),
          await scrapeIdealoAdapter(
            itPage,
            {
              domain: "idealo.it",
              regionCode: "IT",
              countryCode: "IT",
              kl: "it-it",
            },
            itQuery,
            fx,
            nowIso
          ),
          await scrapeEtsyAdapter(
            itPage,
            { regionCode: "IT", countryCode: "IT", defaultCurrency: "EUR", kl: "it-it" },
            itQuery,
            fx,
            nowIso
          ),
          await scrapeEbayAdapter(
            itPage,
            {
              domain: "ebay.it",
              regionCode: "IT",
              countryCode: "IT",
              defaultCurrency: "EUR",
              kl: "it-it",
            },
            itQuery,
            fx,
            nowIso
          ),
        ]) {
          collected.push(...res.items);
          diagnostics.push(res.diagnostic);
        }
      } finally {
        await itPage.close();
      }
    }

    // 5. SPAIN (ES)
    if (regions.includes("ES") && productType === "physical") {
      const esPage = await esContext.newPage();
      try {
        for (const res of [
          await scrapeAmazonAdapter(
            esPage,
            {
              domain: "amazon.es",
              platform: "amazon_eu",
              regionCode: "ES",
              countryCode: "ES",
              defaultCurrency: "EUR",
              fulfillment: "Amazon ES Marketplace",
              idPrefix: "amzes",
              kl: "es-es",
            },
            esQuery,
            fx,
            nowIso
          ),
          await scrapeIdealoAdapter(
            esPage,
            {
              domain: "idealo.es",
              regionCode: "ES",
              countryCode: "ES",
              kl: "es-es",
            },
            esQuery,
            fx,
            nowIso
          ),
          await scrapeEtsyAdapter(
            esPage,
            { regionCode: "ES", countryCode: "ES", defaultCurrency: "EUR", kl: "es-es" },
            esQuery,
            fx,
            nowIso
          ),
          await scrapeEbayAdapter(
            esPage,
            {
              domain: "ebay.es",
              regionCode: "ES",
              countryCode: "ES",
              defaultCurrency: "EUR",
              kl: "es-es",
            },
            esQuery,
            fx,
            nowIso
          ),
        ]) {
          collected.push(...res.items);
          diagnostics.push(res.diagnostic);
        }
      } finally {
        await esPage.close();
      }
    }

    // 6. UNITED STATES (US)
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

    // 6. SERP PAGES 1-4 INDEPENDENT DTC STOREFRONTS (using per-region locale/Accept-Language contexts)
    const contextsByRegion: Partial<Record<RegionCode, typeof context>> = {
      RO: roContext,
      DE: deContext,
      FR: frContext,
      IT: itContext,
      ES: esContext,
      US: usContext,
    };

    if (includeDtc) {
      const discovery = await discoverIndependentStorefronts({
        context,
        contextsByRegion,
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
        contextsByRegion,
        candidates: discovery.candidates,
        query,
        productType,
        fxRates: fx.ratesFromEur,
        fxLabel: `${fx.source} ${fx.fetchedAt}`,
        nowIso,
      });

      collected.push(...dtcRes.items);
      for (const reg of regions) {
        const regStats = dtcRes.diagnostics.byRegion[reg] ?? { attempted: 0, extracted: 0 };
        diagnostics.push({
          source: `independent_dtc_serp (${reg})`,
          regionCode: reg,
          url: `serp_pages_${minSerpPages}_${maxSerpPages}`,
          status: regStats.extracted > 0 ? "ok" : "empty",
          extractedCount: regStats.extracted,
          note: `Attempted ${regStats.attempted} storefronts in ${reg} (SERP pages ${minSerpPages}-${maxSerpPages})`,
        });
      }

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

  const regionCoverage = Object.fromEntries(
    regions.map((code) => {
      const itemsInRegion = deduped.filter((p) => p.regionCode === code);
      const marketplaceCount = itemsInRegion.filter(
        (p) => p.channelType === "marketplace"
      ).length;
      const priceComparatorCount = itemsInRegion.filter(
        (p) => p.channelType === "price_comparator"
      ).length;
      const independentDtcCount = itemsInRegion.filter(
        (p) => p.channelType === "independent_dtc"
      ).length;
      const socialCommerceCount = itemsInRegion.filter(
        (p) => p.channelType === "social_commerce"
      ).length;
      const hasMarketplaces = marketplaceCount + priceComparatorCount > 0;
      const hasDtc = independentDtcCount > 0;
      const status =
        itemsInRegion.length === 0
          ? "missing"
          : productType === "physical" && hasMarketplaces && (!includeDtc || hasDtc)
            ? "ok"
            : productType === "digital_saas" && (!includeDtc || hasDtc)
              ? "ok"
              : "partial";
      return [
        code,
        {
          marketplaceCount,
          priceComparatorCount,
          independentDtcCount,
          socialCommerceCount,
          total: itemsInRegion.length,
          status,
        },
      ];
    })
  );

  for (const [code, cov] of Object.entries(regionCoverage)) {
    if (cov.status !== "ok") {
      console.warn(
        `[regionCoverage] ${code}: status=${cov.status} (marketplaces=${cov.marketplaceCount + cov.priceComparatorCount}, dtc=${cov.independentDtcCount}). Consider passing --query-${code.toLowerCase()} with a localized search term if relevant.`
      );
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
    regionCoverage,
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
        byRegion: Object.fromEntries(
          REGION_CODES.map((code) => [
            code,
            deduped.filter((p) => p.regionCode === code).length,
          ])
        ),
        regionCoverage,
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
