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

function validateSpec(specPath) {
  const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
  const nodeIds = new Set(spec.nodes.map(n => n.id));
  assert.equal(nodeIds.size, spec.nodes.length, `${specPath}: duplicate node ids`);
  for (const edge of spec.edges) {
    assert.ok(nodeIds.has(edge.from), `${specPath}: edge.from "${edge.from}" not found in nodes`);
    assert.ok(nodeIds.has(edge.to), `${specPath}: edge.to "${edge.to}" not found in nodes`);
  }
  if (spec.steps) {
    for (const step of spec.steps) {
      if (step.nodes) {
        for (const id of step.nodes) {
          assert.ok(nodeIds.has(id), `${specPath}: step references unknown node "${id}"`);
        }
      }
      if (step.edges) {
        for (const [from, to] of step.edges) {
          assert.ok(nodeIds.has(from), `${specPath}: step.edge.from "${from}" not found in nodes`);
          assert.ok(nodeIds.has(to), `${specPath}: step.edge.to "${to}" not found in nodes`);
        }
      }
      if (step.dive) {
        for (const id of step.dive) {
          assert.ok(nodeIds.has(id), `${specPath}: step.dive "${id}" not found in nodes`);
        }
      }
    }
  }
  if (spec.groups) {
    for (const group of spec.groups) {
      for (const id of group.nodes) {
        assert.ok(nodeIds.has(id), `${specPath}: group "${group.id}" references unknown node "${id}"`);
      }
    }
  }
  if (spec.nodes) {
    for (const node of spec.nodes) {
      if (node.drill && typeof node.drill === "object") {
        validateDrill(node.drill, nodeIds, `${specPath}: node.${node.id}.drill`);
      }
    }
  }
}

function validateDrill(drill, parentNodeIds, context) {
  const drillNodeIds = new Set(drill.nodes.map(n => n.id));
  assert.equal(drillNodeIds.size, drill.nodes.length, `${context}: duplicate node ids`);
  for (const edge of drill.edges || []) {
    assert.ok(drillNodeIds.has(edge.from), `${context}: edge.from "${edge.from}" not found in drill nodes`);
    assert.ok(drillNodeIds.has(edge.to), `${context}: edge.to "${edge.to}" not found in drill nodes`);
  }
  if (drill.nodes) {
    for (const node of drill.nodes) {
      if (node.drill && typeof node.drill === "object") {
        validateDrill(node.drill, drillNodeIds, `${context}: node.${node.id}.drill`);
      }
    }
  }
}

test("example: k8s-deploy.json parses and validates", () => {
  validateSpec("skills/diagramsmith/tools/examples/k8s-deploy.json");
});

test("example: etl-pipeline.json parses and validates", () => {
  validateSpec("skills/diagramsmith/tools/examples/etl-pipeline.json");
});

test("example: incident-response.json parses and validates", () => {
  validateSpec("skills/diagramsmith/tools/examples/incident-response.json");
});

test('example: scan . exits non-zero with "unknown command"', () => {
  const r = spawnSync(process.execPath, [CLI, "scan", "."], { encoding: "utf8" });
  assert.notEqual(r.status, 0);
  const out = `${r.stdout}\n${r.stderr}`.toLowerCase();
  assert.ok(out.includes("unknown command"), `Expected "unknown command" in output, got:\n${out}`);
});
