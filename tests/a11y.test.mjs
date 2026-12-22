import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { createRequire } from "node:module"; import { pathToFileURL } from "node:url";
import { findChrome, launchArgs } from "../skills/diagramsmith/tools/browser.mjs";

const ROOT = path.resolve(".");
const CLI = path.join(ROOT, "skills", "diagramsmith", "tools", "diagram.mjs");
const DEMO = path.join(ROOT, "skills", "diagramsmith", "tools", "examples", "interactive-demo.json");
const requireFromTools = createRequire(CLI);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "ds-a11y-"));
const PAGE = path.join(TMP, "demo.html");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let browser;

before(async () => {
  const r = spawnSync(process.execPath, [CLI, "interactive", DEMO, "-o", PAGE], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  assert.equal(r.status, 0, `CLI failed: ${r.stdout}\n${r.stderr}`);
  const puppeteer = requireFromTools("puppeteer-core");
  const chrome = findChrome();
  assert.ok(chrome, "Chrome or Edge must be available");
  browser = await puppeteer.launch({ headless: true, executablePath: chrome, args: launchArgs() });
});
after(async () => { if (browser) await browser.close(); fs.rmSync(TMP, { recursive: true, force: true }); });

async function open(media = []) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  if (media.length) await page.emulateMediaFeatures(media);
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console.error: ${m.text()}`));
  await page.goto(pathToFileURL(PAGE).href);
  await page.waitForFunction("window.__ix && window.__ix.ready", { timeout: 30000 });
  return { page, errors };
}
async function withPage(fn, media = []) {
  const { page, errors } = await open(media);
  try { await fn(page); assert.deepEqual(errors, []); } finally { await page.close(); }
}

test("Escape closes the help overlay and returns focus to #b-help", () =>
  withPage(async (page) => {
    await page.click("#b-help");
    await page.focus("#h-close");
    assert.equal(await page.evaluate(() => document.getElementById("help").hidden), false, "help overlay should be open");
    await page.keyboard.press("Escape");
    const a = await page.evaluate(() => ({ hidden: document.getElementById("help").hidden, active: document.activeElement.id }));
    assert.equal(a.hidden, true, "Escape did not close the help overlay");
    assert.equal(a.active, "b-help", "focus did not return to the help button");
  }));

test("Escape closes the contents drawer and returns focus to #b-toc", () =>
  withPage(async (page) => {
    if (!(await page.evaluate(() => document.documentElement.classList.contains("toc-open")))) await page.click("#b-toc");
    await page.focus("#toc-close");
    await page.keyboard.press("Escape");
    const a = await page.evaluate(() => ({ open: document.documentElement.classList.contains("toc-open"), ariaHidden: document.getElementById("toc").getAttribute("aria-hidden"), active: document.activeElement.id }));
    assert.equal(a.open, false, "Escape did not close the contents drawer");
    assert.equal(a.ariaHidden, "true");
    assert.equal(a.active, "b-toc", "focus did not return to the Contents button");
  }));

test("Escape closes the Export menu and returns focus to its summary", () =>
  withPage(async (page) => {
    await page.focus("#exp summary");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.getElementById("exp").open, { timeout: 5000 });
    await page.focus('#exp .menu button[data-exp="svg"]');
    await page.keyboard.press("Escape");
    const a = await page.evaluate(() => ({ open: document.getElementById("exp").open, isSummary: document.activeElement === document.querySelector("#exp summary") }));
    assert.equal(a.open, false, "Escape did not close the Export menu");
    assert.equal(a.isSummary, true, "focus did not return to the Export summary");
  }));

test("selecting a node leaves #p-body with aria-live=polite", () =>
  withPage(async (page) => {
    const s = await page.evaluate(() => {
      window.__ix.selectDrillNode();
      const body = document.getElementById("p-body");
      return { open: document.getElementById("panel").classList.contains("open"), textLen: body.textContent.length, live: body.getAttribute("aria-live") };
    });
    assert.equal(s.open, true, "selecting a node should open the details panel");
    assert.ok(s.textLen > 0, "details body should have text after selecting a node");
    assert.equal(s.live, "polite", "#p-body must have aria-live=polite");
  }));

test("prefers-reduced-motion stops transitions and looping animations", () =>
  withPage(async (page) => {
    await page.click("#b-flow");
    const s = await page.evaluate(() => {
      const lines = [...document.querySelectorAll(".ix-flowline, .ix-ring")].map((el) => {
        const cs = getComputedStyle(el);
        return { cls: el.getAttribute("class"), name: cs.animationName, duration: cs.animationDuration, display: cs.display };
      });
      return {
        panelTransition: getComputedStyle(document.querySelector("#panel")).transitionDuration,
        flowCount: document.querySelectorAll(".ix-flowline").length,
        running: lines.filter((l) => l.display !== "none" && l.name !== "none" && parseFloat(l.duration) > 0),
        lines,
      };
    });
    assert.ok(s.flowCount > 0, "expected flow lines to exist");
    for (const d of s.panelTransition.split(",")) assert.equal(parseFloat(d), 0, `#panel still transitions (${s.panelTransition})`);
    for (const l of s.lines) assert.ok(l.name === "none" || parseFloat(l.duration) === 0, `${l.cls} still animates (${l.name} ${l.duration})`);
    assert.deepEqual(s.running, [], "a flow line or drill ring is still animating");
  }, [{ name: "prefers-reduced-motion", value: "reduce" }]));

test("breadcrumb and step-dot hit targets reach 24x24", () =>
  withPage(async (page) => {
    await page.evaluate(() => document.getElementById("b-steps").click());
    await page.waitForFunction(() => document.querySelectorAll("#st-dots button").length > 0, { timeout: 10000 });
    // wait until the bar has finished sliding in (same position on two polls, inside the viewport); a fixed sleep was too short on slow CI runners
    await page.waitForFunction(() => { const r = document.querySelector("#st-dots button").getBoundingClientRect(), same = window.__dotTop === r.top; window.__dotTop = r.top; return same && r.top >= 0 && r.bottom <= innerHeight; }, { polling: 100, timeout: 10000 });
    const dots = await page.evaluate(() => [...document.querySelectorAll("#st-dots button")].map((b) => {
      const r = b.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      return { label: b.getAttribute("aria-label"), centre: document.elementFromPoint(cx, cy) === b, above: document.elementFromPoint(cx, cy - 8) === b, below: document.elementFromPoint(cx, cy + 8) === b };
    }));
    assert.ok(dots.length > 0, "expected step dots");
    for (const d of dots) {
      assert.equal(d.centre, true, `${d.label}: centre is not the dot`);
      assert.equal(d.above, true, `${d.label}: 8px above centre is outside the hit area`);
      assert.equal(d.below, true, `${d.label}: 8px below centre is outside the hit area`);
    }
    await page.evaluate(() => document.getElementById("b-steps").click());
    await sleep(100);
    await page.evaluate(() => document.querySelector('#stage .vhost .ix-badge[data-badge="drill"]').dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await page.waitForFunction("window.__ix.stack() === 2", { timeout: 10000 });
    await sleep(100);
    const crumbs = await page.evaluate(() => [...document.querySelectorAll("#crumbs button")].map((b) => { const r = b.getBoundingClientRect(); return { label: b.textContent, w: r.width, h: r.height }; }));
    assert.ok(crumbs.length >= 1, "expected a breadcrumb button after drilling in");
    for (const c of crumbs) {
      assert.ok(c.w >= 24, `breadcrumb "${c.label}" is ${c.w}px wide (< 24)`);
      assert.ok(c.h >= 24, `breadcrumb "${c.label}" is ${c.h}px tall (< 24)`);
    }
  }));
