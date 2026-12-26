import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { nodeVersionSupported } from "../skills/diagramsmith/tools/node-version.mjs";

const ROOT = path.resolve(".");

function walkFiles(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === "_source" || ent.name === "_brief" || ent.name === "node_modules" || ent.name === ".git") continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(full, out);
    else if (ent.isFile()) out.push(full);
  }
  return out;
}

// Tracked files plus new ones that git does not ignore: private, ignored notes cannot be published by a commit.
// Outside a git checkout: every file.
function publishableFiles() {
  const r = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" });
  if (r.status !== 0 || !r.stdout) return walkFiles(ROOT);
  const all = new Set(walkFiles(ROOT));
  return r.stdout.split("\0").filter(Boolean).map((f) => path.join(ROOT, f)).filter((f) => all.has(f));
}

test("plugin.json and marketplace.json parse and agree on name and version", () => {
  const plugin = JSON.parse(fs.readFileSync(path.join(ROOT, ".claude-plugin", "plugin.json"), "utf8"));
  const market = JSON.parse(fs.readFileSync(path.join(ROOT, ".claude-plugin", "marketplace.json"), "utf8"));

  assert.equal(plugin.name, "diagramsmith");
  assert.equal(plugin.version, "0.5.0");
  assert.equal(market.name, "diagramsmith");
  assert.ok(Array.isArray(market.plugins) && market.plugins.length === 1);
  assert.equal(market.plugins[0].name, plugin.name);
  assert.equal(market.plugins[0].version, plugin.version);
  assert.equal(market.plugins[0].source, "./");
});

test("SKILL.md has name and description frontmatter", () => {
  for (const rel of [["skills", "diagramsmith", "SKILL.md"]]) {
    const skill = fs.readFileSync(path.join(ROOT, ...rel), "utf8");
    const fmMatch = skill.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    assert.ok(fmMatch, `${rel.join("/")} must start with YAML frontmatter`);
    const fm = fmMatch[1];
    assert.match(fm, /^name:\s*diagramsmith\s*$/m);
    assert.match(fm, /^description:\s*\S+/m);
    // An unquoted value containing ": " is invalid YAML: the skill then loads with no description and never triggers.
    const desc = fm.match(/^description:\s*(.*)$/m)[1];
    assert.ok(desc.startsWith('"') || !/:\s/.test(desc), `${rel.join("/")}: quote the description (it contains ": ")`);
  }
});

test("no file outside _source/ mentions banned legacy names or local machine paths", () => {
  const banned = [
    { label: "legacy toolkit name", re: new RegExp("arch" + "tour", "i") },
    { label: "legacy CI feature name", re: new RegExp("guard" + "rails", "i") },
    { label: "legacy brand fixture", re: new RegExp("metal " + "shine", "i") },
    { label: "Windows D drive path", re: new RegExp("D" + ":\\\\") },
    { label: "Windows user profile path", re: new RegExp("C" + ":\\\\Users") },
  ];

  const hits = [];
  for (const file of publishableFiles()) {
    const rel = path.relative(ROOT, file);
    const content = fs.readFileSync(file, "utf8");
    for (const { label, re } of banned) {
      if (re.test(content)) hits.push(`${rel}: contains ${label}`);
    }
  }
  assert.deepEqual(hits, [], `Banned references found:\n${hits.join("\n")}`);
});

test("tools/diagram.mjs imports none of the removed modules", () => {
  const src = fs.readFileSync(path.join(ROOT, "skills", "diagramsmith", "tools", "diagram.mjs"), "utf8");
  const specs = [];
  for (const m of src.matchAll(/^\s*import\s+[\s\S]*?\s+from\s+["']([^"']+)["']/gm)) specs.push(m[1]);
  for (const m of src.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) specs.push(m[1]);

  const removed = [
    "scan", "facts", "changed", "rules", "override", "history",
    "push", "publish", "split", "diff", "from-code", "ai",
    "brand", "video", "dsl", "yaml", "server/"
  ];
  const bad = [];
  for (const s of specs) {
    for (const r of removed) {
      if (s === r || s.includes(`/${r}`) || s.startsWith(`./${r}`)) {
        bad.push(`${s} (matches removed module ${r})`);
      }
    }
  }
  assert.deepEqual(bad, [], `Removed imports found in tools/diagram.mjs:\n${bad.join("\n")}`);
});

test("all package, plugin, gemini-extension versions agree on 0.5.0 and match --version", async () => {
  const { spawnSync } = await import("node:child_process");
  const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const toolsPkg = JSON.parse(fs.readFileSync(path.join(ROOT, "skills", "diagramsmith", "tools", "package.json"), "utf8"));
  const plugin = JSON.parse(fs.readFileSync(path.join(ROOT, ".claude-plugin", "plugin.json"), "utf8"));
  const market = JSON.parse(fs.readFileSync(path.join(ROOT, ".claude-plugin", "marketplace.json"), "utf8"));
  const gemini = JSON.parse(fs.readFileSync(path.join(ROOT, "gemini-extension.json"), "utf8"));

  assert.equal(rootPkg.version, "0.5.0");
  assert.equal(toolsPkg.version, "0.5.0");
  assert.equal(plugin.version, "0.5.0");
  assert.equal(market.plugins[0].version, "0.5.0");
  assert.equal(gemini.version, "0.5.0");

  const r = spawnSync(process.execPath, [path.join(ROOT, "skills", "diagramsmith", "tools", "diagram.mjs"), "--version"], {
    encoding: "utf8",
  });
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), "0.5.0");
});

test("root package.json dependencies match skills/diagramsmith/tools/package.json and npm fields are valid", () => {
  const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const toolsPkg = JSON.parse(fs.readFileSync(path.join(ROOT, "skills", "diagramsmith", "tools", "package.json"), "utf8"));

  assert.equal(rootPkg.name, "diagramsmith");
  assert.deepEqual(rootPkg.bin, { diagramsmith: "skills/diagramsmith/tools/diagram.mjs" });
  assert.equal(rootPkg.engines?.node, ">=22.13");
  assert.deepEqual(rootPkg.dependencies, toolsPkg.dependencies);
  assert.deepEqual(rootPkg.files, [
    "skills/",
    "!skills/diagramsmith/tools/node_modules",
    ".claude-plugin/",
    "gemini-extension.json",
    "README.md",
    "LICENSE",
    "THIRD_PARTY.md",
    ".puppeteerrc.cjs",
  ]);

  const diagramSrc = fs.readFileSync(path.join(ROOT, "skills", "diagramsmith", "tools", "diagram.mjs"), "utf8");
  assert.ok(diagramSrc.startsWith("#!/usr/bin/env node"), "diagram.mjs must start with #!/usr/bin/env node");
});

test("Node requirement is 22.13 or newer in package, docs, CI and version checks", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.equal(pkg.engines?.node, ">=22.13");

  const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
  assert.ok(readme.includes("It needs Node.js 22.13 or newer"), "README must promise Node.js 22.13 or newer");
  assert.equal(readme.includes("Node.js 20 or newer"), false, "README still promises Node.js 20");

  const contributing = fs.readFileSync(path.join(ROOT, "CONTRIBUTING.md"), "utf8");
  assert.ok(contributing.includes("You need Node.js 22.13 or newer"), "CONTRIBUTING must promise Node.js 22.13 or newer");

  const workflow = fs.readFileSync(path.join(ROOT, ".github", "workflows", "tests.yml"), "utf8");
  const matrix = workflow.match(/node:\s*\[([^\]]+)\]/);
  assert.ok(matrix, "tests.yml must define a Node matrix");
  const versions = matrix[1].split(",").map((v) => Number(v.trim()));
  assert.deepEqual(versions, [22.13, 24]);
  for (const version of versions) assert.ok(version >= 22.13, `tests.yml matrix node ${version} is below 22.13`);
  const includes = [...workflow.matchAll(/node:\s*(\d+(?:\.\d+)?)\s*\}/g)].map((m) => Number(m[1]));
  assert.ok(includes.length >= 1, "tests.yml must include a Windows Node version");
  for (const version of includes) assert.ok(version >= 22.13, `tests.yml include node ${version} is below 22.13`);

  const setup = fs.readFileSync(path.join(ROOT, "skills", "diagramsmith", "tools", "setup.mjs"), "utf8");
  assert.ok(setup.includes("nodeVersionSupported"), "setup.mjs must use the Node version check");
  assert.ok(setup.includes("install Node 22.13 or newer from https://nodejs.org"), "setup.mjs must name Node 22.13");
  assert.equal(setup.includes("Node 20 or newer"), false, "setup.mjs still names Node 20");

  const diagram = fs.readFileSync(path.join(ROOT, "skills", "diagramsmith", "tools", "diagram.mjs"), "utf8");
  assert.ok(diagram.includes("nodeVersionSupported"), "diagram.mjs doctor must use the Node version check");
  assert.ok(diagram.includes("install Node 22.13 or newer from https://nodejs.org"), "doctor must name Node 22.13");
  assert.equal(diagram.includes("Node 20 or newer"), false, "doctor still names Node 20");

  const media = fs.readFileSync(path.join(ROOT, "docs", "demo", "make_media.mjs"), "utf8");
  assert.ok(media.includes("Needs Node >= 22.13"), "make_media.mjs must name Node >= 22.13");

  assert.equal(nodeVersionSupported("22.12.9"), false);
  assert.equal(nodeVersionSupported("22.13.0"), true);
  assert.equal(nodeVersionSupported("22.14.0"), true);
  assert.equal(nodeVersionSupported("24.0.0"), true);
  assert.equal(nodeVersionSupported("20.19.0"), false);
});

test("gemini-extension.json parses and has no MCP entry", () => {
  const gemini = JSON.parse(fs.readFileSync(path.join(ROOT, "gemini-extension.json"), "utf8"));
  assert.equal(gemini.name, "diagramsmith");
  assert.equal(typeof gemini.version, "string");
  assert.equal(typeof gemini.description, "string");
  assert.ok(gemini.description.length > 0);
  assert.equal(gemini.mcpServers, undefined);
  assert.equal(gemini.mcp, undefined);
});

test(".puppeteerrc.cjs sets skipDownload: true at root and in skills/diagramsmith/tools/", async () => {
  const { createRequire } = await import("node:module");
  const req = createRequire(import.meta.url);
  const rootRc = req(path.join(ROOT, ".puppeteerrc.cjs"));
  const toolsRc = req(path.join(ROOT, "skills", "diagramsmith", "tools", ".puppeteerrc.cjs"));
  assert.equal(rootRc.skipDownload, true);
  assert.equal(toolsRc.skipDownload, true);
});

test("skill folder is self-contained: no ../ and every tools/ path exists", () => {
  const skillDir = path.join(ROOT, "skills", "diagramsmith");
  const skillMd = fs.readFileSync(path.join(skillDir, "SKILL.md"), "utf8");

  assert.equal(skillMd.includes("../"), false, "skills/diagramsmith/SKILL.md must not contain ../");
  assert.equal(skillMd.includes("Use PROACTIVELY"), false, "SKILL.md must not use 'Use PROACTIVELY'");
  assert.ok(skillMd.includes("Use when"), "SKILL.md should use 'Use when'");
  assert.ok(skillMd.includes("setup.mjs"), "SKILL.md must mention setup.mjs");

  const toolRefs = new Set();
  for (const m of skillMd.matchAll(/tools\/[A-Za-z0-9_./-]+/g)) {
    toolRefs.add(m[0].replace(/[.,`)]+$/, ""));
  }
  assert.ok(toolRefs.size >= 4, `Expected multiple tools/ references, found ${toolRefs.size}`);
  for (const rel of toolRefs) {
    const full = path.join(skillDir, rel);
    assert.ok(fs.existsSync(full), `Referenced path does not exist inside skill folder: ${rel}`);
  }
});

test("server.json (MCP registry) matches package.json name and version", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const server = JSON.parse(fs.readFileSync(path.join(ROOT, "server.json"), "utf8"));
  assert.equal(server.name, pkg.mcpName);
  assert.equal(server.version, pkg.version);
  assert.equal(server.packages[0].identifier, pkg.name);
  assert.equal(server.packages[0].version, pkg.version);
  assert.deepEqual(server.packages[0].packageArguments, [{ type: "positional", value: "mcp" }]);
});
