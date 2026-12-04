#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const agentsDir = path.join(root, ".agents", "skills");
const agentsDoc = path.join(root, "AGENTS.md");
const claudeDir = path.join(root, ".claude");
const claudeSkillsLink = path.join(claudeDir, "skills");
const claudeDocLink = path.join(root, "CLAUDE.md");

function ensureSymlink(linkPath, targetRelative, isDir) {
  if (!fs.existsSync(path.dirname(linkPath))) {
    fs.mkdirSync(path.dirname(linkPath), { recursive: true });
  }

  try {
    const stat = fs.lstatSync(linkPath);
    if (stat.isSymbolicLink()) {
      const existingTarget = fs.readlinkSync(linkPath);
      if (existingTarget === targetRelative) {
        console.log(`[ok] ${path.relative(root, linkPath)} -> ${targetRelative}`);
        return;
      }
      fs.unlinkSync(linkPath);
    } else {
      console.warn(
        `[skip] ${path.relative(root, linkPath)} already exists as a non-symlink; remove it manually if you want it linked.`
      );
      return;
    }
  } catch {
    // Path does not exist yet; proceed to create symlink
  }

  const symlinkType = process.platform === "win32" ? (isDir ? "junction" : "file") : undefined;
  fs.symlinkSync(targetRelative, linkPath, symlinkType);
  console.log(`[linked] ${path.relative(root, linkPath)} -> ${targetRelative}`);
}

if (!fs.existsSync(agentsDir)) {
  console.error("Missing .agents/skills directory.");
  process.exit(1);
}
if (!fs.existsSync(agentsDoc)) {
  console.error("Missing AGENTS.md at project root.");
  process.exit(1);
}

ensureSymlink(claudeSkillsLink, path.join("..", ".agents", "skills"), true);
ensureSymlink(claudeDocLink, "AGENTS.md", false);

console.log("\nCross-editor agent setup complete (Antigravity, Claude Code, Codex, Cursor).");
