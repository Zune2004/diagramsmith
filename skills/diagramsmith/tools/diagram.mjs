#!/usr/bin/env node
// Local diagram renderer for diagramsmith.
//
//   node diagram.mjs mermaid     <in.mmd>                  [-o out.svg|out.png] [--theme default|dark|forest|neutral] [--bg white|transparent] [--scale 2] [--preset <name>] [--open]
//   node diagram.mjs excalidraw  <spec.json|.excalidraw> [-o out.svg|out.png] [--dark] [--bg white|transparent] [--scale 2] [--preset <name>] [--open]
//   node diagram.mjs interactive <spec.json|.mmd>        [-o out.html] [--dark] [--styles all|a,b,c] [--shot preview.png] [--preset <name>] [--embed [--toolbar full|min|none] [--full-url url] [--bg transparent]] [--strict] [--json] [--open]
//   node diagram.mjs embed-script -o <dir>
//   node diagram.mjs presets     [-o style-gallery.html] [--shot gallery.png] [--open]
//   node diagram.mjs style       <list|options|show [preset]|set <preset> [key=value ...] [--project]|reset [--project]>
//   node diagram.mjs check       [--strict]
//   node diagram.mjs doctor
//
// Everything runs offline: Mermaid via the local mermaid-cli, Excalidraw-style diagrams via the
// local @excalidraw/utils bundle in headless Chrome. A spec.json is expanded (dagre auto-layout)
// into a real, editable .excalidraw file next to the output. `interactive` wraps the rendered
// SVGs in a single self-contained HTML viewer (pan/zoom, hover, click panel, search, export).

import { spawnSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { buildInteractiveHtml, planInteractive } from "./interactive.mjs";
import { normalizeCssColor, parseMermaid } from "./mermaid.mjs";
import { findChrome, launchArgs } from "./browser.mjs";
import { PRESETS, OPTIONS, DENSITY, FONT_IDS, SAMPLE, PROJECT_CONFIG, resolveStyle, userConfigPath, buildGalleryHtml, mix } from "./styles.mjs";
import { getRelativeLuminance, getContrastRatio, adjustTextColorForContrast, applyDarkFilter, selectLabelColors } from "./color.mjs";
import { nodeVersionSupported } from "./node-version.mjs";

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const USAGE = "usage: diagramsmith <mermaid|excalidraw|interactive|embed-script|presets|style|mcp|check|doctor> [input] [-o out.svg|.png|.html|dir] [--open]";

const CLI_PATH = fileURLToPath(import.meta.url);
const TOOLS = path.dirname(CLI_PATH);
const SETUP_PATH = path.join(TOOLS, "setup.mjs");
const quoted = (p) => (/\s/.test(p) ? `"${p}"` : p);   // for commands the user will paste
const require = createRequire(import.meta.url);

function missingBrowserMessage(forDraw = false) {
  const envName = process.env.PUPPETEER_EXECUTABLE_PATH ? "PUPPETEER_EXECUTABLE_PATH" : process.env.CHROME_PATH ? "CHROME_PATH" : "";
  const envVal = envName ? process.env[envName] : "";
  if (envVal) {
    return `${envName} is set to "${envVal}", which does not exist: install Google Chrome or Microsoft Edge, or fix CHROME_PATH`;
  }
  return forDraw
    ? "no Chrome or Edge found to draw with: install Google Chrome or Microsoft Edge, or set CHROME_PATH"
    : "no Chrome or Edge found: install Google Chrome or Microsoft Edge, or set CHROME_PATH";
}

function hasPackage(pkgName) {
  try {
    require.resolve(pkgName);
    return true;
  } catch {
    return fs.existsSync(path.join(TOOLS, "node_modules", ...pkgName.split("/")));
  }
}

function resolveMermaidCli() {
  if (process.env.DIAGRAMSMITH_NO_MERMAID_CLI === "1") return null;
  try {
    const entry = require.resolve("@mermaid-js/mermaid-cli");
    const cli = path.join(path.dirname(entry), "cli.js");
    if (fs.existsSync(cli)) return cli;
  } catch {}
  const fallback = path.join(TOOLS, "node_modules", "@mermaid-js", "mermaid-cli", "src", "cli.js");
  if (fs.existsSync(fallback)) return fallback;
  return null;
}

function resolveExcalidrawDir() {
  try {
    const entry = require.resolve("@excalidraw/utils");
    return path.resolve(path.dirname(entry), "../..");
  } catch {}
  return path.join(TOOLS, "node_modules", "@excalidraw", "utils");
}

// ---------------------------------------------------------------- helpers

export function selfTestExitCode(problems, opts = {}, env = process.env) {
  if (!problems || problems.length === 0) return 0;
  const isStrict = Boolean(opts?.strict || env?.DIAGRAMSMITH_STRICT_SELFTEST === "1");
  return isStrict ? 1 : 0;
}

class DiagramError extends Error {
  constructor(message, exitCode = 1, extra = {}) {
    super(message);
    this.exitCode = exitCode;
    Object.assign(this, extra);
  }
}

function die(msg, code = 1, extra = {}) {
  throw new DiagramError(msg, code, extra);
}

function ensureDir(dirPath) {
  if (!dirPath || dirPath === "." || dirPath === "") return;
  if (!fs.existsSync(dirPath)) {
    try {
      fs.mkdirSync(dirPath, { recursive: true });
    } catch (err) {
      die(`cannot create output directory "${dirPath}": ${err.message}`);
    }
  }
}

function normalizePath(p) {
  if (!p) return "";
  let resolved = path.resolve(p);
  try {
    resolved = fs.realpathSync(resolved);
  } catch {
    try {
      const dir = fs.realpathSync(path.dirname(resolved));
      resolved = path.join(dir, path.basename(resolved));
    } catch {}
  }
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function assertNoOverwrite(outputs, inputs) {
  const outList = (Array.isArray(outputs) ? outputs : [outputs]).filter(Boolean);
  const inList = (Array.isArray(inputs) ? inputs : [inputs]).filter(Boolean);

  const resolvedInputs = inList.map((inp) => ({ original: inp, normalized: normalizePath(inp) }));

  for (const out of outList) {
    const normOut = normalizePath(out);
    for (const inp of resolvedInputs) {
      if (normOut === inp.normalized) {
        die(`output file would overwrite input file: ${inp.original}`);
      }
    }
  }
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-o" || a === "--out") out.out = argv[++i];
    else if (a === "--theme") out.theme = argv[++i];
    else if (a === "--bg") out.bg = argv[++i];
    else if (a === "--scale") out.scale = Number(argv[++i]);
    else if (a === "--shot") out.shot = argv[++i];
    else if (a === "--preset") out.preset = argv[++i];
    else if (a === "--styles") out.styles = argv[++i];
    else if (a === "--embed") out.embed = true;
    else if (a === "--toolbar") out.toolbar = argv[++i];
    else if (a === "--full-url") out.fullUrl = argv[++i];
    else if (a === "--project") out.project = true;
    else if (a === "--dark") out.dark = true;
    else if (a === "--open") out.open = true;
    else if (a === "--json") out.json = true;
    else if (a === "--strict") out.strict = true;
    else if (a === "--help" || a === "-h") out.help = true;
    else out._.push(a);
  }
  return out;
}

function openFile(file) {
  const cmd = process.platform === "win32" ? "cmd" : process.platform === "darwin" ? "open" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", file] : [file];
  spawn(cmd, args, { detached: true, stdio: "ignore" }).unref();
}

// Print the rendered size, and warn when the shape will be unreadable once scaled to a page/screen.
function reportSize(file, log = console.log) {
  let w, h;
  if (file.endsWith(".png")) {
    const b = fs.readFileSync(file);
    w = b.readUInt32BE(16); h = b.readUInt32BE(20);
  } else {
    const vb = fs.readFileSync(file, "utf8").match(/viewBox="[\d.\-]+ [\d.\-]+ ([\d.]+) ([\d.]+)"/);
    if (!vb) return;
    w = Number(vb[1]); h = Number(vb[2]);
  }
  log(`size ${Math.round(w)}x${Math.round(h)} (aspect ${(w / h).toFixed(1)}:1)`);
  if (w / h > 3.5) log("WARNING: very wide - text will be tiny when scaled to fit. Switch to top-down (flowchart TB / direction TB / \"direction\": \"TB\"), or split it.");
  if (h / w > 4) log("WARNING: very tall - consider left-to-right (LR), or split it.");
}

function defaultOut(input, ext) {
  const p = path.parse(path.resolve(input));
  return path.join(p.dir, `${p.name.replace(/\.excalidraw$/, "")}.${ext}`);
}

// ---------------------------------------------------------------- mermaid

export function buildMermaidConfig(style, opts = {}) {
  const mm = style?.mermaid || {};
  const presetInk = PRESETS[style?.id]?.ink;
  // Only an ink on the same side (light or dark) as the preset's: Mermaid's box fills stay the preset's, so light
  // ink on a light preset would vanish inside the boxes. Notes keep their own dark-on-yellow text.
  const isLight = (c) => getRelativeLuminance(c) > 0.18;
  const ink = style?.ink && presetInk && style.ink.toLowerCase() !== presetInk.toLowerCase() && isLight(style.ink) === isLight(presetInk) ? style.ink : null;
  const inkVars = ink ? {
    primaryTextColor: ink,
    secondaryTextColor: ink,
    tertiaryTextColor: ink,
    nodeTextColor: ink,
    textColor: ink,
    lineColor: ink,
    titleColor: ink,
    actorTextColor: ink,
    signalTextColor: ink,
    labelTextColor: ink,
    loopTextColor: ink,
    labelColor: ink,
    classText: ink,
    taskTextColor: ink,
    taskTextOutsideColor: ink,
    taskTextDarkColor: ink,
    taskTextLightColor: ink,
    commitLabelColor: ink,
    tagLabelColor: ink,
  } : null;
  const vars = !opts.theme && (mm.vars || inkVars)
    ? { ...(mm.vars || {}), ...(inkVars || {}) }
    : undefined;
  return {
    theme: opts.theme || mm.theme || "default",
    ...(vars ? { themeVariables: vars } : {}),
  };
}

export function renderMermaid(input, opts = {}) {
  const log = opts.log || console.log;
  if (!fs.existsSync(input)) die(`no such file: ${input}`);
  if (fs.statSync(input).isDirectory()) die(`"${input}" is a directory, expected a file`);
  const out = path.resolve(opts.out || defaultOut(input, "svg"));
  assertNoOverwrite([out], [input]);
  const ext = path.extname(out).toLowerCase();
  if (ext !== ".svg" && ext !== ".png") {
    die(`unsupported output format ${ext || "(none)"} for mermaid: expected .svg or .png`);
  }
  const { text: source, utf16 } = opts.inputText ?? readDiagramText(input);
  const cli = resolveMermaidCli();
  if (!cli) die(`The static Mermaid renderer is optional. Run: node ${quoted(SETUP_PATH)} (or use \`diagramsmith interactive flow.mmd\`, which needs nothing extra).`);
  const chrome = findChrome();
  if (!chrome) {
    die(missingBrowserMessage(false), 2, { mermaidSource: source });
  }
  ensureDir(path.dirname(out));
  const cfg = path.join(os.tmpdir(), `diagram-puppeteer-${process.pid}-${Date.now()}.json`);
  const style = resolveStyle({}, { preset: opts.preset, startDir: opts.startDir || path.dirname(path.resolve(input)) });
  const mcfg = path.join(os.tmpdir(), `diagram-mermaid-${process.pid}-${Date.now()}.json`);
  const converted = utf16 ? path.join(os.tmpdir(), `diagram-mermaid-${process.pid}-${Date.now()}.mmd`) : null;
  try {
    if (converted) fs.writeFileSync(converted, source, "utf8");
    // The static renderer supports other Mermaid grammars too; count only those we can parse.
    if (source.length > 1500) {
      let spec;
      try { spec = parseMermaid(source); } catch {}
      if (spec) reportLargeChart(spec);
    }
    fs.writeFileSync(cfg, JSON.stringify({ headless: true, executablePath: chrome, args: launchArgs() }));
    fs.writeFileSync(mcfg, JSON.stringify(buildMermaidConfig(style, opts)));
    const args = [cli, "-i", converted || path.resolve(input), "-o", out, "-p", cfg, "-c", mcfg, "-q", "-b", opts.bg || style.canvas];
    if (ext === ".png") args.push("-s", String(opts.scale || 2));
    const r = spawnSync(process.execPath, args, { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
    if (r.stdout && r.stdout.trim()) log(r.stdout.trimEnd());
    if (r.status !== 0) die(`mermaid render failed:\n${(r.stderr || "").trim()}`);
  } finally {
    fs.rmSync(cfg, { force: true });
    fs.rmSync(mcfg, { force: true });
    if (converted) fs.rmSync(converted, { force: true });
  }
  log(`wrote ${out}`);
  reportSize(out, log);
  return out;
}

function reportLargeChart(spec) {
  const boxes = Array.isArray(spec.nodes) ? spec.nodes.filter((node) => node?.shape !== "text").length : 0;
  const arrows = Array.isArray(spec.edges) ? spec.edges.length : 0;
  // Announce before synchronous layout so the warning can reach stderr while layout is busy.
  if (boxes > 1500 || arrows > 1500) {
    console.error(`diagramsmith: laying out ${boxes} boxes and ${arrows} arrows. Large charts can take minutes.`);
  }
}

// ---------------------------------------------------------------- excalidraw spec -> elements

const B62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

let counter = 0;
const rid = () => `el${(++counter).toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const seed = () => Math.floor(Math.random() * 2 ** 31);
// Valid, increasing fractional indices: a0..az, then b00..bzz
const fracIndex = (i) => (i < 62 ? `a${B62[i]}` : `b${B62[Math.floor((i - 62) / 62) % 62]}${B62[(i - 62) % 62]}`);

// Named colour -> [stroke, fill] from the active style's palette; "#hex" gives a stroke-only colour.
function colorsOf(style, name) {
  const p = style.palette;
  if (!name) return p.default;
  if (typeof name === "string" && Object.hasOwn(p, name) && Array.isArray(p[name])) return p[name];
  if (typeof name === "string" && name.startsWith("#")) return [name, "transparent"];
  return p.default;
}

function base(type, extra) {
  return {
    id: rid(), type, x: 0, y: 0, width: 0, height: 0, angle: 0,
    strokeColor: "#1e1e1e", backgroundColor: "transparent", fillStyle: "solid",
    strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100,
    groupIds: [], frameId: null, roundness: null, seed: seed(), version: 1,
    versionNonce: seed(), isDeleted: false, boundElements: null, updated: Date.now(),
    link: null, locked: false, ...extra,
  };
}

// Average glyph widths (in em) per font: capitals/digits, lowercase, space. Excalifont is wide; mono fonts are flat.
const WIDTHS = { hand: [0.75, 0.58, 0.35], normal: [0.68, 0.54, 0.3], code: [0.62, 0.62, 0.62], mono: [0.62, 0.62, 0.62] };
let widthModel = WIDTHS.hand;
const WIDE_CHAR_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u2E80-\u2EFF\u3000-\u303F\u31C0-\u31EF\u3200-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFE30-\uFE4F\uFF01-\uFF60\uFFE0-\uFFE6\p{Extended_Pictographic}]/u;
const ZERO_WIDTH_RE = /[\u200D\uFE0E\uFE0F]/;
export function textSize(text, fontSize) {
  const lines = String(text).split("\n");
  const [up, low, sp] = widthModel;
  const wide = low * 2;
  const charWidth = (ch) => {
    if (ZERO_WIDTH_RE.test(ch)) return 0;
    if (WIDE_CHAR_RE.test(ch)) return wide;
    if (/[A-Z0-9@#%&MW]/.test(ch)) return up;
    if (ch === " ") return sp;
    return low;
  };
  const em = (l) => [...l].reduce((s, ch) => s + charWidth(ch), 0);
  const longest = Math.max(...lines.map(em), 1);
  return { width: Math.ceil(longest * fontSize) + 4, height: Math.ceil(lines.length * fontSize * 1.25) };
}

function textEl(text, cx, cy, fontSize, fontFamily, color, containerId = null, align = "center") {
  const { width, height } = textSize(text, fontSize);
  return base("text", {
    x: align === "left" ? cx : cx - width / 2, y: cy - height / 2, width, height,
    strokeColor: color, text: String(text), originalText: String(text), fontSize, fontFamily,
    textAlign: align, verticalAlign: "middle", containerId, autoResize: true, lineHeight: 1.25,
  });
}

function nodeSize(n, fontSize) {
  const t = textSize(n.label ?? n.id, fontSize);
  let w = Math.max(140, t.width + 48), h = Math.max(64, t.height + 32);
  if (n.shape === "diamond") { w *= 1.6; h *= 1.6; }
  if (n.shape === "ellipse") { w *= 1.3; h *= 1.25; }
  return { width: Math.round(n.width || w), height: Math.round(n.height || h) };
}

// Point on el's outline along the ray from its center toward `toward`, with a small gap.
function clipToShape(el, [tx, ty], gap = 6) {
  const cx = el.x + el.width / 2, cy = el.y + el.height / 2;
  const dx = tx - cx, dy = ty - cy;
  const a = el.width / 2, b = el.height / 2;
  if (!dx && !dy) return [cx, cy];
  let t;
  if (el.type === "diamond") t = 1 / (Math.abs(dx) / a + Math.abs(dy) / b);
  else if (el.type === "ellipse") t = 1 / Math.sqrt((dx / a) ** 2 + (dy / b) ** 2);
  else t = 1 / Math.max(Math.abs(dx) / a, Math.abs(dy) / b);
  const len = Math.hypot(dx, dy);
  t += gap / len;
  return [cx + dx * t, cy + dy * t];
}

function insideFrame(frame, [x, y]) {
  return x >= frame.x && x <= frame.x + frame.width && y >= frame.y && y <= frame.y + frame.height;
}

// Walk away from the member and trim at the first segment leaving its frame.
function clipFromFrame(points, frame) {
  if (!frame || !insideFrame(frame, points[0]) || insideFrame(frame, points.at(-1))) return null;
  const i = points.findIndex((p) => !insideFrame(frame, p));
  const [x, y] = points[i - 1];
  const dx = points[i][0] - x, dy = points[i][1] - y;
  const tx = dx ? ((dx > 0 ? frame.x + frame.width : frame.x) - x) / dx : Infinity;
  const ty = dy ? ((dy > 0 ? frame.y + frame.height : frame.y) - y) / dy : Infinity;
  const t = Math.min(tx, ty);
  return [[x + dx * t, y + dy * t], ...points.slice(i)];
}

// dagre reserves room for a self-loop and places its label beside (TB/BT) or below (LR/RL) the node, but its points
// fold back on themselves. Go out, through the label and back; the caller clips both ends (here: the centre) to the shape.
function selfLoop(el, label, dy) {
  const cx = el.x + el.width / 2, cy = el.y + el.height / 2;
  const lx = label.x, ly = label.y + dy;
  if (ly > el.y + el.height) { const d = el.width * 0.3; return [[cx, cy], [cx - d, ly], [cx, ly], [cx + d, ly], [cx, cy]]; }
  const x = lx > el.x + el.width ? lx : el.x + el.width + 40, d = el.height * 0.4;
  return [[cx, cy], [x, cy - d], [x, cy], [x, cy + d], [cx, cy]];
}

function groupTopRoom(label, fontSize) {
  const lbl = textSize(label, fontSize - 2);
  return { lbl, topRoom: Math.max(44, Math.ceil(20 + lbl.height / 2 + 12)) };
}

function encloseBoxes(boxes, label, fontSize, pad = 24) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const b of boxes) {
    minX = Math.min(minX, b.x);
    maxX = Math.max(maxX, b.x + b.width);
    minY = Math.min(minY, b.y);
    maxY = Math.max(maxY, b.y + b.height);
  }
  const { lbl, topRoom } = groupTopRoom(label, fontSize);
  const width = Math.max(maxX - minX + pad * 2, lbl.width + 28);
  return {
    x: minX - pad,
    y: minY - topRoom,
    width,
    height: (maxY - minY) + topRoom + pad,
  };
}

// Iterative depth-bounded layout fallback when dagre.layout exceeds recursion limit.
function layoutIterative(g, nodes, edges, orderedGroups, direction = "TB", nid = (id) => id, fontSize = 20) {
  const isTB = direction === "TB" || direction === "BT";
  const inDegree = new Map();
  const adj = new Map();

  for (const n of nodes) {
    inDegree.set(n.id, 0);
    adj.set(n.id, []);
  }

  for (const e of edges) {
    if (inDegree.has(e.to) && inDegree.has(e.from)) {
      inDegree.set(e.to, (inDegree.get(e.to) || 0) + 1);
      adj.get(e.from).push(e.to);
    }
  }

  const rank = new Map();
  const queue = [];

  for (const n of nodes) {
    if (inDegree.get(n.id) === 0) {
      rank.set(n.id, 0);
      queue.push(n.id);
    }
  }

  if (queue.length === 0 && nodes.length > 0) {
    rank.set(nodes[0].id, 0);
    queue.push(nodes[0].id);
  }

  while (queue.length > 0) {
    const curr = queue.shift();
    const currRank = rank.get(curr) || 0;
    for (const nbr of (adj.get(curr) || [])) {
      const prevRank = rank.get(nbr) ?? -1;
      if (currRank + 1 > prevRank) {
        rank.set(nbr, currRank + 1);
      }
      const deg = inDegree.get(nbr) - 1;
      inDegree.set(nbr, deg);
      if (deg === 0) {
        queue.push(nbr);
      }
    }
  }

  let maxAssignedRank = 0;
  for (const r of rank.values()) {
    if (r > maxAssignedRank) maxAssignedRank = r;
  }
  for (const n of nodes) {
    if (!rank.has(n.id)) {
      rank.set(n.id, ++maxAssignedRank);
    }
  }

  const nodesByRank = new Map();
  for (const n of nodes) {
    const r = rank.get(n.id);
    if (!nodesByRank.has(r)) nodesByRank.set(r, []);
    nodesByRank.get(r).push(n.id);
  }

  const sortedRanks = [...nodesByRank.keys()].sort((a, b) => a - b);
  const rankSep = isTB ? 90 : 120;
  const nodeSep = isTB ? 50 : 40;
  const margin = 50;

  let currentRankPos = margin;
  let maxCrossSpan = 0;

  for (const r of sortedRanks) {
    const rowNodeIds = nodesByRank.get(r);
    let crossPos = margin;
    let maxRankThickness = 0;

    for (const id of rowNodeIds) {
      const sz = g.node(nid(id));
      const w = sz?.width || 140;
      const h = sz?.height || 64;
      if (isTB) {
        if (h > maxRankThickness) maxRankThickness = h;
      } else {
        if (w > maxRankThickness) maxRankThickness = w;
      }
    }

    for (const id of rowNodeIds) {
      const sz = g.node(nid(id));
      const w = sz?.width || 140;
      const h = sz?.height || 64;
      if (isTB) {
        sz.x = crossPos + w / 2;
        sz.y = currentRankPos + maxRankThickness / 2;
        crossPos += w + nodeSep;
      } else {
        sz.x = currentRankPos + maxRankThickness / 2;
        sz.y = crossPos + h / 2;
        crossPos += h + nodeSep;
      }
    }

    if (crossPos > maxCrossSpan) maxCrossSpan = crossPos;
    currentRankPos += maxRankThickness + rankSep;
  }

  const totalWidth = isTB ? maxCrossSpan + margin : currentRankPos + margin;
  const totalHeight = isTB ? currentRankPos + margin : maxCrossSpan + margin;

  const graphObj = g.graph();
  if (graphObj) {
    graphObj.width = totalWidth;
    graphObj.height = totalHeight;
  }

  const mirrorX = direction === "RL";
  const mirrorY = direction === "BT";
  if (mirrorX || mirrorY) {
    for (const n of nodes) {
      const p = g.node(nid(n.id));
      if (!p) continue;
      if (mirrorX) p.x = totalWidth - p.x;
      if (mirrorY) p.y = totalHeight - p.y;
    }
  }

  for (let i = orderedGroups.length - 1; i >= 0; i--) {
    const ag = orderedGroups[i];
    const boxes = [];
    for (const id of ag.members) {
      const p = g.node(nid(id));
      if (!p) continue;
      const w = p.width || 140, h = p.height || 64;
      boxes.push({ x: p.x - w / 2, y: p.y - h / 2, width: w, height: h });
    }
    for (const ch of ag.children) {
      const cp = g.node(`__group_${ch.gr.id}`);
      if (cp && cp.width) {
        boxes.push({ x: cp.x - cp.width / 2, y: cp.y - cp.height / 2, width: cp.width, height: cp.height });
      }
    }
    const gBox = g.node(`__group_${ag.gr.id}`);
    if (gBox && boxes.length) {
      const rect = encloseBoxes(boxes, ag.gr.label ?? ag.gr.id, fontSize);
      gBox.x = rect.x + rect.width / 2;
      gBox.y = rect.y + rect.height / 2;
      gBox.width = rect.width;
      gBox.height = rect.height;
    }
  }

  edges.forEach((e, i) => {
    const src = g.node(nid(e.from));
    const dst = g.node(nid(e.to));
    const edgeObj = g.edge({ v: nid(e.from), w: nid(e.to), name: `e${i}` }) || {};
    const p1 = { x: src?.x || 0, y: src?.y || 0 };
    const p2 = { x: dst?.x || 0, y: dst?.y || 0 };
    edgeObj.points = [p1, p2];
    edgeObj.x = (p1.x + p2.x) / 2;
    edgeObj.y = (p1.y + p2.y) / 2;
  });
}

// `metaOut` (optional) receives one entry per scene element, in order, saying which spec
// item it belongs to: {k:"node"|"edge"|"group"|"title"|"annot", id, lbl, txt}. The
// interactive viewer relies on this matching the exported SVG's top-level <g> order.
export function specToScene(spec, metaOut, style = resolveStyle(spec), warn = console.log) {
  const tag = (el, m) => ((el._m = m), el);
  const colors = (name) => colorsOf(style, name);
  const fontKey = spec.font || style.font;
  const fontFamily = FONT_IDS[fontKey] ?? 5;
  widthModel = WIDTHS[fontKey] || WIDTHS.hand;
  const dens = DENSITY[style.density] || DENSITY.comfortable;
  const fontSize = spec.fontSize || dens.fontSize;
  const roughness = spec.sketchy === false ? 0 : spec.sketchy === true && !style.roughness ? 1 : style.roughness;
  const round = style.corners !== "sharp";
  const sw = style.strokeWidth;

  if (!spec || typeof spec !== "object") die("invalid diagram spec: expected an object");
  if (spec.nodes !== undefined && !Array.isArray(spec.nodes)) {
    die('invalid diagram spec: "nodes" must be an array');
  }
  const nodes = spec.nodes || [];
  if (!nodes.length) die("spec has no nodes");
  if (spec.edges !== undefined && !Array.isArray(spec.edges)) {
    die('invalid diagram spec: "edges" must be an array');
  }
  if (spec.groups !== undefined && !Array.isArray(spec.groups)) {
    die('invalid diagram spec: "groups" must be an array');
  }
  const edges = spec.edges || [];
  const groups = spec.groups || [];

  const ids = new Set();
  for (const n of nodes) {
    if (ids.has(n.id)) die(`duplicate node id "${n.id}"`);
    ids.add(n.id);
  }
  const groupIds = new Set(groups.map((g) => g.id));
  for (const e of edges) {
    for (const k of ["from", "to"]) if (!ids.has(e[k])) die(`edge references unknown node "${e[k]}"`);
    for (const k of ["fromGroup", "toGroup"]) {
      if (e[k] !== undefined && !groupIds.has(e[k])) die(`edge references unknown group "${e[k]}"`);
    }
  }

  const nid = (id) => `n:${id}`;

  // --- group nesting: B is nested in A when all known members of B belong to A
  const activeGroups = [];
  for (let idx = 0; idx < groups.length; idx++) {
    const gr = groups[idx];
    const members = [...new Set((gr.nodes || []).filter((m) => ids.has(m)))];
    if (!members.length) continue;
    activeGroups.push({ gr, idx, members, memberSet: new Set(members), children: [], parent: null, depth: 0 });
  }
  for (const child of activeGroups) {
    let best = null;
    for (const cand of activeGroups) {
      if (cand === child) continue;
      if (cand.members.length < child.members.length) continue;
      if (cand.members.length === child.members.length && cand.idx >= child.idx) continue;
      if (!child.members.every((m) => cand.memberSet.has(m))) continue;
      if (
        !best ||
        cand.members.length < best.members.length ||
        (cand.members.length === best.members.length && cand.idx > best.idx)
      ) {
        best = cand;
      }
    }
    if (best) {
      child.parent = best;
      best.children.push(child);
    }
  }
  const depthOf = (ag) => (ag.parent ? 1 + depthOf(ag.parent) : 0);
  for (const ag of activeGroups) ag.depth = depthOf(ag);
  const orderedGroups = [...activeGroups].sort((a, b) => a.depth - b.depth || a.idx - b.idx);

  // --- layout
  const dagre = require("@dagrejs/dagre");
  const g = new dagre.graphlib.Graph({ compound: orderedGroups.length > 0, multigraph: true });
  g.setGraph({
    rankdir: spec.direction || "TB",
    nodesep: (spec.nodeSpacing || dens.nodeSpacing) + (orderedGroups.length ? 40 : 0),
    ranksep: (spec.rankSpacing || dens.rankSpacing) + (orderedGroups.length ? 30 : 0),
    edgesep: 30, marginx: 30, marginy: 30,
  });
  g.setDefaultEdgeLabel(() => ({}));
  for (const n of nodes) g.setNode(nid(n.id), nodeSize(n, n.fontSize || fontSize));
  for (const ag of orderedGroups) {
    g.setNode(`__group_${ag.gr.id}`, { paddingTop: 40 });
    for (const m of ag.members) g.setParent(nid(m), `__group_${ag.gr.id}`);
    if (ag.parent) g.setParent(`__group_${ag.gr.id}`, `__group_${ag.parent.gr.id}`);
  }
  for (let i = edges.length - 1; i >= 0; i--) {
    const e = edges[i];
    const lbl = e.label ? textSize(e.label, fontSize - 4) : { width: 0, height: 0 };
    g.setEdge(nid(e.from), nid(e.to), { width: lbl.width + 10, height: lbl.height + 6, labelpos: "c" }, `e${i}`);
  }
  try {
    dagre.layout(g);
  } catch (err) {
    if (err instanceof RangeError || (err && /call stack/i.test(err.message))) {
      layoutIterative(g, nodes, edges, orderedGroups, spec.direction || "TB", nid, fontSize);
    } else {
      throw err;
    }
  }

  const elements = [];
  const byId = new Map();
  const titleOffset = spec.title ? 70 : 0;

  // Compute final node positions and track moved nodes (explicit x/y differing from layout)
  const nodeLayout = new Map();
  const movedOffsets = new Map();
  for (const n of nodes) {
    const p = g.node(nid(n.id));
    const cx = n.x ?? p.x;
    const cy = (n.y ?? p.y) + titleOffset;
    const dx = cx - p.x;
    const dy = cy - (p.y + titleOffset);
    if (Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6) {
      movedOffsets.set(n.id, { dx, dy });
    }
    const sz = n.shape === "text" ? textSize(n.label ?? n.id, n.fontSize || fontSize) : p;
    nodeLayout.set(n.id, {
      cx, cy,
      box: { x: cx - sz.width / 2, y: cy - sz.height / 2, width: sz.width, height: sz.height },
      p,
    });
  }

  // Compute group boxes inner-first so outer zones enclose nested ones and moved members
  const groupBoxes = new Map();
  const groupHasMoved = new Set();
  for (let i = orderedGroups.length - 1; i >= 0; i--) {
    const ag = orderedGroups[i];
    const hasMoved = ag.members.some((m) => movedOffsets.has(m)) || ag.children.some((c) => groupHasMoved.has(c));
    if (hasMoved) {
      groupHasMoved.add(ag);
      const boxes = [];
      for (const m of ag.members) {
        const nl = nodeLayout.get(m);
        if (nl) boxes.push(nl.box);
      }
      for (const ch of ag.children) {
        const cb = groupBoxes.get(ch);
        if (cb) boxes.push(cb);
      }
      if (boxes.length) groupBoxes.set(ag, encloseBoxes(boxes, ag.gr.label ?? ag.gr.id, fontSize));
    } else {
      const box = g.node(`__group_${ag.gr.id}`);
      if (!box || !box.width) continue;
      let rect = { x: box.x - box.width / 2, y: box.y - box.height / 2 + titleOffset, width: box.width, height: box.height };
      if (ag.children.length) {
        const { lbl, topRoom } = groupTopRoom(ag.gr.label ?? ag.gr.id, fontSize);
        let left = rect.x, right = rect.x + rect.width, top = rect.y, bottom = rect.y + rect.height;
        for (const ch of ag.children) {
          const cb = groupBoxes.get(ch);
          if (!cb) continue;
          left = Math.min(left, cb.x - 16);
          right = Math.max(right, cb.x + cb.width + 16);
          top = Math.min(top, cb.y - topRoom);
          bottom = Math.max(bottom, cb.y + cb.height + 16);
        }
        right = Math.max(right, left + lbl.width + 28);
        rect = { x: left, y: top, width: right - left, height: bottom - top };
      }
      groupBoxes.set(ag, rect);
    }
  }

  // --- groups first (drawn underneath, outer before inner)
  const frames = new Map();
  for (const ag of orderedGroups) {
    const rectBox = groupBoxes.get(ag);
    if (!rectBox) continue;
    const gr = ag.gr;
    const [stroke, bg] = colors(gr.color || "gray");
    const gst = { dashed: ["dashed", 35], solid: ["solid", 30], filled: ["solid", 55] }[style.groupStyle] || ["dashed", 35];
    const rectBg = gr.fill === false ? "transparent" : bg;
    const rect = base("rectangle", {
      ...rectBox,
      strokeColor: stroke, backgroundColor: rectBg, fillStyle: "solid",
      opacity: gst[1] + (style.mode === "dark" ? 25 : 0), strokeStyle: gst[0], strokeWidth: 1, roughness, roundness: round ? { type: 3 } : null,
    });
    frames.set(gr.id, rect);
    elements.push(tag(rect, { k: "group", id: gr.id }));
    const labelColor = adjustTextColorForContrast(stroke, style.canvas);
    elements.push(tag(textEl(gr.label ?? gr.id, rect.x + 14, rect.y + 20, fontSize - 2, fontFamily, labelColor, null, "left"), { k: "group", id: gr.id, lbl: 1 }));
  }

  // --- nodes
  const canvas = normalizeCssColor(style.canvas) || style.canvas;
  const styleInk = normalizeCssColor(style.ink) || style.ink;
  for (const n of nodes) {
    const { cx, cy, p } = nodeLayout.get(n.id);
    let [stroke, bg] = colors(n.color);
    if (n.strokeColor) stroke = n.strokeColor;
    if (n.fillColor) bg = n.fillColor;
    const shape = n.shape === "text" ? "text" : ["ellipse", "diamond"].includes(n.shape) ? n.shape : "rectangle";
    if (shape === "text") {
      const t = textEl(n.label ?? n.id, cx, cy, n.fontSize || fontSize, fontFamily, stroke);
      elements.push(tag(t, { k: "node", id: n.id }));
      byId.set(n.id, t);
      continue;
    }
    const fillKind = n.fill || (n.fillColor ? "solid" : style.fill);
    const el = base(shape, {
      x: cx - p.width / 2, y: cy - p.height / 2, width: p.width, height: p.height,
      strokeColor: stroke, backgroundColor: fillKind === "none" ? "transparent" : bg, fillStyle: fillKind === "none" ? "solid" : fillKind,
      roughness, strokeWidth: sw,
      strokeStyle: n.style || "solid", roundness: shape === "rectangle" ? (round ? { type: 3 } : null) : { type: 2 },
    });
    elements.push(tag(el, { k: "node", id: n.id }));
    if ((n.label ?? n.id) !== "") {
      const minContrast = style.rules?.minContrast ?? spec.rules?.minContrast ?? 4.5;
      let visibleFill = normalizeCssColor(el.backgroundColor);
      if (visibleFill === "transparent") visibleFill = null;
      const alpha = /^#(?:[0-9a-f]{6}([0-9a-f]{2})|[0-9a-f]{3}([0-9a-f]))$/i.exec(el.backgroundColor);
      if (visibleFill && alpha) {
        const opacity = parseInt(alpha[1] ?? alpha[2].repeat(2), 16) / 255;
        visibleFill = mix(canvas, visibleFill, opacity);
      }
      // Patterned fills expose both their ink and the canvas between the lines.
      const backgrounds = visibleFill && fillKind === "solid" ? [visibleFill] : [canvas];
      if (visibleFill && fillKind !== "solid") backgrounds.push(visibleFill);
      const custom = normalizeCssColor(n.textColor);
      const previous = n.fillColor && visibleFill
        ? adjustTextColorForContrast(styleInk, visibleFill, minContrast)
        : styleInk;
      const { ink, halo } = selectLabelColors([custom === "transparent" ? null : custom, previous, styleInk], backgrounds, {
        nativeDark: style.mode === "dark", target: minContrast,
      });
      if (!n.fillColor && !custom && HEX_RE.test(style.ink) && getRelativeLuminance(style.canvas) > 0.5) {
        const ratio = getContrastRatio(style.ink, visibleFill || style.canvas);
        if (ratio < minContrast) {
          warn(`warning: contrast ratio for node "${n.id}" (${ratio}:1) is below minContrast (${minContrast}:1); using text colour "${ink}"`);
        }
      }
      const label = textEl(n.label ?? n.id, cx, cy, n.fontSize || fontSize, fontFamily, ink, el.id);
      if (halo) label.customData = { labelHalo: halo };
      el.boundElements = [{ type: "text", id: label.id }];
      elements.push(tag(label, { k: "node", id: n.id, lbl: 1 }));
    }
    byId.set(n.id, el);
  }

  // --- edges
  const movedPairGroups = new Map();
  edges.forEach((e, i) => {
    if (e.from !== e.to && (movedOffsets.has(e.from) || movedOffsets.has(e.to))) {
      const key = e.from < e.to ? `${e.from}\0${e.to}` : `${e.to}\0${e.from}`;
      if (!movedPairGroups.has(key)) movedPairGroups.set(key, []);
      movedPairGroups.get(key).push(i);
    }
  });

  edges.forEach((e, i) => {
    const lp = g.edge({ v: nid(e.from), w: nid(e.to), name: `e${i}` });
    const src = byId.get(e.from), dst = byId.get(e.to);
    const touchesMoved = movedOffsets.has(e.from) || movedOffsets.has(e.to);
    let pts;
    let labelPos = { x: lp.x, y: lp.y + titleOffset };

    if (src === dst) {
      const off = movedOffsets.get(e.from) || { dx: 0, dy: 0 };
      const movedLp = { x: lp.x + off.dx, y: lp.y + off.dy };
      pts = selfLoop(src, movedLp, titleOffset);
      labelPos = { x: movedLp.x, y: movedLp.y + titleOffset };
    } else if (touchesMoved) {
      const sc = [src.x + src.width / 2, src.y + src.height / 2];
      const dc = [dst.x + dst.width / 2, dst.y + dst.height / 2];
      const key = e.from < e.to ? `${e.from}\0${e.to}` : `${e.to}\0${e.from}`;
      const siblings = movedPairGroups.get(key);
      if (siblings && siblings.length > 1) {
        const [uId, vId] = e.from < e.to ? [e.from, e.to] : [e.to, e.from];
        const uEl = byId.get(uId), vEl = byId.get(vId);
        const ux = uEl.x + uEl.width / 2, uy = uEl.y + uEl.height / 2;
        const vx = vEl.x + vEl.width / 2, vy = vEl.y + vEl.height / 2;
        const dx = vx - ux, dy = vy - uy, dist = Math.hypot(dx, dy) || 1;
        const nx = -dy / dist, ny = dx / dist;
        let maxW = 0, maxH = 0;
        for (const si of siblings) {
          const se = edges[si];
          if (se.label) {
            const sz = textSize(se.label, fontSize - 4);
            maxW = Math.max(maxW, sz.width);
            maxH = Math.max(maxH, sz.height);
          }
        }
        const sx = Math.abs(nx) > 0.1 ? (maxW + 16) / Math.abs(nx) : Infinity;
        const sy = Math.abs(ny) > 0.1 ? (maxH + 16) / Math.abs(ny) : Infinity;
        const step = Math.max(36, Math.min(sx, sy));
        const slot = siblings.indexOf(i) - (siblings.length - 1) / 2;
        const midPt = [(sc[0] + dc[0]) / 2 + slot * step * nx, (sc[1] + dc[1]) / 2 + slot * step * ny];
        pts = [sc, midPt, dc];
        labelPos = { x: midPt[0], y: midPt[1] };
      } else {
        pts = [sc, dc];
      }
    } else {
      pts = lp.points.map((p) => [p.x, p.y + titleOffset]);
    }
    pts[0] = clipToShape(src, pts[1]);
    pts[pts.length - 1] = clipToShape(dst, pts[pts.length - 2]);
    const fromFrame = frames.get(e.fromGroup), toFrame = frames.get(e.toGroup);
    const fromClipped = clipFromFrame(pts, fromFrame);
    if (fromClipped) pts = fromClipped;
    const toClipped = toFrame && clipFromFrame([...pts].reverse(), toFrame);
    if (toClipped) pts = toClipped.reverse();
    const labelPoint = [labelPos.x, labelPos.y];
    if ((touchesMoved && src !== dst && pts.length === 2) ||
        (fromClipped && insideFrame(fromFrame, labelPoint)) || (toClipped && insideFrame(toFrame, labelPoint))) {
      const i = Math.floor(pts.length / 2);
      labelPos = { x: (pts[i - 1][0] + pts[i][0]) / 2, y: (pts[i - 1][1] + pts[i][1]) / 2 };
    }
    const [x0, y0] = pts[0];
    const rel = pts.map(([x, y]) => [x - x0, y - y0]);
    const xs = rel.map((p) => p[0]), ys = rel.map((p) => p[1]);
    const [stroke] = colors(e.color || "default");
    const arrowMode = e.arrow || "end";
    const arrow = base("arrow", {
      x: x0, y: y0, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys),
      strokeColor: stroke, roughness, strokeWidth: sw, strokeStyle: e.style || "solid",
      roundness: rel.length > 2 ? { type: 2 } : null, points: rel,
      startArrowhead: arrowMode === "both" ? style.arrowhead : null,
      endArrowhead: arrowMode === "none" ? null : style.arrowhead,
      elbowed: false, lastCommittedPoint: null,
    });
    const bind = (el, [px, py]) =>
      !el || el.type === "text" ? null : {
        elementId: el.id, mode: "orbit",
        fixedPoint: [Math.min(1, Math.max(0, (px - el.x) / el.width)), Math.min(1, Math.max(0, (py - el.y) / el.height))],
      };
    const start = fromClipped ? fromFrame : src, end = toClipped ? toFrame : dst;
    arrow.startBinding = bind(start, pts[0]);
    arrow.endBinding = bind(end, pts[pts.length - 1]);
    for (const el of [start, end]) if (el.type !== "text") (el.boundElements ||= []).push({ type: "arrow", id: arrow.id });
    elements.push(tag(arrow, { k: "edge", id: i }));
    if (e.label) {
      const t = textEl(e.label, labelPos.x, labelPos.y, fontSize - 4, fontFamily, stroke, arrow.id);
      arrow.boundElements = [{ type: "text", id: t.id }];
      elements.push(tag(t, { k: "edge", id: i, lbl: 1 }));
    }
  });

  // --- title
  if (spec.title) {
    let mid = (g.graph().width || 600) / 2;
    if (movedOffsets.size) {                             // pinned nodes: centre over what is really drawn
      const boxes = [...nodeLayout.values()].map((l) => l.box);
      mid = (Math.min(...boxes.map((b) => b.x)) + Math.max(...boxes.map((b) => b.x + b.width))) / 2;
    }
    elements.push(tag(textEl(spec.title, mid, 30, 30, fontFamily, style.ink), { k: "title" }));
  }

  // Free-floating annotations: [{ text, x, y, color }]
  for (const a of spec.annotations || []) {
    elements.push(tag(textEl(a.text, a.x, a.y + titleOffset, a.fontSize || fontSize - 4, fontFamily, colors(a.color || "gray")[0], null, "left"), { k: "annot" }));
  }

  for (const el of elements) {
    if (metaOut) {
      const m = { ...el._m };
      if (el.type === "text") m.txt = el.text;
      else if (m.k !== "edge") { m.w = Math.round(el.width); m.h = Math.round(el.height); }
      metaOut.push(m);
    }
    delete el._m;
  }
  elements.forEach((el, i) => (el.index = fracIndex(i)));
  return {
    type: "excalidraw", version: 2, source: "diagramsmith",
    elements, appState: { viewBackgroundColor: style.canvas, gridSize: 20 }, files: {},
  };
}

// A scene whose only job is to make Excalidraw embed one font file that covers every character in `chars`.
function fontCarrier(fontId, chars) {
  const all = new Set(chars);
  for (let c = 33; c < 127; c++) all.add(String.fromCharCode(c));
  const list = [...all], elements = [];
  for (let i = 0; i < list.length; i += 40) {
    const t = textEl(list.slice(i, i + 40).join(""), 0, (i / 40) * 40, 24, fontId, "#000000");
    elements.push(t);
  }
  elements.forEach((el, i) => (el.index = fracIndex(i)));
  return { type: "excalidraw", version: 2, source: "diagramsmith", elements, appState: { viewBackgroundColor: "#ffffff" }, files: {} };
}

// ---------------------------------------------------------------- excalidraw render (headless Chrome)

function serveTools() {
  const types = { ".js": "text/javascript", ".mjs": "text/javascript", ".html": "text/html", ".ttf": "font/ttf", ".woff2": "font/woff2", ".json": "application/json" };
  const excalidrawDir = resolveExcalidrawDir();
  const page = `<!doctype html><meta charset="utf-8"><body><script type="module">
    import { exportScene } from "/node_modules/@excalidraw/utils/dist/prod/index.js";
    window.EXCALIDRAW_ASSET_PATH = location.origin + "/node_modules/@excalidraw/utils/dist/prod/";
    window.__render = async (scene, type, config) => {
      const data = { elements: scene.elements.filter(e => !e.isDeleted), appState: scene.appState || {}, files: scene.files || {} };
      const halos = data.elements.map((element) => element.type === "text" &&
        /^#[0-9a-f]{6}$/i.test(element.customData?.labelHalo) && element.customData.labelHalo);
      if (type === "png") return await renderPng(data, halos, config);
      const res = await exportScene({ type, data, config });
      // Excalidraw exports one top-level group per element, in scene order.
      const groups = [...res.children].filter((child) => child.localName === "g");
      halos.forEach((halo, i) => {
        if (!halo) return;
        const labels = groups[i]?.querySelectorAll("text");
        if (!labels?.length) throw new Error("could not find the outlined label in the exported SVG");
        for (const text of labels) {
          text.setAttribute("stroke", halo);
          text.setAttribute("stroke-width", Math.max(2, data.elements[i].fontSize / 6));
          text.setAttribute("stroke-linejoin", "round");
          text.setAttribute("paint-order", "stroke");
        }
      });
      return res.outerHTML;
    };
    // PNG goes through Excalidraw's own canvas export, which waits for its fonts. An outlined label is marked with a
    // hundredth of a pixel in its font size, so the outline can be drawn under exactly that text.
    async function renderPng(data, halos, config) {
      const colours = [...new Set(halos.filter(Boolean))];
      const marks = new Map();
      // A spec or a hand-made scene can hold "24" as a font size, or a text element without text.
      data = { ...data, elements: data.elements.map((el) => el.type !== "text" ? el : { ...el,
        text: typeof el.text === "string" ? el.text : "", fontSize: parseFloat(el.fontSize) > 0 ? parseFloat(el.fontSize) : 20 }) };
      data = { ...data, elements: data.elements.map((el, i) => {
        if (!halos[i]) return el;
        const fontSize = Number((el.fontSize + (colours.indexOf(halos[i]) + 1) / 100).toFixed(2));
        marks.set(fontSize, halos[i]);
        return { ...el, fontSize };
      }) };
      const wanted = { text: 0, outline: 0 }, drawn = { text: 0, outline: 0 };
      data.elements.forEach((el, i) => {
        if (el.type !== "text" || (el.width < 0.1 && el.height < 0.1)) return; // Excalidraw drops these too
        const lines = el.text.split("\\n").filter((line) => line.trim()).length;
        wanted.text += lines;
        if (halos[i]) wanted.outline += lines;
      });
      const proto = CanvasRenderingContext2D.prototype, fillText = proto.fillText;
      proto.fillText = function (text, ...at) {
        const halo = marks.get(parseFloat(/([\\d.]+)px/.exec(this.font)?.[1]));
        if (text.trim()) { drawn.text++; if (halo) drawn.outline++; }
        if (halo) {
          this.save();
          this.strokeStyle = halo;
          this.lineWidth = Math.max(2, parseFloat(/([\\d.]+)px/.exec(this.font)[1]) / 6);
          this.lineJoin = "round";
          this.strokeText(text, ...at);
          this.restore();
        }
        return fillText.call(this, text, ...at);
      };
      let res;
      try { res = await exportScene({ type: "png", data, config }); } finally { proto.fillText = fillText; }
      if (res && (drawn.text < wanted.text || drawn.outline < wanted.outline)) {
        throw new Error("the PNG is missing label text (" + drawn.text + " of " + wanted.text + " lines, "
          + drawn.outline + " of " + wanted.outline + " outlined); use -o file.svg");
      }
      return await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result.split(",")[1]); fr.readAsDataURL(res); });
    };
    window.__ready = true;
  </script>`;
  const server = http.createServer((req, res) => {
    let url;
    try {
      url = decodeURIComponent(new URL(req.url, "http://x").pathname);
    } catch {
      res.writeHead(400); return res.end();
    }
    if (url === "/") { res.writeHead(200, { "content-type": "text/html" }); return res.end(page); }
    let file;
    let baseDir;
    if (url.startsWith("/node_modules/@excalidraw/utils/")) {
      baseDir = excalidrawDir;
      file = path.join(excalidrawDir, url.slice("/node_modules/@excalidraw/utils/".length));
    } else {
      baseDir = TOOLS;
      file = path.join(TOOLS, url);
    }
    const rel = path.relative(baseDir, file);
    if (rel.startsWith("..") || path.isAbsolute(rel) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); return res.end();
    }
    res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((r) => server.listen(0, "127.0.0.1", () => r(server)));
}

function readDiagramText(file) {
  const bytes = fs.readFileSync(file);
  const bom = bytes.length >= 2 ? bytes.readUInt16BE(0) : 0;
  if (bom === 0xfffe || bom === 0xfeff) {
    const encoding = bom === 0xfffe ? "utf-16le" : "utf-16be";
    let text;
    try { text = new TextDecoder(encoding, { fatal: true }).decode(bytes.subarray(2)); }
    catch { die(file + ": invalid UTF-16 input; save it again as UTF-8 or UTF-16 with a BOM"); }
    return { text, utf16: true };
  }
  // NUL bytes are not valid in diagram text. PowerShell's UTF-16 diagram syntax
  // has them even when labels contain non-ASCII characters.
  if (bytes.includes(0)) die(file + ": UTF-16 input needs a byte-order mark (BOM); save it with a BOM or as UTF-8");
  return { text: bytes.toString("utf8").replace(/^\uFEFF/, ""), utf16: false };
}

function readJson(file, content) {
  if (!fs.existsSync(file)) die(`no such file: ${file}`);
  if (fs.statSync(file).isDirectory()) die(`"${file}" is a directory, expected a file`);
  content ??= readDiagramText(file).text;
  const sniffChunk = content.slice(0, 65536);
  const sniffLines = sniffChunk.split("\n", 200);
  const trimmedSniff = sniffLines.join("\n").trimStart();

  if (path.extname(file).toLowerCase() === ".mmd" || /^(?:flowchart|graph|stateDiagram)\b/i.test(trimmedSniff)) {
    try {
      const spec = parseMermaid(content);
      if (!spec.title) spec.title = path.basename(file, path.extname(file));
      return spec;
    } catch (e) {
      die(e.message);
    }
  }
  try {
    return JSON.parse(content);
  } catch (e) {
    die(`invalid JSON in ${file}: ${e.message}`);
  }
}

async function launchBrowser() {
  // puppeteer-core: drives the Chrome/Edge already on the machine and never downloads a browser on install
  const puppeteer = (await import("puppeteer-core")).default;
  const chrome = findChrome();
  if (!chrome) die(missingBrowserMessage(true));
  const server = await serveTools();
  const browser = await puppeteer.launch({ headless: true, executablePath: chrome, args: launchArgs() });
  return { browser, async close() { await browser.close(); server.closeAllConnections?.(); server.close(); }, url: `http://127.0.0.1:${server.address().port}/` };
}

// Export scenes to "svg" (string) or "png" (base64) through ONE local @excalidraw/utils page.
async function exportScenes(b, scenes, type, opts) {
  const page = await b.browser.newPage();
  try {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(b.url);
    await page.waitForFunction("window.__ready === true", { timeout: 30000 }).catch(() => die(`renderer failed to load: ${errors.join("; ")}`));
    const config = {
      theme: opts.dark ? "dark" : "light",
      canvasBackgroundColor: opts.bg === "transparent" ? false : undefined,
      padding: 24,
      ...(type === "png" ? { scale: opts.scale || 2 } : {}),
    };
    const results = [];
    for (let scene of scenes) {
      // The dark export converts every colour itself; the outline is added after it, so convert that one here.
      if (opts.dark) scene = { ...scene, elements: scene.elements.map((el) => el.customData?.labelHalo
        ? { ...el, customData: { ...el.customData, labelHalo: applyDarkFilter(el.customData.labelHalo) } } : el) };
      let res;
      try {
        res = await page.evaluate((s, t, c) => window.__render(s, t, c), scene, type, config);
      } catch (err) {
        const msg = err?.message || String(err);
        if (type === "png" && /blob|canvas|memory|too large/i.test(msg)) {
          die("too large for PNG at this scale: use -o file.svg, a lower --scale, or split the diagram");
        }
        throw err;
      }
      if (type === "png" && !res) {
        die("too large for PNG at this scale: use -o file.svg, a lower --scale, or split the diagram");
      }
      results.push(res);
    }
    return results;
  } finally {
    await page.close();
  }
}
const exportScene = async (b, scene, type, opts) => (await exportScenes(b, [scene], type, opts))[0];

export async function renderExcalidraw(input, opts = {}) {
  const log = opts.log || console.log;
  let raw;
  let startDir = opts.startDir || process.cwd();
  if (opts.raw !== undefined) {
    raw = opts.raw;
    if (!opts.out) die("missing output path");
  } else {
    if (!input) die("missing input .json/.excalidraw");
    if (!fs.existsSync(input)) die(`no such file: ${input}`);
    if (fs.statSync(input).isDirectory()) die(`"${input}" is a directory, expected a file`);
    raw = readJson(input, opts.inputText?.text);
    startDir = path.dirname(path.resolve(input));
  }
  const out = path.resolve(opts.out || defaultOut(input, "svg"));
  const ext = path.extname(out).toLowerCase();
  const editable = out.replace(/\.(svg|png)$/i, ".excalidraw");
  const outputsToCheck = [out];
  if (raw.type !== "excalidraw" && ext !== ".json" && ext !== ".excalidraw") outputsToCheck.push(editable);
  if (input) assertNoOverwrite(outputsToCheck, [input]);
  if (ext !== ".svg" && ext !== ".png" && ext !== ".json") {
    die(`unsupported output format ${ext || "(none)"} for excalidraw: expected .svg, .png, or .json`);
  }
  ensureDir(path.dirname(out));

  let scene = raw, style = null;
  if (raw.type !== "excalidraw") {
    style = resolveStyle(raw, { preset: opts.preset, startDir, warn: (m) => log(`warning: ${m}`) });
    log(`style: ${style.id} (${style.source})`);
    reportLargeChart(raw);
    scene = specToScene(raw, undefined, style, log);
    if (ext !== ".json") {
      ensureDir(path.dirname(editable));
      fs.writeFileSync(editable, JSON.stringify(scene, null, 2));
      log(`wrote ${editable}`);
    }
  }

  if (ext === ".json") {
    fs.writeFileSync(out, JSON.stringify(scene, null, 2) + "\n");
    log(`wrote ${out}`);
    return out;
  }

  const type = ext === ".png" ? "png" : "svg";
  const b = await launchBrowser();
  try {
    const result = await exportScene(b, scene, type, { ...opts, dark: opts.dark && style?.mode !== "dark" });
    if (type === "svg") fs.writeFileSync(out, result);
    else fs.writeFileSync(out, Buffer.from(result, "base64"));
  } finally {
    await b.close();
  }
  log(`wrote ${out}`);
  reportSize(out, log);
  return out;
}

// ---------------------------------------------------------------- interactive (single-file HTML viewer)

export async function renderInteractive(input, opts = {}) {
  const log = opts.log || console.log;
  let raw;
  let startDir = opts.startDir || process.cwd();
  let rootFile = opts.rootFile;
  if (opts.raw !== undefined) {
    raw = opts.raw;
    if (!opts.out) die("missing output path");
    if (!rootFile) rootFile = path.join(startDir, "spec.json");
  } else {
    if (!input) die("missing input spec.json");
    if (!fs.existsSync(input)) die(`no such file: ${input}`);
    if (fs.statSync(input).isDirectory()) die(`"${input}" is a directory, expected a file`);
    raw = readJson(input, opts.inputText?.text);
    rootFile = path.resolve(input);
    startDir = path.dirname(rootFile);
  }
  if (!raw || typeof raw !== "object") die("invalid diagram spec: expected an object");
  if (raw.type === "excalidraw") die("interactive mode needs a spec.json (nodes/edges), not a .excalidraw file");
  if (raw.nodes !== undefined && !Array.isArray(raw.nodes)) die('invalid diagram spec: "nodes" must be an array');
  const out = path.resolve(opts.out || defaultOut(input, "html"));
  if (opts.out && input) assertNoOverwrite([out], [input]);
  if (!out.endsWith(".html") && !out.endsWith(".json")) die("interactive output must be a .html or .json file");

  const editable = out.replace(/\.html$/, ".excalidraw");
  const outputsToCheck = [out];
  if (!out.endsWith(".json")) outputsToCheck.push(editable);
  if (input) assertNoOverwrite(outputsToCheck, [input]);
  ensureDir(path.dirname(out));

  const loadSpec = opts.loadSpec || readJson;

  if (opts.json || out.endsWith(".json")) {
    const plan = planInteractive(raw, { rootFile, loadSpec, warn: (m) => log(`warning: ${m}`) });
    const rootBase = plan.docs[0].variants.find((v) => v.key === plan.docs[0].base);
    const outSpec = rootBase ? rootBase.spec : raw;
    fs.writeFileSync(out, JSON.stringify(outSpec, null, 2) + "\n");
    log(`wrote ${out}`);
    return out;
  }

  // spec -> docs (root + nested drill diagrams) -> variants (collapsed-zone combinations) -> scenes
  const embed = Boolean(opts.embed);
  const toolbar = opts.toolbar || (embed ? "min" : "full");
  if (!["full", "min", "none"].includes(toolbar)) die(`--toolbar must be full, min or none (got "${toolbar}")`);
  const style = resolveStyle(raw, { preset: opts.preset, startDir, warn: (m) => log(`warning: ${m}`) });
  log(`style: ${style.id} (${style.source})`);
  const styles = [style];
  if (opts.styles) {
    const want = opts.styles === "all" ? Object.keys(PRESETS) : opts.styles.split(",").map((x) => x.trim()).filter(Boolean);
    for (const id of want) {
      if (!PRESETS[id]) log(`warning: unknown preset "${id}" in --styles, skipped`);
      else if (!styles.some((s) => s.id === id)) styles.push(resolveStyle({}, { preset: id, warn: (m) => log(`warning: ${m}`) }));
    }
  }
  const plan = planInteractive(raw, { rootFile, loadSpec, warn: (m) => log(`warning: ${m}`) });
  const variants = plan.docs.flatMap((d) => d.variants);
  const largest = plan.docs.reduce((a, b) => (b.spec.nodes?.length || 0) > (a.spec.nodes?.length || 0) ? b : a);
  reportLargeChart(largest.spec);
  for (const v of variants) {
    v.render = {};
    for (const st of styles) { const meta = []; v.render[st.id] = { meta, scene: specToScene(v.spec, meta, st, log) }; }
  }
  const rootBase = plan.docs[0].variants.find((v) => v.key === plan.docs[0].base);
  fs.writeFileSync(editable, JSON.stringify(rootBase.render[style.id].scene, null, 2));
  log(`wrote ${editable}`);

  const b = await launchBrowser();
  try {
    const jobs = variants.flatMap((v) => styles.map((st) => v.render[st.id]));
    const chars = new Map();
    for (const j of jobs) for (const el of j.scene.elements) if (el.type === "text") {
      const set = chars.get(el.fontFamily) || chars.set(el.fontFamily, new Set()).get(el.fontFamily);
      for (const ch of el.text) if (!/\s/.test(ch)) set.add(ch);
    }
    const carrierScenes = [...chars].map(([id, set]) => fontCarrier(id, set));
    const svgs = await exportScenes(b, [...jobs.map((j) => j.scene), ...carrierScenes], "svg", { ...opts, dark: false });
    jobs.forEach((j, i) => (j.svg = svgs[i]));
    const isDarkCanvas = style.mode === "dark";
    const defaultDark = opts.dark != null ? !!opts.dark : isDarkCanvas;
    const html = buildInteractiveHtml({
      plan,
      styles,
      colorOf: (st, n) => colorsOf(st, n),
      dark: defaultDark,
      carriers: svgs.slice(jobs.length),
      embed,
      toolbar,
      fullUrl: opts.fullUrl || "",
      bg: opts.bg || "",
    });
    fs.writeFileSync(out, html);
    log(`wrote ${out} (${plan.docs.length} diagram${plan.docs.length > 1 ? "s" : ""}, ${variants.length} layout${variants.length > 1 ? "s" : ""} x ${styles.length} style${styles.length > 1 ? "s" : ""}, ${(html.length / 1024).toFixed(0)} KB)`);
    if (html.length > 4 * 1024 * 1024) log("WARNING: file is over 4 MB - fewer --styles, fewer collapsible zones or smaller nested diagrams would help.");
    const problems = await interactiveSelfTest(b, out, opts.shot, log, embed);
    const code = selfTestExitCode(problems, opts, process.env);
    if (problems.length) {
      if (code !== 0) {
        if (opts.noExitCode) die(`interactive self-test failed:\n  - ${problems.join("\n  - ")}`);
        log(`FAILED interactive self-test:\n  - ${problems.join("\n  - ")}`);
        process.exitCode = code;
      } else {
        log(`warning: interactive self-test:\n  - ${problems.join("\n  - ")}`);
      }
    } else log("interactive self-test OK");
  } finally {
    await b.close();
  }
  return out;
}

// Open the built HTML in headless Chrome and drive it like a user. Returns a list of problems.
async function interactiveSelfTest(b, htmlPath, shot, log = console.log, embed = false) {
  const problems = [];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const page = await b.browser.newPage();
  const shotPath = (suffix) => (shot ? path.resolve(shot).replace(/\.png$/, `-${suffix}.png`) : null);
  const snap = async (suffix) => { const p = shotPath(suffix); if (p) { await page.screenshot({ path: p }); log(`wrote ${p}`); } };
  const ev = (fn, ...a) => page.evaluate(fn, ...a);
  const scrollIntoView = async (el) => {
    try {
      await el.evaluate((node) => {
        if (node && typeof node.scrollIntoView === "function") {
          node.scrollIntoView({ block: "center" });
        }
      });
    } catch {}
  };
  const centre = async (sel, desc) => {
    const el = typeof sel === "string" ? await page.$(sel) : sel;
    if (!el) {
      if (desc) problems.push(`${desc}: element not found (${sel})`);
      return null;
    }
    await scrollIntoView(el);
    const bx = await el.boundingBox();
    if (!bx || bx.width <= 0 || bx.height <= 0) {
      if (desc) problems.push(`${desc}: element cannot be clicked (no bounding box)`);
      return null;
    }
    return { x: bx.x + bx.width / 2, y: bx.y + bx.height / 2 };
  };
  try {
    await page.setViewport({ width: 1280, height: 800 });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    // An embed page starts with a compact toolbar; the self-test needs every control, so ask for the full one.
    await page.goto(pathToFileURL(htmlPath).href + (embed ? "?toolbar=full" : ""));
    await page.waitForFunction("window.__ix && window.__ix.ready", { timeout: 15000 }).catch(() => problems.push(`viewer did not start: ${errors.join("; ")}`));
    if (problems.length) return problems;

    problems.push(...(await ev(() => window.__ix.checkAll())));
    const info = await ev(() => window.__ix.info());
    if (shot) { await page.screenshot({ path: path.resolve(shot) }); log(`wrote ${path.resolve(shot)}`); }

    const ep = await ev(() => window.__ix.edgePoint());
    if (ep) {
      await page.mouse.move(ep.x, ep.y); await wait(250);
      const tipText = await ev(() => (document.getElementById("tip").classList.contains("show") ? document.getElementById("tip").textContent : ""));
      if (!tipText.includes("→")) problems.push("hovering a point on an arrow did not highlight that edge (hit area misplaced)");
      await page.mouse.move(5, 790); await wait(100);
    }

    const firstSel = '#stage .vhost:last-child [data-k="node"]:not([data-lbl])';
    const first = await centre(firstSel, "node to test");
    if (first) {
      await page.mouse.move(first.x, first.y); await wait(250);
      if (!(await ev(() => document.getElementById("tip").classList.contains("show")))) problems.push("hovering a node showed no tooltip");
      const firstClick = await centre(firstSel, "node to click");
      if (!firstClick) problems.push("clicking a node failed: element cannot be clicked");
      else {
        await page.mouse.click(firstClick.x, firstClick.y); await wait(500);
        if (!(await ev(() => document.getElementById("panel").classList.contains("open")))) problems.push("clicking a node did not open the panel");
        await snap("selected");
        await page.keyboard.press("Escape"); await wait(150);
        if (await ev(() => document.getElementById("panel").classList.contains("open"))) problems.push("Escape did not close the panel");
      }
    } else problems.push("no node found to test");
    const k0 = (await ev(() => window.__ix.view())).k;
    await page.mouse.move(640, 400); await page.mouse.wheel({ deltaY: -300 }); await wait(120);
    if (!((await ev(() => window.__ix.view())).k > k0)) problems.push("mouse wheel did not zoom");
    await page.click("#b-fit"); await wait(450);

    const dn = await centre('#stage .vhost:last-child [data-k="node"]:not([data-lbl])');
    if (dn) {
      await page.mouse.move(dn.x, dn.y); await page.mouse.down();
      await page.mouse.move(dn.x + 150, dn.y + 50, { steps: 8 }); await wait(80);
      const mid = await ev(() => {
        const moved = [...document.querySelectorAll('.vhost:last-child [data-k="node"]')].filter((g) => g.style.translate);
        const m = (moved[0]?.style.translate || "").match(/(-?[\d.]+)px (-?[\d.]+)px/);
        return { moved: moved.length, dist: m ? Math.hypot(+m[1], +m[2]) : 0, live: document.querySelectorAll(".ix-live").length, hasEdges: document.querySelectorAll('.vhost:last-child [data-k="edge"]').length > 0 };
      });
      if (!mid.moved) problems.push("dragging a node did not move it");
      else if (mid.dist > 61) problems.push(`rubber band did not limit the stretch (${mid.dist.toFixed(0)} > 60)`);
      if (mid.hasEdges && !mid.live) problems.push("dragging a node did not redraw its arrows");
      await snap("drag");
      await page.mouse.up(); await wait(1300);
      const after = await ev(() => ({ moved: [...document.querySelectorAll("[data-k=node]")].filter((g) => g.style.translate).length, live: document.querySelectorAll(".ix-live").length,
        hidden: [...document.querySelectorAll("[data-k=edge]")].filter((g) => g.style.opacity === "0").length, selected: document.getElementById("panel").classList.contains("open") }));
      if (after.moved || after.live || after.hidden) problems.push("node did not spring back cleanly after the drag");
      if (after.selected) problems.push("dragging a node also selected it");
    }

    if (info.styles.length > 1) {
      const other = info.styles.find((id) => id !== info.style);
      await page.select("#b-style", other); await wait(900);
      const i2 = await ev(() => window.__ix.info());
      if (i2.style !== other || !i2.key.startsWith(other + "|")) problems.push("the Style menu did not switch the diagram's style");
      await snap("style");
      await page.keyboard.press("t"); await wait(700);
      await page.select("#b-style", info.style); await wait(900);
      if ((await ev(() => window.__ix.info())).style !== info.style) problems.push("could not switch back to the first style");
    }

    if (await ev(() => !document.getElementById("b-flow").hidden)) {
      await page.click("#b-flow"); await wait(150);
      if (!(await ev(() => !!document.querySelector(".vhost.flow-on")))) problems.push("Flow button did not switch the flow animation on");
      await snap("flow");
      await page.click("#b-flow"); await wait(100);
    }

    if (info.zones) {
      const before = await ev(() => window.__ix.info());
      await page.click("#b-zones"); await wait(700);
      const after = await ev(() => window.__ix.info());
      if (after.key === before.key || after.nodes === before.nodes) problems.push("Zones button did not collapse/expand the zones");
      await snap("zones");
      await page.click("#b-zones"); await wait(700);
      if ((await ev(() => window.__ix.info())).key !== before.key) problems.push("Zones button did not toggle back");
      const badge = await centre('.ix-badge[data-badge="collapse"]');
      if (badge) {
        const nBefore = (await ev(() => window.__ix.info())).nodes;
        await page.mouse.click(badge.x, badge.y); await wait(700);
        if ((await ev(() => window.__ix.info())).nodes === nBefore) problems.push("clicking a zone's collapse badge did nothing");
        const eb = await centre('.ix-badge[data-badge="expand"]');
        if (eb) { await page.mouse.click(eb.x, eb.y); await wait(700); } else problems.push("no expand badge on a collapsed zone");
      } else problems.push("expanded zone has no collapse badge");
    }

    if (info.drills) {
      const badge = await centre('.vhost:last-child .ix-badge[data-badge="drill"]');
      if (!badge) problems.push("node with a nested diagram has no drill badge");
      else {
        await page.mouse.click(badge.x, badge.y); await wait(900);
        if ((await ev(() => window.__ix.stack())) !== 2) problems.push("drill badge did not open the nested diagram");
        await snap("drill");
        await page.keyboard.press("Escape"); await wait(900);
        if ((await ev(() => window.__ix.stack())) !== 1) problems.push("Escape did not return to the parent diagram");
        const bn = await centre('.vhost:last-child .ix-badge[data-badge="drill"]');
        if (bn) {
          await ev(() => window.__ix.selectDrillNode());
          await wait(500);
          const pop = await centre('#panel [data-act="pop"]');
          if (!pop) problems.push("panel of a node with a nested diagram has no Pop out button");
          else {
            await page.mouse.click(pop.x, pop.y); await wait(700);
            if ((await ev(() => window.__ix.cards())) !== 1) problems.push("Pop out did not open a floating card");
            else {
              const head = await centre(".card .chead");
              const x0 = (await (await page.$(".card")).boundingBox()).x;
              await page.mouse.move(head.x - 40, head.y); await page.mouse.down(); await page.mouse.move(head.x - 140, head.y + 60, { steps: 6 }); await page.mouse.up(); await wait(150);
              const x1 = (await (await page.$(".card")).boundingBox()).x;
              if (!(x1 < x0 - 40)) problems.push("floating card could not be dragged");
              await snap("card");
              await page.click(".card .cclose"); await wait(200);
              if ((await ev(() => window.__ix.cards())) !== 0) problems.push("card close button did not close the card");
            }
          }
        }
      }
    }

    if (info.nested) {
      if (!(await ev(() => window.__ix.info().toc))) { await page.click("#b-toc"); await wait(400); }
      const items = await ev(() => document.querySelectorAll("#toc-list .toc-item").length);
      if (items !== info.docs) problems.push(`contents lists ${items} diagrams but the page holds ${info.docs}`);
      await snap("contents");
      const lastItemSel = "#toc-list .toc-item:last-child";
      const lastItem = await centre(lastItemSel, "last contents item");
      if (!lastItem) problems.push("clicking a diagram in the contents did not open it: element cannot be clicked");
      else {
        await page.mouse.click(lastItem.x, lastItem.y); await wait(1000);
        if ((await ev(() => window.__ix.stack())) < 2) problems.push("clicking a diagram in the contents did not open it");
      }
      const firstItemSel = "#toc-list .toc-item:first-child";
      const firstItem = await centre(firstItemSel, "first contents item");
      if (!firstItem) problems.push("clicking the first contents entry did not return to the start: element cannot be clicked");
      else {
        await page.mouse.click(firstItem.x, firstItem.y); await wait(1000);
        if ((await ev(() => window.__ix.stack())) !== 1) problems.push("clicking the first contents entry did not return to the start");
      }

      if (info.storyLen > 0) {
        await page.click("#b-tour"); await wait(900);
        if (!(await ev(() => window.__ix.info().story))) problems.push("Tour button did not start the tour");
        let deepest = 1;
        for (let i = 0; i < Math.min(info.storyLen - 1, 14); i++) {
          await page.keyboard.press("ArrowRight"); await wait(850);
          deepest = Math.max(deepest, await ev(() => window.__ix.stack()));
        }
        if (info.storyLen > 6 && deepest < 2) problems.push("the tour never moved into a nested diagram");
        await snap("tour");
        const before = (await ev(() => window.__ix.info())).k;
        await page.keyboard.press("]"); await wait(900);
        if (before < info.storyLen - 1 && (await ev(() => window.__ix.info())).k <= before) problems.push("skip-chapter (]) did not move the tour forward");
        await page.keyboard.press("Escape"); await wait(300);
        if (await ev(() => document.getElementById("stepbar").classList.contains("show"))) problems.push("Escape did not leave the tour");
        const returnItem = await centre(firstItemSel, "first contents entry after tour");
        if (!returnItem) problems.push("clicking the first contents entry after tour did not return to the start: element cannot be clicked");
        else {
          await page.mouse.click(returnItem.x, returnItem.y); await wait(1000);
        }
      }
    }

    if (info.steps) {
      await page.click(info.nested ? "#b-tour" : "#b-steps"); await wait(700);
      if (!(await ev(() => document.getElementById("stepbar").classList.contains("show")))) problems.push("Steps button did not show the step bar");
      else {
        await snap("steps");
        if (info.steps > 1) {
          await page.click("#st-next"); await wait(700);
          const i2 = await ev(() => window.__ix.info());
          if (info.nested ? i2.k !== 1 : i2.step !== 1) problems.push("Next did not advance the step");
        }
        await page.click("#b-present"); await wait(900);
        const pres = await ev(() => ({ cls: document.documentElement.classList.contains("presenting"), bar: getComputedStyle(document.getElementById("bar")).display }));
        if (!pres.cls || pres.bar !== "none") problems.push("Present did not enter presenter mode");
        else {
          await page.mouse.move(400, 300); await page.mouse.move(520, 380, { steps: 4 }); await wait(60);
          await snap("present");
          await page.keyboard.press("ArrowLeft"); await wait(500);
          await page.keyboard.press("Escape"); await wait(500);
          if (await ev(() => document.documentElement.classList.contains("presenting"))) problems.push("Escape did not leave presenter mode");
          if (!(await ev(() => document.getElementById("stepbar").classList.contains("show")))) problems.push("leaving presenter mode also closed the steps");
        }
        await page.keyboard.press("Escape"); await wait(150);
        if (await ev(() => document.getElementById("stepbar").classList.contains("show"))) problems.push("Escape did not leave step mode");
      }
    }
    for (const e of errors) problems.push(`page error: ${e}`);
  } finally {
    await page.close();
  }
  return problems;
}

// ---------------------------------------------------------------- style presets: gallery + config

async function renderGallery(opts) {
  const out = path.resolve(opts.out || "style-gallery.html");
  ensureDir(path.dirname(out));
  const styles = Object.keys(PRESETS).map((id) => resolveStyle({}, { preset: id }));
  const scenes = styles.map((st) => specToScene(JSON.parse(JSON.stringify(SAMPLE)), undefined, st));
  const b = await launchBrowser();
  try {
    const svgs = await exportScenes(b, scenes, "svg", {});
    fs.writeFileSync(out, buildGalleryHtml(styles.map((style, i) => ({ style, svg: svgs[i] }))));
    console.log(`wrote ${out} (${styles.length} presets)`);
    if (opts.shot) {
      const page = await b.browser.newPage();
      await page.setViewport({ width: 1300, height: 900 });
      await page.goto(pathToFileURL(out).href);
      await new Promise((r) => setTimeout(r, 400));
      await page.screenshot({ path: path.resolve(opts.shot), fullPage: true });
      await page.close();
      console.log(`wrote ${path.resolve(opts.shot)}`);
    }
  } finally {
    await b.close();
  }
  return out;
}

// Copy the embed loader into a folder, so a static site can serve it next to its diagram files.
function copyEmbedScript(opts) {
  if (!opts.out) die("embed-script needs an output folder: -o <dir>");
  const src = path.join(TOOLS, "embed", "diagramsmith-embed.js");
  const dir = path.resolve(opts.out);
  ensureDir(dir);
  const dest = path.join(dir, "diagramsmith-embed.js");
  fs.copyFileSync(src, dest);
  console.log(`wrote ${dest}`);
  return dest;
}

function styleCommand(args, opts) {
  const [sub = "list", ...more] = args;
  const here = process.cwd();
  const cfgFile = opts.project ? path.join(here, PROJECT_CONFIG) : userConfigPath();
  if (sub === "list") {
    for (const [id, p] of Object.entries(PRESETS)) console.log(`${id.padEnd(10)} ${p.mode.padEnd(5)}  ${p.description}`);
    const cur = resolveStyle({}, { startDir: here });
    console.log(`\ncurrent default here: ${cur.id} (${cur.source})`);
  } else if (sub === "options") {
    for (const [k, o] of Object.entries(OPTIONS)) console.log(`${k.padEnd(12)} ${(Array.isArray(o.values) ? o.values.join(" | ") : o.values).padEnd(34)} ${o.help}`);
  } else if (sub === "show") {
    const st = resolveStyle({}, { preset: more[0], startDir: here });
    const { mermaid, ...rest } = st;
    console.log(JSON.stringify(rest, null, 2));
  } else if (sub === "set") {
    const [preset, ...kv] = more;
    if (!PRESETS[preset]) die(`unknown preset "${preset}". Presets: ${Object.keys(PRESETS).join(", ")}`);
    const style = {};
    for (const item of kv) {
      const i = item.indexOf("=");
      if (i < 1) die(`expected key=value, got "${item}"`);
      const k = item.slice(0, i), v = item.slice(i + 1);
      if (k.startsWith("palette.")) (style.palette ||= {})[k.slice(8)] = v;
      else if (k === "palette") style.palette = JSON.parse(v);
      else style[k] = /^\d+$/.test(v) ? Number(v) : v;
    }
    const problems = [];
    resolveStyle({ preset, style }, { warn: (m) => problems.push(m), startDir: here });
    if (problems.length) die(problems.join("\n"));
    fs.mkdirSync(path.dirname(cfgFile), { recursive: true });
    fs.writeFileSync(cfgFile, JSON.stringify({ preset, ...(Object.keys(style).length ? { style } : {}) }, null, 2) + "\n");
    console.log(`saved ${cfgFile}: ${preset}${Object.keys(style).length ? " " + JSON.stringify(style) : ""}`);
  } else if (sub === "reset") {
    if (fs.existsSync(cfgFile)) { fs.rmSync(cfgFile); console.log(`removed ${cfgFile}`); } else console.log(`nothing to reset (${cfgFile} does not exist)`);
  } else die("usage: diagram.mjs style <list|options|show [preset]|set <preset> [key=value ...] [--project]|reset [--project]>");
}

// ---------------------------------------------------------------- check / doctor

async function check(opts = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "diagram-check-"));
  console.log(`chrome: ${findChrome() || "(none found)"}`);
  try {
    const mmd = path.join(tmp, "t.mmd");
    fs.writeFileSync(mmd, "flowchart TB\n  A[Start] --> B{OK?}\n  B -->|yes| C[Done]\n");
    if (resolveMermaidCli()) {
      renderMermaid(mmd, { out: path.join(tmp, "t-mermaid.svg") });
    } else {
      console.log("info skipping static Mermaid render (@mermaid-js/mermaid-cli not installed)");
    }
    const spec = path.join(tmp, "t.json");
    fs.writeFileSync(spec, JSON.stringify({ direction: "TB", nodes: [{ id: "a", label: "Start" }, { id: "b", label: "Done", color: "green" }], edges: [{ from: "a", to: "b", label: "go" }] }));
    await renderExcalidraw(spec, { out: path.join(tmp, "t-excalidraw.png") });
    await renderInteractive(spec, { out: path.join(tmp, "t-interactive.html"), strict: opts.strict });
    if (process.exitCode) die("interactive viewer self-test failed");
    await renderInteractive(spec, { out: path.join(tmp, "t-blueprint.html"), preset: "blueprint", strict: opts.strict });
    if (process.exitCode) die("interactive viewer self-test failed (blueprint preset)");
    await renderExcalidraw(spec, { out: path.join(tmp, "t-midnight.png"), preset: "midnight" });
    console.log(`OK - all renderers work (outputs in ${tmp})`);
  } catch (err) {
    if (err && typeof err === "object") {
      err.exitCode = 1;
      delete err.mermaidSource;
    }
    throw err;
  }
}

function hasDemoScript() {
  try {
    const rootPkgPath = path.resolve(TOOLS, "../../..", "package.json");
    if (!fs.existsSync(rootPkgPath) || fs.existsSync(path.join(process.cwd(), "package.json")) === false) {
      // Only suggest `npm run demo` when cwd actually has the repo's demo script.
      return false;
    }
    const cwdPkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8"));
    return Boolean(cwdPkg?.scripts?.demo);
  } catch {
    return false;
  }
}

function doctor() {
  let failed = 0;
  const line = (good, msg, fix) => { console.log(`${good ? "ok  " : "FAIL"} ${msg}${!good && fix ? `\n       -> ${fix}` : ""}`); if (!good) failed++; };
  line(nodeVersionSupported(), `Node ${process.versions.node}`, "install Node 22.13 or newer from https://nodejs.org");
  const deps = ["puppeteer-core", "@excalidraw/utils", "@dagrejs/dagre"].every(hasPackage);
  line(deps, deps ? "dependencies installed" : "dependencies missing", `run: node ${quoted(SETUP_PATH)} (or npm install --prefix ${quoted(TOOLS)})`);
  const mermaidCli = resolveMermaidCli();
  console.log(`info static Mermaid renderer (optional): ${mermaidCli ? "installed" : `not installed (run: node ${quoted(SETUP_PATH)})`}`);
  const chrome = findChrome();
  const envName = process.env.PUPPETEER_EXECUTABLE_PATH ? "PUPPETEER_EXECUTABLE_PATH" : process.env.CHROME_PATH ? "CHROME_PATH" : "";
  const envVal = envName ? process.env[envName] : "";
  const chromeMsg = chrome ? `browser: ${chrome}` : envVal ? `browser: ${envName}="${envVal}" does not exist` : "browser: no Chrome or Edge found";
  line(Boolean(chrome), chromeMsg, "install Google Chrome or Microsoft Edge, or set CHROME_PATH / PUPPETEER_EXECUTABLE_PATH");
  console.log(`info your default style file: ${userConfigPath()}`);
  const skill = path.join(os.homedir(), ".claude", "skills", "diagramsmith");
  console.log(`info Claude Code skill link (optional): ${fs.existsSync(skill) ? "present" : "not set up, and not needed"}`);
  console.log(failed ? "\nSomething needs fixing (see FAIL lines)." : hasDemoScript() ? "\nAll good. Try: npm run demo" : `\nAll good. Try: node ${quoted(CLI_PATH)} --help`);
  process.exitCode = failed ? 1 : 0;
}

// ---------------------------------------------------------------- main

function validateInput(cmd, input) {
  if (!input || input === "-") return;
  if (!fs.existsSync(input)) die(`no such file or directory: ${input}`);
  const stat = fs.statSync(input);
  if (stat.isDirectory()) die(`"${input}" is a directory, expected a file`);
  // Diagram text may have any name (.mmd, .mermaid, .txt); only what is surely something else is refused.
  const ext = path.extname(input).toLowerCase();
  if (/^\.(png|jpe?g|gif|webp|svg|pdf|html?|docx?|pptx?|xlsx?|zip)$/.test(ext)) {
    die(`${input}: ${cmd} cannot read a ${ext} file, it expects ${cmd === "mermaid" ? "a Mermaid file (.mmd)" : "a Mermaid file (.mmd) or a JSON spec"}`);
  }
  const source = readDiagramText(input);
  if (source.text.trim() === "") {
    die(`${input} is empty: write a Mermaid diagram or a JSON spec into it first`);
  }
  return source;
}

function isHelpRequest(cmd, rest, opts) {
  if (opts && opts.help) return true;
  if (cmd === "--help" || cmd === "-h" || cmd === "help") return true;
  return rest[0] === "help";
}

function printSubcommandHelp(target) {
  if (target === "check") {
    console.log("usage: diagramsmith check [--strict]");
    console.log("\nRun internal self-tests of all diagram renderers.");
    return true;
  }
  if (target === "doctor") {
    console.log("usage: diagramsmith doctor");
    console.log("\nCheck Node version, installed dependencies, and Chrome/Edge availability.");
    return true;
  }
  if (target === "style") {
    console.log("usage: diagramsmith style <list|options|show [preset]|set <preset> [key=value ...] [--project]|reset [--project]>");
    return true;
  }
  return false;
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === "--version" || cmd === "-v" || cmd === "version") {
    console.log(require("./package.json").version);
    return;
  }
  const opts = parseArgs(rest);

  if (isHelpRequest(cmd, rest, opts)) {
    const helpTarget = (cmd === "--help" || cmd === "-h" || cmd === "help") ? (rest[0] || "") : (cmd || "");
    if (printSubcommandHelp(helpTarget)) return;
    console.log(USAGE);
    return;
  }
  if (cmd === "doctor") {
    doctor();
    return;
  }
  // Static imports above use only Node 20-compatible APIs. Load optional
  // renderer packages and the MCP entry point only after checking Node.
  if (!nodeVersionSupported()) {
    console.error(`diagramsmith needs Node 22.13 or newer; this is Node ${process.versions.node}. Get it from https://nodejs.org`);
    process.exitCode = 1;
    return;
  }
  if (cmd === "mcp") {
    const { startMcpServer } = await import("./mcp.mjs");
    await startMcpServer();
    return;
  }
  if (!cmd) {
    console.log(USAGE);
    return;
  }

  const input = cmd === "style" ? null : opts._[0];
  if (["mermaid", "excalidraw", "interactive"].includes(cmd)) opts.inputText = validateInput(cmd, input);
  if (["mermaid", "excalidraw", "interactive", "presets", "check"].includes(cmd) && !hasPackage("puppeteer-core")) {
    die(`the dependencies are not installed yet.\n  run:  node ${quoted(SETUP_PATH)}\n  then: node ${quoted(CLI_PATH)} doctor`);
  }

  let written;
  if (cmd === "mermaid") written = renderMermaid(input || die("missing input .mmd"), opts);
  else if (cmd === "excalidraw") written = await renderExcalidraw(input || die("missing input .json/.excalidraw"), opts);
  else if (cmd === "interactive") written = await renderInteractive(input || die("missing input spec.json"), opts);
  else if (cmd === "embed-script") written = copyEmbedScript(opts);
  else if (cmd === "presets") written = await renderGallery(opts);
  else if (cmd === "style") styleCommand(opts._, opts);
  else if (cmd === "check") await check(opts);
  else die(`unknown command "${cmd}"\n${USAGE}`);

  if (written && opts.open) openFile(written);
}

function handleError(err) {
  if (process.env.DIAGRAMSMITH_DEBUG === "1") {
    console.error(err);
  } else {
    let msg = err?.message || String(err);
    if (err?.code === "EISDIR") {
      msg = `"${err.path || "input"}" is a directory, expected a file`;
    } else if (err?.code === "ENOENT") {
      msg = `no such file or directory: ${err.path || ""}`.trim();
    }
    msg = msg.replace(/^Error:\s*/, "");
    if (msg.startsWith("diagramsmith: ")) {
      console.error(msg);
    } else {
      console.error(`diagramsmith: ${msg}`);
    }
    if (err?.mermaidSource !== undefined) {
      console.error(`\n\`\`\`mermaid\n${String(err.mermaidSource).trimEnd()}\n\`\`\``);
    }
  }
  process.exit(err?.exitCode || 1);
}

// npm installs the bin as a symlink on Linux/macOS (node_modules/.bin/diagramsmith -> skills/diagramsmith/tools/diagram.mjs): compare real paths.
const realArgv1 = (() => {
  try {
    return fs.realpathSync(process.argv[1]);
  } catch {
    return process.argv[1] ? path.resolve(process.argv[1]) : "";
  }
})();
const isMain = process.argv[1] && (
  realArgv1 === fs.realpathSync(fileURLToPath(import.meta.url)) ||
  process.argv[1].endsWith("diagram.mjs")
);
if (isMain) {
  process.on("uncaughtException", handleError);
  process.on("unhandledRejection", handleError);
  main().catch(handleError);
}
