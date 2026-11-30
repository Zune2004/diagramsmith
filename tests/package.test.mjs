import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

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

test("plugin.json and marketplace.json parse and agree on name and version", () => {
  const plugin = JSON.parse(fs.readFileSync(path.join(ROOT, ".claude-plugin", "plugin.json"), "utf8"));
  const market = JSON.parse(fs.readFileSync(path.join(ROOT, ".claude-plugin", "marketplace.json"), "utf8"));

  assert.equal(plugin.name, "diagramsmith");
  assert.equal(plugin.version, "0.1.0");
  assert.equal(market.name, "diagramsmith");
  assert.ok(Array.isArray(market.plugins) && market.plugins.length === 1);
  assert.equal(market.plugins[0].name, plugin.name);
  assert.equal(market.plugins[0].version, plugin.version);
  assert.equal(market.plugins[0].source, "./");
});

test("SKILL.md has name and description frontmatter", () => {
  for (const rel of [["skills", "diagramsmith", "SKILL.md"], ["SKILL.md"]]) {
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
  for (const file of walkFiles(ROOT)) {
    const rel = path.relative(ROOT, file);
    const content = fs.readFileSync(file, "utf8");
    for (const { label, re } of banned) {
      if (re.test(content)) hits.push(`${rel}: contains ${label}`);
    }
  }
  assert.deepEqual(hits, [], `Banned references found:\n${hits.join("\n")}`);
});

test("tools/diagram.mjs imports none of the removed modules", () => {
  const src = fs.readFileSync(path.join(ROOT, "tools", "diagram.mjs"), "utf8");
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
