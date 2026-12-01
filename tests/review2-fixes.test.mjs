import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as diagramMod from "../skills/diagramsmith/tools/diagram.mjs";
import { resolveStyle } from "../skills/diagramsmith/tools/styles.mjs";
import { getContrastRatio, getRelativeLuminance } from "../skills/diagramsmith/tools/color.mjs";

const ROOT = path.resolve(".");
const CLI = path.join(ROOT, "skills", "diagramsmith", "tools", "diagram.mjs");

function normalizeColor(c) {
  if (!c) return null;
  const s = c.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  const rgb = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (rgb) {
    return "#" + [rgb[1], rgb[2], rgb[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("");
  }
  const hsl = s.match(/^hsla?\(\s*([\d.]+)\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%/);
  if (hsl) {
    const h = (((Number(hsl[1]) % 360) + 360) % 360) / 360;
    const sat = Number(hsl[2]) / 100;
    const l = Number(hsl[3]) / 100;
    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    let r, g, b;
    if (sat === 0) {
      r = g = b = l;
    } else {
      const q = l < 0.5 ? l * (1 + sat) : l + sat - l * sat;
      const p = 2 * l - q;
      r = hue2rgb(p, q, h + 1 / 3);
      g = hue2rgb(p, q, h);
      b = hue2rgb(p, q, h - 1 / 3);
    }
    return "#" + [r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
  }
  if (s === "white") return "#ffffff";
  if (s === "black") return "#000000";
  return null;
}

function extractElementsByClass(svg, classToken) {
  const results = [];
  const re = new RegExp(`<g\\b[^>]*class="[^"]*\\b${classToken}\\b[^"]*"[^>]*>`, "g");
  let m;
  while ((m = re.exec(svg)) !== null) {
    let depth = 1;
    let i = m.index + m[0].length;
    while (i < svg.length && depth > 0) {
      const nextOpen = svg.indexOf("<g", i);
      const nextClose = svg.indexOf("</g>", i);
      if (nextClose === -1) break;
      if (nextOpen !== -1 && nextOpen < nextClose && /[\s>]/.test(svg[nextOpen + 2])) {
        depth++;
        i = nextOpen + 2;
      } else {
        depth--;
        if (depth === 0) {
          results.push(svg.slice(m.index, nextClose + 4));
        }
        i = nextClose + 4;
      }
    }
  }
  return results;
}

function matchesFilesPatterns(files, relPath) {
  const norm = relPath.replace(/\\/g, "/");
  const includes = files.filter((p) => !p.startsWith("!"));
  const excludes = files.filter((p) => p.startsWith("!")).map((p) => p.slice(1).replace(/\/+$/, ""));
  const match = (pat) => {
    const clean = pat.replace(/\/+$/, "");
    return norm === clean || norm.startsWith(clean + "/");
  };
  return includes.some(match) && !excludes.some(match);
}

test("Fix 1: package.json excludes skills/diagramsmith/tools/node_modules and no files rule matches node_modules", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.ok(
    pkg.files.includes("!skills/diagramsmith/tools/node_modules"),
    `Expected '!skills/diagramsmith/tools/node_modules' in package.json files: ${JSON.stringify(pkg.files)}`
  );
  assert.equal(matchesFilesPatterns(pkg.files, "skills/diagramsmith/tools/node_modules/puppeteer/package.json"), false);
  assert.equal(matchesFilesPatterns(pkg.files, "skills/diagramsmith/tools/node_modules"), false);
  assert.equal(matchesFilesPatterns(pkg.files, "skills/diagramsmith/tools/diagram.mjs"), true);
});

test("Fix 3: blueprint and midnight Mermaid ER SVGs have dark row fills and >= 4.5 contrast on every attribute row", () => {
  const erFile = path.join(ROOT, "tests", "fixtures", "er.mmd");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ds4-er-contrast-"));
  try {
    for (const preset of ["blueprint", "midnight"]) {
      const outSvg = path.join(tmp, `er-${preset}.svg`);
      diagramMod.renderMermaid(erFile, { out: outSvg, preset, log: () => {} });
      const svg = fs.readFileSync(outSvg, "utf8");

      const oddGroups = extractElementsByClass(svg, "row-rect-odd");
      const evenGroups = extractElementsByClass(svg, "row-rect-even");
      assert.ok(oddGroups.length > 0 && evenGroups.length > 0, `${preset}: expected both odd and even ER attribute rows`);

      const styleMatch = svg.match(/<style>([\s\S]*?)<\/style>/);
      const css = styleMatch ? styleMatch[1] : "";
      const expectedTextHex = normalizeColor(resolveStyle({}, { preset }).mermaid.vars.primaryTextColor);

      for (const [kind, groups] of [["odd", oddGroups], ["even", evenGroups]]) {
        for (const g of groups) {
          const fillAttr = g.match(/\bfill="(#[0-9a-fA-F]{3,6}|(?:rgb|hsl)a?\([^)]+\))"/);
          const styleFill = g.match(/\bfill:\s*(#[0-9a-fA-F]{3,6}|(?:rgb|hsl)a?\([^)]+\))/);
          let bgHex = normalizeColor((fillAttr && fillAttr[1]) || (styleFill && styleFill[1]));
          if (!bgHex) {
            const cssRule = css.match(new RegExp(`\\.row-rect-${kind}[^}]*fill:\\s*([^;!\\s}]+)`));
            bgHex = normalizeColor(cssRule?.[1]);
          }
          assert.ok(bgHex, `${preset} ${kind} row missing fill in: ${g.slice(0, 200)}`);
          assert.ok(
            getRelativeLuminance(bgHex) < 0.2,
            `${preset} ${kind} row fill ${bgHex} is too light (luminance=${getRelativeLuminance(bgHex).toFixed(3)})`
          );

          const ratio = getContrastRatio(bgHex, expectedTextHex);
          assert.ok(
            ratio >= 4.5,
            `${preset} ${kind} row fill ${bgHex} vs text ${expectedTextHex} contrast ${ratio} < 4.5`
          );
        }
      }

      const spanColors = [...svg.matchAll(/<g\b[^>]*class="[^"]*\battribute-[^"]*"[\s\S]*?<span[^>]*style="[^"]*?\bcolor:\s*([^;"]+)/g)];
      for (const m of spanColors) {
        const tc = normalizeColor(m[1]);
        if (tc) {
          assert.ok(getRelativeLuminance(tc) > 0.5, `${preset} attribute text ${tc} should be light on dark preset`);
        }
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("Fix 4: textSize counts CJK, Kana, Hangul, fullwidth, and emoji as wide (~2x Latin) and fits cjk.json", () => {
  assert.equal(typeof diagramMod.textSize, "function", "diagram.mjs must export textSize");
  const latin = diagramMod.textSize("abcd", 20);
  for (const wide of ["中文标签", "あいうえ", "한글라벨", "ＡＢＣＤ", "🚀🔥📦🔧"]) {
    const sz = diagramMod.textSize(wide, 20);
    assert.ok(
      sz.width >= latin.width * 1.75,
      `Expected wide string "${wide}" width (${sz.width}) >= 1.75x Latin "abcd" (${latin.width})`
    );
  }

  const cjkSpec = JSON.parse(fs.readFileSync(path.join(ROOT, "tests", "fixtures", "cjk.json"), "utf8"));
  for (const preset of ["sketch", "clean", "blueprint", "mono"]) {
    const style = resolveStyle({}, { preset });
    const scene = diagramMod.specToScene(JSON.parse(JSON.stringify(cjkSpec)), undefined, style);
    const rects = new Map(scene.elements.filter((e) => e.id && e.type !== "text" && e.type !== "arrow").map((e) => [e.id, e]));
    for (const el of scene.elements) {
      if (el.type === "text" && el.containerId) {
        const box = rects.get(el.containerId);
        assert.ok(box, `Missing container for text "${el.text}"`);
        assert.ok(
          box.width >= el.width + 24,
          `${preset}: container width (${box.width}) too tight for "${el.text}" width (${el.width})`
        );
      }
    }
  }
});

test("Fix 5: doctor prints real setup.mjs path from copied skill dir and omits npm i -g and npm run demo outside repo", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ds4-copied-skill-"));
  try {
    const copiedSkill = path.join(tmp, "custom-skill-dir");
    fs.cpSync(path.join(ROOT, "skills", "diagramsmith"), copiedSkill, {
      recursive: true,
      filter: (src) => !src.includes(`${path.sep}node_modules`),
    });
    const copiedCli = path.join(copiedSkill, "tools", "diagram.mjs");
    const expectedSetup = path.join(copiedSkill, "tools", "setup.mjs");

    const r = spawnSync(process.execPath, [copiedCli, "doctor"], {
      cwd: tmp,
      encoding: "utf8",
    });
    assert.ok(
      r.stdout.includes(expectedSetup),
      `Expected printed setup path "${expectedSetup}" in doctor output:\n${r.stdout}`
    );
    assert.equal(r.stdout.includes("skills/diagramsmith/tools/setup.mjs"), false, `Hardcoded repo path leaked:\n${r.stdout}`);
    assert.equal(r.stdout.includes("npm i -g @mermaid-js/mermaid-cli"), false, `Invalid npm i -g hint leaked:\n${r.stdout}`);
    assert.equal(r.stdout.includes("npm run demo"), false, `Repo-only 'npm run demo' leaked outside repo:\n${r.stdout}`);
    assert.ok(fs.existsSync(expectedSetup), `Printed setup path must exist: ${expectedSetup}`);

    const rOutside = spawnSync(process.execPath, [CLI, "doctor"], {
      cwd: tmp,
      encoding: "utf8",
    });
    assert.equal(rOutside.status, 0, rOutside.stderr);
    assert.equal(rOutside.stdout.includes("npm run demo"), false, `Repo-only 'npm run demo' printed outside repo:\n${rOutside.stdout}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("Fix 5: setup.mjs does not promise Chromium download when no browser is found", async () => {
  const setupPath = path.join(ROOT, "skills", "diagramsmith", "tools", "setup.mjs");
  const src = fs.readFileSync(setupPath, "utf8");
  assert.equal(/will be downloaded|150\s*MB/i.test(src), false, "setup.mjs must not promise a 150 MB Chromium download");
  assert.ok(src.includes("export function browserNotice"), "setup.mjs should export browserNotice with main guard");
  const setupMod = await import("../skills/diagramsmith/tools/setup.mjs");
  const msg = setupMod.browserNotice(null);
  assert.equal(/will be downloaded|150\s*MB/i.test(msg), false, `Misleading Chromium download message: ${msg}`);
  assert.ok(/Chrome|Edge/i.test(msg) && msg.includes("CHROME_PATH"), `Expected Chrome/Edge + CHROME_PATH guidance: ${msg}`);
});

test("Fix 6: repo root has no SKILL.md, skills/diagramsmith/SKILL.md is the only SKILL.md outside node_modules, and docs do not advise cloning whole repo into skills dir", () => {
  assert.equal(fs.existsSync(path.join(ROOT, "SKILL.md")), false, "Root SKILL.md must be removed");

  const found = [];
  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name === "node_modules" || ent.name === ".git" || ent.name === "_source" || ent.name === "_brief") continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile() && ent.name === "SKILL.md") found.push(path.relative(ROOT, full).replace(/\\/g, "/"));
    }
  }
  walk(ROOT);
  assert.deepEqual(found, ["skills/diagramsmith/SKILL.md"]);

  for (const rel of ["README.md", "skills/diagramsmith/SKILL.md", "CHANGELOG.md"]) {
    const txt = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.equal(/git clone[^\n]*skills/i.test(txt), false, `${rel} must not tell users to clone the whole repo into skills`);
  }
});

test("Fix 7: invalid CHROME_PATH names the bogus value and THIRD_PARTY.md Excalifont license is OFL 1.1", () => {
  const bogus = "/nonexistent/ds4-bogus-chrome";
  const dr = spawnSync(process.execPath, [CLI, "doctor"], {
    encoding: "utf8",
    env: { ...process.env, CHROME_PATH: bogus, PUPPETEER_EXECUTABLE_PATH: "" },
  });
  assert.ok(dr.stdout.includes(bogus), `doctor should name bogus CHROME_PATH "${bogus}":\n${dr.stdout}`);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ds4-bogus-chrome-"));
  const mmd = path.join(tmp, "f.mmd");
  fs.writeFileSync(mmd, "flowchart LR\n  A --> B\n");
  try {
    const mr = spawnSync(process.execPath, [CLI, "mermaid", mmd, "-o", path.join(tmp, "f.svg")], {
      encoding: "utf8",
      env: { ...process.env, CHROME_PATH: bogus, PUPPETEER_EXECUTABLE_PATH: "" },
    });
    assert.equal(mr.status, 2);
    assert.ok(mr.stderr.includes(bogus), `mermaid stderr should name bogus CHROME_PATH "${bogus}":\n${mr.stderr}`);
    assert.ok(mr.stderr.includes("```mermaid"), `mermaid should still output fenced fallback:\n${mr.stderr}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  const tp = fs.readFileSync(path.join(ROOT, "THIRD_PARTY.md"), "utf8");
  assert.equal(tp.includes("SIL Open Font License 1.1 / MIT"), false, "Excalifont license should not falsely claim '/ MIT'");
});
