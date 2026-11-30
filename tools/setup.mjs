#!/usr/bin/env node
// One-command setup for anyone: installs the dependencies, reusing the Chrome/Edge you already have
// (no 150 MB browser download) and downloading one only when the machine has none. Then verifies.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findChrome } from "./browser.mjs";

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const fail = (m) => { console.error(`setup: ${m}`); process.exit(1); };

if (Number(process.versions.node.split(".")[0]) < 20) {
  fail(`Node ${process.versions.node} is too old; install Node 20 or newer from https://nodejs.org`);
}

const env = { ...process.env };
const chrome = findChrome();
if (chrome && !env.PUPPETEER_SKIP_DOWNLOAD) {
  env.PUPPETEER_SKIP_DOWNLOAD = "1";
  console.log(`Using your installed browser: ${chrome}`);
} else if (!chrome) console.log("No Chrome or Edge found: a private Chromium (~150 MB) will be downloaded.");

console.log("Installing dependencies...");
const npmCmd = fs.existsSync(path.join(TOOLS, "package-lock.json")) ? "ci" : "install";
const npm = spawnSync("npm", [npmCmd], { cwd: TOOLS, env, stdio: "inherit", shell: process.platform === "win32" });
if (npm.status !== 0) fail("npm install failed (see the output above)");

console.log("\nVerifying...");
const check = spawnSync(process.execPath, [path.join(TOOLS, "diagram.mjs"), "doctor"], { stdio: "inherit" });
process.exit(check.status ?? 1);
