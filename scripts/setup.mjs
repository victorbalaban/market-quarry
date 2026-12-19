#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const args = new Set(process.argv.slice(2));
const skipBrowser = args.has("--skip-browser");
const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";

function checkNodeVersion() {
  const major = Number(process.versions.node.split(".")[0]);
  if (Number.isNaN(major) || major < 20) {
    console.error(
      `[setup] Node.js >= 20 is required (found v${process.versions.node}).`
    );
    process.exit(1);
  }
  console.log(`[1/4] Node.js v${process.versions.node} OK`);
}

function runStep(label, command, commandArgs) {
  console.log(`\n${label}`);
  const result = spawnSync(command, commandArgs, {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
  });

  if (result.error) {
    console.error(`[setup] Failed to run "${command}": ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(
      `[setup] Step failed with exit code ${result.status ?? 1}.`
    );
    process.exit(result.status ?? 1);
  }
}

checkNodeVersion();

if (skipBrowser) {
  console.log("\n[2/4] Skipping Playwright Chromium install (--skip-browser).");
} else {
  const localPlaywrightCli = path.join(
    root,
    "node_modules",
    "playwright",
    "cli.js"
  );
  if (fs.existsSync(localPlaywrightCli)) {
    runStep(
      "[2/4] Installing Playwright Chromium browser...",
      process.execPath,
      [localPlaywrightCli, "install", "chromium"]
    );
  } else {
    const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
    runStep("[2/4] Installing Playwright Chromium browser...", npxCmd, [
      "playwright",
      "install",
      "chromium",
    ]);
  }
}

runStep("[3/4] Seeding demo run into data/market.db...", npmCmd, [
  "run",
  "db:seed",
]);

runStep("[4/4] Linking AI editor skills and instructions...", npmCmd, [
  "run",
  "setup:agents",
]);

console.log(`
Setup complete! Next steps:
  1. Start the dashboard:  npm run dev
  2. Open in browser:      http://localhost:3000
  3. In your AI editor:    /marketquarry "portable espresso maker for travel and camping"
`);
