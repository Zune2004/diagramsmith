import test from "node:test";
import assert from "node:assert/strict";
import { parseMermaid } from "../skills/diagramsmith/tools/mermaid.mjs";
import { specToScene } from "../skills/diagramsmith/tools/diagram.mjs";
import { buildInteractiveHtml, planInteractive } from "../skills/diagramsmith/tools/interactive.mjs";
import { resolveStyle } from "../skills/diagramsmith/tools/styles.mjs";

test("import resolves forward, nested, internal and empty subgraph endpoints", () => {
  const spec = parseMermaid(`flowchart LR
    phase0 --> phase1
    subgraph phase0 [Preparation]
      A
      subgraph Inner
        B --> C
      end
      phase0 --> C
      A --> phase0
    end
    subgraph phase1
      D --> E
    end
    Inner --> phase1
    phase1 --> empty
    subgraph empty [Empty zone]
    end
    subgraph unused
    end
    style phase0 fill:red
    style unused stroke:blue
    classDef highlight fill:yellow
    class unused,Inner highlight
  `);
  assert.deepEqual(spec.nodes.map(({ id, label }) => [id, label]).sort(), [
    ["A", "A"], ["B", "B"], ["C", "C"], ["D", "D"], ["E", "E"], ["empty", "Empty zone"],
  ]);
  assert.deepEqual(spec.groups.map(({ id, label, nodes }) => [id, label, nodes]), [
    ["phase0", "Preparation", ["A", "B", "C"]],
    ["Inner", "Inner", ["B", "C"]],
    ["phase1", "phase1", ["D", "E"]],
  ]);
  assert.deepEqual(spec.edges, [
    { from: "C", to: "D", fromGroup: "phase0", toGroup: "phase1" },
    { from: "B", to: "C" },
    { from: "B", to: "C", fromGroup: "phase0" },
    { from: "A", to: "B", toGroup: "phase0" },
    { from: "D", to: "E" },
    { from: "C", to: "D", fromGroup: "Inner", toGroup: "phase1" },
    { from: "E", to: "empty", fromGroup: "phase1" },
  ]);
});

test("import keeps multiline node and edge labels and recovers from an unclosed quote", () => {
  const spec = parseMermaid(`flowchart LR
    %% ignore an unmatched "
    A["one
two"] -->|"send
receive"| B
    B -- "inline
label" --> C
    broken["never closed
    C --> D["still read"]
    D --> E
    last["also open
    E --> F
  `);
  const labels = new Map(spec.nodes.map(({ id, label }) => [id, label]));
  assert.equal(labels.get("A"), "one\ntwo");
  assert.equal(labels.get("D"), "still read");
  assert.deepEqual(spec.edges, [
    { from: "A", to: "B", label: "send\nreceive" },
    { from: "B", to: "C", label: "inline\nlabel" },
    { from: "C", to: "D" },
    { from: "D", to: "E" },
    { from: "E", to: "F" },
  ]);
});

test("import reads modern node shapes and edge ids in chains", () => {
  const spec = parseMermaid(`flowchart LR
    store@{ shape: cyl, label: "PostgreSQL" }
    e1@{ animate: true }
    A e1@--> b@{ shape: rect, label: "B, with --> and }" } --> store
    b e2@-.-> c@{ shape: circle } --> d@{ shape: stadium }
    d --> e@{ shape: diam } --> f@{ shape: hex } --> g@{ shape: decision }
    g --> h@{ shape: something }
  `);
  assert.deepEqual(spec.nodes.map(({ id, label, shape }) => [id, label, shape]), [
    ["store", "PostgreSQL", "ellipse"], ["A", "A", "rectangle"], ["b", "B, with --> and }", "rectangle"],
    ["c", "c", "ellipse"], ["d", "d", "ellipse"], ["e", "e", "diamond"],
    ["f", "f", "diamond"], ["g", "g", "diamond"], ["h", "h", "rectangle"],
  ]);
  assert.deepEqual(spec.edges, [
    { from: "A", to: "b" }, { from: "b", to: "store" }, { from: "b", to: "c", style: "dashed" },
    { from: "c", to: "d" }, { from: "d", to: "e" }, { from: "e", to: "f" },
    { from: "f", to: "g" }, { from: "g", to: "h" },
  ]);
});

test("import preserves labels consisting only of blanks", () => {
  const { nodes } = parseMermaid('flowchart LR\n x[ ] --> y{{" "}}\n plain');
  assert.deepEqual(nodes, [
    { id: "x", label: "", shape: "rectangle" },
    { id: "y", label: "", shape: "diamond" },
    { id: "plain", label: "plain", shape: "rectangle" },
  ]);
});

test("drawing clips and binds group arrows on all four directions", () => {
  const spec = {
    nodes: [{ id: "a", label: "" }, { id: "b" }, { id: "c" }, { id: "d" }],
    groups: [{ id: "left", nodes: ["a", "b"] }, { id: "right", nodes: ["c", "d"] }],
    edges: [{ from: "b", to: "c", fromGroup: "left", toGroup: "right" }],
  };
  for (const direction of ["LR", "RL", "TB", "BT"]) {
    const meta = [];
    const { elements } = specToScene({ ...spec, direction }, meta);
    const find = (kind, id, label = false) =>
      elements[meta.findIndex((m) => m.k === kind && m.id === id && Boolean(m.lbl) === label)];
    const arrow = find("edge", 0);
    for (const [id, point, binding] of [
      ["left", arrow.points[0], arrow.startBinding],
      ["right", arrow.points.at(-1), arrow.endBinding],
    ]) {
      const frame = find("group", id);
      const x = arrow.x + point[0], y = arrow.y + point[1];
      const dx = x - frame.x, dy = y - frame.y;
      assert.ok(dx >= -2 && dx <= frame.width + 2 && dy >= -2 && dy <= frame.height + 2, `${direction} ${id} bounds`);
      assert.ok(Math.min(Math.abs(dx), Math.abs(dx - frame.width), Math.abs(dy), Math.abs(dy - frame.height)) <= 2,
        `${direction} ${id} border`);
      assert.equal(binding.elementId, frame.id);
      assert.ok(frame.boundElements.some(({ type, id }) => type === "arrow" && id === arrow.id));
    }
    assert.ok(find("node", "a").width >= 100 && find("node", "a").width <= 180);
    assert.equal(find("node", "a", true)?.text ?? "", "");
  }
  const loop = specToScene({
    nodes: [{ id: "a" }], groups: [{ id: "single", nodes: ["a"] }],
    edges: [{ from: "a", to: "a", fromGroup: "single" }],
  }).elements.find((element) => element.type === "arrow");
  assert.ok(loop.width > 2 && loop.height > 2);
});

test("drawing rejects an unknown group name on either endpoint", () => {
  for (const field of ["fromGroup", "toGroup"]) {
    assert.throws(() => specToScene({
      nodes: [{ id: "a" }, { id: "b" }],
      edges: [{ from: "a", to: "b", [field]: "missing-zone" }],
    }), { message: 'edge references unknown group "missing-zone"' });
  }
});

test("page text names group endpoints and blank nodes and keeps collapsed links", () => {
  const plan = planInteractive({
    tour: false,
    nodes: [{ id: "a", label: "Worker 1" }, { id: "b", label: "Worker 2" }, { id: "out", label: "" }],
    groups: [{ id: "pool", label: "Worker Pool", nodes: ["a", "b"] }],
    edges: [
      { from: "out", to: "a", toGroup: "pool", label: "submit" },
      { from: "b", to: "out", fromGroup: "pool", label: "return" },
    ],
  }, { rootFile: "flow.mmd", warn: assert.fail });
  const style = resolveStyle({});
  for (const v of plan.docs[0].variants) {
    v.render = { [style.id]: { scene: {}, meta: [], svg: '<svg viewBox="0 0 10 10"></svg>' } };
  }
  const html = buildInteractiveHtml({ plan, styles: [style], colorOf: () => ["#000", "#fff"] });
  const outline = html.slice(html.indexOf('<section id="ix-outline"'), html.indexOf("</section>", html.indexOf('<section id="ix-outline"')));
  assert.deepEqual(outline.match(/<li>(?:<strong>[^<]*<\/strong>|[^<]*)<\/li>/g), [
    "<li><strong>Worker 1</strong></li>", "<li><strong>Worker 2</strong></li>", "<li><strong>out</strong></li>",
    "<li>out -&gt; Worker Pool: submit</li>", "<li>Worker Pool -&gt; out: return</li>",
  ]);
  assert.deepEqual(plan.docs[0].variants.find((v) => v.key === "1").spec.edges, [
    { from: "out", to: "__grp_pool", label: "submit", style: undefined },
    { from: "__grp_pool", to: "out", label: "return", style: undefined },
  ]);
});

test("import reads circle and cross line ends without spaces, and trapezoids", () => {
  const d = parseMermaid(`flowchart LR
    NS[Service] --Watch for--oSUB
    NS --Stop--xEVT
    a o-.-o b
    c -. "not allowed" .-x d
    e ==x f
    k[/Up\\] --- l[\\Down/]`);
  assert.deepEqual(d.edges.map((e) => [e.from, e.to, e.label ?? ""]), [
    ["NS", "SUB", "Watch for"], ["NS", "EVT", "Stop"], ["a", "b", ""], ["c", "d", "not allowed"], ["e", "f", ""], ["k", "l", ""],
  ]);
  assert.deepEqual(d.nodes.filter((n) => n.label !== n.id).map((n) => n.label), ["Service", "Up", "Down"]);
});

test("two subgraphs with one title stay two frames", () => {
  const d = parseMermaid(`flowchart TB
    subgraph "Same title"
      a
    end
    subgraph "Same title"
      b
    end
    a --> b`);
  assert.deepEqual(d.groups.map((g) => [g.label, g.nodes]), [["Same title", ["a"]], ["Same title", ["b"]]]);
  assert.equal(new Set(d.groups.map((g) => g.id)).size, 2);
});

test("import keeps names that look like keywords, short dotted links and unquoted labels over several lines", () => {
  const d = parseMermaid(`flowchart TD
    Style --> Panel
    Class --> End
    a .-> b
    v1.2 --> b
    Init[Init
      - Configure camera
      - Run dependents] --> Done(
      ready
    )
    open[never closed
    c --> d`);
  assert.deepEqual(d.edges.map((e) => `${e.from}>${e.to}${e.style ? ":" + e.style : ""}`), ["Style>Panel", "Class>End", "a>b:dashed", "v1.2>b", "Init>Done", "c>d"]);
  assert.match(d.nodes.find((n) => n.id === "Init").label, /^Init\s+- Configure camera\s+- Run dependents$/);
  assert.equal(d.nodes.find((n) => n.id === "Done").label, "ready");
});
