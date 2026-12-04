import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  BuildBlueprintSchema,
  GtmStrategySchema,
  PainPointItemSchema,
} from "../../../../src/lib/schema";

const SynthesisSchema = z.object({
  painPoints: z.array(PainPointItemSchema).min(1),
  gtm: GtmStrategySchema,
  blueprint: BuildBlueprintSchema,
});

function main() {
  const args = process.argv.slice(2);
  const runIdIdx = args.indexOf("--runId");
  const fileIdx = args.indexOf("--file");
  const targetPath =
    fileIdx !== -1 && args[fileIdx + 1]
      ? args[fileIdx + 1]
      : runIdIdx !== -1 && args[runIdIdx + 1]
        ? path.join(process.cwd(), "data", "runs", args[runIdIdx + 1], "synthesis.json")
        : "";

  if (!targetPath || !fs.existsSync(targetPath)) {
    console.error("Usage: npx tsx check_synthesis.ts --runId <runId> | --file <path>");
    process.exit(1);
  }

  const raw = JSON.parse(fs.readFileSync(targetPath, "utf8"));
  const parsed = SynthesisSchema.safeParse(raw);
  if (!parsed.success) {
    console.error("[check_synthesis] Invalid synthesis.json:");
    for (const issue of parsed.error.issues) {
      console.error(`  - ${issue.path.join(".")}: ${issue.message}`);
    }
    process.exit(1);
  }

  console.log(
    JSON.stringify({
      valid: true,
      painPoints: parsed.data.painPoints.length,
      adHooks: parsed.data.gtm.adHooks.length,
      seoClusters: parsed.data.gtm.seoClusters.length,
      recommendedPriceUsd: parsed.data.blueprint.recommendedPriceUsd,
    })
  );
}

main();
