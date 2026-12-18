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
  detectProductType,
  ensureRunRawDir,
  installPlaywrightSsrfGuard,
  parseFlagArgs,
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

  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      viewport: { width: 1280, height: 800 },
    });
    await installPlaywrightSsrfGuard(context);
    const page = await context.newPage();

    // 1. ROMANIA (RO)
    if (regions.includes("RO") && productType === "physical") {
      for (const res of [
        await scrapeEmagAdapter(page, query, fx, nowIso),
        await scrapeCompariRoAdapter(page, query, fx, nowIso),
        await scrapeAltexRoAdapter(page, query, fx, nowIso),
        await scrapeTrendyolRoAdapter(page, query, fx, nowIso),
      ]) {
        collected.push(...res.items);
        diagnostics.push(res.diagnostic);
      }
    }

    // 2. EUROPE (EU / UK)
    if (regions.includes("EU") && productType === "physical") {
      for (const res of [
        await scrapeAmazonAdapter(
          page,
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
          query,
          fx,
          nowIso
        ),
        await scrapeIdealoDeAdapter(page, query, fx, nowIso),
        await scrapeEtsyAdapter(
          page,
          { regionCode: "EU", countryCode: "DE", defaultCurrency: "EUR", kl: "de-de" },
          query,
          fx,
          nowIso
        ),
        await scrapeEbayAdapter(
          page,
          {
            domain: "ebay.de",
            regionCode: "EU",
            countryCode: "DE",
            defaultCurrency: "EUR",
            kl: "de-de",
          },
          query,
          fx,
          nowIso
        ),
        await scrapeBolAndAllegroAndWalmartProxy(
          page,
          {
            siteDomain: "allegro.pl",
            platform: "allegro",
            regionCode: "EU",
            countryCode: "PL",
            defaultCurrency: "PLN",
            kl: "pl-pl",
            directUrl: `https://allegro.pl/listing?string=${encodeURIComponent(query)}`,
            fulfillment: "Allegro PL",
          },
          query,
          fx,
          nowIso
        ),
        await scrapeBolAndAllegroAndWalmartProxy(
          page,
          {
            siteDomain: "bol.com",
            platform: "bol",
            regionCode: "EU",
            countryCode: "NL",
            defaultCurrency: "EUR",
            kl: "nl-nl",
            directUrl: `https://www.bol.com/nl/nl/s/?searchtext=${encodeURIComponent(query)}`,
            fulfillment: "Bol.com NL/BE",
          },
          query,
          fx,
          nowIso
        ),
      ]) {
        collected.push(...res.items);
        diagnostics.push(res.diagnostic);
      }
    }

    // 3. UNITED STATES (US)
    if (regions.includes("US") && productType === "physical") {
      for (const res of [
        await scrapeAmazonAdapter(
          page,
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
          query,
          fx,
          nowIso
        ),
        await scrapeEtsyAdapter(
          page,
          { regionCode: "US", countryCode: "US", defaultCurrency: "USD", kl: "us-en" },
          query,
          fx,
          nowIso
        ),
        await scrapeEbayAdapter(
          page,
          {
            domain: "ebay.com",
            regionCode: "US",
            countryCode: "US",
            defaultCurrency: "USD",
            kl: "us-en",
          },
          query,
          fx,
          nowIso
        ),
        await scrapeBolAndAllegroAndWalmartProxy(
          page,
          {
            siteDomain: "walmart.com",
            platform: "walmart",
            regionCode: "US",
            countryCode: "US",
            defaultCurrency: "USD",
            kl: "us-en",
            directUrl: `https://www.walmart.com/search?q=${encodeURIComponent(query)}`,
            fulfillment: "Walmart US",
          },
          query,
          fx,
          nowIso
        ),
      ]) {
        collected.push(...res.items);
        diagnostics.push(res.diagnostic);
      }
    }

    await page.close();

    // 4. SERP PAGES 1-4 INDEPENDENT DTC STOREFRONTS
    if (includeDtc) {
      const discovery = await discoverIndependentStorefronts({
        context,
        query,
        regions,
        productType,
        maxPerRegion,
        minPages: minSerpPages,
        maxPages: maxSerpPages,
      });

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

  // Deduplicate by normalized URL or normalized title + platform
  const seen = new Set<string>();
  const deduped: ProductItem[] = [];
  for (const item of collected) {
    const key = `${item.url.toLowerCase()}|${item.title.toLowerCase().slice(0, 42)}`;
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
    productType,
    regions,
    includeDtc,
    fxRates: fx,
    scrapedAt: nowIso,
    count: deduped.length,
    diagnostics,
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
