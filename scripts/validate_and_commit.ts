import fs from "node:fs";
import path from "node:path";
import { getRunStatusByIdOrSlug, upsertFullRun } from "../src/db/repository";
import { MarketRunPayloadSchema, REGION_CODES, type MarketRunPayload } from "../src/lib/schema";
import {
  buildProductDedupKey,
  parseFlagArgs,
  recordRunStage,
  resolveRunDir,
  writeJsonPretty,
} from "./lib/run-utils";

function readJsonIfExists(filePath: string) {
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function mergeProductLists(
  primary: Record<string, unknown>[],
  extra: Record<string, unknown>[]
): Record<string, unknown>[] {
  const seen = new Set<string>();
  const out: Record<string, unknown>[] = [];
  for (const item of [...primary, ...extra]) {
    if (!item || typeof item !== "object") continue;
    const obj = item as { url?: string; title?: string };
    const key = buildProductDedupKey(String(obj.url || ""), String(obj.title || ""));
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

function main() {
  const flags = parseFlagArgs(process.argv.slice(2));
  const runId = flags.runId;
  const payloadPath = flags.payload;

  let candidate: unknown;

  if (payloadPath) {
    if (!fs.existsSync(payloadPath)) {
      console.error(`[validate_and_commit] Payload file not found: ${payloadPath}`);
      process.exit(1);
    }
    candidate = JSON.parse(fs.readFileSync(payloadPath, "utf8"));
  } else if (runId) {
    const runDir = resolveRunDir(runId);
    const manifest = readJsonIfExists(path.join(runDir, "manifest.json"));
    const commerce = readJsonIfExists(path.join(runDir, "raw", "commerce_raw.json"));
    const dtc = readJsonIfExists(path.join(runDir, "raw", "dtc_raw.json"));
    const social = readJsonIfExists(path.join(runDir, "raw", "social_raw.json"));
    const searchIntel = readJsonIfExists(path.join(runDir, "raw", "search_trends.json"));
    const adIntel = readJsonIfExists(path.join(runDir, "raw", "ad_intel.json"));
    const analyticsWrap = readJsonIfExists(path.join(runDir, "analytics.json"));
    const synthesis = readJsonIfExists(path.join(runDir, "synthesis.json"));

    if (!manifest || !commerce || !analyticsWrap || !synthesis) {
      console.error(
        `[validate_and_commit] Missing required artifacts in ${runDir}. Expected manifest.json, raw/commerce_raw.json, analytics.json, and synthesis.json.`
      );
      process.exit(1);
    }

    const now = new Date().toISOString();
    const existingStatus = getRunStatusByIdOrSlug(runId);

    const completedStageEntry = {
      stage: "completed" as const,
      message: "Validated multi-region payload against Zod schema and committed to SQLite.",
      progressPercent: 100,
      timestamp: now,
    };

    const prevHistory = existingStatus?.stageHistory ?? [];
    const scopeId = (id: string) =>
      id.startsWith(`${manifest.runId}__`) ? id : `${manifest.runId}__${id}`;

    const mergedProducts = mergeProductLists(
      commerce.products ?? [],
      dtc?.products ?? []
    ).map((p) => ({ ...p, id: scopeId(p.id as string) }));

    const expectedSampleCount = Number(analyticsWrap.analytics?.sampleCount ?? -1);
    if (expectedSampleCount !== -1 && mergedProducts.length !== expectedSampleCount) {
      console.error(
        `[validate_and_commit] Drift detected: merged products (${mergedProducts.length}) != analytics.sampleCount (${expectedSampleCount}). Re-run scripts/compute_stats.ts before committing.`
      );
      process.exit(1);
    }

    const scopedAnalytics = {
      ...analyticsWrap.analytics,
      scatterPoints: (analyticsWrap.analytics?.scatterPoints ?? []).map(
        (sp: Record<string, unknown>) => ({
          ...sp,
          productId: scopeId(sp.productId as string),
        })
      ),
    };

    const scopedPainPoints = (synthesis.painPoints ?? []).map(
      (pp: Record<string, unknown>) => ({
        ...pp,
        id: scopeId(pp.id as string),
      })
    );

    const scopedSocialSignals = (social?.signals ?? []).map(
      (s: Record<string, unknown>) => ({
        ...s,
        id: scopeId(s.id as string),
      })
    );

    candidate = {
      id: manifest.runId,
      slug: manifest.slug,
      query: manifest.query,
      productType: manifest.productType,
      regions: manifest.regions ?? [...REGION_CODES],
      includeDtc: manifest.includeDtc ?? true,
      status: "completed",
      progressPercent: 100,
      stageMessage: completedStageEntry.message,
      stageHistory: [...prevHistory, completedStageEntry],
      rawDir: manifest.rawDir,
      createdAt: manifest.createdAt || now,
      updatedAt: now,
      completedAt: now,
      products: mergedProducts,
      analytics: scopedAnalytics,
      painPoints: scopedPainPoints,
      socialSignals: scopedSocialSignals,
      gtm: synthesis.gtm,
      blueprint: synthesis.blueprint,
      ...(searchIntel ? { searchIntel } : {}),
      ...(adIntel ? { adIntel } : {}),
    };
  } else {
    console.error(
      "Usage: npx tsx scripts/validate_and_commit.ts --runId <runId> | --payload <path/to/payload.json>"
    );
    process.exit(1);
  }

  const parsed = MarketRunPayloadSchema.safeParse(candidate);
  if (!parsed.success) {
    console.error("[validate_and_commit] Zod validation failed:");
    for (const issue of parsed.error.issues) {
      console.error(`  - ${issue.path.join(".") || "(root)"}: ${issue.message}`);
    }
    if (runId && candidate && typeof candidate === "object") {
      const c = candidate as Partial<MarketRunPayload>;
      if (c.slug && c.query && c.productType) {
        recordRunStage({
          id: runId,
          slug: c.slug,
          query: c.query,
          productType: c.productType,
          regions: c.regions,
          includeDtc: c.includeDtc,
          status: "failed",
          progressPercent: 95,
          stageMessage: `Zod validation failed with ${parsed.error.issues.length} issue(s).`,
        });
      }
    }
    process.exit(1);
  }

  const committed = upsertFullRun(parsed.data);
  const runDir = path.join(process.cwd(), "data", "runs", committed.id);
  writeJsonPretty(path.join(runDir, "validated_payload.json"), committed);

  const reportUrl = `http://localhost:3000/runs/${committed.slug}`;
  console.log(
    JSON.stringify(
      {
        status: "committed",
        runId: committed.id,
        slug: committed.slug,
        regions: committed.regions,
        productsCount: committed.products.length,
        byRegion: Object.fromEntries(
          REGION_CODES.map((code) => [
            code,
            committed.products.filter((p) => p.regionCode === code).length,
          ])
        ),
        byChannel: {
          marketplace: committed.products.filter((p) => p.channelType === "marketplace").length,
          price_comparator: committed.products.filter(
            (p) => p.channelType === "price_comparator"
          ).length,
          independent_dtc: committed.products.filter(
            (p) => p.channelType === "independent_dtc"
          ).length,
          social_commerce: committed.products.filter(
            (p) => p.channelType === "social_commerce"
          ).length,
        },
        painPointsCount: committed.painPoints.length,
        socialSignalsCount: committed.socialSignals.length,
        reportUrl,
      },
      null,
      2
    )
  );
}

main();
