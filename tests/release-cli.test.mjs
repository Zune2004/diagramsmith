import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { findChrome } from "../skills/diagramsmith/tools/browser.mjs";

const cli = fileURLToPath(new URL("../skills/diagramsmith/tools/diagram.mjs", import.meta.url));
const preload = "data:text/javascript,Object.defineProperty(process.versions,'node',{value:'20.19.0'})";
const run = (args) => spawnSync(process.execPath, args, { encoding: "utf8", timeout: 60_000 });

test("old Node is rejected before every normal CLI command, including MCP", () => {
  for (const command of ["mermaid", "excalidraw", "interactive", "presets", "style", "embed-script", "check", "mcp"]) {
    const result = run(["--import", preload, cli, command]);
    assert.ifError(result.error);
    assert.equal(result.status, 1, command);
    assert.equal(result.stdout, "", command);
    assert.equal(result.stderr.trim(), "diagramsmith needs Node 22.13 or newer; this is Node 20.19.0. Get it from https://nodejs.org", command);
  }
});

test("old Node can still ask for help, get the version, or run doctor", () => {
  for (const flag of ["--help", "--version", "doctor"]) {
    const result = run(["--import", preload, cli, flag]);
    assert.ifError(result.error);
    assert.equal(result.stderr, "");
    if (flag === "doctor") {
      assert.equal(result.status, 1);
      assert.match(result.stdout, /FAIL Node 20\.19\.0[\s\S]*dependencies (?:installed|missing)[\s\S]*browser:[\s\S]*Something needs fixing/);
    } else {
      assert.equal(result.status, 0);
      assert.match(result.stdout, flag === "--help" ? /^usage: diagramsmith / : /^\d+\.\d+\.\d+\s*$/);
    }
  }
});

const missing = ["@dagrejs/dagre", "@excalidraw/utils", "puppeteer-core"].filter((pkg) =>
  !["../node_modules/", "../skills/diagramsmith/tools/node_modules/"]
    .some((dir) => fs.existsSync(new URL(dir + pkg, import.meta.url))));
const browserUnavailable = missing.length ? `missing local packages: ${missing.join(", ")}` : !findChrome() && "no Chrome or Edge";

test("excalidraw --dark converts the red fill, the label and its outline, and PNG keeps the asked scale", { skip: browserUnavailable }, (t) => {
  const folder = fs.mkdtempSync(fileURLToPath(new URL("./ds4-cli-", import.meta.url)));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const source = path.join(folder, "x.mmd");
  const out = path.join(folder, "x.svg");
  // Also exercises the UTF-16 LE BOM from Windows PowerShell through the CLI.
  fs.writeFileSync(source, "\uFEFFflowchart LR\nA[Label]\nstyle A fill:red", "utf16le");
  const result = run([cli, "excalidraw", source, "--dark", "-o", out]);
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const svg = fs.readFileSync(out, "utf8");
  assert.match(svg, /fill="#ff[89][0-9a-f][89][0-9a-f]"/i);
  const text = svg.match(/<text\b[^>]*>\s*Label\s*<\/text>/)?.[0] || "";
  assert.match(text, /fill="#121212"/i);
  assert.match(text, /stroke="#ededed"/i);
  assert.match(text, /paint-order="stroke"/);
  const png = path.join(folder, "x.png");
  assert.equal(run([cli, "excalidraw", source, "-o", png, "--scale", "3"]).status, 0);
  assert.equal(fs.readFileSync(png).readUInt32BE(16), 3 * Number(svg.match(/ width="(\d+)"/)[1]));
});
