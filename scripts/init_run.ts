import fs from "node:fs";
import path from "node:path";
import {
  detectProductType,
  ensureRunRawDir,
  generateRunId,
  parseFlagArgs,
  parseLocalizedQueriesFlags,
  parseRegionsList,
  recordRunStage,
  slugifyQuery,
  writeJsonPretty,
} from "./lib/run-utils";

async function checkLocalServer(port = 3000): Promise<boolean> {
  try {
    const res = await fetch(`http://localhost:${port}/api/runs`, {
      signal: AbortSignal.timeout(2000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function main() {
  const flags = parseFlagArgs(process.argv.slice(2));
  const query = flags.query;
  if (!query) {
    console.error("Usage: npx tsx scripts/init_run.ts --query \"<product or niche>\" [--type physical|digital_saas] [--slug custom-slug]");
    process.exit(1);
  }

  const slug = flags.slug ? slugifyQuery(flags.slug) : slugifyQuery(query);
  const runId = flags.runId || generateRunId(slug);
  const productType = detectProductType(query, flags.type);
  const regions = parseRegionsList(flags.regions, flags.region, query);
  const localizedQueriesByRegion = parseLocalizedQueriesFlags(flags);
  const includeDtc = flags["include-dtc"] !== "false" && flags.includeDtc !== "false";
  const rawDir = ensureRunRawDir(runId);

  recordRunStage({
    id: runId,
    slug,
    query,
    productType,
    regions,
    includeDtc,
    status: "initialized",
    progressPercent: 10,
    stageMessage: `Initialized ${regions.join(",")} run (${
      productType === "physical" ? "Physical Product" : "Digital / SaaS"
    }${includeDtc ? " + Independent DTC" : ""}).`,
  });

  const manifest = {
    runId,
    slug,
    query,
    localizedQueriesByRegion,
    productType,
    regions,
    includeDtc,
    rawDir: path.relative(process.cwd(), rawDir),
    createdAt: new Date().toISOString(),
  };

  writeJsonPretty(path.join(path.dirname(rawDir), "manifest.json"), manifest);
  const serverRunning = await checkLocalServer(3000);

  console.log(
    JSON.stringify(
      {
        ...manifest,
        serverRunning,
        dashboardUrl: `http://localhost:3000/runs/${slug}`,
        rawDirExists: fs.existsSync(rawDir),
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("[init_run] Failed:", err);
  process.exit(1);
});
