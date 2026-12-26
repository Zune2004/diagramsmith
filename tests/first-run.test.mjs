import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const TOOLS = fileURLToPath(new URL("../skills/diagramsmith/tools/", import.meta.url));

test("a fresh copy in a folder with spaces names the mistake first and prints commands that can be pasted", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "first run "));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const f of fs.readdirSync(TOOLS)) if (/\.(mjs|json)$/.test(f)) fs.copyFileSync(path.join(TOOLS, f), path.join(dir, f));
  fs.writeFileSync(path.join(dir, "ok.mmd"), "flowchart LR\nA --> B\n");
  fs.writeFileSync(path.join(dir, "empty.mmd"), "");
  const run = (...args) => spawnSync(process.execPath, [path.join(dir, "diagram.mjs"), ...args], { cwd: dir, encoding: "utf8" });

  assert.match(run("interactive", "flows.mmd").stderr, /no such file or directory: flows\.mmd/);
  assert.match(run("interactive", "empty.mmd").stderr, /empty\.mmd is empty/);
  const missing = run("interactive", "ok.mmd");
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /node "[^"]*first run [^"]*setup\.mjs"/);
  const doctor = run("doctor").stdout;
  assert.match(doctor, /FAIL dependencies missing/);
  assert.match(doctor, /node "[^"]*setup\.mjs"/);
});

function copyToolsToTemp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "first run "));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const f of fs.readdirSync(TOOLS)) if (/\.(mjs|json)$/.test(f)) fs.copyFileSync(path.join(TOOLS, f), path.join(dir, f));
  return dir;
}

test("a whitespace-only input file is named before missing dependencies", (t) => {
  const dir = copyToolsToTemp(t);
  fs.writeFileSync(path.join(dir, "spaces.mmd"), " \t\n\n   \n\t ");
  fs.writeFileSync(path.join(dir, "spaces.json"), " \t\n\n   \n\t ");
  const run = (...args) => spawnSync(process.execPath, [path.join(dir, "diagram.mjs"), ...args], { cwd: dir, encoding: "utf8" });

  for (const [cmd, file] of [["interactive", "spaces.mmd"], ["excalidraw", "spaces.json"], ["mermaid", "spaces.mmd"]]) {
    const r = run(cmd, file);
    assert.equal(r.status, 1);
    assert.equal(r.stderr.trim(), `diagramsmith: ${file} is empty: write a Mermaid diagram or a JSON spec into it first`);
  }
});

test("a picture or document as input is named before missing dependencies; a diagram may have any other name", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ds-ext-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "old.png"), "x");
  for (const name of ["flow.txt", "flow.mermaid", "flow"]) fs.writeFileSync(path.join(dir, name), "flowchart LR\n  A --> B\n");
  const cli = path.resolve("skills/diagramsmith/tools/diagram.mjs");
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: "utf8" });
  for (const cmd of ["mermaid", "excalidraw", "interactive"]) {
    const r = run(cmd, "old.png");
    assert.equal(r.status, 1);
    assert.match(r.stderr, /^diagramsmith: old\.png: \w+ cannot read a \.png file/);
  }
  for (const name of ["flow.txt", "flow.mermaid", "flow"]) {
    assert.doesNotMatch(run("interactive", name, "-o", "a.json").stderr, /cannot read|is empty|no such file/);
  }
});

test("a folder input is named before missing dependencies", (t) => {
  const dir = copyToolsToTemp(t);
  fs.mkdirSync(path.join(dir, "folder"));
  const run = (...args) => spawnSync(process.execPath, [path.join(dir, "diagram.mjs"), ...args], { cwd: dir, encoding: "utf8" });

  for (const cmd of ["interactive", "excalidraw", "mermaid"]) {
    const r = run(cmd, "folder");
    assert.equal(r.status, 1);
    assert.equal(r.stderr.trim(), 'diagramsmith: "folder" is a directory, expected a file');
  }
});

test("a Mermaid file is accepted as excalidraw input before missing dependencies", (t) => {
  const dir = copyToolsToTemp(t);
  fs.writeFileSync(path.join(dir, "flow.mmd"), "flowchart LR\n  A --> B\n");
  const r = spawnSync(process.execPath, [path.join(dir, "diagram.mjs"), "excalidraw", "flow.mmd"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /the dependencies are not installed yet/);
  assert.equal(r.stderr.includes("cannot read a"), false);
});
