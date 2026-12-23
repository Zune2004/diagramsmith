import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

import { parseMermaid } from "../skills/diagramsmith/tools/mermaid.mjs";
import { specToScene } from "../skills/diagramsmith/tools/diagram.mjs";
import { getContrastRatio, adjustTextColorForContrast } from "../skills/diagramsmith/tools/color.mjs";

const CLI = fileURLToPath(new URL("../skills/diagramsmith/tools/diagram.mjs", import.meta.url));
const NO_CHROME_ENV = {
  ...process.env,
  CHROME_PATH: path.join(os.tmpdir(), "nonexistent-chrome-bin"),
  PUPPETEER_EXECUTABLE_PATH: "",
};

test("excalidraw re-rendering file.excalidraw -o file.png does not fail self-overwrite check", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "excal-rerender-"));
  try {
    const scene = specToScene({ nodes: [{ id: "a", label: "A" }], edges: [] });
    const inFile = path.join(tmp, "diagram.excalidraw");
    const outFile = path.join(tmp, "diagram.png");
    fs.writeFileSync(inFile, JSON.stringify(scene));

    const r = spawnSync(process.execPath, [CLI, "excalidraw", inFile, "-o", outFile], {
      encoding: "utf8",
      env: NO_CHROME_ENV,
    });

    assert.equal(
      r.stderr.includes("output file would overwrite input file"),
      false,
      `Expected no overwrite error for .excalidraw -> .png, got: ${r.stderr}`
    );
    assert.ok(r.stderr.includes("CHROME_PATH"), `Expected execution to proceed to browser check, got: ${r.stderr}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("parseMermaid ignores classDef and class directives instead of creating phantom nodes", () => {
  const spec = parseMermaid(`
flowchart LR
  classDef highlight fill:#f9f,stroke:#333,stroke-width:4px
  A[Start] --> B[End]
  class A highlight
`);
  assert.deepEqual(spec.nodes.map((n) => n.id), ["A", "B"]);
  assert.equal(spec.edges.length, 1);
});

test("parseMermaid does not split arrows or double-dashes inside quoted node labels", () => {
  const spec = parseMermaid(`
flowchart LR
  A["Read --> Write"] --> B["foo -- bar"]
`);
  assert.equal(spec.nodes.length, 2);
  assert.equal(spec.nodes[0].id, "A");
  assert.equal(spec.nodes[0].label, "Read --> Write");
  assert.equal(spec.nodes[1].id, "B");
  assert.equal(spec.nodes[1].label, "foo -- bar");
  assert.equal(spec.edges.length, 1);
});

test("parseMermaid does not split ampersands (&) inside node labels", () => {
  const spec = parseMermaid(`
flowchart LR
  A["Auth & Billing"] --> B["Logs & Metrics"]
`);
  assert.equal(spec.nodes.length, 2);
  assert.equal(spec.nodes[0].id, "A");
  assert.equal(spec.nodes[0].label, "Auth & Billing");
  assert.equal(spec.nodes[1].id, "B");
  assert.equal(spec.nodes[1].label, "Logs & Metrics");
  assert.equal(spec.edges.length, 1);
});

test("parseMermaid parses inline edge labels containing hyphens (-- non-blocking -->)", () => {
  const spec = parseMermaid(`
flowchart LR
  A[Client] -- non-blocking --> B[Queue]
`);
  assert.deepEqual(spec.nodes.map((n) => n.id), ["A", "B"]);
  assert.equal(spec.edges.length, 1);
  assert.equal(spec.edges[0].from, "A");
  assert.equal(spec.edges[0].to, "B");
  assert.equal(spec.edges[0].label, "non-blocking");
});

test("parseMermaid parses pipe edge labels with whitespace before the pipe (--> |yes|)", () => {
  const spec = parseMermaid(`
flowchart LR
  A{OK?} --> |yes| B[Done]
`);
  assert.deepEqual(spec.nodes.map((n) => n.id), ["A", "B"]);
  assert.equal(spec.edges.length, 1);
  assert.equal(spec.edges[0].from, "A");
  assert.equal(spec.edges[0].to, "B");
  assert.equal(spec.edges[0].label, "yes");
});

test("parseMermaid keeps top-level flowchart direction when a subgraph sets its own direction", () => {
  const spec = parseMermaid(`
flowchart TB
  subgraph Backend
    direction LR
    api[API] --> db[(DB)]
  end
  client[Client] --> api
`);
  assert.equal(spec.direction, "TB");
  assert.equal(spec.groups.length, 1);
});

test("parseMermaid parses stateDiagram-v2 state descriptions (StateId : description)", () => {
  const spec = parseMermaid(`
stateDiagram-v2
  Idle : Waiting for input
  [*] --> Idle
`);
  const idle = spec.nodes.find((n) => n.id === "Idle");
  assert.ok(idle);
  assert.equal(idle.label, "Waiting for input");
});

test("specToScene sizes node containers using per-node fontSize so labels do not overflow", () => {
  const scene = specToScene({
    nodes: [{ id: "big", label: "Important Service", fontSize: 40 }],
    edges: [],
  });
  const rect = scene.elements.find((e) => e.type === "rectangle");
  const text = scene.elements.find((e) => e.type === "text");
  assert.ok(rect && text);
  assert.ok(rect.width >= text.width, `rect.width (${rect.width}) < text.width (${text.width})`);
  assert.ok(rect.height >= text.height, `rect.height (${rect.height}) < text.height (${text.height})`);
});

test("adjustTextColorForContrast achieves 4.5:1 on mid-tone backgrounds (0.18 < L <= 0.5)", () => {
  const bg = "#aaaaaa"; // relative luminance ~0.402
  const adjusted = adjustTextColorForContrast("#495057", bg, 4.5);
  const ratio = getContrastRatio(adjusted, bg);
  assert.ok(ratio >= 4.5, `Expected contrast >= 4.5 on ${bg}, got ${ratio} with ${adjusted}`);
});

// Compact form: [source, nodes as "id:label", edges as "from>to:label:style:arrow"]
const flow = (src) => {
  const spec = parseMermaid(src);
  return {
    nodes: spec.nodes.map((n) => `${n.id}:${n.label}`),
    edges: spec.edges.map((e) => `${e.from}>${e.to}:${e.label || ""}:${e.style || "solid"}:${e.arrow || "end"}`),
    spec,
  };
};
const cases = {
  "semicolons end statements": ["graph LR;\n A[One];\n A-->B;", ["A:One", "B:B"], ["A>B::solid:end"]],
  "several statements on one line": ["graph LR; A-->B; B-->C", ["A:A", "B:B", "C:C"], ["A>B::solid:end", "B>C::solid:end"]],
  "a semicolon inside a label is text": ['flowchart LR\n A["a; b"] --> B[c; d]', ["A:a; b", "B:c; d"], ["A>B::solid:end"]],
  ":::class suffix is not part of the id": ["flowchart LR\n A[Hi]:::hot --> B:::cold", ["A:Hi", "B:B"], ["A>B::solid:end"]],
  "longer arrows": ["flowchart LR\n A ----> B\n B ===> C\n C -..-> D\n D ---- E", ["A:A", "B:B", "C:C", "D:D", "E:E"], ["A>B::solid:end", "B>C::solid:end", "C>D::dashed:end", "D>E::solid:none"]],
  "inline labels without spaces": ["flowchart LR\n A --yes--> B\n A--no-->C", ["A:A", "B:B", "C:C"], ["A>B:yes:solid:end", "A>C:no:solid:end"]],
  "inline labels on open, dotted and thick links": ["flowchart LR\n A -- text --- B\n B -. v1.2 .-> C\n C == a=b ==> D", ["A:A", "B:B", "C:C", "D:D"], ["A>B:text:solid:none", "B>C:v1.2:dashed:end", "C>D:a=b:solid:end"]],
  "cross and circle ends": ["flowchart LR\n A --x B\n B --o C\n C o--o D", ["A:A", "B:B", "C:C", "D:D"], ["A>B::solid:end", "B>C::solid:end", "C>D::solid:both"]],
  "ampersand without spaces": ["flowchart LR\n A&B-->C", ["A:A", "B:B", "C:C"], ["A>C::solid:end", "B>C::solid:end"]],
  "quoted pipe label may contain a pipe": ['flowchart LR\n A -->|"a | b"| B', ["A:A", "B:B"], ["A>B:a | b:solid:end"]],
  "click, linkStyle and accTitle lines are not nodes": ['flowchart LR\n accTitle: My chart\n A-->B\n click A "https://x.y"\n linkStyle 0 stroke:red', ["A:A", "B:B"], ["A>B::solid:end"]],
  "ids that merely start with a directive word are nodes": ["flowchart LR\n classroom[Room] --> clicker", ["classroom:Room", "clicker:clicker"], ["classroom>clicker::solid:end"]],
  "YAML front matter is skipped": ["---\ntitle: Hello\n---\nflowchart LR\n A-->B", ["A:A", "B:B"], ["A>B::solid:end"]],
  "%% inside a label is text": ['flowchart LR\n A["50%% off"] --> B %% note', ["A:50%% off", "B:B"], ["A>B::solid:end"]],
  "subroutine, double circle and flag shapes": ['flowchart LR\n A[["Sub"]] --> B(((Dbl))) --> C>flag]', ["A:Sub", "B:Dbl", "C:flag"], ["A>B::solid:end", "B>C::solid:end"]],
  "apostrophes in unquoted labels": ["flowchart LR\n A[Don't] -->|it's ok| B[Can't stop]", ["A:Don't", "B:Can't stop"], ["A>B:it's ok:solid:end"]],
  "unquoted brackets protect arrows": ["flowchart LR\n A[x --> y] --> B{a & b}", ["A:x --> y", "B:a & b"], ["A>B::solid:end"]],
  "a backslash before the closing quote is text": ['flowchart LR\n A["C:\\logs\\"] --> B["x"]', ["A:C:\\logs\\", "B:x"], ["A>B::solid:end"]],
  "invisible links draw no edge": ["flowchart LR\n A ~~~ B", ["A:A", "B:B"], []],
  "dashed ids": ["flowchart LR\n api-gw-->auth-svc --> x-1[X]", ["api-gw:api-gw", "auth-svc:auth-svc", "x-1:X"], ["api-gw>auth-svc::solid:end", "auth-svc>x-1::solid:end"]],
};
for (const [name, [src, nodes, edges]] of Object.entries(cases)) {
  test(`parseMermaid: ${name}`, () => {
    const r = flow(src);
    assert.deepEqual(r.nodes, nodes);
    assert.deepEqual(r.edges, edges);
  });
}

test("parseMermaid: header direction survives a trailing semicolon", () => {
  assert.equal(parseMermaid("graph LR;\n A-->B;").direction, "LR");
});

test("parseMermaid: unquoted multi-word subgraph title is kept whole", () => {
  const { groups } = parseMermaid("flowchart LR\n subgraph My Backend\n A-->B\n end\n subgraph s2 [Data layer]\n C\n end");
  assert.deepEqual(groups.map((g) => g.label), ["My Backend", "Data layer"]);
  assert.equal(groups[1].id, "s2");
  assert.deepEqual(groups[0].nodes, ["A", "B"]);
});

test("parseMermaid: state description after a transition, colon kept in the text", () => {
  const spec = parseMermaid("stateDiagram-v2\n A --> B : go\n A : desc: two");
  assert.equal(spec.nodes.find((n) => n.id === "A").label, "desc: two");
  assert.equal(spec.nodes.length, 2);
  assert.equal(spec.edges[0].label, "go");
});

test("parseMermaid: multi-line state notes do not become state descriptions", () => {
  const spec = parseMermaid("stateDiagram-v2\n A --> B\n note right of A\n B : not a description\n end note\n note left of B : short");
  assert.deepEqual(spec.nodes.map((n) => `${n.id}:${n.label}`), ["A:A", "B:B"]);
});
