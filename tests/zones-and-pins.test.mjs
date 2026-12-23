import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Worker } from "node:worker_threads";
import { buildMermaidConfig, specToScene } from "../skills/diagramsmith/tools/diagram.mjs";
import { planInteractive } from "../skills/diagramsmith/tools/interactive.mjs";
import { parseMermaid } from "../skills/diagramsmith/tools/mermaid.mjs";
import { resolveStyle } from "../skills/diagramsmith/tools/styles.mjs";

test("check exits 1 when it cannot run the renderers without Chrome", async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "diagramsmith-check-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const worker = new Worker(new URL("../skills/diagramsmith/tools/diagram.mjs", import.meta.url), {
    argv: ["check", "--strict"],
    env: {
      CHROME_PATH: path.join(dir, "missing-chrome"),
      PUPPETEER_EXECUTABLE_PATH: "",
      DIAGRAMSMITH_NO_MERMAID_CLI: "0",
      TEMP: dir,
      TMP: dir,
      TMPDIR: dir,
    },
    stdout: true,
    stderr: true,
  });
  worker.stdout.resume();
  let stderr = "";
  worker.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
  const status = await new Promise((resolve, reject) => {
    worker.once("error", reject);
    worker.once("exit", resolve);
  });

  assert.match(stderr, /CHROME_PATH is set to ".*missing-chrome", which does not exist/);
  assert.equal(status, 1, "check must use its documented generic failure status");
});

test("Mermaid keeps an arrow token inside a quoted inline edge label", () => {
  const spec = parseMermaid('flowchart LR\n  A -- "send --> receive" --> B');

  assert.deepEqual(
    { nodes: spec.nodes.map(({ id }) => id), edges: spec.edges },
    { nodes: ["A", "B"], edges: [{ from: "A", to: "B", label: "send --> receive" }] },
  );
});

test("an LR edge exits the right face and enters the left face of pinned nodes", () => {
  const style = resolveStyle({}, { preset: "sketch" });
  const scene = specToScene({
    direction: "LR",
    nodes: [
      { id: "api", x: 600, y: 200 },
      { id: "db", x: 850, y: 200 },
    ],
    edges: [{ from: "api", to: "db", label: "query" }],
  }, undefined, style);
  const [api, db] = scene.elements.filter(({ type }) => type === "rectangle");
  const edge = scene.elements.find(({ type }) => type === "arrow");
  assert.deepEqual([api.x + api.width / 2, db.x + db.width / 2], [600, 850]);

  const startX = edge.x + edge.points[0][0];
  const endX = edge.x + edge.points.at(-1)[0];
  assert.ok(
    startX >= api.x + api.width && endX <= db.x,
    `Expected the edge to leave API's right face (${api.x + api.width}) and enter DB's left face (${db.x}); got x=${startX} to x=${endX}`,
  );
});

test("Mermaid preserves the outer zone when it contains a nested zone", () => {
  const spec = parseMermaid(`flowchart LR
  subgraph cloud[Cloud]
    subgraph data[Data]
      db[(Database)]
    end
  end
  app --> db`);

  assert.deepEqual(spec.groups.map(({ label }) => label).sort(), ["Cloud", "Data"]);
});

test("a one-node zone marked collapsed starts as its zone summary", () => {
  const spec = {
    nodes: [{ id: "api", label: "Gateway" }],
    groups: [{ id: "cloud", label: "Cloud", nodes: ["api"], collapsed: true }],
  };
  const { docs: [doc] } = planInteractive(spec, {
    rootFile: "map.json",
    warn: () => {},
  });
  const initial = doc.variants.find(({ key }) => key === doc.initial);
  assert.deepEqual(initial.spec.nodes.map(({ label, count }) => [label.split("\n")[0], count]), [["Cloud", 1]]);
});

test("a zone encloses a member moved with explicit x and y", () => {
  const meta = [];
  const style = resolveStyle({}, { preset: "sketch" });
  const scene = specToScene({
    nodes: [{ id: "api", x: 700, y: 300 }],
    groups: [{ id: "cloud", nodes: ["api"] }],
  }, meta, style);
  const zone = scene.elements[meta.findIndex(({ k, lbl }) => k === "group" && !lbl)];
  const node = scene.elements[meta.findIndex(({ k, lbl }) => k === "node" && !lbl)];
  assert.deepEqual([node.x + node.width / 2, node.y + node.height / 2], [700, 300]);

  assert.ok(
    zone.x <= node.x && zone.y <= node.y &&
      zone.x + zone.width >= node.x + node.width &&
      zone.y + zone.height >= node.y + node.height,
    `Zone (${zone.x}, ${zone.y}, ${zone.width}, ${zone.height}) must enclose member (${node.x}, ${node.y}, ${node.width}, ${node.height})`,
  );
});

test("a Mermaid render passes the configured ink colour to Mermaid node labels", () => {
  const style = resolveStyle({ preset: "blueprint", style: { ink: "#fff2a8" } });
  const config = buildMermaidConfig(style);

  assert.equal(config.themeVariables.nodeTextColor, "#fff2a8");
});

test("a Mermaid render without an ink override keeps the preset's own colours", () => {
  assert.equal(buildMermaidConfig(resolveStyle({ preset: "blueprint" })).themeVariables.nodeTextColor, "#e8f1ff");
  assert.equal(buildMermaidConfig(resolveStyle({ preset: "sketch" })).themeVariables, undefined);
});

test("ink that would vanish on the preset's box fills, or on yellow notes, is not passed to Mermaid", () => {
  assert.equal(buildMermaidConfig(resolveStyle({ preset: "sketch", style: { ink: "#ffffff", canvas: "#101010" } })).themeVariables, undefined);
  assert.equal(buildMermaidConfig(resolveStyle({ preset: "blueprint", style: { ink: "#fff2a8" } })).themeVariables.noteTextColor, undefined);
});

// Scene helpers: rectangles by spec id, in canvas coordinates
function draw(spec) {
  const meta = [];
  const { elements } = specToScene(spec, meta, resolveStyle({}, { preset: "sketch" }), () => {});
  const box = (k, id) => { const i = meta.findIndex((m) => m.k === k && m.id === id && !m.lbl); return i < 0 ? null : elements[i]; };
  return {
    elements, meta, group: (id) => box("group", id), node: (id) => box("node", id),
    edge: (i) => { const a = box("edge", i); return a.points.map(([x, y]) => [a.x + x, a.y + y]); },
    edgeLabel: (i) => elements[meta.findIndex((m) => m.k === "edge" && m.id === i && m.lbl)],
  };
}
const encloses = (a, b) => a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height;
const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test("Mermaid: an outer zone lists the members of its nested zones too", () => {
  const { groups } = parseMermaid("flowchart LR\n subgraph cloud[Cloud]\n  lb[LB]\n  subgraph data[Data]\n   db[(DB)]\n   cache\n  end\n end\n app --> lb --> db");
  const by = Object.fromEntries(groups.map((g) => [g.id, [...g.nodes].sort()]));
  assert.deepEqual(by, { cloud: ["cache", "db", "lb"], data: ["cache", "db"] });
  assert.deepEqual(groups.map((g) => g.id), ["cloud", "data"]);
});

const nested = {
  nodes: [{ id: "app" }, { id: "lb" }, { id: "db" }, { id: "cache" }],
  groups: [{ id: "cloud", label: "Cloud", nodes: ["lb", "db", "cache"] }, { id: "data", label: "Data", nodes: ["db", "cache"] }],
  edges: [{ from: "app", to: "lb" }, { from: "lb", to: "db" }, { from: "lb", to: "cache" }],
};
for (const order of ["outer zone first", "inner zone first"]) {
  test(`a zone whose members all belong to a bigger zone is drawn inside it (${order})`, () => {
    const spec = { ...nested, groups: order === "outer zone first" ? nested.groups : [...nested.groups].reverse() };
    const d = draw(spec);
    const cloud = d.group("cloud"), data = d.group("data");
    assert.ok(cloud && data, "both zones are drawn");
    assert.ok(encloses(cloud, data), "Cloud encloses Data");
    for (const id of ["db", "cache"]) assert.ok(encloses(data, d.node(id)), `Data encloses ${id}`);
    assert.ok(encloses(cloud, d.node("lb")) && !overlap(data, d.node("lb")), "lb is in Cloud but not in Data");
    assert.ok(!overlap(cloud, d.node("app")), "app stays outside");
    // the outer zone is painted first, or it would cover the inner one
    assert.ok(d.elements.indexOf(cloud) < d.elements.indexOf(data));
    // the two zone labels do not collide
    const labels = d.elements.filter((e) => e.type === "text" && ["Cloud", "Data"].includes(e.text));
    assert.equal(labels.length, 2);
    assert.ok(!overlap(labels[0], labels[1]));
  });
}

test("folding the outer zone removes the nested zone with it", () => {
  const { docs: [doc] } = planInteractive(nested, { rootFile: "map.json", warn: () => {} });
  assert.deepEqual(doc.cgroups.map((g) => g.id), ["cloud"]);
  const folded = doc.variants.find((v) => v.key === "1").spec;
  assert.deepEqual(folded.nodes.map((n) => n.id).sort(), ["__grp_cloud", "app"]);
  assert.deepEqual(folded.groups, []);
  assert.equal(draw(folded).elements.some((e) => e.text === "Data"), false);
});

test("a one-node zone that is not marked collapsed gets no fold control", () => {
  const { docs: [doc] } = planInteractive({ nodes: [{ id: "a" }], groups: [{ id: "g", nodes: ["a"] }] }, { rootFile: "map.json", warn: () => {} });
  assert.deepEqual(doc.cgroups, []);
});

test("parallel edges between pinned nodes stay apart and keep their labels on the line", () => {
  const d = draw({ nodes: [{ id: "a", x: 200, y: 200 }, { id: "b", x: 200, y: 600 }], edges: [{ from: "a", to: "b", label: "read" }, { from: "b", to: "a", label: "write" }] });
  const [l0, l1] = [d.edgeLabel(0), d.edgeLabel(1)];
  assert.ok(!overlap(l0, l1), "labels overlap");
  for (const [i, l] of [[0, l0], [1, l1]]) {
    const pts = d.edge(i), mid = pts.length % 2 ? pts[(pts.length - 1) / 2] : pts[pts.length / 2 - 1].map((v, k) => (v + pts[pts.length / 2][k]) / 2);
    assert.ok(Math.hypot(l.x + l.width / 2 - mid[0], l.y + l.height / 2 - mid[1]) < 2, "label sits on the middle of its arrow");
  }
});

test("a self-loop on a pinned node stays beside it", () => {
  const d = draw({ title: "T", nodes: [{ id: "a", x: 700, y: 400 }, { id: "b" }], edges: [{ from: "a", to: "a", label: "retry" }, { from: "a", to: "b" }] });
  const a = d.node("a"), l = d.edgeLabel(0);
  assert.ok(!overlap(a, l), "label clears the box");
  assert.ok(l.x - (a.x + a.width) < 150 && Math.abs(l.y - a.y) < 150, "label is next to the box");
});

test("the title is centred over pinned nodes", () => {
  const d = draw({ title: "Map", nodes: [{ id: "a", x: 1000, y: 100 }, { id: "b", x: 1400, y: 100 }] });
  const t = d.elements.find((e) => e.text === "Map");
  assert.ok(Math.abs(t.x + t.width / 2 - 1200) < 2, `title centre ${t.x + t.width / 2}`);
});

test("nodes and zones without x/y keep the automatic layout", () => {
  const d = draw({ direction: "LR", nodes: [{ id: "a" }, { id: "b" }, { id: "c", x: 900, y: 500 }], edges: [{ from: "a", to: "b" }], groups: [{ id: "g", nodes: ["a", "b"] }] });
  const plain = draw({ direction: "LR", nodes: [{ id: "a" }, { id: "b" }, { id: "c" }], edges: [{ from: "a", to: "b" }], groups: [{ id: "g", nodes: ["a", "b"] }] });
  for (const k of ["x", "y", "width", "height"]) assert.equal(d.group("g")[k], plain.group("g")[k]);
  assert.deepEqual(d.edge(0), plain.edge(0));
});
