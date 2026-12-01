import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CLI = path.resolve("skills/diagramsmith/tools/diagram.mjs");

test("example: mermaid tools/examples/auth-flow.mmd -o out.svg writes an SVG", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ds-ex-mermaid-"));
  const outSvg = path.join(tmp, "out.svg");
  try {
    const r = spawnSync(process.execPath, [CLI, "mermaid", "skills/diagramsmith/tools/examples/auth-flow.mmd", "-o", outSvg], {
      encoding: "utf8"
    });
    assert.equal(r.status, 0, `mermaid failed: ${r.stderr}`);
    assert.ok(fs.existsSync(outSvg), "out.svg must exist");
    const svg = fs.readFileSync(outSvg, "utf8");
    assert.ok(svg.includes("<svg"), "out.svg must contain <svg");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("example: excalidraw tools/examples/payments-detail.json -o out.png writes a PNG plus a .excalidraw", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ds-ex-excalidraw-"));
  const outPng = path.join(tmp, "out.png");
  const outExcal = path.join(tmp, "out.excalidraw");
  try {
    const r = spawnSync(process.execPath, [CLI, "excalidraw", "skills/diagramsmith/tools/examples/payments-detail.json", "-o", outPng], {
      encoding: "utf8"
    });
    assert.equal(r.status, 0, `excalidraw failed: ${r.stderr}`);
    assert.ok(fs.existsSync(outPng), "out.png must exist");
    assert.ok(fs.existsSync(outExcal), "out.excalidraw must exist");
    const pngBytes = fs.readFileSync(outPng);
    assert.deepEqual([...pngBytes.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], "out.png must have PNG header");
    const excal = JSON.parse(fs.readFileSync(outExcal, "utf8"));
    assert.equal(excal.type, "excalidraw");
    assert.ok(Array.isArray(excal.elements) && excal.elements.length > 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("example: interactive tools/examples/interactive-demo.json -o demo.html --styles all prints OK", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ds-ex-interactive-"));
  const outHtml = path.join(tmp, "demo.html");
  const outExcal = path.join(tmp, "demo.excalidraw");
  try {
    const r = spawnSync(
      process.execPath,
      [CLI, "interactive", "skills/diagramsmith/tools/examples/interactive-demo.json", "-o", outHtml, "--styles", "all"],
      { encoding: "utf8" }
    );
    assert.equal(r.status, 0, `interactive failed: ${r.stderr}\nstdout: ${r.stdout}`);
    assert.ok(r.stdout.includes("OK"), `Expected OK in stdout, got: ${r.stdout}`);
    assert.ok(fs.existsSync(outHtml), "demo.html must exist");
    assert.ok(fs.existsSync(outExcal), "demo.excalidraw must exist");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("example: presets -o gallery.html writes a gallery with all 7 presets", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ds-ex-presets-"));
  const outHtml = path.join(tmp, "gallery.html");
  try {
    const r = spawnSync(process.execPath, [CLI, "presets", "-o", outHtml], { encoding: "utf8" });
    assert.equal(r.status, 0, `presets failed: ${r.stderr}`);
    assert.ok(fs.existsSync(outHtml), "gallery.html must exist");
    const html = fs.readFileSync(outHtml, "utf8");
    for (const id of ["sketch", "clean", "blueprint", "midnight", "mono", "corporate", "playful"]) {
      assert.ok(html.includes(`"${id}"`), `gallery.html missing preset "${id}"`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('example: scan . exits non-zero with "unknown command"', () => {
  const r = spawnSync(process.execPath, [CLI, "scan", "."], { encoding: "utf8" });
  assert.notEqual(r.status, 0);
  const out = `${r.stdout}\n${r.stderr}`.toLowerCase();
  assert.ok(out.includes("unknown command"), `Expected "unknown command" in output, got:\n${out}`);
});
