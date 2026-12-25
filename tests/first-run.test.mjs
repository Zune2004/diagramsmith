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
