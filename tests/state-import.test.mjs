import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { parseMermaid } from "../skills/diagramsmith/tools/mermaid.mjs";
import { planInteractive } from "../skills/diagramsmith/tools/interactive.mjs";

const states = body => parseMermaid("stateDiagram-v2\n" + body);

test("Non-Latin state transitions survive import", () => {
  assert.deepEqual(states("等待 --> 完成").edges, [{ from: "等待", to: "完成" }]);
});

test("Standalone states survive without transitions", () => {
  assert.deepEqual(states("Idle\nOffline").nodes.map(n => n.id).sort(), ["Idle", "Offline"]);
});

test("Composite retains its name and local start and end", () => {
  const spec = states("state Active {\n[*] --> A\nA --> [*]\n}");
  const group = spec.groups?.find(g => g.label === "Active" || g.id === "Active");
  const node = spec.nodes.find(n => n.label === "Active");
  const inside = node?.drill?.nodes ?? spec.nodes.filter(n => group?.nodes.includes(n.id));
  assert.deepEqual(inside.map(n => n.label).sort(), ["A", "End", "Start"]);
});

test("Composite direction leaves root direction intact", () => {
  const spec = states("direction LR\nstate Active {\ndirection TB\n[*] --> A\nA --> [*]\n}\nActive --> Idle");
  assert.equal(spec.direction, "LR");
});

test("Auto tour preserves emoji at both truncation boundaries", () => {
  const a = "a".repeat(66), b = "b".repeat(159);
  const spec = { nodes: [{id:"a", label:a+"😀 abc", detail:b+"😀 xyz"}, {id:"b"}, {id:"c"}],
    edges: [{from:"a",to:"b"}, {from:"b",to:"c"}] };
  const [step] = planInteractive(spec, {rootFile:"map.json", warn:assert.fail}).docs[0].steps;
  assert.deepEqual([step.title, step.text].map(s => s.isWellFormed()), [true, true]);
  assert.ok([a+"...", a+"😀..."].includes(step.title));
  assert.ok([b, b+"😀"].includes(step.text));
});

function frameTheme(path) {
  let Explorer, frame;
  const customElements = {get() {}, define(_, cls) { Explorer = cls; }};
  class Element {
    style = {};
    getAttribute(k) { return k === "src" ? "map.html" : null; }
    hasAttribute() { return false; }
    setAttribute() {}
    attachShadow() { return this; }
    replaceChildren() {}
    append() {}
    appendChild() {}
    addEventListener() {}
  }
  const document = {createElement(tag) {
    const el = new Element();
    if (tag === "iframe") frame = el;
    return el;
  }};
  vm.runInNewContext(fs.readFileSync(new URL(path, import.meta.url), "utf8"), {
    window:{customElements}, customElements, document, HTMLElement:Element,
    URLSearchParams, getComputedStyle: el => el
  });
  const el = new Explorer();
  el.parentElement = {backgroundColor:"oklch(0.2 0 0)", parentElement:{backgroundColor:"rgb(255, 255, 255)"}};
  el.connectedCallback();
  return new URL(frame.src, "https://example.org").searchParams.get("theme");
}

test("Both loaders honor the nearest opaque OKLCH background", () => {
  assert.deepEqual(["../skills/diagramsmith/tools/embed/", "../docs/embed/"]
    .map(dir => frameTheme(dir+"diagramsmith-embed.js")), ["dark", "dark"]);
});

test("A real _start state stays distinct from the entry marker", () => {
  const spec = states("_start --> A\n[*] --> _start");
  const labels = new Map(spec.nodes.map(n => [n.id, n.label]));
  assert.deepEqual(spec.edges.map(e => [labels.get(e.from), labels.get(e.to)]),
    [["_start", "A"], ["Start", "_start"]]);
});

const ids = (spec) => spec.nodes.map((n) => n.id).sort();
const group = (spec, name) => spec.groups.find((g) => g.label === name).nodes.slice().sort();
const real = (spec, list) => list.filter((id) => !["Start", "End"].includes(spec.nodes.find((n) => n.id === id).label));

test("nested composites list their inner states in the outer one too", () => {
  const s = states('state "Order open" as Open {\nCart --> Paying\nstate Paying {\nAsk --> Check\n}\n}');
  assert.deepEqual(real(s, group(s, "Order open")), ["Ask", "Cart", "Check"]);
  assert.deepEqual(real(s, group(s, "Paying")), ["Ask", "Check"]);
  assert.deepEqual(s.edges, [{ from: "Cart", to: "Ask" }, { from: "Ask", to: "Check" }]);
});

test("arrows to and from a composite use its own start and end, even when written first", () => {
  const s = states("Idle --> Active : go\nActive --> Done\nstate Active {\n[*] --> A\nA --> [*]\n}");
  const label = (id) => s.nodes.find((n) => n.id === id).label;
  assert.ok(!ids(s).includes("Active"));
  assert.deepEqual(s.edges.map((e) => [label(e.from), label(e.to), e.label]),
    [["Idle", "Start", "go"], ["End", "Done", undefined], ["Start", "A", undefined], ["A", "End", undefined]]);
  assert.equal(group(s, "Active").length, 3);
});

test("a state first seen outside a composite stays outside", () => {
  const s = states("Idle --> Boot\nstate Active {\nRun --> Idle\n}");
  assert.deepEqual(group(s, "Active"), ["Run"]);
});

test("an empty composite is an ordinary state", () => {
  const s = states("state Empty {\n}\nEmpty --> B");
  assert.deepEqual(ids(s), ["B", "Empty"]);
  assert.deepEqual(s.edges, [{ from: "Empty", to: "B" }]);
});

test("styling, separators and other directives do not become states", () => {
  const s = states("hide empty description\nscale 350 width\naccTitle: Demo\nclassDef bad fill:#f00\nA:::bad --> B\nclass B bad\nstate C {\nX --> Y\n--\nP --> Q\n}");
  assert.deepEqual(ids(s), ["A", "B", "P", "Q", "X", "Y"]);
});

test("choice is a diamond with a readable label; fork stays a box", () => {
  const s = states("state ok <<choice>>\nstate split <<fork>>\nA --> ok\nok --> split : yes");
  const n = (id) => s.nodes.find((x) => x.id === id);
  assert.deepEqual([n("ok").shape, n("ok").label, n("split").shape], ["diamond", "ok", "rectangle"]);
});

test("ids with dashes, accents and dots, and descriptions with colons", () => {
  const s = states("in-review-->geprüft : at 10:30\nv1.2 : Version 1.2: stable");
  assert.deepEqual(s.edges, [{ from: "in-review", to: "geprüft", label: "at 10:30" }]);
  assert.equal(s.nodes.find((n) => n.id === "v1.2").label, "Version 1.2: stable");
});

test("what already worked still works", () => {
  const s = states("direction LR\n[*] --> Idle\nIdle : Waiting for input\nnote right of Idle\nsome --> text\nend note\nstate \"Long name\" as L\nIdle --> L\nL --> [*]");
  assert.equal(s.direction, "LR");
  assert.deepEqual(s.nodes.map((n) => n.label), ["Start", "Waiting for input", "Long name", "End"]);
  assert.equal(s.edges.length, 3);
});

test("a composite opened twice keeps all its states, and a trailing ; is not part of a name", () => {
  const s = states("state A {\nX --> Y;\n}\nstate A {\nY --> Z\n}\nIdle --> A;");
  assert.deepEqual(group(s, "A"), ["X", "Y", "Z"]);
  assert.deepEqual(s.edges.at(-1), { from: "Idle", to: "X" });
});
