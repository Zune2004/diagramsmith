// Style presets + customization for the Excalidraw-style / interactive renderers (and Mermaid themes).
//
//   resolveStyle(spec, {preset, startDir})  ->  one flat style object
//   PRESETS / OPTIONS                       ->  what exists / what can be customised
//   buildGalleryHtml()                      ->  contact sheet of every preset on the same sample diagram
//
// Precedence (first layer that names a preset or style wins, later layers only fill the preset):
//   --preset flag  >  spec "preset"/"style"  >  project .diagrams-style.json  >  your default style file  >  "sketch"

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { hoistFonts } from "./fonts.mjs";

export const COLOR_NAMES = ["black", "gray", "blue", "green", "red", "yellow", "orange", "violet", "teal", "pink"];
export const HEX_COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

export function isValidColour(val) {
  if (typeof val !== "string") return false;
  if (val.trim() !== val) return false;
  if (/\s/.test(val)) return false;
  if (HEX_COLOR_RE.test(val)) return true;
  if (COLOR_NAMES.includes(val.toLowerCase())) return true;
  return false;
}

const pal = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v]));

// ------------------------------------------------------------------ presets

export const PRESETS = {
  sketch: {
    name: "Sketch", description: "Hand-drawn whiteboard look with soft pastels. The original default.",
    mode: "light", canvas: "#ffffff", ink: "#1e1e1e", font: "hand", roughness: 1, strokeWidth: 2, fill: "solid",
    corners: "round", density: "comfortable", arrowhead: "arrow", groupStyle: "dashed", accent: "#3b5bdb",
    palette: pal({
      black: ["#1e1e1e", "#e9ecef"], gray: ["#495057", "#e9ecef"], blue: ["#1971c2", "#a5d8ff"], green: ["#2f9e44", "#b2f2bb"],
      red: ["#e03131", "#ffc9c9"], yellow: ["#f08c00", "#ffec99"], orange: ["#e8590c", "#ffd8a8"], violet: ["#6741d9", "#d0bfff"],
      teal: ["#0c8599", "#96f2d7"], pink: ["#c2255c", "#fcc2d7"],
    }),
    mermaid: { theme: "default" },
  },
  clean: {
    name: "Clean", description: "Crisp straight lines and a modern UI palette. Good for docs, READMEs and Notion.",
    mode: "light", canvas: "#ffffff", ink: "#0f172a", font: "normal", roughness: 0, strokeWidth: 2, fill: "solid",
    corners: "round", density: "comfortable", arrowhead: "triangle", groupStyle: "filled", accent: "#2563eb",
    palette: pal({
      black: ["#0f172a", "#e2e8f0"], gray: ["#475569", "#e2e8f0"], blue: ["#2563eb", "#dbeafe"], green: ["#16a34a", "#dcfce7"],
      red: ["#dc2626", "#fee2e2"], yellow: ["#ca8a04", "#fef9c3"], orange: ["#ea580c", "#ffedd5"], violet: ["#7c3aed", "#ede9fe"],
      teal: ["#0d9488", "#ccfbf1"], pink: ["#db2777", "#fce7f3"],
    }),
    mermaid: { theme: "neutral" },
  },
  blueprint: {
    name: "Blueprint", description: "White technical linework on engineering-blue. Monospace labels, sharp corners.",
    mode: "dark", canvas: "#0b2545", ink: "#e8f1ff", font: "mono", roughness: 0, strokeWidth: 1, fill: "solid",
    corners: "sharp", density: "comfortable", arrowhead: "triangle", groupStyle: "dashed", accent: "#7ae7d9",
    palette: pal({
      black: ["#e8f1ff", "#0b2545"], gray: ["#adb5bd", "#1d3557"], blue: ["#8ecae6", "#134074"], green: ["#b7e4c7", "#16423c"],
      red: ["#ffadad", "#5c1a1b"], yellow: ["#ffe66d", "#4a3f0a"], orange: ["#ffb86b", "#4d2a07"], violet: ["#cdb4db", "#3a2a5a"],
      teal: ["#7ae7d9", "#0d4a4a"], pink: ["#ffafcc", "#5a1a3a"],
    }),
    mermaid: {
      theme: "base",
      vars: {
        darkMode: true,
        background: "#0b2545",
        primaryColor: "#134074",
        primaryTextColor: "#e8f1ff",
        primaryBorderColor: "#8ecae6",
        lineColor: "#8ecae6",
        secondaryColor: "#1d3557",
        tertiaryColor: "#0b2545",
        textColor: "#e8f1ff",
        nodeTextColor: "#e8f1ff",
        mainBkg: "#134074",
        nodeBorder: "#8ecae6",
        rowOdd: "#134074",
        rowEven: "#1d3557",
        attributeBackgroundColorOdd: "#134074",
        attributeBackgroundColorEven: "#1d3557",
        fontFamily: "Consolas, monospace",
      },
    },
  },
  midnight: {
    name: "Midnight", description: "Dark canvas with glowing neon accents. Made for dark-mode docs and slides.",
    mode: "dark", canvas: "#0f1115", ink: "#e6e8ee", font: "normal", roughness: 0, strokeWidth: 2, fill: "solid",
    corners: "round", density: "comfortable", arrowhead: "triangle", groupStyle: "filled", accent: "#4cc9f0",
    palette: pal({
      black: ["#e6e8ee", "#1d2129"], gray: ["#9aa4b2", "#1d2129"], blue: ["#4cc9f0", "#12303d"], green: ["#80ed99", "#12331d"],
      red: ["#ff6b6b", "#3a1517"], yellow: ["#ffd166", "#3a2e0c"], orange: ["#ff9f45", "#3a2410"], violet: ["#b388ff", "#271a45"],
      teal: ["#2dd4bf", "#0c3330"], pink: ["#ff6fb5", "#3a1428"],
    }),
    mermaid: {
      theme: "dark",
      vars: {
        darkMode: true,
        background: "#0f1115",
        primaryColor: "#1d2129",
        primaryTextColor: "#e6e8ee",
        primaryBorderColor: "#4cc9f0",
        lineColor: "#9aa4b2",
        secondaryColor: "#12303d",
        tertiaryColor: "#0f1115",
        textColor: "#e6e8ee",
        nodeTextColor: "#e6e8ee",
        mainBkg: "#1d2129",
        nodeBorder: "#4cc9f0",
        rowOdd: "#161b22",
        rowEven: "#1d2129",
        attributeBackgroundColorOdd: "#161b22",
        attributeBackgroundColorEven: "#1d2129",
      },
    },
  },
  mono: {
    name: "Mono", description: "Black-and-white with hatching. Prints well and photocopies cleanly.",
    mode: "light", canvas: "#ffffff", ink: "#111111", font: "hand", roughness: 1, strokeWidth: 2, fill: "hachure",
    corners: "round", density: "comfortable", arrowhead: "arrow", groupStyle: "dashed", accent: "#111111",
    palette: pal({
      black: ["#111111", "#bbbbbb"], gray: ["#333333", "#dcdcdc"], blue: ["#111111", "#c8c8c8"], green: ["#111111", "#e0e0e0"],
      red: ["#111111", "#a8a8a8"], yellow: ["#111111", "#f0f0f0"], orange: ["#111111", "#b8b8b8"], violet: ["#111111", "#d8d8d8"],
      teal: ["#111111", "#cfcfcf"], pink: ["#111111", "#e8e8e8"],
    }),
    mermaid: { theme: "neutral" },
  },
  corporate: {
    name: "Corporate", description: "Muted, formal tones, thin sharp lines, roomy spacing. Fits slide decks and reports.",
    mode: "light", canvas: "#ffffff", ink: "#1f2937", font: "normal", roughness: 0, strokeWidth: 1, fill: "solid",
    corners: "sharp", density: "spacious", arrowhead: "triangle", groupStyle: "solid", accent: "#1e3a8a",
    palette: pal({
      black: ["#111827", "#e5e7eb"], gray: ["#374151", "#e5e7eb"], blue: ["#1e3a8a", "#dbe4f5"], green: ["#166534", "#dcefe2"],
      red: ["#9f1239", "#f8dce3"], yellow: ["#92400e", "#fdf0cf"], orange: ["#9a3412", "#fde3d0"], violet: ["#4c1d95", "#e6defa"],
      teal: ["#115e59", "#d5eeeb"], pink: ["#9d174d", "#f9dbe8"],
    }),
    mermaid: { theme: "base", vars: { primaryColor: "#dbe4f5", primaryBorderColor: "#1e3a8a", primaryTextColor: "#1f2937", lineColor: "#374151", fontFamily: "Segoe UI, Arial, sans-serif" } },
  },
  playful: {
    name: "Playful", description: "Chunky lines, very sketchy, bright colours on a warm page. Friendly and informal.",
    mode: "light", canvas: "#fffdf5", ink: "#2b2d42", font: "hand", roughness: 2, strokeWidth: 3, fill: "solid",
    corners: "round", density: "spacious", arrowhead: "arrow", groupStyle: "solid", accent: "#7048e8",
    palette: pal({
      black: ["#212529", "#adb5bd"], gray: ["#495057", "#ced4da"], blue: ["#1c7ed6", "#74c0fc"], green: ["#2b8a3e", "#8ce99a"],
      red: ["#e03131", "#ff8787"], yellow: ["#e67700", "#ffd43b"], orange: ["#e8590c", "#ffa94d"], violet: ["#7048e8", "#b197fc"],
      teal: ["#0c8599", "#66d9e8"], pink: ["#d6336c", "#faa2c1"],
    }),
    mermaid: { theme: "forest" },
  },
};

// ------------------------------------------------------------------ customisable parts

export const OPTIONS = {
  font:        { values: ["hand", "normal", "code", "mono"], help: "Text typeface. hand = Excalifont, normal = Nunito, code = Comic Shanns, mono = Cascadia" },
  roughness:   { values: [0, 1, 2], help: "Line wobble. 0 = ruler-straight, 1 = hand-drawn, 2 = very sketchy" },
  strokeWidth: { values: [1, 2, 3, 4], help: "Line thickness of shapes and arrows" },
  fill:        { values: ["solid", "hachure", "cross-hatch", "none"], help: "How shapes are filled" },
  corners:     { values: ["round", "sharp"], help: "Rectangle corners" },
  density:     { values: ["compact", "comfortable", "spacious"], help: "Text size and spacing between shapes" },
  arrowhead:   { values: ["arrow", "triangle", "bar", "dot"], help: "Arrow tip style" },
  groupStyle:  { values: ["dashed", "solid", "filled"], help: "How zones/groups are outlined" },
  mode:        { values: ["light", "dark"], help: "dark = the preset's canvas is dark (the page is not colour-inverted)" },
  canvas:      { values: "#hex", help: "Background colour of the diagram" },
  ink:         { values: "#hex", help: "Text and default line colour" },
  accent:      { values: "#hex", help: "Highlight colour in the interactive viewer (badges, selection glow, flow animation)" },
  palette:     { values: "{name: #hex}", help: `Recolour a named colour (${COLOR_NAMES.join(", ")}); the fill is derived automatically. Or give [stroke, fill]` },
};

export const DENSITY = {
  compact: { fontSize: 17, nodeSpacing: 50, rankSpacing: 70 },
  comfortable: { fontSize: 20, nodeSpacing: 70, rankSpacing: 90 },
  spacious: { fontSize: 22, nodeSpacing: 95, rankSpacing: 125 },
};

export const FONT_IDS = { hand: 5, normal: 6, code: 8, mono: 3, virgil: 1 };

// ------------------------------------------------------------------ colour helpers

const toRgb = (h) => {
  let s = h.slice(1);
  if (s.length === 3) s = [...s].map((c) => c + c).join("");
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16));
};
const toHex = (rgb) => "#" + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
export const mix = (a, b, t) => {
  const getHex = (c) => {
    if (typeof c === "string" && c.startsWith("#")) return c;
    const lower = String(c).toLowerCase();
    const namedHex = {
      black: "#0f172a", gray: "#475569", blue: "#2563eb", green: "#16a34a",
      red: "#dc2626", yellow: "#ca8a04", orange: "#ea580c", violet: "#7c3aed",
      teal: "#0d9488", pink: "#db2777"
    };
    return namedHex[lower] || "#ffffff";
  };
  const x = toRgb(getHex(a)), y = toRgb(getHex(b));
  return toHex(x.map((v, i) => v + (y[i] - v) * t));
};

// ------------------------------------------------------------------ config files

export const userConfigPath = () => process.env.DIAGRAMS_CONFIG || (process.platform === "win32"
  ? path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "diagrams", "style.json")
  : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "diagrams", "style.json"));
const LEGACY_USER_CONFIG = path.join(os.homedir(), ".claude", "diagrams-style.json");
export const PROJECT_CONFIG = ".diagrams-style.json";

function readConfig(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")); } catch { return null; }
}
export function findProjectConfig(startDir) {
  let dir = path.resolve(startDir || process.cwd());
  for (let i = 0; i < 12; i++) {
    const f = path.join(dir, PROJECT_CONFIG);
    if (fs.existsSync(f)) return { file: f, cfg: readConfig(f) };
    if (fs.existsSync(path.join(dir, ".git")) || path.dirname(dir) === dir) break;
    dir = path.dirname(dir);
  }
  return null;
}

// ------------------------------------------------------------------ resolve

function validate(over, warn) {
  const clean = {};
  for (const [k, v] of Object.entries(over || {})) {
    const opt = OPTIONS[k];
    if (!opt) { warn(`style: unknown option "${k}" (try: ${Object.keys(OPTIONS).join(", ")})`); continue; }
    if (k === "palette") {
      if (!v || typeof v !== "object" || Array.isArray(v)) {
        throw new Error(`style: palette must be an object like {"blue": "#0b6bcb"}`);
      }
      for (const [name, val] of Object.entries(v)) {
        if (Array.isArray(val)) {
          if (val.length !== 2) {
            throw new Error(`style: palette.${name} must be a valid #hex colour, named colour, or [stroke, fill] pair`);
          }
          if (!isValidColour(val[0])) {
            throw new Error(`style: palette.${name}[0] must be a valid #hex colour or named colour, got "${val[0]}"`);
          }
          if (!isValidColour(val[1])) {
            throw new Error(`style: palette.${name}[1] must be a valid #hex colour or named colour, got "${val[1]}"`);
          }
        } else {
          if (!isValidColour(val)) {
            throw new Error(`style: palette.${name} must be a valid #hex colour or named colour, got "${val}"`);
          }
        }
      }
      clean.palette = v;
    } else if (opt.values === "#hex") {
      if (typeof v !== "string" || !isValidColour(v)) {
        throw new Error(`style: ${k} must be a valid #hex colour or named colour, got "${v}"`);
      }
      clean[k] = String(v);
    } else {
      const val = typeof opt.values[0] === "number" ? Number(v) : v;
      if (!opt.values.includes(val)) { warn(`style: ${k} must be one of ${opt.values.join(" | ")}, got "${v}"`); continue; }
      clean[k] = val;
    }
  }
  return clean;
}

export function resolveStyle(spec = {}, { preset: cliPreset, startDir, warn = (m) => console.log(`warning: ${m}`) } = {}) {
  const proj = findProjectConfig(startDir);
  const user = readConfig(userConfigPath()) || readConfig(LEGACY_USER_CONFIG);
  const layers = [];                                   // [name, preset, overrides]
  if (cliPreset) layers.push(["--preset", cliPreset, {}]);
  else if (spec.preset || spec.style) layers.push(["spec", spec.preset, spec.style]);
  if (!cliPreset) {
    if (proj?.cfg) layers.push([PROJECT_CONFIG, proj.cfg.preset, proj.cfg.style]);
    if (user) layers.push(["your default style file", user.preset, user.style]);
  }

  let id = "sketch", source = "default", overrides = {};
  const chooser = layers.find((l) => l[1]);
  if (chooser) { id = chooser[1]; source = chooser[0]; overrides = { ...chooser[2] }; }
  if (!chooser && layers.length) {
    overrides = Object.assign({}, ...[...layers].reverse().map((l) => l[2] || {}));
    source = layers[0][0];
  }
  if (chooser && chooser[0] !== "spec" && spec.style && !spec.preset) overrides = { ...overrides, ...spec.style };
  if (!PRESETS[id]) { warn(`style: unknown preset "${id}", using "sketch" (see: node diagram.mjs style list)`); id = "sketch"; }

  const base = PRESETS[id];
  const over = validate(overrides, warn);
  const style = { ...base, ...over, id, source };
  const surface = style.canvas;
  const palette = { ...base.palette };
  for (const [name, val] of Object.entries(over.palette || {})) {
    if (Array.isArray(val) && val.length === 2) {
      if (!isValidColour(val[0])) throw new Error(`style: palette.${name}[0] must be a valid #hex colour or named colour, got "${val[0]}"`);
      if (!isValidColour(val[1])) throw new Error(`style: palette.${name}[1] must be a valid #hex colour or named colour, got "${val[1]}"`);
      palette[name] = val;
    } else if (HEX_COLOR_RE.test(String(val))) {
      const dark = style.mode === "dark";
      palette[name] = [String(val), mix(String(val), dark ? surface : "#ffffff", dark ? 0.78 : 0.8)];
    } else if (COLOR_NAMES.includes(String(val).toLowerCase())) {
      const namedVal = PRESETS[id]?.palette?.[String(val).toLowerCase()] || PRESETS.clean.palette[String(val).toLowerCase()] || [String(val), String(val)];
      palette[name] = namedVal;
    } else {
      throw new Error(`style: palette.${name} must be a valid #hex colour or named colour, got "${val}"`);
    }
  }
  palette.default = [style.ink, "transparent"];
  style.palette = palette;
  return style;
}

// ------------------------------------------------------------------ gallery

export const SAMPLE = {
  title: "Order flow",
  direction: "TB",
  nodes: [
    { id: "web", label: "Web app", color: "blue" },
    { id: "api", label: "API", color: "violet" },
    { id: "ok", label: "Paid?", shape: "diamond", color: "orange" },
    { id: "db", label: "Postgres", shape: "ellipse", color: "green" },
    { id: "err", label: "Retry", color: "red" },
    { id: "q", label: "Email queue", color: "teal" },
    { id: "note", label: "p95 < 200 ms", shape: "text", color: "gray" },
  ],
  edges: [
    { from: "web", to: "api", label: "POST /order" },
    { from: "api", to: "ok" },
    { from: "ok", to: "db", label: "yes" },
    { from: "ok", to: "err", label: "no", style: "dashed" },
    { from: "db", to: "q" },
  ],
  groups: [{ id: "cloud", label: "Cloud", nodes: ["api", "ok", "db", "q"], color: "gray" }],
};

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const LOOK = { hand: "handwriting font", normal: "sans-serif font", code: "comic-mono font", mono: "monospace font" };

export function buildGalleryHtml(items) {                // items: [{ style, svg }]
  const hoisted = hoistFonts(items.map((i) => i.svg));
  const fonts = hoisted.css;
  const cards = items.map(({ style }, idx) => {
    const body = hoisted.svgs[idx];
    const chips = [LOOK[style.font] || style.font, ["straight lines", "hand-drawn lines", "very sketchy lines"][style.roughness], `${style.strokeWidth}px stroke`,
      style.corners + " corners", style.density, style.mode + " canvas"];
    return `<article class="card">
  <header><h2>${esc(style.name)}</h2><code>${esc(style.id)}</code></header>
  <p>${esc(style.description)}</p>
  <div class="art" style="background:${esc(style.canvas)}">${body}</div>
  <div class="chips">${chips.map((c) => `<span>${esc(c)}</span>`).join("")}</div>
  <pre>"preset": "${esc(style.id)}"</pre>
</article>`;
  }).join("\n");
  const rows = Object.entries(OPTIONS).map(([k, o]) => `<tr><th>${esc(k)}</th><td>${esc(Array.isArray(o.values) ? o.values.join(" · ") : o.values)}</td><td>${esc(o.help)}</td></tr>`).join("");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Diagram style gallery</title>
<style>${fonts}</style>
<style>
:root{--bg:#f4f5f7;--surface:#fff;--ink:#1b1d21;--muted:#626a76;--line:#dcdfe4;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#0d0e10;--surface:#1c1e22;--ink:#ececee;--muted:#9aa1ad;--line:#2e3138;color-scheme:dark}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:1240px;margin:0 auto;padding:32px 20px 60px}
h1{margin:0 0 4px;font-size:26px}.lead{margin:0 0 24px;color:var(--muted);max-width:70ch}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,540px),1fr));gap:18px}
.card{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:16px 16px 14px}
.card header{display:flex;align-items:baseline;justify-content:space-between;gap:10px}
.card h2{margin:0;font-size:18px}.card code,.card pre{font:12.5px ui-monospace,Consolas,monospace}
.card p{margin:2px 0 10px;color:var(--muted)}
.art{border-radius:8px;border:1px solid var(--line);padding:6px;overflow:hidden}.art svg{display:block;width:100%;height:auto}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 8px}.chips span{padding:1px 9px;border-radius:999px;background:var(--bg);border:1px solid var(--line);color:var(--muted);font-size:12px}
.card pre{margin:0;padding:6px 10px;border-radius:8px;background:var(--bg)}
h2.sec{margin:34px 0 8px;font-size:20px}table{width:100%;border-collapse:collapse;background:var(--surface);border:1px solid var(--line);border-radius:12px;overflow:hidden}
th,td{padding:8px 12px;text-align:left;vertical-align:top;border-bottom:1px solid var(--line)}th{white-space:nowrap;font:600 13px ui-monospace,Consolas,monospace}td:nth-child(2){color:var(--muted)}tr:last-child>*{border-bottom:0}
.eg{margin-top:12px;padding:12px 14px;border-radius:10px;background:var(--surface);border:1px solid var(--line);font:12.5px/1.6 ui-monospace,Consolas,monospace;white-space:pre-wrap}
</style></head><body><main>
<h1>Diagram style gallery</h1>
<p class="lead">The same diagram in every preset. Pick one, then change any part of it: tell Claude what you'd like different ("less hand-drawn", "bigger text", "our brand blue"), or set it in the spec.</p>
<section class="grid">
${cards}
</section>
<h2 class="sec">Change any part</h2>
<table><tbody>${rows}</tbody></table>
<div class="eg">"preset": "blueprint",
"style": { "font": "normal", "roughness": 1, "palette": { "blue": "#0b6bcb" }, "canvas": "#fff8e7" }</div>
</main></body></html>`;
}
