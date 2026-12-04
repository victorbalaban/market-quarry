import { execFileSync } from "node:child_process";
import path from "node:path";

const rootScript = path.resolve(process.cwd(), "scripts", "validate_and_commit.ts");
execFileSync("npx", ["tsx", rootScript, ...process.argv.slice(2)], {
  stdio: "inherit",
});
