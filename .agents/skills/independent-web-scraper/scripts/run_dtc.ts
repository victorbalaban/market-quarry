import { execFileSync } from "node:child_process";
import path from "node:path";

const rootScript = path.resolve(
  process.cwd(),
  "scripts",
  "scrape_independent_dtc.ts"
);
execFileSync("npx", ["tsx", rootScript, ...process.argv.slice(2)], {
  stdio: "inherit",
});
