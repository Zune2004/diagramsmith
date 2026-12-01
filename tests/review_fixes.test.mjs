import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildMermaidConfig } from "../skills/diagramsmith/tools/diagram.mjs";
import { resolveStyle } from "../skills/diagramsmith/tools/styles.mjs";
import { getContrastRatio, getRelativeLuminance } from "../skills/diagramsmith/tools/color.mjs";

const CLI = path.resolve("skills/diagramsmith/tools/diagram.mjs");
const EXAMPLES = path.resolve("skills/diagramsmith/tools/examples");

test("shipped examples render without 'very wide' warning", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ds-wide-check-"));
  try {
    const r1 = spawnSync(process.execPath, [CLI, "mermaid", path.join(EXAMPLES, "auth-flow.mmd"), "-o", path.join(tmp, "auth.svg")], { encoding: "utf8" });
    assert.equal(r1.status, 0, r1.stderr);
    assert.equal(r1.stdout.includes("very wide"), false, `auth-flow.mmd printed very wide warning:\n${r1.stdout}`);

    const r2 = spawnSync(process.execPath, [CLI, "excalidraw", path.join(EXAMPLES, "payments-detail.json"), "-o", path.join(tmp, "payments.png")], { encoding: "utf8" });
    assert.equal(r2.status, 0, r2.stderr);
    assert.equal(r2.stdout.includes("very wide"), false, `payments-detail.json printed very wide warning:\n${r2.stdout}`);

    const r3 = spawnSync(process.execPath, [CLI, "excalidraw", path.join(EXAMPLES, "interactive-demo.json"), "-o", path.join(tmp, "demo.png")], { encoding: "utf8" });
    assert.equal(r3.status, 0, r3.stderr);
    assert.equal(r3.stdout.includes("very wide"), false, `interactive-demo.json printed very wide warning:\n${r3.stdout}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("duplicate node ids error with non-zero exit and name the duplicate id", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ds-dup-id-"));
  try {
    const specFile = path.join(tmp, "dup.json");
    fs.writeFileSync(specFile, JSON.stringify({ nodes: [{ id: "a" }, { id: "a" }] }));

    const r1 = spawnSync(process.execPath, [CLI, "excalidraw", specFile, "-o", path.join(tmp, "out.svg")], { encoding: "utf8" });
    assert.notEqual(r1.status, 0);
    assert.ok(r1.stderr.includes("duplicate") && r1.stderr.includes('"a"'), `Expected duplicate id "a" error, got:\n${r1.stderr}`);

    const r2 = spawnSync(process.execPath, [CLI, "interactive", specFile, "-o", path.join(tmp, "out.json")], { encoding: "utf8" });
    assert.notEqual(r2.status, 0);
    assert.ok(r2.stderr.includes("duplicate") && r2.stderr.includes('"a"'), `Expected duplicate id "a" error, got:\n${r2.stderr}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("300-node chain PNG failure gives actionable message and non-zero exit", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ds-big-png-"));
  try {
    const nodes = Array.from({ length: 300 }, (_, i) => ({ id: `n${i}`, label: `Node ${i}` }));
    const edges = Array.from({ length: 299 }, (_, i) => ({ from: `n${i}`, to: `n${i + 1}` }));
    const specFile = path.join(tmp, "big.json");
    fs.writeFileSync(specFile, JSON.stringify({ direction: "TB", nodes, edges }));

    const r = spawnSync(process.execPath, [CLI, "excalidraw", specFile, "-o", path.join(tmp, "big.png")], { encoding: "utf8", timeout: 45000 });
    assert.equal(r.error, undefined, `Command timed out or errored: ${r.error?.message}`);
    assert.notEqual(r.status, 0);
    assert.ok(
      r.stderr.includes("too large for PNG at this scale: use -o file.svg, a lower --scale, or split the diagram"),
      `Expected actionable PNG size error, got:\n${r.stderr}`
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("blueprint and midnight Mermaid configs set non-white ER row fills with light text contrast", () => {
  for (const presetId of ["blueprint", "midnight"]) {
    const style = resolveStyle({}, { preset: presetId });
    const cfg = buildMermaidConfig(style);
    const tv = cfg.themeVariables;
    assert.ok(tv, `${presetId} must define themeVariables`);
    const odd = tv.attributeBackgroundColorOdd;
    const even = tv.attributeBackgroundColorEven;
    const txt = tv.textColor;
    assert.ok(odd && even && txt, `${presetId} must define attributeBackgroundColorOdd, attributeBackgroundColorEven, and textColor`);
    assert.equal(txt.toLowerCase(), style.ink.toLowerCase());
    assert.ok(getRelativeLuminance(txt) > 0.5, `${presetId} textColor must be light`);
    assert.ok(getRelativeLuminance(odd) < 0.3, `${presetId} odd ER row fill (${odd}) must not be white`);
    assert.ok(getRelativeLuminance(even) < 0.3, `${presetId} even ER row fill (${even}) must not be white`);
    assert.ok(getContrastRatio(txt, odd) >= 4.5, `${presetId} contrast on odd ER row too low`);
    assert.ok(getContrastRatio(txt, even) >= 4.5, `${presetId} contrast on even ER row too low`);
  }
});

test("mermaid with nonexistent CHROME_PATH prints clear message + fenced mermaid block and exits 2", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ds-no-browser-"));
  try {
    const mmdFile = path.join(tmp, "flow.mmd");
    const mmdSrc = "flowchart TB\n  A[Start] --> B[End]\n";
    fs.writeFileSync(mmdFile, mmdSrc);

    const r = spawnSync(process.execPath, [CLI, "mermaid", mmdFile, "-o", path.join(tmp, "flow.svg")], {
      encoding: "utf8",
      env: { ...process.env, CHROME_PATH: path.join(tmp, "does-not-exist-chrome") },
    });
    assert.equal(r.status, 2, `Expected exit code 2, got ${r.status}. stderr:\n${r.stderr}`);
    assert.ok(r.stderr.includes("Chrome") || r.stderr.includes("CHROME_PATH"));
    assert.ok(r.stderr.includes("```mermaid\nflowchart TB\n  A[Start] --> B[End]\n```"), `Expected fenced mermaid block in:\n${r.stderr}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
