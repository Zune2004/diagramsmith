import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launchArgs } from "../skills/diagramsmith/tools/browser.mjs";

const ROOT = path.resolve(".");
const CLI = path.join(ROOT, "skills", "diagramsmith", "tools", "diagram.mjs");
const SPEC = path.join(ROOT, "docs", "demo", "checkout-platform.json");
const README = path.join(ROOT, "README.md");

const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), "utf8");

test("docs/demo/make_media.mjs parses and exports its GIF limit", async () => {
  const r = spawnSync(process.execPath, ["--check", path.join("docs", "demo", "make_media.mjs")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);

  const media = await import("../docs/demo/make_media.mjs");
  assert.equal(media.GIF_LIMIT, 3 * 1024 * 1024);
});

test("checkout spec has 8-12 top-level nodes, exactly 2 groups, 1 inline drill with 4-6 nodes and 4-6 steps", () => {
  const spec = JSON.parse(fs.readFileSync(SPEC, "utf8"));

  assert.ok(Array.isArray(spec.nodes));
  assert.ok(spec.nodes.length >= 8 && spec.nodes.length <= 12, `expected 8-12 nodes, got ${spec.nodes.length}`);
  assert.equal(spec.direction, "TB");

  assert.ok(Array.isArray(spec.groups));
  assert.equal(spec.groups.length, 2, `expected exactly 2 groups, got ${spec.groups.length}`);

  const drills = spec.nodes.filter((n) => n.drill && typeof n.drill === "object");
  assert.equal(drills.length, 1, `expected 1 inline drill, got ${drills.length}`);
  const drill = drills[0].drill;
  assert.ok(Array.isArray(drill.nodes));
  assert.ok(drill.nodes.length >= 4 && drill.nodes.length <= 6, `expected 4-6 drill nodes, got ${drill.nodes.length}`);

  assert.ok(Array.isArray(spec.steps));
  assert.ok(spec.steps.length >= 4 && spec.steps.length <= 6, `expected 4-6 steps, got ${spec.steps.length}`);

  for (const n of spec.nodes) {
    assert.equal(typeof n.detail, "string");
    assert.ok(n.detail.length > 0, `node "${n.id}" needs detail text`);
  }
});

test("checkout spec renders with excalidraw without a very wide warning", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ds-media-spec-"));
  try {
    const r = spawnSync(process.execPath, [CLI, "excalidraw", SPEC, "-o", path.join(tmp, "checkout.png")], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.includes("very wide"), false, `spec printed a very wide warning:\n${r.stdout}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("README images use absolute raw URLs that name files in the repo", () => {
  const readme = fs.readFileSync(README, "utf8");
  const base = "https://raw.githubusercontent.com/Zune2004/diagramsmith/main/";
  const urls = [...readme.matchAll(/https:\/\/raw\.githubusercontent\.com\/Zune2004\/diagramsmith\/main\/([^\s)"'<>]+)/g)].map((m) => m[1]);

  assert.ok(urls.length >= 6, `expected at least 6 absolute image URLs, found ${urls.length}`);
  for (const rel of urls) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `${base}${rel} does not name a file in the repo`);
  }

  for (const required of ["docs/demo.gif", "docs/images/sketch.png", "docs/images/blueprint.png", "docs/images/clean.png", "docs/images/mermaid-oauth.png", "docs/images/explorer.png"]) {
    assert.ok(readme.includes(base + required), `README is missing the absolute URL for ${required}`);
  }

  // Any relative image reference would break on npmjs.com.
  assert.equal(readme.includes("](docs/"), false, "README must not link images with a relative docs/ path");
  assert.equal(readme.includes('src="docs/'), false, "README must not use a relative docs/ image src");
});

test("CI and release workflows contain the required setup and commands", () => {
  const tests = read(".github", "workflows", "tests.yml");
  const release = read(".github", "workflows", "release.yml");

  for (const expected of [
    "on:",
    "push:",
    "pull_request:",
    "permissions:",
    "contents: read",
    "runs-on: ${{ matrix.os }}",
    "os: [ubuntu-latest]",
    "os: windows-latest",
    "os: macos-latest",
    "node: [20, 22]",
    "uses: actions/checkout@v5",
    "uses: actions/setup-node@v5",
    "run: npm ci --prefix skills/diagramsmith/tools",
    "run: node --test --test-concurrency=4 tests/*.test.mjs",
    "run: node skills/diagramsmith/tools/diagram.mjs check",
  ]) {
    assert.ok(tests.includes(expected), `tests.yml is missing: ${expected}`);
  }

  for (const expected of [
    "One-time setup on npmjs.com: package settings > Trusted publishing > GitHub Actions, repo Zune2004/diagramsmith, workflow release.yml.",
    "release:",
    "types: [published]",
    "id-token: write",
    "run: npm ci --prefix skills/diagramsmith/tools",
    "run: node --test --test-concurrency=4 tests/*.test.mjs",
    "run: node skills/diagramsmith/tools/diagram.mjs check",
    "run: npm publish --provenance --access public",
  ]) {
    assert.ok(release.includes(expected), `release.yml is missing: ${expected}`);
  }

  const nodeVerMatch = release.match(/node-version:\s*(\d+)/);
  const upgradesNpm = /npm install -g npm@\^?11\.5\.1|npm install -g npm@>=11\.5\.1/.test(release);
  assert.ok(
    (nodeVerMatch && Number(nodeVerMatch[1]) >= 24) || upgradesNpm,
    "release.yml must use node-version >= 24 (npm 11+) or upgrade npm to >= 11.5.1 for trusted publishing"
  );

  for (const [name, text] of [["tests.yml", tests], ["release.yml", release]]) {
    assert.equal(text.includes("\t"), false, `${name} must use spaces, not tabs`);
    assert.match(text, /^name: \S+/m);
  }
});

test("--no-sandbox is added only on Linux, in CI or as root", () => {
  assert.deepEqual(launchArgs({}, "linux", 1000), []);
  assert.deepEqual(launchArgs({ CI: "" }, "linux", 1000), []);
  assert.deepEqual(launchArgs({}, "linux", 0), ["--no-sandbox"]);
  assert.deepEqual(launchArgs({}, "darwin", 0), []);
  assert.deepEqual(launchArgs({ CI: "true" }, "win32"), []);
  assert.deepEqual(launchArgs({ CI: "true" }, "darwin"), []);
  assert.deepEqual(launchArgs({ CI: "true" }, "linux"), ["--no-sandbox"]);
});
