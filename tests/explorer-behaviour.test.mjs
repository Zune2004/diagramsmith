import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";
import test from "node:test";
import vm from "node:vm";
import { buildInteractiveHtml, planInteractive } from "../skills/diagramsmith/tools/interactive.mjs";
import { specToScene } from "../skills/diagramsmith/tools/diagram.mjs";
import { startMcpServer } from "../skills/diagramsmith/tools/mcp.mjs";

const tools = new URL("../skills/diagramsmith/tools/", import.meta.url);
const readTool = (file) => readFileSync(new URL(file, tools), "utf8");

function plan(spec) {
  return planInteractive(spec, {
    rootFile: "map.json",
    loadSpec() { throw new Error("These fixtures use inline diagrams"); },
    warn() {},
  });
}

function baseEdges(spec) {
  const [root] = plan(spec).docs;
  return root.variants.find(({ key }) => key === root.base).spec.edges;
}

test("An open zone preserves differently styled parallel edges", () => {
  const edges = [
    { from: "api", to: "db", label: "read", arrow: "end", style: "solid" },
    { from: "api", to: "db", label: "replicate", arrow: "both", style: "dashed" },
  ];
  const spec = {
    nodes: [{ id: "api" }, { id: "db" }],
    groups: [{ id: "backend", nodes: ["api", "db"] }],
    edges,
  };
  const [root] = plan(spec).docs;
  assert.deepEqual(root.variants.find(({ key }) => key === "1").spec.edges, []);
  assert.deepEqual(baseEdges(spec), edges);
});

test("The explorer preserves an explicit retry self-loop", () => {
  const edge = { from: "job", to: "job", label: "retry", style: "dashed" };
  assert.deepEqual(baseEdges({ nodes: [{ id: "job", label: "Send email" }], edges: [edge] }), [edge]);
});

test("A folded zone still merges the edges that lead to it and hides its own self-loops", () => {
  const spec = {
    nodes: [{ id: "web" }, { id: "api" }, { id: "db" }],
    groups: [{ id: "backend", nodes: ["api", "db"] }],
    edges: [{ from: "web", to: "api", label: "a" }, { from: "web", to: "db", label: "b" }, { from: "api", to: "api", label: "retry" }],
  };
  const [root] = plan(spec).docs;
  const folded = root.variants.find(({ key }) => key === "1").spec.edges;
  assert.deepEqual(folded.map((e) => [e.from, e.to, e.label]), [["web", "__grp_backend", "a, b"]]);
});

test("A self-loop on the first node does not change where the automatic tour starts", () => {
  const nodes = [{ id: "z" }, { id: "a" }, { id: "b" }];
  const edges = [{ from: "a", to: "a" }, { from: "a", to: "b" }, { from: "b", to: "z" }];
  assert.deepEqual(plan({ nodes, edges }).docs[0].steps.map((s) => s.nodes), [["a"], ["b"], ["z"]]);
});

test("A small diagram without nested diagrams still gets no automatic tour", () => {
  assert.deepEqual(plan({ nodes: [{ id: "a" }, { id: "b" }], edges: [{ from: "a", to: "b" }] }).docs[0].steps, []);
});

for (const direction of ["TB", "BT", "LR", "RL"]) {
  for (const shape of ["rectangle", "ellipse", "diamond"]) {
    test(`A self-loop is an open loop outside its box (${direction}, ${shape})`, () => {
      const { elements } = specToScene({ direction, nodes: [{ id: "job", label: "Send", shape }], edges: [{ from: "job", to: "job", label: "retry" }] }, undefined, undefined, () => {});
      const box = elements.find((e) => e.type === shape), arrow = elements.find((e) => e.type === "arrow");
      const pts = arrow.points.map(([x, y]) => [arrow.x + x, arrow.y + y]);
      const inside = ([x, y]) => x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height;
      if (shape === "rectangle") assert.deepEqual(pts.filter(inside), []);
      // the label sits on the middle point: it must clear the box
      const [mx, my] = pts[(pts.length - 1) / 2], label = elements.find((e) => e.text === "retry");
      assert.ok(mx - label.width / 2 > box.x + box.width || my - label.height / 2 > box.y + box.height, `label at ${mx},${my} overlaps the box`);
      // enclosed area: a spike that folds back on itself encloses almost nothing
      const area = Math.abs(pts.reduce((sum, [x, y], i) => { const [u, v] = pts[(i + 1) % pts.length]; return sum + x * v - u * y; }, 0)) / 2;
      assert.ok(area > 800, `loop area ${area}`);
    });
  }
}

const nestedSpec = {
  title: "Overview",
  nodes: [{
    id: "billing",
    label: "Billing",
    drill: { title: "Billing internals", nodes: [{ id: "ledger", label: "Ledger" }] },
  }],
};

test("An unlisted one-node drill gets a stop in its parent's tour", () => {
  const spec = {
    ...nestedSpec,
    steps: [{ title: "Billing overview", nodes: ["billing"] }],
  };
  const result = plan(spec);
  assert.equal(result.docs[1].title, "Billing internals");
  assert.deepEqual(result.story.map(({ doc, path }) => ({ doc, path })), [
    { doc: "d0", path: ["d0"] },
    { doc: "d1", path: ["d0", "d1"] },
  ]);
  assert.deepEqual(result.docs[1].steps[0].nodes, ["ledger"]);
});

class Element {
  constructor(tag = "div") {
    this.localName = tag;
    this.children = [];
    this.dataset = {};
    this.value = "";
    this.textContent = "";
    this.hidden = false;
    this.clientWidth = 900;
    this.clientHeight = 600;
    this.offsetHeight = 36;
    this.attributes = new Map();
    this.listeners = new Map();
    const classes = new Set();
    this.classList = {
      add: (...names) => names.forEach((name) => classes.add(name)),
      remove: (...names) => names.forEach((name) => classes.delete(name)),
      contains: (name) => classes.has(name),
      toggle: (name, force = !classes.has(name)) => {
        if (force) classes.add(name);
        else classes.delete(name);
        return force;
      },
    };
    this.style = { setProperty() {}, removeProperty() {} };
  }

  addEventListener(type, callback) { this.listeners.set(type, callback); }
  emit(type, props = {}) { this.listeners.get(type)?.({ target: this, currentTarget: this, ...props }); }
  append(...children) { children.forEach((child) => this.appendChild(child)); }
  appendChild(child) {
    if (child instanceof Element) child.parentElement = this;
    this.children.push(child);
    return child;
  }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  remove() {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter((child) => child !== this);
      this.parentElement = null;
    }
  }
  setAttribute(key, value) {
    this.attributes.set(key, String(value));
    if (key.startsWith("data-")) this.dataset[key.slice(5)] = String(value);
  }
  getAttribute(key) { return this.attributes.get(key) ?? null; }
  hasAttribute(key) { return this.attributes.has(key); }
  removeAttribute(key) { this.attributes.delete(key); }
  getBoundingClientRect() { return { left: 0, top: 0, right: 900, bottom: 36, width: 900, height: 36 }; }
  getContext() { return {}; }
  querySelectorAll(selector) {
    const tag = selector.replace(":scope > ", "");
    return this.children.filter((el) => el.localName === tag);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  set innerHTML(markup) {
    if (this.localName !== "template") return;
    const svg = new Element("svg");
    svg.setAttribute("viewBox", /viewBox="([^"]+)"/.exec(markup)[1]);
    this.content = { firstElementChild: svg };
  }
}

async function openViewer(spec, url, options = {}) {
  const explorer = plan(spec);
  const style = { id: "sketch", name: "Sketch", mode: "light", canvas: "#ffffff", ink: "#141414", accent: "#4488ff" };
  for (const doc of explorer.docs) {
    for (const variant of doc.variants) {
      variant.render = { sketch: { meta: [], scene: { elements: [] }, svg: '<svg viewBox="0 0 400 240"></svg>' } };
    }
  }
  const html = buildInteractiveHtml({
    plan: explorer,
    styles: [style],
    colorOf: () => ["#141414", "#ffffff"],
    ...options,
  });
  const payload = /<script[^>]*id="ix-payload"[^>]*>([^<]+)<\/script>/.exec(html)[1];
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  };
  element("#ix-payload").textContent = payload;
  element("#mini").append(new Element("svg"), new Element("use"));
  const root = new Element("html");
  const body = new Element("body");
  const document = {
    body, documentElement: root,
    querySelector: element,
    addEventListener: body.addEventListener.bind(body),
    createElement: (tag) => new Element(tag),
    createElementNS: (_ns, tag) => new Element(tag),
    importNode: (el) => el,
  };
  const location = new URL(url);
  const timers = [];
  const window = {};
  const context = {
    document, window, location, URLSearchParams,
    DecompressionStream, atob, Uint8Array, Response, Blob,
    history: { replaceState(_state, _title, target) { location.href = new URL(target, location).href; } },
    matchMedia: (query) => ({ matches: query.includes("reduced-motion") }),
    innerWidth: 900, innerHeight: 600,
    ResizeObserver: class { observe() {} disconnect() {} },
    addEventListener() {}, requestAnimationFrame() {}, cancelAnimationFrame() {},
    setTimeout(fn) { timers.push(fn); return timers.length; },
    clearTimeout() {},
  };
  await vm.runInNewContext(readTool("viewer/viewer.js"), context, { filename: "viewer.js" });
  assert.equal(window.__ix?.ready, true, body.textContent);
  return {
    element, info: window.__ix.info, root, hash: () => location.hash,
    flushTimers() { for (const fn of timers.splice(0)) fn(); },
  };
}

test("An initial #doc link opens the requested nested diagram", async () => {
  const viewer = await openViewer(nestedSpec, "https://example.test/map.html#doc=d1");
  assert.equal(viewer.info().docs, 2);
  assert.equal(viewer.info().doc, "d1");
});

test("Initial #select and #step links are applied", async () => {
  const select = await openViewer(nestedSpec, "https://example.test/map.html#select=billing");
  select.flushTimers();
  assert.equal(new URLSearchParams(select.hash().slice(1)).get("select"), "billing");
  const step = await openViewer({ nodes: [{ id: "a" }, { id: "b" }, { id: "c" }], edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }] },
    "https://example.test/map.html#step=1");
  assert.equal(step.info().step, 1);
});

test("Enter on a cleared search does not revisit a stale result", async () => {
  const viewer = await openViewer(nestedSpec, "https://example.test/map.html");
  const search = viewer.element("#q");
  search.value = "Ledger";
  search.emit("input");
  assert.equal(viewer.element("#qn").textContent, "1 found (0 here, ↵ jump)");
  search.emit("keydown", { key: "Enter" });
  viewer.flushTimers();
  assert.equal(viewer.info().doc, "d1");
  viewer.element("#b-back").emit("click");
  assert.equal(viewer.info().doc, "d0");
  assert.equal(search.value, "");
  assert.equal(viewer.element("#qn").textContent, "");
  search.emit("keydown", { key: "Enter" });
  viewer.flushTimers();
  assert.equal(viewer.info().doc, "d0");
});

test("Repeated Enter walks through search results in different nested diagrams", async () => {
  const drill = (id) => ({ id, label: id, drill: { title: `${id} inside`, nodes: [{ id: "l", label: "Ledger" }] } });
  const viewer = await openViewer({ nodes: [drill("one"), drill("two")] }, "https://example.test/map.html");
  const search = viewer.element("#q");
  search.value = "Ledger";
  search.emit("input");
  const visited = [];
  for (let i = 0; i < 3; i++) {
    search.emit("keydown", { key: "Enter" });
    viewer.flushTimers();
    visited.push(viewer.info().doc);
  }
  assert.deepEqual(visited, ["d1", "d2", "d1"]);
  assert.equal(search.value, "Ledger");
});

test("The theme toggle switches away from the embed's forced dark theme on first click", async () => {
  const viewer = await openViewer(nestedSpec, "https://example.test/map.html?theme=dark", {
    embed: true, toolbar: "full",
  });
  assert.equal(viewer.root.dataset.theme, "dark");
  viewer.element("#b-theme").emit("click");
  assert.equal(viewer.root.dataset.theme, "light");
});

function embedFrameSource(attributes) {
  let Explorer;
  const customElements = { get() {}, define(_name, type) { Explorer = type; } };
  const document = { createElement: (tag) => new Element(tag) };
  class HTMLElement extends Element {
    attachShadow() { return (this.shadowRoot = new Element()); }
  }
  vm.runInNewContext(readTool("embed/diagramsmith-embed.js"), {
    window: { customElements }, customElements, HTMLElement, document, URLSearchParams,
  });
  const element = new Explorer();
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  element.connectedCallback();
  return element.shadowRoot.querySelector("div").children[1].querySelector("iframe").src;
}

test("An explicit tour=false overrides tour=1 in the iframe source", () => {
  const src = "map.html?tour=1&lang=en#doc=d1";
  const url = (attrs) => new URL(embedFrameSource({ src, ...attrs }), "https://example.test/");
  assert.equal(url({}).searchParams.get("tour"), "1");
  const overridden = url({ tour: "false" });
  assert.equal(overridden.hash, "#doc=d1");
  assert.equal(overridden.searchParams.get("lang"), "en");
  assert.notEqual(overridden.searchParams.get("tour"), "1");
});

async function exchangeMcp(lines) {
  const stdin = Object.getOwnPropertyDescriptor(process, "stdin");
  const write = process.stdout.write;
  const consoleMethods = { log: console.log, info: console.info, warn: console.warn };
  const replies = [];
  Object.defineProperty(process, "stdin", {
    configurable: true,
    value: Readable.from([lines.join("\n") + "\n"]),
  });
  process.stdout.write = function (chunk, ...rest) {
    if (typeof chunk === "string" && chunk.startsWith('{"jsonrpc":"2.0"')) {
      replies.push(JSON.parse(chunk));
      return true;
    }
    return write.call(this, chunk, ...rest);
  };
  try {
    await startMcpServer();
  } finally {
    Object.defineProperty(process, "stdin", stdin);
    process.stdout.write = write;
    Object.assign(console, consoleMethods);
  }
  return replies;
}

test("MCP replies to an invalid request without an id and continues processing", async () => {
  const replies = await exchangeMcp(["{}", '{"jsonrpc":"2.0","id":1,"method":"ping"}']);
  assert.deepEqual(replies.at(-1), { jsonrpc: "2.0", id: 1, result: {} });
  assert.deepEqual(replies, [
    { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } },
    { jsonrpc: "2.0", id: 1, result: {} },
  ]);
});
