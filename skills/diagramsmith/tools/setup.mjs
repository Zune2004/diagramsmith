#!/usr/bin/env node
// One-command setup for anyone: installs the dependencies, reusing the Chrome/Edge you already have
// (Puppeteer's browser download is disabled by .puppeteerrc.cjs). Then verifies.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findChrome } from "./browser.mjs";
import { nodeVersionSupported } from "./node-version.mjs";

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const fail = (m) => { console.error(`setup: ${m}`); process.exit(1); };

export function browserNotice(chrome = findChrome()) {
  if (chrome) return `Using your installed browser: ${chrome}`;
  const envChrome = process.env.PUPPETEER_EXECUTABLE_PATH || process.env.CHROME_PATH;
  const badEnv = envChrome ? ` (${envChrome} does not exist)` : "";
  return `No Chrome or Edge found${badEnv}: install Google Chrome or Microsoft Edge, or set CHROME_PATH / PUPPETEER_EXECUTABLE_PATH (Chromium download is disabled).`;
}

function run() {
  if (!nodeVersionSupported()) {
    fail(`Node ${process.versions.node} is too old; install Node 22.13 or newer from https://nodejs.org`);
  }

  const env = { ...process.env };
  const chrome = findChrome();
  if (chrome && !env.PUPPETEER_SKIP_DOWNLOAD) {
    env.PUPPETEER_SKIP_DOWNLOAD = "1";
  }
  console.log(browserNotice(chrome));

  console.log("Installing dependencies...");
  const npmCmd = fs.existsSync(path.join(TOOLS, "package-lock.json")) ? "ci" : "install";
  const npm = spawnSync("npm", [npmCmd], { cwd: TOOLS, env, stdio: "inherit", shell: process.platform === "win32" });
  if (npm.status !== 0) fail("npm install failed (see the output above)");

  console.log("\nVerifying...");
  const check = spawnSync(process.execPath, [path.join(TOOLS, "diagram.mjs"), "doctor"], { stdio: "inherit" });
  process.exit(check.status ?? 1);
}

const realArgv1 = (() => {
  try { return fs.realpathSync(process.argv[1]); }
  catch { return process.argv[1] ? path.resolve(process.argv[1]) : ""; }
})();
const isMain = process.argv[1] && (
  realArgv1 === fs.realpathSync(fileURLToPath(import.meta.url)) ||
  process.argv[1].endsWith("setup.mjs")
);
if (isMain) run();
