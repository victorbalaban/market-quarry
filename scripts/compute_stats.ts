import fs from "node:fs";
import path from "node:path";
import { getDailyFxRatesFromEur } from "../src/lib/fx-vat";
import { ProductItemSchema, type ProductItem, type ProductType } from "../src/lib/schema";
import { computeMarketAnalytics } from "../src/lib/stats";
import {
  detectProductType,
  parseFlagArgs,
  recordRunStage,
  resolveRunDir,
  writeJsonPretty,
} from "./lib/run-utils";

function mergeProducts(primary: unknown[], extra: unknown[]): unknown[] {
  const seen = new Set<string>();
  const merged: unknown[] = [];
  for (const item of [...primary, ...extra]) {
    if (!item || typeof item !== "object") continue;
    const obj = item as { url?: string; title?: string };
    const key = `${String(obj.url || "").toLowerCase()}|${String(obj.title || "")
      .toLowerCase()
      .slice(0, 42)}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  }
  return merged;
}

async function main() {
  const flags = parseFlagArgs(process.argv.slice(2));
  const runId = flags.runId;
  const inputPath =
    flags.input ||
    (runId
      ? path.join(resolveRunDir(runId), "raw", "commerce_raw.json")
      : "");

  if (!inputPath || !fs.existsSync(inputPath)) {
    console.error(
      'Usage: npx tsx scripts/compute_stats.ts --runId <runId> [--input path/to/commerce_raw.json]'
    );
    process.exit(1);
  }

  const rawJson = JSON.parse(fs.readFileSync(inputPath, "utf8"));
  const resolvedRunId: string = runId || rawJson.runId;
  const slug: string = rawJson.slug || resolvedRunId;
  const query: string = rawJson.query || resolvedRunId;
  const productType: ProductType = detectProductType(
    query,
    flags.type || rawJson.productType
  );

  const dtcPath = path.join(path.dirname(inputPath), "dtc_raw.json");
  const extraDtcProducts = fs.existsSync(dtcPath)
    ? JSON.parse(fs.readFileSync(dtcPath, "utf8")).products ?? []
    : [];

  const combinedRaw = mergeProducts(rawJson.products ?? [], extraDtcProducts);
  const validProducts: ProductItem[] = [];
  const rejectedCount = { count: 0 };

  for (const item of combinedRaw) {
    const parsed = ProductItemSchema.safeParse(item);
    if (parsed.success) {
      validProducts.push(parsed.data);
    } else {
      rejectedCount.count++;
    }
  }

  const fxSnapshot = await getDailyFxRatesFromEur();
  const analytics = computeMarketAnalytics(validProducts, productType, fxSnapshot);
  const runDir = path.join(process.cwd(), "data", "runs", resolvedRunId);
  const outPath = path.join(runDir, "analytics.json");

  writeJsonPretty(outPath, {
    runId: resolvedRunId,
    slug,
    query,
    productType,
    computedAt: new Date().toISOString(),
    rejectedProducts: rejectedCount.count,
    analytics,
  });

  recordRunStage({
    id: resolvedRunId,
    slug,
    query,
    productType,
    regions: rawJson.regions,
    includeDtc: rawJson.includeDtc,
    status: "computing_stats",
    progressPercent: 78,
    stageMessage: `Computed VAT/FX stats over ${validProducts.length} listings (median €${(
      analytics.medianNetEur ?? 0
    ).toFixed(2)} Net, arbitrage ${analytics.crossRegionArbitrage?.opportunityScore ?? 0}/100).`,
  });

  console.log(
    JSON.stringify(
      {
        analyticsFile: path.relative(process.cwd(), outPath),
        fxSource: analytics.fxSource,
        fxDate: analytics.fxDate,
        sampleCount: analytics.sampleCount,
        medianPriceUsd: analytics.medianPrice,
        medianNetEur: analytics.medianNetEur,
        medianGrossEur: analytics.medianGrossEur,
        regionalBreakdown: analytics.regionalBreakdown,
        channelSpread: analytics.channelSpread,
        eanSkuSpreadsCount: analytics.eanSkuSpreads?.length ?? 0,
        crossRegionArbitrage: analytics.crossRegionArbitrage
          ? {
              score: analytics.crossRegionArbitrage.opportunityScore,
              headline: analytics.crossRegionArbitrage.headline,
              netSpreadEur: analytics.crossRegionArbitrage.netSpreadEur,
              spreadPercent: analytics.crossRegionArbitrage.spreadPercent,
            }
          : null,
        weightedRating: analytics.weightedRating,
        saturationScore: analytics.saturationScore,
        hhiConcentration: analytics.hhiConcentration,
        estimatedMarketRevenue: {
          low: analytics.estimatedMarketRevenue.monthlyLowUsd,
          mid: analytics.estimatedMarketRevenue.monthlyMidUsd,
          high: analytics.estimatedMarketRevenue.monthlyHighUsd,
        },
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("[compute_stats] Failed:", err);
  process.exit(1);
});
