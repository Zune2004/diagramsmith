import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { findChrome, launchArgs } from "../skills/diagramsmith/tools/browser.mjs";

const CLI = fileURLToPath(new URL("../skills/diagramsmith/tools/diagram.mjs", import.meta.url));
const requireFromTools = createRequire(CLI);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "ds-viewer-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PAGES = {
  single: path.join(TMP, "single.html"),
  nested: path.join(TMP, "nested.html"),
  darkDefault: path.join(TMP, "dark-default.html"),
  markdown: path.join(TMP, "markdown.html"),
};

let browser;

function buildHtml(spec, outPath, extraArgs = []) {
  const specPath = outPath.replace(/\.html$/, ".spec.json");
  fs.writeFileSync(specPath, JSON.stringify(spec, null, 2));
  const r = spawnSync(process.execPath, [CLI, "interactive", specPath, "-o", outPath, ...extraArgs], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  assert.equal(r.status, 0, `CLI failed for ${outPath}: ${r.stdout}\n${r.stderr}`);
}

before(async () => {
  buildHtml(
    {
      title: "Single Steps",
      direction: "TB",
      nodes: [
        { id: "a", label: "Alpha" },
        { id: "b", label: "Beta" },
        { id: "c", label: "Gamma" },
      ],
      edges: [
        { from: "a", to: "b", label: "step1" },
        { from: "b", to: "c", label: "step2" },
      ],
      steps: [
        { title: "Step One", text: "Start at Alpha", nodes: ["a"], edges: [] },
        { title: "Step Two", text: "Move to Beta", nodes: ["a", "b"], edges: [["a", "b"]] },
        { title: "Step Three", text: "Finish at Gamma", nodes: ["b", "c"], edges: [["b", "c"]] },
      ],
    },
    PAGES.single
  );

  buildHtml(
    {
      title: "System Map",
      direction: "TB",
      nodes: [
        {
          id: "web",
          label: "Web App",
          color: "blue",
          detail: "Use `**not bold**` or `[raw](https://example.com)`.\n\nLink: [Test](https://example.com/**foo**)",
        },
        {
          id: "api",
          label: "API\n(FastAPI)",
          color: "violet",
          drill: {
            title: "API Internals",
            nodes: [
              { id: "router", label: "Router" },
              { id: "auth", label: "Auth" },
            ],
            edges: [{ from: "router", to: "auth", label: "check" }],
          },
        },
        { id: "z1", label: "Worker One", color: "teal" },
        { id: "z2", label: "Worker Two", color: "teal" },
        { id: "z3", label: "Worker Three", color: "teal" },
        { id: "db", label: "Postgres", shape: "ellipse", color: "green" },
      ],
      edges: [
        { from: "web", to: "api", label: "HTTPS" },
        { from: "api", to: "z1", label: "enqueue" },
        { from: "z1", to: "z2" },
        { from: "z2", to: "z3" },
        { from: "z3", to: "db", label: "SQL" },
      ],
      groups: [
        { id: "workers", label: "Worker Pool", nodes: ["z1", "z2", "z3"], color: "teal", collapsed: true, detail: "Background workers" },
      ],
      steps: [
        { title: "Ingress", text: "Browser calls API", nodes: ["web"], edges: [] },
        { title: "Storage", text: "Writes to Postgres", nodes: ["db"], edges: [] },
      ],
    },
    PAGES.nested,
    ["--styles", "sketch,corporate"]
  );

  buildHtml(
    {
      title: "Dark Default",
      nodes: [{ id: "a", label: "One" }, { id: "b", label: "Two" }],
      edges: [{ from: "a", to: "b" }],
    },
    PAGES.darkDefault,
    ["--dark"]
  );

  buildHtml(
    {
      title: "Markdown",
      nodes: [{ id: "m", label: "M", detail: "**bold with `a_b`** and [**docs**](https://example.com/x) and 5 < 6 & `<b>`" }],
    },
    PAGES.markdown
  );

  const puppeteer = requireFromTools("puppeteer-core");
  const chrome = findChrome();
  assert.ok(chrome, "Chrome or Edge must be available");
  browser = await puppeteer.launch({ headless: true, executablePath: chrome, args: launchArgs() });
});

after(async () => {
  if (browser) await browser.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

async function openPage(filePath, hash = "", viewport = { width: 1280, height: 800 }, media = []) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  if (media.length) await page.emulateMediaFeatures(media);
  await page.goto(pathToFileURL(filePath).href + hash);
  await page.waitForFunction("window.__ix && window.__ix.ready", { timeout: 20000 });
  return page;
}

test("single-diagram #step=1 deep link opens the step bar with step dots and arrow-key navigation", async () => {
  const page = await openPage(PAGES.single, "#step=1");
  try {
    const s = await page.evaluate(() => ({
      show: document.getElementById("stepbar").classList.contains("show"),
      pressed: document.getElementById("b-steps").getAttribute("aria-pressed"),
      dots: document.querySelectorAll("#st-dots button").length,
      activeDot: [...document.querySelectorAll("#st-dots button")].findIndex((b) => b.classList.contains("on")),
    }));
    assert.equal(s.show, true, "#stepbar should be visible when opened with #step=1");
    assert.equal(s.pressed, "true", "#b-steps should have aria-pressed=true");
    assert.equal(s.dots, 3, "#st-dots should render all 3 step dots");
    assert.equal(s.activeDot, 1, "the second step dot should be active");

    await page.keyboard.press("ArrowRight");
    await sleep(100);
    assert.equal(await page.evaluate(() => window.__ix.info().step), 2, "ArrowRight should advance to step 2");
  } finally {
    await page.close();
  }
});

test("search with a folded zone matches its collapsed node and navigates on Enter", async () => {
  const page = await openPage(PAGES.nested);
  try {
    // Searching for a node inside the folded zone should not leave every visible node dimmed and dead on Enter
    await page.type("#q", "Worker One");
    await sleep(100);
    const hiddenHit = await page.evaluate(() => ({
      qn: document.getElementById("qn").textContent,
      undimmed: document.querySelectorAll('#stage .vhost:last-child [data-k="node"]:not([data-lbl]):not(.ix-dim)').length,
    }));
    assert.ok(hiddenHit.qn.includes("found"), `expected match count, got "${hiddenHit.qn}"`);
    assert.ok(hiddenHit.undimmed >= 1, "expected at least the host zone node to remain highlighted instead of dimming all nodes");

    await page.keyboard.press("Enter");
    await sleep(150);
    assert.equal(
      await page.evaluate(() => document.getElementById("panel").classList.contains("open")),
      true,
      "pressing Enter on a search match inside a folded zone should select/open details"
    );
  } finally {
    await page.close();
  }
});

test("hashchange back to empty hash or stripped params resets diagram, selection, and style", async () => {
  const page = await openPage(PAGES.nested, "#doc=d1&style=corporate&select=router");
  try {
    await sleep(300);
    assert.equal(await page.evaluate(() => window.__ix.info().doc), "d1");
    assert.equal(await page.evaluate(() => document.getElementById("panel").classList.contains("open")), true);

    await page.evaluate(() => { location.hash = "#doc=d1"; });
    await sleep(150);
    assert.equal(
      await page.evaluate(() => document.getElementById("panel").classList.contains("open")),
      false,
      "removing select from the hash should close the details panel"
    );
    assert.equal(
      await page.evaluate(() => window.__ix.info().style),
      "sketch",
      "removing style from the hash should restore the default style"
    );

    await page.evaluate(() => { location.hash = ""; });
    await sleep(450);
    assert.equal(
      await page.evaluate(() => window.__ix.info().doc),
      "d0",
      "clearing the hash should return to the root diagram"
    );
  } finally {
    await page.close();
  }
});

test("Export dropdown stays inside a 360px viewport instead of clipping off the left edge", async () => {
  const page = await openPage(PAGES.nested, "#doc=d1", { width: 360, height: 640 });
  try {
    await sleep(400);
    await page.click("#exp summary");
    await sleep(100);
    const rect = await page.evaluate(() => document.querySelector("#exp .menu").getBoundingClientRect().toJSON());
    assert.ok(rect.left >= 0, `Export menu clipped off the left edge: left=${rect.left}`);
    assert.ok(rect.right <= 360, `Export menu clipped off the right edge: right=${rect.right}`);
  } finally {
    await page.close();
  }
});

test("advancing to the next step or entering Presenter mode clears node selection so step nodes are highlighted", async () => {
  const page = await openPage(PAGES.single);
  try {
    await page.click("#b-steps");
    await sleep(200);
    // Select node "a" (Step One's node) while step mode is active
    await page.evaluate(() => {
      const n = document.querySelector('#stage .vhost:last-child [data-k="node"][data-id="a"]:not([data-lbl])');
      n.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await sleep(150);
    assert.equal(await page.evaluate(() => document.getElementById("panel").classList.contains("open")), true);

    // Advance to Step Three (nodes b -> c; node a should now be dimmed, c should not be dimmed)
    await page.click("#st-next");
    await sleep(150);
    await page.click("#st-next");
    await sleep(200);
    const stepState = await page.evaluate(() => ({
      step: window.__ix.info().step,
      cDimmed: document.querySelector('#stage .vhost:last-child [data-k="node"][data-id="c"]:not([data-lbl])').classList.contains("ix-dim"),
      selCount: document.querySelectorAll("#stage .vhost:last-child .ix-sel").length,
    }));
    assert.equal(stepState.step, 2);
    assert.equal(stepState.selCount, 0, "advancing steps should clear node selection");
    assert.equal(stepState.cDimmed, false, "Step Three's node Gamma must not stay dimmed by an earlier selection");
  } finally {
    await page.close();
  }
});

test("detail Markdown keeps inline code literal and does not inject <strong> into code spans or URLs", async () => {
  const page = await openPage(PAGES.nested);
  try {
    await page.evaluate(() => {
      const n = document.querySelector('#stage .vhost:last-child [data-k="node"][data-id="web"]:not([data-lbl])');
      n.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await sleep(150);
    const res = await page.evaluate(() => ({
      codes: [...document.querySelectorAll("#p-body code")].map((c) => c.innerHTML),
      hrefs: [...document.querySelectorAll("#p-body a")].map((a) => a.getAttribute("href")),
    }));
    assert.equal(res.codes[0], "**not bold**", `inline code must stay literal, got ${res.codes[0]}`);
    assert.equal(res.codes[1], "[raw](https://example.com)", `inline code must not render links, got ${res.codes[1]}`);
    assert.equal(res.hrefs[0], "https://example.com/**foo**", `URL must not get <strong> tags, got ${res.hrefs[0]}`);
  } finally {
    await page.close();
  }
});

test("toggling from --dark to light mode persists across page reload", async () => {
  const page = await openPage(PAGES.darkDefault);
  try {
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
    await page.click("#b-theme");
    await sleep(50);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light");

    await page.reload();
    await page.waitForFunction("window.__ix && window.__ix.ready", { timeout: 20000 });
    assert.equal(
      await page.evaluate(() => document.documentElement.dataset.theme),
      "light",
      "user's light theme choice saved in localStorage should persist after reload"
    );
  } finally {
    await page.close();
  }
});

test("minimap viewport indicator stays synchronized immediately after expanding a folded zone", async () => {
  const page = await openPage(PAGES.nested, "", { width: 1280, height: 800 }, [{ name: "prefers-reduced-motion", value: "reduce" }]);
  try {
    await page.keyboard.press("ArrowRight");
    await sleep(50);
    await page.click("#b-zones");
    await sleep(100);
    const immediate = await page.evaluate(() => {
      const mini = document.getElementById("mini").getBoundingClientRect();
      const vp = document.getElementById("mini-vp").getBoundingClientRect();
      return { w: vp.width, h: vp.height, l: vp.left - mini.left, t: vp.top - mini.top };
    });
    // Trigger a tiny pan round-trip to force updateMini() with the updated miniScale
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    await sleep(50);
    const synced = await page.evaluate(() => {
      const mini = document.getElementById("mini").getBoundingClientRect();
      const vp = document.getElementById("mini-vp").getBoundingClientRect();
      return { w: vp.width, h: vp.height, l: vp.left - mini.left, t: vp.top - mini.top };
    });
    assert.ok(
      Math.abs(immediate.w - synced.w) < 1 && Math.abs(immediate.h - synced.h) < 1,
      `minimap viewport size was stale right after expanding zone (${immediate.w}x${immediate.h} vs actual ${synced.w}x${synced.h})`
    );
  } finally {
    await page.close();
  }
});

const isOpen = (page) => page.evaluate(() => document.getElementById("panel").classList.contains("open"));
const info = (page) => page.evaluate(() => window.__ix.info());

test("search finds a folded zone by its own label", async () => {
  const page = await openPage(PAGES.nested);
  try {
    await page.type("#q", "Worker Pool");
    await sleep(100);
    assert.match(await page.evaluate(() => document.getElementById("qn").textContent), /^1 found/);
    await page.keyboard.press("Enter");
    await sleep(150);
    assert.equal(await isOpen(page), true);
  } finally {
    await page.close();
  }
});

test("entering Presenter mode clears a node selection", async () => {
  const page = await openPage(PAGES.single);
  try {
    await page.click("#b-steps");
    await sleep(200);
    await page.evaluate(() => document.querySelector('#stage .vhost:last-child [data-k="node"][data-id="a"]:not([data-lbl])').dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await sleep(150);
    assert.equal(await isOpen(page), true);
    await page.click("#b-present");
    await sleep(600);
    assert.equal(await page.evaluate(() => document.querySelectorAll("#stage .vhost:last-child .ix-sel").length), 0);
  } finally {
    await page.close();
  }
});

test("a plain reload keeps the style the visitor picked", async () => {
  const page = await openPage(PAGES.nested);
  try {
    await page.select("#b-style", "corporate");
    await page.goto("about:blank");
    await page.goto(pathToFileURL(PAGES.nested).href);
    await page.waitForFunction("window.__ix && window.__ix.ready", { timeout: 20000 });
    assert.equal((await info(page)).style, "corporate");
  } finally {
    await page.evaluate(() => localStorage.clear());
    await page.close();
  }
});

test("a hash that is not an explorer link leaves the view alone", async () => {
  const page = await openPage(PAGES.nested, "#doc=d1&select=router");
  try {
    await sleep(300);
    await page.evaluate(() => { location.hash = "#some-anchor"; });
    await sleep(300);
    assert.equal((await info(page)).doc, "d1");
    assert.equal(await isOpen(page), true);
  } finally {
    await page.close();
  }
});

test("markdown outside code still renders bold, code and links together", async () => {
  const page = await openPage(PAGES.markdown);
  try {
    await page.evaluate(() => document.querySelector('#stage .vhost:last-child [data-k="node"][data-id="m"]:not([data-lbl])').dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await sleep(150);
    const html = await page.evaluate(() => document.getElementById("p-body").innerHTML);
    assert.match(html, /<strong>bold with <code>a_b<\/code><\/strong>/);
    assert.match(html, /<a [^>]*href="https:\/\/example\.com\/x"[^>]*><strong>docs<\/strong><\/a>/);
    assert.match(html, /5 &lt; 6 &amp; <code>&lt;b&gt;<\/code>/);
    assert.ok(!html.includes("<b>"));
  } finally {
    await page.close();
  }
});

test("Space on a focused box opens it without starting the tour's autoplay", async () => {
  const page = await openPage(PAGES.single);
  try {
    await page.click("#b-steps");
    await sleep(200);
    await page.evaluate(() => document.querySelector('#stage .vhost:last-child [data-k="node"][data-id="b"]:not([data-lbl])').focus());
    await page.keyboard.press("Space");
    await sleep(100);
    assert.equal(await isOpen(page), true);
    assert.equal(await page.evaluate(() => document.getElementById("st-play").textContent), "Play");
  } finally {
    await page.close();
  }
});

test("typing in the style menu does not trigger page shortcuts", async () => {
  const page = await openPage(PAGES.nested);
  try {
    const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
    const before = await theme();
    await page.focus("#b-style");
    await page.keyboard.press("d");
    assert.equal(await theme(), before);
  } finally {
    await page.close();
  }
});
