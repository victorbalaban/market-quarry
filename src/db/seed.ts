import { getDb } from "./index";
import { runs } from "./schema";
import { upsertFullRun } from "./repository";
import { DEMO_RUN_PAYLOAD } from "./seed-data";

export function ensureDemoSeeded(): boolean {
  const { db } = getDb();
  const existing = db.select({ id: runs.id }).from(runs).limit(1).all();
  if (existing.length > 0) {
    return false;
  }
  upsertFullRun(DEMO_RUN_PAYLOAD);
  return true;
}

export function forceSeedDemoRun() {
  return upsertFullRun(DEMO_RUN_PAYLOAD);
}

// Allow running directly via `npx tsx src/db/seed.ts`
const isDirectExecution =
  typeof process !== "undefined" &&
  process.argv[1] &&
  process.argv[1].endsWith("seed.ts");

if (isDirectExecution) {
  const seeded = forceSeedDemoRun();
  console.log(
    `[marketquarry] Seeded demo run "${seeded.query}" (slug=${seeded.slug}, products=${seeded.products.length}, medianPrice=$${seeded.analytics.medianPrice})`
  );
}
