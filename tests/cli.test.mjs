import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { selfTestExitCode } from "../skills/diagramsmith/tools/diagram.mjs";

const CLI = path.resolve("skills/diagramsmith/tools/diagram.mjs");

test("CLI doctor exits cleanly with code 0", () => {
  const r = spawnSync(process.execPath, [CLI, "doctor"], { encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.ok(r.stdout.includes("Node"));
  assert.ok(r.stdout.includes("dependencies installed"));
});

test("CLI style list displays all presets", () => {
  const r = spawnSync(process.execPath, [CLI, "style", "list"], { encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.ok(r.stdout.includes("sketch"));
  assert.ok(r.stdout.includes("clean"));
  assert.ok(r.stdout.includes("blueprint"));
  assert.ok(r.stdout.includes("midnight"));
});

test("CLI style options outputs configurable properties", () => {
  const r = spawnSync(process.execPath, [CLI, "style", "options"], { encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.ok(r.stdout.includes("font"));
  assert.ok(r.stdout.includes("roughness"));
  assert.ok(r.stdout.includes("strokeWidth"));
});

test("tools/diagram.mjs --help runs successfully from a fresh temp directory", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "diagramsmith-help-test-"));
  try {
    const res = spawnSync(process.execPath, [CLI, "--help"], {
      cwd: tmpDir,
      encoding: "utf8"
    });
    assert.equal(res.status, 0, `Expected exit status 0, got ${res.status}. stderr: ${res.stderr}`);
    assert.ok(
      res.stdout.includes("usage: diagramsmith") || res.stdout.includes("interactive"),
      `Expected usage output, got: ${res.stdout}`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("tools/diagram.mjs doctor runs successfully from a fresh temp directory", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "diagramsmith-doctor-test-"));
  try {
    const res = spawnSync(process.execPath, [CLI, "doctor"], {
      cwd: tmpDir,
      encoding: "utf8"
    });
    assert.equal(res.status, 0, `Expected exit status 0, got ${res.status}. stderr: ${res.stderr}`);
    assert.ok(
      res.stdout.includes("dependencies installed"),
      `Expected 'dependencies installed' in output, got: ${res.stdout}`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("CLI mermaid with DIAGRAMSMITH_NO_MERMAID_CLI=1 prints install hint and exits 1", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "diag-cli-mermaid-test-"));
  const mmd = path.join(tmp, "flow.mmd");
  fs.writeFileSync(mmd, "flowchart LR\n  A --> B\n");
  try {
    const r = spawnSync(process.execPath, [CLI, "mermaid", mmd], {
      encoding: "utf8",
      env: { ...process.env, DIAGRAMSMITH_NO_MERMAID_CLI: "1" }
    });
    assert.equal(r.status, 1);
    assert.equal(r.stderr.includes("npm i -g @mermaid-js/mermaid-cli"), false, `Unexpected stale npm i -g hint: ${r.stderr}`);
    assert.ok(
      r.stderr.includes("setup.mjs") && r.stderr.includes("The static Mermaid renderer is optional."),
      `Expected setup hint on stderr, got: ${r.stderr}`
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("CLI doctor with DIAGRAMSMITH_NO_MERMAID_CLI=1 lists mermaid-cli as optional info and succeeds", () => {
  const r = spawnSync(process.execPath, [CLI, "doctor"], {
    encoding: "utf8",
    env: { ...process.env, DIAGRAMSMITH_NO_MERMAID_CLI: "1" }
  });
  assert.equal(r.status, 0);
  assert.ok(r.stdout.includes("static Mermaid renderer (optional)"));
  assert.ok(r.stdout.includes("not installed"));
});

test("CLI refuses out == input for interactive, excalidraw, mermaid and leaves input unchanged", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cli-no-overwrite-"));
  try {
    // 1. interactive
    const specFile = path.join(tmp, "spec.json");
    const specContent = JSON.stringify({ title: "T", nodes: [{ id: "a" }], edges: [] });
    fs.writeFileSync(specFile, specContent);
    const rInteractive = spawnSync(process.execPath, [CLI, "interactive", specFile, "-o", specFile], { encoding: "utf8" });
    assert.equal(rInteractive.status, 1);
    assert.ok(rInteractive.stderr.includes("output file would overwrite input file"));
    assert.equal(fs.readFileSync(specFile, "utf8"), specContent);

    // 2. excalidraw
    const rExcal = spawnSync(process.execPath, [CLI, "excalidraw", specFile, "-o", specFile], { encoding: "utf8" });
    assert.equal(rExcal.status, 1);
    assert.ok(rExcal.stderr.includes("output file would overwrite input file"));
    assert.equal(fs.readFileSync(specFile, "utf8"), specContent);

    // 3. mermaid
    const mmdFile = path.join(tmp, "graph.mmd");
    const mmdContent = "graph TD\nA-->B\n";
    fs.writeFileSync(mmdFile, mmdContent);
    const rMermaid = spawnSync(process.execPath, [CLI, "mermaid", mmdFile, "-o", mmdFile], {
      encoding: "utf8",
      env: { ...process.env, DIAGRAMSMITH_NO_MERMAID_CLI: "1" }
    });
    assert.equal(rMermaid.status, 1);
    assert.ok(rMermaid.stderr.includes("output file would overwrite input file"));
    assert.equal(fs.readFileSync(mmdFile, "utf8"), mmdContent);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("CLI automatically creates missing output directories", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cli-ensure-dir-"));
  try {
    const specFile = path.join(tmp, "spec.json");
    fs.writeFileSync(specFile, JSON.stringify({ title: "T", nodes: [{ id: "n1", label: "Node 1" }], edges: [] }));
    const nestedOut = path.join(tmp, "a", "b", "c", "out.json");
    assert.equal(fs.existsSync(path.dirname(nestedOut)), false);

    const r = spawnSync(process.execPath, [CLI, "interactive", specFile, "-o", nestedOut], { encoding: "utf8" });
    assert.equal(r.status, 0, `Command failed: ${r.stderr}`);
    assert.ok(fs.existsSync(nestedOut), "Output file should be created in nested directory");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("CLI produces clear message when directory is given as file", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cli-dir-as-file-"));
  try {
    const r = spawnSync(process.execPath, [CLI, "interactive", tmp], { encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.ok(r.stderr.includes("diagramsmith:"), `Expected diagramsmith: prefix, got: ${r.stderr}`);
    assert.ok(r.stderr.includes("is a directory, expected a file"));
    assert.equal(r.stderr.includes("    at "), false, "Should not include stack trace");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("CLI produces clear message when nodes is not an array", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cli-invalid-nodes-"));
  try {
    const specFile = path.join(tmp, "bad.json");
    fs.writeFileSync(specFile, JSON.stringify({ title: "Bad", nodes: "abc" }));
    const outJson = path.join(tmp, "out.json");
    const r = spawnSync(process.execPath, [CLI, "interactive", specFile, "-o", outJson], { encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.ok(r.stderr.includes('diagramsmith: invalid diagram spec: "nodes" must be an array'));
    assert.equal(r.stderr.includes("    at "), false, "Should not include stack trace");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("prototype keys (__proto__, constructor, toString, hasOwnProperty) render all nodes on render-free path", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cli-proto-keys-"));
  try {
    const specFile = path.join(tmp, "proto-spec.json");
    const spec = {
      title: "Prototype Property Safety",
      nodes: [
        { id: "__proto__", label: "Proto" },
        { id: "constructor", label: "Constructor" },
        { id: "toString", label: "ToString" },
        { id: "hasOwnProperty", label: "HasOwnProperty" }
      ],
      edges: [
        { from: "constructor", to: "toString" },
        { from: "__proto__", to: "hasOwnProperty" }
      ]
    };
    fs.writeFileSync(specFile, JSON.stringify(spec));
    const outJson = path.join(tmp, "out.json");
    const r = spawnSync(process.execPath, [CLI, "interactive", specFile, "-o", outJson], { encoding: "utf8" });
    assert.equal(r.status, 0, `Command failed: ${r.stderr}`);
    assert.ok(fs.existsSync(outJson));
    const parsed = JSON.parse(fs.readFileSync(outJson, "utf8"));
    const ids = parsed.nodes.map(n => n.id);
    assert.ok(ids.includes("__proto__"), "Should contain __proto__");
    assert.ok(ids.includes("constructor"), "Should contain constructor");
    assert.ok(ids.includes("toString"), "Should contain toString");
    assert.ok(ids.includes("hasOwnProperty"), "Should contain hasOwnProperty");
    assert.equal(parsed.nodes.length, 4, "All 4 nodes must be present");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("120k newlines in readJson finishes in < 1 s", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cli-120k-newlines-"));
  try {
    const specFile = path.join(tmp, "many-newlines.json");
    const content = "\n".repeat(120000) + JSON.stringify({
      title: "Many Newlines",
      nodes: [{ id: "n1", label: "Node" }],
      edges: []
    });
    fs.writeFileSync(specFile, content);

    const outJson = path.join(tmp, "out.json");
    const start = Date.now();
    const r = spawnSync(process.execPath, [CLI, "interactive", specFile, "-o", outJson], { encoding: "utf8" });
    const elapsed = Date.now() - start;

    assert.equal(r.status, 0, `Command failed: ${r.stderr}`);
    assert.ok(elapsed < 1000, `Expected < 1000ms, took ${elapsed}ms`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("no stack trace in stderr without DIAGRAMSMITH_DEBUG=1; stack trace present when DIAGRAMSMITH_DEBUG=1", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cli-debug-stack-"));
  try {
    const badFile = path.join(tmp, "bad.json");
    fs.writeFileSync(badFile, JSON.stringify({ title: "Bad", nodes: "not-an-array" }));
    const outJson = path.join(tmp, "out.json");

    const rNoDebug = spawnSync(process.execPath, [CLI, "interactive", badFile, "-o", outJson], {
      encoding: "utf8",
      env: { ...process.env, DIAGRAMSMITH_DEBUG: "" }
    });
    assert.equal(rNoDebug.status, 1);
    assert.ok(rNoDebug.stderr.includes("diagramsmith:"));
    assert.equal(rNoDebug.stderr.includes("    at "), false, "Should not contain stack trace");

    const rDebug = spawnSync(process.execPath, [CLI, "interactive", badFile, "-o", outJson], {
      encoding: "utf8",
      env: { ...process.env, DIAGRAMSMITH_DEBUG: "1" }
    });
    assert.equal(rDebug.status, 1);
    assert.ok(rDebug.stderr.includes("    at ") || rDebug.stderr.includes("Error:"), "Should contain stack trace");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("CLI accepts --strict and unit test selfTestExitCode(problems, opts, env)", () => {
  assert.equal(selfTestExitCode([], {}, {}), 0);
  assert.equal(selfTestExitCode([], { strict: true }, {}), 0);
  assert.equal(selfTestExitCode([], {}, { DIAGRAMSMITH_STRICT_SELFTEST: "1" }), 0);

  assert.equal(selfTestExitCode(["problem"], {}, {}), 0);
  assert.equal(selfTestExitCode(["problem"], { strict: false }, {}), 0);
  assert.equal(selfTestExitCode(["problem"], {}, { DIAGRAMSMITH_STRICT_SELFTEST: "0" }), 0);

  assert.equal(selfTestExitCode(["problem"], { strict: true }, {}), 1);
  assert.equal(selfTestExitCode(["problem"], {}, { DIAGRAMSMITH_STRICT_SELFTEST: "1" }), 1);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cli-strict-flag-"));
  try {
    const specFile = path.join(tmp, "spec.json");
    fs.writeFileSync(specFile, JSON.stringify({ title: "Strict Test", nodes: [{ id: "n1", label: "N1" }], edges: [] }));
    const outJson = path.join(tmp, "out.json");
    const r = spawnSync(process.execPath, [CLI, "interactive", specFile, "--strict", "-o", outJson], {
      encoding: "utf8",
      env: { ...process.env, DIAGRAMSMITH_STRICT_SELFTEST: "" }
    });
    assert.equal(r.status, 0, `Command failed with --strict: ${r.stderr}`);
    assert.ok(fs.existsSync(outJson));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("--version prints the package version", () => {
  const r = spawnSync(process.execPath, [CLI, "--version"], { encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8")).version);
});

test("the CLI runs when started through a symlinked bin (npm on Linux/macOS)", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cli-bin-link-"));
  try {
    const link = path.join(dir, "diagramsmith");
    try {
      fs.symlinkSync(CLI, link, "file");
    } catch (err) {
      if (t?.skip) t.skip(`file symlinks need elevation here: ${err.code}`);
      return;
    }
    const r = spawnSync(process.execPath, [link, "--version"], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8")).version);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI mermaid and excalidraw reject unsupported output extensions like .jpg before rendering", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cli-bad-ext-"));
  try {
    const mmd = path.join(tmp, "flow.mmd");
    fs.writeFileSync(mmd, "flowchart TB\n  A[Start] --> B[End]\n");
    const mmdOut = path.join(tmp, "out.jpg");
    const rMmd = spawnSync(process.execPath, [CLI, "mermaid", mmd, "-o", mmdOut], { encoding: "utf8" });
    assert.notEqual(rMmd.status, 0, "mermaid -o out.jpg must exit non-zero");
    assert.ok(rMmd.stderr.includes(".svg") && rMmd.stderr.includes(".png"), `expected supported extensions in stderr, got: ${rMmd.stderr}`);
    assert.equal(fs.existsSync(mmdOut), false, "mermaid -o out.jpg must not write any file");

    const spec = path.join(tmp, "spec.json");
    fs.writeFileSync(spec, JSON.stringify({ direction: "TB", nodes: [{ id: "a", label: "A" }], edges: [] }));
    const exOut = path.join(tmp, "out-ex.jpg");
    const rEx = spawnSync(process.execPath, [CLI, "excalidraw", spec, "-o", exOut], { encoding: "utf8" });
    assert.notEqual(rEx.status, 0, "excalidraw -o out.jpg must exit non-zero");
    assert.ok(rEx.stderr.includes(".svg") && rEx.stderr.includes(".png"), `expected supported extensions in stderr, got: ${rEx.stderr}`);
    assert.equal(fs.existsSync(exOut), false, "excalidraw -o out.jpg must not write any file");
    assert.equal(fs.existsSync(path.join(tmp, "out-ex.jpg.excalidraw")), false, "excalidraw -o out.jpg must not write .excalidraw");

    const ixOut = path.join(tmp, "out-ix.jpg");
    const rIx = spawnSync(process.execPath, [CLI, "interactive", spec, "-o", ixOut], { encoding: "utf8" });
    assert.notEqual(rIx.status, 0, "interactive -o out.jpg must exit non-zero");
    assert.ok(rIx.stderr.includes(".html"), `expected .html in stderr, got: ${rIx.stderr}`);
    assert.equal(fs.existsSync(ixOut), false, "interactive -o out.jpg must not write any file");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
