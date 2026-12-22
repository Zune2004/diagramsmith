import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { findChrome, launchArgs } from "../skills/diagramsmith/tools/browser.mjs";

const ROOT = path.resolve(".");
const CLI = path.join(ROOT, "skills", "diagramsmith", "tools", "diagram.mjs");
const SPEC = path.join(ROOT, "docs", "demo", "checkout-platform.json");
const LOADER = path.join(ROOT, "skills", "diagramsmith", "tools", "embed", "diagramsmith-embed.js");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "ds-embed-test-"));
const requireFromTools = createRequire(CLI);

const files = {
  embed: path.join(TMP, "checkout-embed.html"),
  all: path.join(TMP, "checkout-all.html"),
  outline: path.join(TMP, "tiny.html"),
  none: path.join(TMP, "tiny-none.html"),
  page: path.join(TMP, "loader-page.html"),
};

const OUTLINE_SPEC = {
  title: "Outline Demo",
  nodes: [
    { id: "gw", label: "Gateway", detail: "Routes traffic" },
    {
      id: "pay",
      label: "Payments",
      detail: "Charges cards",
      drill: { title: "Payment internals", nodes: [{ id: "stripe", label: "Stripe adapter", detail: "Talks to Stripe" }], edges: [] },
    },
    { id: "evil", label: "<img src=x onerror=alert(1)>", detail: "hostile label" },
  ],
  edges: [{ from: "gw", to: "pay", label: "charge" }],
  steps: [
    { title: "First step", text: "Start at the gateway", nodes: ["gw"] },
    { title: "Second step", text: "Then payments", nodes: ["pay"] },
  ],
};

let browser;

function runCli(args) {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  assert.equal(r.status, 0, `CLI failed: ${args.join(" ")}\n${r.stdout}\n${r.stderr}`);
  return r;
}

before(async () => {
  const outlineSpec = path.join(TMP, "tiny-spec.json");
  fs.writeFileSync(outlineSpec, JSON.stringify(OUTLINE_SPEC));
  runCli(["interactive", SPEC, "-o", files.embed, "--embed"]);
  runCli(["interactive", SPEC, "-o", files.all, "--styles", "all"]);
  runCli(["interactive", outlineSpec, "-o", files.outline, "--embed"]);
  runCli(["interactive", outlineSpec, "-o", files.none, "--embed", "--toolbar", "none"]);
  fs.copyFileSync(LOADER, path.join(TMP, "diagramsmith-embed.js"));
  fs.writeFileSync(
    files.page,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>loader test</title></head><body>
<diagramsmith-explorer src="tiny.html" height="300" toolbar="min" theme="dark" title="First map"></diagramsmith-explorer>
<diagramsmith-explorer src="tiny.html" toolbar="none" theme="auto" title="Second map"></diagramsmith-explorer>
<script src="diagramsmith-embed.js"></script></body></html>`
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

async function open(url, viewport = { width: 1200, height: 800 }, colorScheme = null) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  if (colorScheme) await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: colorScheme }]);
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console.error: ${m.text()}`));
  await page.goto(url);
  return { page, errors };
}

const visible = (id) =>
  `(() => { const e = document.getElementById(${JSON.stringify(id)}); if (!e) return false;
    return !e.hidden && getComputedStyle(e).display !== "none" && e.getBoundingClientRect().width > 0; })()`;

async function frameSrcFor(cases) {
  const { page } = await open(pathToFileURL(files.page).href);
  try {
    return await page.evaluate(
      (cases) =>
        cases.map(({ src, attrs }) => {
          const el = document.createElement("diagramsmith-explorer");
          el.setAttribute("src", src);
          for (const [name, value] of Object.entries(attrs || {})) el.setAttribute(name, value);
          document.body.appendChild(el);
          const out = el.shadowRoot.querySelector("iframe").getAttribute("src");
          el.remove();
          return out;
        }),
      cases
    );
  } finally {
    await page.close();
  }
}

test("interactive --embed writes one style, a min toolbar and at most 40% of the --styles all size", async () => {
  const embedSize = fs.statSync(files.embed).size;
  const allSize = fs.statSync(files.all).size;
  assert.ok(embedSize <= allSize * 0.4, `embed is ${embedSize} bytes, more than 40% of the all-styles ${allSize} bytes`);

  const { page, errors } = await open(pathToFileURL(files.embed).href);
  try {
    await page.waitForFunction("window.__ix && window.__ix.ready", { timeout: 20000 });
    const info = await page.evaluate(() => window.__ix.info());
    assert.deepEqual(info.styles, ["sketch"]);
    assert.equal(info.toc, false, "the Contents drawer must not auto-open in an embed");
    assert.equal(await page.evaluate(() => document.documentElement.dataset.toolbar), "min");
    assert.equal(await page.evaluate(visible("b-fit")), true);
    assert.equal(await page.evaluate(visible("b-in")), true);
    assert.equal(await page.evaluate(visible("b-out")), true);
    assert.equal(await page.evaluate(visible("b-fullscreen")), true);
    assert.equal(await page.evaluate(visible("b-fullview")), false, "no Open full view link without --full-url");
    assert.equal(await page.evaluate(visible("q")), false, "search belongs to the full toolbar, not the min one");
    assert.equal(await page.evaluate(visible("b-map")), false);
    assert.equal(await page.evaluate(() => document.getElementById("bar").hidden), false);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

test("--toolbar none hides the toolbar", async () => {
  const { page, errors } = await open(pathToFileURL(files.none).href);
  try {
    await page.waitForFunction("window.__ix && window.__ix.ready", { timeout: 20000 });
    assert.equal(await page.evaluate(visible("bar")), false);
    assert.equal(await page.evaluate(() => document.getElementById("bar").hidden), true);
    assert.equal(await page.evaluate(() => window.__ix.info().toc), false);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

test("URL parameters override toolbar and theme, and bad values are ignored without errors", async () => {
  const url = pathToFileURL(files.embed).href;
  const dark = await open(url + "?toolbar=none&theme=dark");
  try {
    await dark.page.waitForFunction("window.__ix && window.__ix.ready", { timeout: 20000 });
    assert.equal(await dark.page.evaluate(() => document.documentElement.dataset.toolbar), "none");
    assert.equal(await dark.page.evaluate(visible("bar")), false);
    assert.equal(await dark.page.evaluate(() => document.documentElement.dataset.theme), "dark");
    assert.deepEqual(dark.errors, []);
  } finally {
    await dark.page.close();
  }

  const bad = await open(url + "?toolbar=bogus&theme=pink&tour=0");
  try {
    await bad.page.waitForFunction("window.__ix && window.__ix.ready", { timeout: 20000 });
    assert.equal(await bad.page.evaluate(() => document.documentElement.dataset.toolbar), "min");
    assert.notEqual(await bad.page.evaluate(() => document.documentElement.dataset.theme), "pink");
    assert.equal(await bad.page.evaluate(visible("b-fit")), true);
    assert.deepEqual(bad.errors, []);
  } finally {
    await bad.page.close();
  }
});

test("the outline has every node label, detail text, the nested diagram list, edges and the steps in order", async () => {
  const html = fs.readFileSync(files.outline, "utf8");
  assert.ok(html.includes('<section id="ix-outline"'), "page must carry #ix-outline");
  assert.ok(html.includes("<h1>Outline Demo</h1>"));

  for (const text of ["Gateway", "Routes traffic", "Payments", "Charges cards", "Stripe adapter", "Talks to Stripe"]) {
    assert.ok(html.includes(text), `outline is missing ${JSON.stringify(text)}`);
  }
  assert.ok(html.includes("Gateway -&gt; Payments: charge"), "outline is missing the edge with its label");

  // the nested diagram sits inside the node's <li>, as a nested list
  assert.match(
    html,
    /<li><strong>Payments<\/strong><span>Charges cards<\/span><section>[\s\S]*?<h2>Payment internals<\/h2>[\s\S]*?Stripe adapter[\s\S]*?<\/section><\/li>/,
    "nested diagram must be a nested list inside the Payments node"
  );

  const first = html.indexOf("<li><strong>First step</strong> Start at the gateway</li>");
  const second = html.indexOf("<li><strong>Second step</strong> Then payments</li>");
  assert.ok(first > 0 && second > first, "steps must appear in order");
  assert.ok(html.indexOf("<ol>") < first, "steps must be an ordered list");

  // hostile label is text, never markup
  assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"));
  assert.equal(html.includes("<img src=x onerror=alert(1)>"), false);

  // once the viewer runs, the outline leaves the view but stays in the DOM
  const { page, errors } = await open(pathToFileURL(files.outline).href);
  try {
    await page.waitForFunction("window.__ix && window.__ix.ready", { timeout: 20000 });
    const state = await page.evaluate(() => {
      const el = document.getElementById("ix-outline");
      return { present: !!el, hidden: el.hidden, display: el ? getComputedStyle(el).display : "" };
    });
    assert.deepEqual(state, { present: true, hidden: true, display: "none" });
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

test("the loader leaves the page's own markup inside the element untouched (no hydration mismatch in React or Vue sites)", async () => {
  const pagePath = path.join(TMP, "hydrate.html");
  const inner = '<a href="tiny.html">Open the diagram</a>';
  fs.writeFileSync(pagePath, `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>hydrate</title></head><body>
<diagramsmith-explorer src="tiny.html" title="Map">${inner}</diagramsmith-explorer>
<script src="diagramsmith-embed.js"></script></body></html>`);
  const { page, errors } = await open(pathToFileURL(pagePath).href);
  try {
    await page.waitForFunction(() => document.querySelector("diagramsmith-explorer").shadowRoot?.querySelector("iframe"));
    const state = await page.evaluate(() => {
      const el = document.querySelector("diagramsmith-explorer");
      return { light: el.innerHTML, headStyles: document.head.querySelectorAll("style").length };
    });
    assert.equal(state.light, inner, "the element's own children must stay exactly as the page wrote them");
    assert.equal(state.headStyles, 0, "the loader must not add styles to the page");
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

test("frameSrc moves the options into the query and keeps a #hash deep link at the end", async () => {
  const [result] = await frameSrcFor([
    { src: "map.html#doc=d1", attrs: { toolbar: "min", theme: "dark", tour: "1" } },
  ]);
  assert.equal(result, "map.html?toolbar=min&fs=0&theme=dark&tour=1#doc=d1");
});

test("frameSrc keeps a hash at the end while replacing options in the src's query", async () => {
  const [result] = await frameSrcFor([
    { src: "map.html?toolbar=full&x=1#doc=d1", attrs: { toolbar: "min", theme: "dark" } },
  ]);
  assert.equal(result, "map.html?toolbar=min&x=1&fs=0&theme=dark#doc=d1");
});

test("frameSrc replaces the src's own toolbar and theme once and keeps its other params", async () => {
  const [result] = await frameSrcFor([
    { src: "map.html?toolbar=full&theme=light&x=1", attrs: { toolbar: "min", theme: "dark" } },
  ]);
  assert.equal(result, "map.html?toolbar=min&theme=dark&x=1&fs=0");
  const params = new URLSearchParams(result.slice(result.indexOf("?") + 1));
  assert.equal(params.get("toolbar"), "min");
  assert.equal(params.get("theme"), "dark");
  assert.equal(params.get("fs"), "0");
  assert.equal(params.get("x"), "1");
  assert.deepEqual([...params.keys()].sort(), ["fs", "theme", "toolbar", "x"]);
});

test("frameSrc gives map.html?, map.html?a=b& and a plain map.html each a single valid query", async () => {
  const results = await frameSrcFor([
    { src: "map.html?", attrs: { toolbar: "min" } },
    { src: "map.html?a=b&", attrs: { toolbar: "min" } },
    { src: "map.html", attrs: { toolbar: "min" } },
  ]);
  assert.deepEqual(results, [
    "map.html?toolbar=min&fs=0",
    "map.html?a=b&toolbar=min&fs=0",
    "map.html?toolbar=min&fs=0",
  ]);
  for (const result of results) {
    assert.equal(result.split("?").length, 2);
    assert.equal(result.split("&").includes(""), false);
  }
});

test("frameSrc keeps the src's existing theme when the loader has no theme", async () => {
  const [result] = await frameSrcFor([
    { src: "map.html?theme=light", attrs: { toolbar: "min" } },
  ]);
  assert.equal(result, "map.html?theme=light&toolbar=min&fs=0");
  const params = new URLSearchParams(result.slice(result.indexOf("?") + 1));
  assert.equal(params.get("theme"), "light");
  assert.equal([...params.keys()].filter((key) => key === "theme").length, 1);
});

test("frameSrc keeps the src's existing tour when the loader has no tour", async () => {
  const [result] = await frameSrcFor([
    { src: "map.html?tour=1", attrs: { toolbar: "min" } },
  ]);
  assert.equal(result, "map.html?tour=1&toolbar=min&fs=0");
});

test("the loader creates one sandboxed iframe per element with the right src and params, a title and a noscript link", async () => {
  const { page, errors } = await open(pathToFileURL(files.page).href);
  try {
    await page.waitForFunction(() => [...document.querySelectorAll("diagramsmith-explorer")].flatMap((e) => [...(e.shadowRoot?.querySelectorAll("iframe") || [])]).length === 2);
    const found = await page.evaluate(() =>
      [...document.querySelectorAll("diagramsmith-explorer")].map((el) => {
        const frame = el.shadowRoot.querySelector("iframe");
        const src = new URL(frame.getAttribute("src"), location.href);
        return {
          frameHeight: Math.round(frame.getBoundingClientRect().height),
          sandbox: frame.getAttribute("sandbox"),
          loading: frame.getAttribute("loading"),
          title: frame.getAttribute("title"),
          visibleTitle: el.shadowRoot.querySelector(".ds-embed-title")?.textContent,
          toolbar: src.searchParams.get("toolbar"),
          theme: src.searchParams.get("theme"),
          noscriptHref: el.shadowRoot.querySelector("noscript a")?.getAttribute("href") || "",
          noscriptText: el.shadowRoot.querySelector("noscript a")?.textContent || "",
        };
      })
    );

    assert.equal(found.length, 2);
    assert.equal(found[0].frameHeight, 300, "height=\"300\" gives a 300px frame, not 300px plus the 16:10 padding");
    for (const item of found) {
      assert.ok(item.sandbox.includes("allow-scripts"), "iframe must allow scripts");
      assert.ok(item.sandbox.includes("allow-popups"), "iframe must allow popups");
      assert.equal(item.sandbox.includes("allow-same-origin"), false, "sandbox must not allow same-origin");
      assert.equal(item.loading, "lazy");
      assert.ok(item.visibleTitle, "a visible title is required");
      assert.ok(item.noscriptHref, "a noscript fallback link is required");
      assert.ok(item.title.length > 0);
    }
    assert.deepEqual(
      found.map((i) => [i.toolbar, i.theme]),
      [["min", "dark"], ["none", null]]
    );
    assert.equal(found[0].title, "First map");
    assert.equal(found[1].title, "Second map");
    assert.equal(found[1].visibleTitle, "Second map");
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

test("the loader always sends fs=0 and the explorer hides its own Fullscreen button for it, while ?toolbar=min alone shows it", async () => {
  const { page, errors } = await open(pathToFileURL(files.page).href);
  try {
    await page.waitForFunction(() => [...document.querySelectorAll("diagramsmith-explorer")].flatMap((e) => [...(e.shadowRoot?.querySelectorAll("iframe") || [])]).length === 2);
    const sent = await page.evaluate(() =>
      [...document.querySelectorAll("diagramsmith-explorer")].map((el) => {
        const src = new URL(el.shadowRoot.querySelector("iframe").getAttribute("src"), location.href);
        return src.searchParams.get("fs");
      })
    );
    assert.deepEqual(sent, ["0", "0"], "every loader iframe must carry fs=0");
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }

  const embedUrl = pathToFileURL(files.embed).href;
  const hidden = await open(embedUrl + "?toolbar=min&fs=0");
  try {
    await hidden.page.waitForFunction("window.__ix && window.__ix.ready", { timeout: 20000 });
    assert.equal(await hidden.page.evaluate(visible("b-fullscreen")), false, "fs=0 must hide the explorer's Fullscreen button");
    assert.equal(await hidden.page.evaluate(visible("b-fit")), true, "the rest of the min toolbar stays");
    assert.deepEqual(hidden.errors, []);
  } finally {
    await hidden.page.close();
  }

  const plain = await open(embedUrl + "?toolbar=min");
  try {
    await plain.page.waitForFunction("window.__ix && window.__ix.ready", { timeout: 20000 });
    assert.equal(await plain.page.evaluate(visible("b-fullscreen")), true, "a plain iframe keeps the explorer's own Fullscreen button");
    assert.deepEqual(plain.errors, []);
  } finally {
    await plain.page.close();
  }

  const other = await open(embedUrl + "?toolbar=min&fs=1");
  try {
    await other.page.waitForFunction("window.__ix && window.__ix.ready", { timeout: 20000 });
    assert.equal(await other.page.evaluate(visible("b-fullscreen")), true, "any fs value other than 0 is ignored");
    assert.deepEqual(other.errors, []);
  } finally {
    await other.page.close();
  }
});

test("theme=auto takes the page's background colour and passes nothing when the page has no background", async () => {
  const autoPage = (name, css) => {
    const file = path.join(TMP, name);
    fs.writeFileSync(
      file,
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${name}</title>${css ? `<style>${css}</style>` : ""}</head><body>
<diagramsmith-explorer src="tiny.html" toolbar="none" theme="auto" title="Auto theme"></diagramsmith-explorer>
<script src="diagramsmith-embed.js"></script></body></html>`
    );
    return file;
  };

  const themeOf = async (file) => {
    const { page, errors } = await open(pathToFileURL(file).href);
    try {
      await page.waitForFunction(() => document.querySelector("diagramsmith-explorer")?.shadowRoot?.querySelector("iframe"));
      const theme = await page.evaluate(() => {
        const frame = document.querySelector("diagramsmith-explorer").shadowRoot.querySelector("iframe");
        return new URL(frame.getAttribute("src"), location.href).searchParams.get("theme");
      });
      assert.deepEqual(errors, []);
      return theme;
    } finally {
      await page.close();
    }
  };

  assert.equal(await themeOf(autoPage("auto-light.html", "body { background: #fff; }")), "light");
  assert.equal(await themeOf(autoPage("auto-dark.html", "body { background: #111; }")), "dark");
  assert.equal(await themeOf(autoPage("auto-none.html", "")), null, "no opaque background anywhere means no theme parameter");
});

test("embed-script copies the loader to a folder", async () => {
  const dir = path.join(TMP, "copied-loader");
  runCli(["embed-script", "-o", dir]);
  const copied = path.join(dir, "diagramsmith-embed.js");
  assert.equal(fs.existsSync(copied), true);
  assert.equal(fs.readFileSync(copied, "utf8"), fs.readFileSync(LOADER, "utf8"));
});

test("one finger pans the view and two fingers pinch to zoom on a touch device", async () => {
  const { page, errors } = await open(pathToFileURL(files.embed).href, { width: 800, height: 600, hasTouch: true, isMobile: true });
  try {
    await page.waitForFunction("window.__ix && window.__ix.ready", { timeout: 20000 });
    await page.click("#b-fit");
    await new Promise((r) => setTimeout(r, 900));

    const cdp = await page.createCDPSession();
    const send = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    const pause = () => new Promise((r) => setTimeout(r, 30));

    const before = await page.evaluate(() => window.__ix.view());
    await send("touchStart", [{ x: 400, y: 320, id: 1 }]);
    for (let i = 1; i <= 6; i++) {
      await send("touchMove", [{ x: 400 + i * 20, y: 320, id: 1 }]);
      await pause();
    }
    await send("touchEnd", []);
    await pause();
    const panned = await page.evaluate(() => window.__ix.view());
    assert.ok(Math.abs(panned.cx - before.cx) > 20, `one-finger drag did not pan (cx ${before.cx} -> ${panned.cx})`);
    assert.ok(Math.abs(panned.k - before.k) < 1e-6, "one-finger drag must not change the zoom");

    await send("touchStart", [{ x: 350, y: 320, id: 2 }, { x: 450, y: 320, id: 3 }]);
    await pause();
    for (let i = 1; i <= 6; i++) {
      await send("touchMove", [{ x: 350 - i * 10, y: 320, id: 2 }, { x: 450 + i * 10, y: 320, id: 3 }]);
      await pause();
    }
    await send("touchEnd", []);
    await pause();
    const pinched = await page.evaluate(() => window.__ix.view());
    assert.ok(pinched.k > panned.k * 1.4, `two-finger pinch did not zoom in (k ${panned.k} -> ${pinched.k})`);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

test("docs/index.html and docs/embed work offline with no external scripts, fonts or styles", async () => {
  const index = path.join(ROOT, "docs", "index.html");
  const embed = path.join(ROOT, "docs", "embed", "checkout.html");
  const loaderCopy = path.join(ROOT, "docs", "embed", "diagramsmith-embed.js");
  for (const file of [index, embed, loaderCopy, path.join(ROOT, "docs", "demo.gif")]) {
    assert.ok(fs.existsSync(file), `${path.relative(ROOT, file)} is missing; run node docs/demo/make_media.mjs`);
  }
  assert.equal(fs.readFileSync(loaderCopy, "utf8"), fs.readFileSync(LOADER, "utf8"), "the docs loader must be a copy of the tool loader");

  const makeMedia = fs.readFileSync(path.join(ROOT, "docs", "demo", "make_media.mjs"), "utf8");
  assert.ok(makeMedia.includes('path.join(embedDir, "checkout.html")'), "make_media must rebuild the embed page");
  assert.ok(makeMedia.includes("diagramsmith-embed.js"), "make_media must copy the loader");

  const html = fs.readFileSync(index, "utf8");
  for (const [label, re] of [
    ["external script", /<script\b[^>]*\bsrc\s*=\s*["']https?:\/\//i],
    ["external stylesheet", /<link\b[^>]*\bhref\s*=\s*["']https?:\/\//i],
    ["external @import", /@import\s+(?:url\()?["']?https?:\/\//i],
    ["external css url()", /url\(\s*["']?https?:\/\//i],
    ["external img", /<img\b[^>]*\bsrc\s*=\s*["']https?:\/\//i],
  ]) {
    assert.equal(re.test(html), false, `docs/index.html has an ${label}`);
  }
  assert.ok(html.includes('src="embed/checkout.html"'));
  assert.ok(html.includes('toolbar="none"'));

  const { page, errors } = await open(pathToFileURL(index).href, { width: 1200, height: 900 }, "light");   // the demo page follows the OS; pin it so theme=auto can be asserted exactly
  try {
    await page.waitForFunction(() => [...document.querySelectorAll("diagramsmith-explorer")].flatMap((e) => [...(e.shadowRoot?.querySelectorAll("iframe") || [])]).length === 2, { timeout: 20000 });
    for (const el of await page.$$("diagramsmith-explorer >>> iframe")) {
      const frame = await el.contentFrame();
      await frame.waitForFunction("window.__ix && window.__ix.ready", { timeout: 30000 });
    }
    const modes = await page.evaluate(() =>
      [...[...document.querySelectorAll("diagramsmith-explorer")].flatMap((e) => [...(e.shadowRoot?.querySelectorAll("iframe") || [])])].map((f) => f.getAttribute("src"))
    );
    assert.deepEqual(modes, [
      "embed/checkout.html?toolbar=min&fs=0&theme=light",
      "embed/checkout.html?toolbar=none&fs=0&theme=light&tour=1",
    ]);
    assert.match(html, /<link\b[^>]*rel=["']icon["'][^>]*href=["']data:image\/svg\+xml/i, "docs/index.html must include an inline SVG favicon data URI");
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

test("tall TB diagram in a 1000x520 embed opens at >= 0.6 zoom anchored at top while Fit fits whole diagram and wide spec opens fitted", async () => {
  const tallNodes = Array.from({ length: 12 }, (_, i) => ({ id: `n${i + 1}`, label: `Service Step ${i + 1}` }));
  const tallEdges = Array.from({ length: 11 }, (_, i) => ({ from: `n${i + 1}`, to: `n${i + 2}` }));
  const tallSpecPath = path.join(TMP, "tall-spec.json");
  const tallHtml = path.join(TMP, "tall-embed.html");
  fs.writeFileSync(tallSpecPath, JSON.stringify({ title: "Tall Pipeline", direction: "TB", nodes: tallNodes, edges: tallEdges }));
  runCli(["interactive", tallSpecPath, "-o", tallHtml, "--embed"]);

  const wideNodes = Array.from({ length: 12 }, (_, i) => ({ id: `w${i + 1}`, label: `Stage ${i + 1}` }));
  const wideEdges = Array.from({ length: 11 }, (_, i) => ({ from: `w${i + 1}`, to: `w${i + 2}` }));
  const wideSpecPath = path.join(TMP, "wide-spec.json");
  const wideHtml = path.join(TMP, "wide-embed.html");
  fs.writeFileSync(wideSpecPath, JSON.stringify({ title: "Wide Pipeline", direction: "LR", nodes: wideNodes, edges: wideEdges }));
  runCli(["interactive", wideSpecPath, "-o", wideHtml, "--embed"]);

  const tall = await open(pathToFileURL(tallHtml).href, { width: 1000, height: 520 });
  try {
    await tall.page.waitForFunction("window.__ix && window.__ix.ready", { timeout: 20000 });
    const initial = await tall.page.evaluate(() => {
      const n1 = document.querySelector('#stage .vhost:last-child [data-k="node"][data-id="n1"]:not([data-lbl])');
      const bar = document.getElementById("bar");
      return {
        view: window.__ix.view(),
        n1Rect: n1?.getBoundingClientRect().toJSON() || null,
        barBottom: bar?.getBoundingClientRect().bottom || 0,
      };
    });
    assert.ok(initial.view.k >= 0.6, `expected tall embed initial zoom >= 0.6, got ${initial.view.k}`);
    assert.ok(initial.n1Rect, "first node n1 must exist");
    assert.ok(
      initial.n1Rect.top >= initial.barBottom &&
        initial.n1Rect.bottom <= 520 &&
        initial.n1Rect.left >= 0 &&
        initial.n1Rect.right <= 1000,
      `first node must be inside viewport below toolbar: ${JSON.stringify(initial)}`
    );

    await tall.page.keyboard.press("f");
    await new Promise((r) => setTimeout(r, 500));
    const fitted = await tall.page.evaluate(() => {
      const n1 = document.querySelector('#stage .vhost:last-child [data-k="node"][data-id="n1"]:not([data-lbl])');
      const n12 = document.querySelector('#stage .vhost:last-child [data-k="node"][data-id="n12"]:not([data-lbl])');
      return {
        view: window.__ix.view(),
        n1Rect: n1?.getBoundingClientRect().toJSON() || null,
        n12Rect: n12?.getBoundingClientRect().toJSON() || null,
      };
    });
    assert.ok(fitted.view.k < 0.6, `expected Fit (F) to fit whole tall diagram (< 0.6), got ${fitted.view.k}`);
    assert.ok(fitted.n1Rect.top >= 0 && fitted.n12Rect.bottom <= 520, `Fit should show n1..n12: ${JSON.stringify(fitted)}`);
    assert.deepEqual(tall.errors, []);
  } finally {
    await tall.page.close();
  }

  const wide = await open(pathToFileURL(wideHtml).href, { width: 1000, height: 520 });
  try {
    await wide.page.waitForFunction("window.__ix && window.__ix.ready", { timeout: 20000 });
    const wideState = await wide.page.evaluate(() => {
      const w1 = document.querySelector('#stage .vhost:last-child [data-k="node"][data-id="w1"]:not([data-lbl])');
      const w12 = document.querySelector('#stage .vhost:last-child [data-k="node"][data-id="w12"]:not([data-lbl])');
      return {
        view: window.__ix.view(),
        w1Rect: w1?.getBoundingClientRect().toJSON() || null,
        w12Rect: w12?.getBoundingClientRect().toJSON() || null,
      };
    });
    assert.ok(wideState.view.k < 0.6, `wide spec should open fitted at < 0.6, got ${wideState.view.k}`);
    assert.ok(
      wideState.w1Rect.left >= 0 && wideState.w12Rect.right <= 1000 && wideState.w1Rect.top >= 0 && wideState.w12Rect.bottom <= 520,
      `wide spec should open fully fitted inside viewport: ${JSON.stringify(wideState)}`
    );
    assert.deepEqual(wide.errors, []);
  } finally {
    await wide.page.close();
  }
});
