// A PNG must show every label. Compares the ink of each label with the same chart drawn as SVG, on pixels.
// Every preset, light and dark, three times: DIAGRAMSMITH_PNG_FULL=1 node --test tests/png-labels.test.mjs (about 10 minutes)
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { findChrome, launchArgs } from "../skills/diagramsmith/tools/browser.mjs";
import { parseMermaid } from "../skills/diagramsmith/tools/mermaid.mjs";
import { PRESETS } from "../skills/diagramsmith/tools/styles.mjs";

const cli = process.env.DIAGRAMSMITH_CLI || fileURLToPath(new URL("../skills/diagramsmith/tools/diagram.mjs", import.meta.url));
const tools = new URL("../skills/diagramsmith/tools/node_modules/", import.meta.url);
const found = (name) => [new URL("../node_modules/", import.meta.url), tools].map((dir) => new URL(name, dir)).find((url) => fs.existsSync(url));
const puppeteerUrl = found("puppeteer-core/lib/puppeteer/puppeteer-core.js");
const skip = !puppeteerUrl || !found("@excalidraw/utils/") || !found("@dagrejs/dagre/") ? "local packages are missing"
  : !findChrome() && "no Chrome or Edge";
const full = process.env.DIAGRAMSMITH_PNG_FULL === "1";

const LABELS = ["Label one", "中文 日本語 한국어", "Привет мир", "Ελληνικά", "Zażółć gęślą", "İstanbul ışık", "مرحبا بالعالم", "😀 emoji text"];
const chart = (red) => "flowchart LR\n" + LABELS.map((label, i) => `n${i}["${label}"]`).join("\n") + "\nn0 --> n1 --> n2 --> n3\nn4 --> n5 --> n6 --> n7\n"
  + red.map((i) => `style n${i} fill:red\n`).join("");
const CHARTS = { "no outline": chart([]), "one outline": chart([0]), "all outlined": chart(LABELS.map((_, i) => i)) };

function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args]);
    let err = "";
    child.stderr.on("data", (d) => (err += d));
    child.stdout.resume();
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${args.join(" ")}: exit ${code} ${err}`))));
  });
}

/** The PNG that MCP render_diagram returns. */
function mcpPng(spec, outDir) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, "mcp"], { env: { ...process.env, DIAGRAMSMITH_OUT: outDir }, cwd: outDir });
    let out = "";
    child.on("error", reject);
    child.on("close", () => reject(new Error("mcp closed without an answer: " + out.slice(0, 500))));
    child.stdout.on("data", (d) => {
      out += d;
      for (const line of out.split("\n").slice(0, -1)) {
        const message = line.trim() && JSON.parse(line);
        if (message?.id !== 2) continue;
        child.removeAllListeners("close").kill();
        const image = message.result?.content?.find((c) => c.type === "image");
        return image ? resolve(Buffer.from(image.data, "base64")) : reject(new Error(JSON.stringify(message)));
      }
    });
    const send = (message) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
    send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
    send({ method: "notifications/initialized" });
    send({ id: 2, method: "tools/call", params: { name: "render_diagram", arguments: { spec, name: "labels" } } });
  });
}

/** Pixels in the colour of each label's text, in the drawn SVG and in the PNG (both at scale 2). */
async function labelInk(browser, svg, png) {
  const page = await browser.newPage();
  try {
    const [, width, height] = /<svg[^>]* width="([\d.]+)" height="([\d.]+)"/.exec(svg);
    await page.setViewport({ width: Math.ceil(width), height: Math.ceil(height), deviceScaleFactor: 2 });
    await page.setContent(`<style>body{margin:0}svg{display:block}</style>${svg}`);
    await page.evaluate(async () => {
      await Promise.all([...document.fonts].map((font) => font.load()));
      await document.fonts.ready;
    });
    const drawn = await page.screenshot({ encoding: "base64" });
    return await page.evaluate(async (drawn, png) => {
      const pixels = async (data) => {
        const image = new Image();
        image.src = "data:image/png;base64," + data;
        await image.decode();
        const context = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height }).getContext("2d");
        context.drawImage(image, 0, 0);
        return context;
      };
      const [a, b] = [await pixels(drawn), await pixels(png)];
      return [...document.querySelectorAll("svg text")].map((text) => {
        const box = text.getBoundingClientRect();
        const ink = getComputedStyle(text).fill.match(/\d+/g).map(Number);
        const count = (context) => {
          const { data } = context.getImageData(box.x * 2, box.y * 2, Math.ceil(box.width * 2), Math.ceil(box.height * 2));
          let n = 0;
          for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i] - ink[0]) + Math.abs(data[i + 1] - ink[1]) + Math.abs(data[i + 2] - ink[2]) < 60) n++;
          return n;
        };
        return { label: text.textContent, svg: count(a), png: count(b) };
      });
    }, drawn, png.toString("base64"));
  } finally {
    await page.close();
  }
}

function assertLabels(ink, where) {
  for (const label of LABELS) assert.ok(ink.some((x) => x.label === label), `${where}: ${label} is not in the SVG`);
  for (const { label, svg, png } of ink) {
    assert.ok(svg > 40, `${where}: ${label} has no ink in the SVG (${svg})`);
    assert.ok(png > svg * 0.6 && png < svg * 1.6, `${where}: ${label} has ${png} ink pixels in the PNG, ${svg} in the SVG`);
  }
}

test("PNG shows every label, with and without outlined ones, in every script", { skip, timeout: 1_800_000 }, async (t) => {
  const puppeteer = (await import(puppeteerUrl)).default;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ds-png-"));
  const browser = await puppeteer.launch({ executablePath: findChrome(), args: launchArgs(), headless: true });
  t.after(async () => { await browser.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const file = (name) => path.join(dir, name);
  let compared = 0;
  for (const preset of full ? Object.keys(PRESETS) : ["sketch"]) {
    for (const dark of [false, true]) {
      for (const [name, source] of Object.entries(CHARTS)) {
        if (!full && name === "all outlined") continue;
        const where = `${preset} ${dark ? "dark" : "light"}, ${name}`;
        const flags = ["--preset", preset, ...(dark ? ["--dark"] : [])];
        fs.writeFileSync(file("chart.mmd"), source);
        await run(["excalidraw", file("chart.mmd"), "-o", file("chart.svg"), ...flags]);
        for (let i = 0; i < (full ? 3 : 1); i++) {
          await run(["excalidraw", file("chart.mmd"), "-o", file("chart.png"), "--scale", "2", ...flags]);
          assertLabels(await labelInk(browser, fs.readFileSync(file("chart.svg"), "utf8"), fs.readFileSync(file("chart.png"))), where);
          compared += LABELS.length;
        }
      }
    }
  }
  const spec = parseMermaid(CHARTS["one outline"]);
  fs.writeFileSync(file("mcp.json"), JSON.stringify(spec));
  await run(["excalidraw", file("mcp.json"), "-o", file("mcp.svg")]);
  assertLabels(await labelInk(browser, fs.readFileSync(file("mcp.svg"), "utf8"), await mcpPng(spec, dir)), "mcp");
  t.diagnostic(`${compared + LABELS.length} labels compared`);
});

test("png: a font size given as text, and text elements without text or size, do not stop the export", { skip }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "diagramsmith-odd-"));
  try {
    const draw = async (name, data) => {
      const file = path.join(dir, name);
      fs.writeFileSync(file, JSON.stringify(data));
      await run(["excalidraw", file, "-o", file + ".png"]);
      return fs.readFileSync(file + ".png").readUInt32BE(16); // width; run() already fails on any other exit code
    };
    const spec = (fontSize) => ({ preset: "playful", nodes: [{ id: "a", label: "Failed", color: "red", fontSize }, { id: "b" }], edges: [{ from: "a", to: "b" }] });
    assert.equal(await draw("text.json", spec("24")), await draw("number.json", spec(24)));
    const text = (over) => ({ id: "t", type: "text", x: 20, y: 20, width: 90, height: 25, text: "Hello", fontSize: 20, fontFamily: 5, ...over });
    const box = { id: "r", type: "rectangle", x: 0, y: 0, width: 200, height: 100 };
    for (const [i, over] of [{ text: undefined }, { text: null }, { text: 42 }, { width: 0, height: 0 }].entries()) {
      await draw(`scene${i}.excalidraw`, { type: "excalidraw", version: 2, elements: [box, text(over)] });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
