import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(".");
const SKILL_DIR = path.join(ROOT, "skills", "diagramsmith");
const SKILL_MD = path.join(SKILL_DIR, "SKILL.md");
const REFS_DIR = path.join(SKILL_DIR, "references");

function walkFiles(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(full, out);
    else if (ent.isFile()) out.push(full);
  }
  return out;
}

test("every references/<name>.md link in SKILL.md exists under skills/diagramsmith/", () => {
  const skill = fs.readFileSync(SKILL_MD, "utf8");
  const links = [...skill.matchAll(/\]\((references\/[A-Za-z0-9_.-]+\.md)\)/g)].map((m) => m[1]);
  assert.ok(links.includes("references/styles.md"), `SKILL.md must link references/styles.md, found: ${JSON.stringify(links)}`);
  assert.ok(
    links.includes("references/interactive.md"),
    `SKILL.md must link references/interactive.md, found: ${JSON.stringify(links)}`
  );
  for (const rel of links) {
    assert.ok(fs.existsSync(path.join(SKILL_DIR, rel)), `Linked file does not exist: skills/diagramsmith/${rel}`);
  }
});

test("SKILL.md is under 11,000 bytes", () => {
  const bytes = fs.statSync(SKILL_MD).size;
  assert.ok(bytes < 11000, `skills/diagramsmith/SKILL.md is ${bytes} bytes, expected under 11000`);
});

test("no file under skills/diagramsmith/references contains ../", () => {
  assert.ok(fs.existsSync(REFS_DIR), "skills/diagramsmith/references/ must exist");
  const files = walkFiles(REFS_DIR);
  assert.ok(files.length >= 2, `expected at least 2 reference files, found ${files.length}`);
  for (const file of files) {
    const content = fs.readFileSync(file, "utf8");
    assert.equal(
      content.includes("../"),
      false,
      `${path.relative(ROOT, file).replace(/\\/g, "/")} must not contain ../`
    );
  }
});

test("package.json files includes every file under skills/diagramsmith/references/", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const files = Array.isArray(pkg.files) ? pkg.files : [];
  const includes = files.filter((f) => !f.startsWith("!")).map((f) => f.replace(/\/+$/, ""));
  const excludes = files.filter((f) => f.startsWith("!")).map((f) => f.slice(1).replace(/\/+$/, ""));

  const refFiles = walkFiles(REFS_DIR).map((f) => path.relative(ROOT, f).replace(/\\/g, "/"));
  assert.ok(
    refFiles.includes("skills/diagramsmith/references/styles.md"),
    `references/styles.md missing from disk; found: ${JSON.stringify(refFiles)}`
  );
  for (const rel of refFiles) {
    const covered = includes.some((entry) => rel === entry || rel.startsWith(entry + "/"));
    const excluded = excludes.some((entry) => rel === entry || rel.startsWith(entry + "/"));
    assert.ok(covered, `package.json files does not cover ${rel} (files: ${JSON.stringify(files)})`);
    assert.equal(excluded, false, `package.json files excludes ${rel}`);
  }
});
