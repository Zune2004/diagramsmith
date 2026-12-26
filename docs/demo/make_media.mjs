#!/usr/bin/env node
// Regenerates every picture the README shows: the preset PNGs, the Mermaid sequence, the
// interactive explorer screenshot and the demo GIF. Needs Node >= 22.13, Chrome or Edge (found by
// the project's own browser finder) and ffmpeg on PATH. Writes only inside docs/.
//
//   node docs/demo/make_media.mjs

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { findChrome, launchArgs } from "../../skills/diagramsmith/tools/browser.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const DOCS = path.join(ROOT, "docs");
const IMAGES = path.join(DOCS, "images");
const BUILD = path.join(HERE, "build");
const CLI = path.join(ROOT, "skills/diagramsmith/tools/diagram.mjs");
const SPEC = path.join(HERE, "checkout-platform.json");
const OAUTH_MMD = path.join(HERE, "oauth-sequence.mmd");
const GIF = path.join(DOCS, "demo.gif");
const GIF_LIMIT = 3 * 1024 * 1024; // 3 MB
const VIEW = { width: 1200, height: 750 };

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function fail(message) {
  throw new Error(message);
}

// Every path this script writes must stay inside docs/.
function insideDocs(file) {
  const rel = path.relative(DOCS, path.resolve(file));
  if (rel.startsWith("..") || path.isAbsolute(rel)) fail(`refusing to write outside docs/: ${file}`);
  return file;
}

function sizeOf(file) {
  return fs.statSync(file).size;
}

const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
const mb = (n) => `${(n / (1024 * 1024)).toFixed(2)} MB`;

function report(file) {
  const bytes = sizeOf(file);
  console.log(`wrote ${path.relative(ROOT, file).replace(/\\/g, "/")} (${bytes >= 1024 * 1024 ? mb(bytes) : kb(bytes)})`);
  return bytes;
}

function runCli(args) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: ROOT, encoding: "utf8" });
  const out = `${r.stdout || ""}${r.stderr || ""}`.trim();
  if (out) console.log(out.split("\n").map((l) => `  ${l}`).join("\n"));
  if (r.status !== 0) fail(`command failed (${r.status}): node ${path.join("skills/diagramsmith/tools/diagram.mjs")} ${args.join(" ")}`);
  return r.stdout || "";
}

function requireFfmpeg() {
  const r = spawnSync("ffmpeg", ["-version"], { encoding: "utf8" });
  if (r.error || r.status !== 0) {
    fail("ffmpeg was not found on PATH. Install ffmpeg (https://ffmpeg.org/download.html) and run this script again.");
  }
}

async function openViewer(browser, html) {
  const page = await browser.newPage();
  await page.setViewport(VIEW);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // show the light page (the sketch preset is a whiteboard); the Style menu can still switch looks
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
  await page.goto(pathToFileURL(html).href);
  await page.waitForFunction("window.__ix && window.__ix.ready", { timeout: 30000 }).catch(() => {
    fail(`the interactive page did not start: ${errors.join("; ")}`);
  });
  // the viewer opens its Contents drawer on a first visit; close it so the page shows the diagram
  if (await page.evaluate(() => document.documentElement.classList.contains("toc-open"))) {
    await page.waitForFunction(() => document.getElementById("toc-close").getBoundingClientRect().x > 0);   // it slides in
    await wait(300);
    await page.click("#toc-close");
    await wait(400);
  }
  await page.click("#b-fit");
  await wait(700);
  return page;
}

// Centre of a diagram element, in viewport coordinates.
async function centreOf(page, selector) {
  const box = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height };
  }, selector);
  if (!box || box.w <= 0 || box.h <= 0) fail(`element not found or not visible: ${selector}`);
  return box;
}

async function writeGif(states) {
  const candidates = [
    { fps: 10, width: 900 },
    { fps: 10, width: 800 },
    { fps: 8, width: 800 },
    { fps: 8, width: 720 },
    { fps: 6, width: 700 },
  ];
  const framesDir = path.join(BUILD, "frames");
  let last = 0;
  for (const { fps, width } of candidates) {
    fs.rmSync(framesDir, { recursive: true, force: true });
    fs.mkdirSync(framesDir, { recursive: true });
    let n = 0;
    for (const state of states) {
      for (let i = 0; i < fps; i++) {
        // hold every state for about one second
        fs.copyFileSync(state, path.join(framesDir, `frame-${String(++n).padStart(4, "0")}.png`));
      }
    }
    if (fs.existsSync(GIF)) fs.rmSync(GIF);
    const filter = `scale=${width}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128:stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`;
    const r = spawnSync("ffmpeg", [
      "-y", "-loglevel", "error",
      "-framerate", String(fps),
      "-i", path.join(framesDir, "frame-%04d.png"),
      "-vf", filter,
      "-loop", "0",
      GIF,
    ], { encoding: "utf8" });
    if (r.status !== 0) fail(`ffmpeg could not assemble the GIF:\n${(r.stderr || "").trim()}`);
    last = sizeOf(GIF);
    if (last < GIF_LIMIT) {
      console.log(`gif settings: ${fps} fps, ${width} px wide`);
      return report(GIF);
    }
    console.log(`gif at ${fps} fps and ${width} px is ${mb(last)}; retrying smaller`);
  }
  fail(`could not get ${path.relative(ROOT, GIF)} under 3 MB (last attempt ${mb(last)})`);
}

async function main() {
  const chrome = findChrome();
  if (!chrome) fail("no Chrome or Edge found. Install Google Chrome or Microsoft Edge, or set CHROME_PATH.");
  requireFfmpeg();

  fs.rmSync(BUILD, { recursive: true, force: true });
  fs.mkdirSync(path.join(BUILD, "states"), { recursive: true });
  fs.mkdirSync(IMAGES, { recursive: true });

  // 1. the Mermaid sequence diagram
  runCli(["mermaid", OAUTH_MMD, "-o", insideDocs(path.join(IMAGES, "mermaid-oauth.png")), "--scale", "2"]);
  report(path.join(IMAGES, "mermaid-oauth.png"));

  // 2. the same spec in three presets
  for (const preset of ["sketch", "blueprint", "clean"]) {
    const out = insideDocs(path.join(IMAGES, `${preset}.png`));
    runCli(["excalidraw", SPEC, "-o", out, "--preset", preset]);
    // the renderer writes an editable .excalidraw next to the image; the README only needs the PNG
    fs.rmSync(out.replace(/\.png$/, ".excalidraw"), { force: true });
    report(out);
  }

  // 3. build the interactive explorer and keep one screenshot of it with a node selected
  const html = insideDocs(path.join(BUILD, "explorer.html"));
  runCli(["interactive", SPEC, "-o", html, "--styles", "all"]);

  // 3b. the embed-ready page (one style, compact toolbar) and the loader, for the GitHub Pages demo
  const embedDir = path.join(DOCS, "embed");
  fs.mkdirSync(embedDir, { recursive: true });
  const embedHtml = insideDocs(path.join(embedDir, "checkout.html"));
  runCli(["interactive", SPEC, "-o", embedHtml, "--embed"]);
  report(embedHtml);
  const embedLoader = insideDocs(path.join(embedDir, "diagramsmith-embed.js"));
  fs.copyFileSync(path.join(ROOT, "skills/diagramsmith/tools/embed/diagramsmith-embed.js"), embedLoader);
  report(embedLoader);

  const puppeteer = (await import("puppeteer")).default;
  const browser = await puppeteer.launch({
    headless: true,
    executablePath: chrome,
    args: launchArgs(),
    defaultViewport: { ...VIEW, deviceScaleFactor: 1 },
  });
  try {
    const page = await openViewer(browser, html);

    // explorer.png: select the payment service, zoom in on it, then take the mouse away
    await page.evaluate(() => window.__ix.selectDrillNode());
    await wait(900);
    const panelOpen = await page.evaluate(() => document.getElementById("panel").classList.contains("open"));
    if (!panelOpen) fail("selecting the payment node did not open the detail panel");
    await page.click("#b-in");
    await wait(250);
    await page.click("#b-in");
    await wait(700);
    await page.mouse.move(30, VIEW.height - 30);
    await wait(400);
    await page.screenshot({ path: insideDocs(path.join(IMAGES, "explorer.png")) });
    report(path.join(IMAGES, "explorer.png"));
    await page.keyboard.press("Escape");
    await wait(400);

    // 4. the GIF: capture one frame per state, then hold each for a second
    const states = [];
    const snap = async (name) => {
      const file = path.join(BUILD, "states", `${name}.png`);
      await page.screenshot({ path: file });
      states.push(file);
      console.log(`  frame: ${name}`);
    };

    await page.click("#b-fit");
    await wait(600);
    await snap("01-start");

    // zoom in a little so the next states are readable at GIF size
    await page.click("#b-in");
    await wait(250);
    await page.click("#b-in");
    await wait(700);

    const checkout = await centreOf(page, '#stage .vhost:last-child [data-k="node"][data-id="checkout"]:not([data-lbl])');
    await page.mouse.move(checkout.x, checkout.y);
    await wait(700);
    await snap("02-hover");

    await page.mouse.click(checkout.x, checkout.y);
    await wait(900);
    await snap("03-panel");
    await page.keyboard.press("Escape");
    await wait(500);

    await page.click("#b-tour");
    await wait(1000);
    await snap("04-tour-step1");
    await page.click("#st-next");
    await wait(1000);
    await snap("05-tour-step2");
    await page.click("#st-next");
    await wait(1000);
    await snap("06-tour-step3");
    await page.keyboard.press("Escape");
    await wait(600);

    const badge = await centreOf(page, '.vhost:last-child .ix-badge[data-badge="drill"]');
    await page.mouse.click(badge.x, badge.y);
    await wait(1300);
    const depth = await page.evaluate(() => window.__ix.stack());
    if (depth !== 2) fail("clicking the payment drill badge did not open the nested diagram");
    await snap("07-drill");
    await page.keyboard.press("Escape");
    await wait(1000);
    await page.click("#b-fit");
    await wait(500);
    await page.click("#b-in");
    await wait(250);
    await page.click("#b-in");
    await wait(700);

    await page.select("#b-style", "clean");
    await wait(1100);
    await snap("08-style-clean");
    await page.select("#b-style", "blueprint");
    await wait(1100);
    await snap("09-style-blueprint");

    try {
      await writeGif(states);
    } finally {
      await page.close();
    }
  } finally {
    await browser.close();
  }

  // Only the finished media belongs in the repo, not the browser build or its frames.
  fs.rmSync(BUILD, { recursive: true, force: true });
}

const isMain = process.argv[1] && process.argv[1].endsWith("make_media.mjs");
if (isMain) {
  main().catch((err) => {
    console.error(`make_media: ${err.message}`);
    process.exit(1);
  });
}

export { GIF_LIMIT };
