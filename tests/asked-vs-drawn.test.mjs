import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { Readable } from "node:stream";

import { parseMermaid } from "../skills/diagramsmith/tools/mermaid.mjs";
import { specToScene } from "../skills/diagramsmith/tools/diagram.mjs";
import { MCP_TOOLS, startMcpServer } from "../skills/diagramsmith/tools/mcp.mjs";
import { resolveStyle } from "../skills/diagramsmith/tools/styles.mjs";
import { getContrastRatio } from "../skills/diagramsmith/tools/color.mjs";

const styleFor = (preset = "sketch") => resolveStyle({}, { preset });

function sceneOf(spec, preset = "sketch") {
  const meta = [];
  const scene = specToScene(spec, meta, styleFor(preset), () => {});
  return { scene, meta };
}

function elementFor(spec, id, { text = false, preset = "sketch" } = {}) {
  const { scene, meta } = sceneOf(spec, preset);
  const i = meta.findIndex((m) => m.k === "node" && m.id === id && Boolean(m.lbl) === text);
  assert.notEqual(i, -1, `no ${text ? "text" : "box"} element for node ${id}`);
  return scene.elements[i];
}

function boxOf(spec, id, preset) {
  return elementFor(spec, id, { preset });
}

function labelOf(spec, id, preset) {
  return elementFor(spec, id, { text: true, preset });
}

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

function payloadFromHtml(html) {
  const match = html.match(/<script[^>]*id="ix-payload"[^>]*>([^<]+)<\/script>/);
  assert.ok(match, "interactive HTML has no #ix-payload");
  return JSON.parse(zlib.gunzipSync(Buffer.from(match[1].trim(), "base64")).toString("utf8")).data;
}

test("MCP render_interactive schema advertises preset with render_diagram wording", () => {
  const diagramTool = MCP_TOOLS.find((t) => t.name === "render_diagram");
  const interactiveTool = MCP_TOOLS.find((t) => t.name === "render_interactive");
  const preset = interactiveTool.inputSchema.properties.preset;
  assert.ok(preset, "render_interactive inputSchema must include preset");
  assert.equal(preset.type, "string");
  assert.ok(preset.enum.includes("blueprint"));
  assert.equal(preset.description, diagramTool.inputSchema.properties.preset.description);
});

test("MCP render_interactive opens in the requested preset and embeds styles with preset first", async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "ds-mcp-preset-"));
  const prev = process.env.DIAGRAMSMITH_OUT;
  process.env.DIAGRAMSMITH_OUT = outDir;
  try {
    const spec = {
      title: "Preset check",
      nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
      edges: [{ from: "a", to: "b" }],
    };
    const replies = await exchangeMcp([
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "render_interactive", arguments: { spec, preset: "blueprint", name: "preset-only" } },
      }),
      JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "render_interactive",
          arguments: { spec, preset: "blueprint", styles: "sketch,clean", name: "preset-and-styles" },
        },
      }),
    ]);
    for (const r of replies) assert.ok(!r.result.isError, `render_interactive failed: ${JSON.stringify(r)}`);

    const files = fs.readdirSync(outDir).filter((f) => f.endsWith(".html"));
    const only = files.find((f) => f.startsWith("preset-only-"));
    const both = files.find((f) => f.startsWith("preset-and-styles-"));
    assert.ok(only && both, `expected both HTML files, got ${files.join(", ")}`);

    const onlyData = payloadFromHtml(fs.readFileSync(path.join(outDir, only), "utf8"));
    assert.equal(onlyData.style, "blueprint");
    assert.deepEqual(onlyData.styles.map((s) => s.id), ["blueprint"]);

    const bothData = payloadFromHtml(fs.readFileSync(path.join(outDir, both), "utf8"));
    assert.equal(bothData.style, "blueprint");
    assert.deepEqual(bothData.styles.map((s) => s.id), ["blueprint", "sketch", "clean"]);
  } finally {
    if (prev === undefined) delete process.env.DIAGRAMSMITH_OUT;
    else process.env.DIAGRAMSMITH_OUT = prev;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

test("Mermaid style fill is a filled box with the active style's normal stroke, before or after the node", () => {
  const after = parseMermaid("flowchart LR\n A[Box] --> B\n style A fill:#ffd966");
  const before = parseMermaid("flowchart LR\n style A fill:#ffd966\n A[Box] --> B");
  for (const spec of [after, before]) {
    const box = boxOf(spec, "A", "blueprint");
    assert.equal(box.backgroundColor, "#ffd966");
    assert.equal(box.strokeColor, "#e8f1ff");
    assert.equal(box.fillStyle, "solid");
  }
});

test("Mermaid style fill and stroke map to fill and stroke; only stroke keeps the normal fill", () => {
  const both = parseMermaid("flowchart LR\n A --> B\n style A fill:#ffd966,stroke:#112233");
  const a = boxOf(both, "A");
  assert.equal(a.backgroundColor, "#ffd966");
  assert.equal(a.strokeColor, "#112233");

  const onlyStroke = parseMermaid("flowchart LR\n A --> B\n style A stroke:#112233");
  const b = boxOf(onlyStroke, "A");
  assert.equal(b.strokeColor, "#112233");
  assert.equal(b.backgroundColor, "transparent");
});

test("Mermaid classDef works through both class A,B hot and A:::hot, regardless of directive order", () => {
  const first = parseMermaid(
    "flowchart LR\n classDef hot fill:#f00,stroke:#900\n class A,B hot\n A[One]:::hot --> B[Two] --> C[Three]"
  );
  for (const id of ["A", "B"]) {
    const box = boxOf(first, id);
    assert.equal(box.backgroundColor, "#f00");
    assert.equal(box.strokeColor, "#900");
  }
  const c = boxOf(first, "C");
  assert.notEqual(c.backgroundColor, "#f00");
  assert.notEqual(c.strokeColor, "#900");

  const lateDef = parseMermaid(
    "flowchart LR\n A[One]:::hot --> B[Two]\n classDef hot fill:#f00,stroke:#900\n class B hot"
  );
  for (const id of ["A", "B"]) {
    const box = boxOf(lateDef, id);
    assert.equal(box.backgroundColor, "#f00");
    assert.equal(box.strokeColor, "#900");
  }
});

test("Mermaid named colours use real CSS colours, not palette names", () => {
  const spec = parseMermaid("flowchart LR\n A --> B\n style A fill:red,stroke:blue");
  const box = boxOf(spec, "A");
  assert.equal(box.backgroundColor.toLowerCase(), "#ff0000");
  assert.equal(box.strokeColor.toLowerCase(), "#0000ff");
});

test("box text stays readable on light and dark Mermaid fills", () => {
  for (const preset of ["sketch", "blueprint", "midnight"]) {
    for (const fill of ["#ffd966", "#112233"]) {
      const spec = parseMermaid(`flowchart LR\n A[Readable] --> B\n style A fill:${fill}`);
      const box = boxOf(spec, "A", preset);
      const label = labelOf(spec, "A", preset);
      assert.equal(box.backgroundColor, fill);
      const ratio = getContrastRatio(label.strokeColor, fill);
      assert.ok(ratio >= 4.5, `${preset} ${fill}: text ${label.strokeColor} contrast ${ratio} < 4.5`);
    }
  }
});

test('A plain JSON "color": "#hex" keeps the hollow stroke-only look', () => {
  const spec = { nodes: [{ id: "a", label: "A", color: "#ffd966" }], edges: [] };
  const box = boxOf(spec, "a");
  assert.equal(box.strokeColor, "#ffd966");
  assert.equal(box.backgroundColor, "transparent");
});

test("prototype property names and unknown colour names fall back to the default colour pair", () => {
  for (const color of ["constructor", "toString", "__proto__", "hasOwnProperty", "definitely-not-a-colour"]) {
    const spec = { nodes: [{ id: "a", label: "A", color }], edges: [] };
    const box = boxOf(spec, "a");
    assert.equal(box.strokeColor, "#1e1e1e", `stroke for ${color}`);
    assert.equal(box.backgroundColor, "transparent", `fill for ${color}`);
  }
});

function longChain(direction, count = 5000) {
  const nodes = Array.from({ length: count }, (_, i) => ({ id: `n${i}`, label: "N" }));
  const edges = nodes.slice(1).map((_, i) => ({ from: `n${i}`, to: `n${i + 1}` }));
  return { direction, nodes, edges };
}

test("fallback iterative layout mirrors BT vertically (b.y < a.y for a -> b)", () => {
  const spec = longChain("BT");
  const a = boxOf(spec, "n0");
  const b = boxOf(spec, "n1");
  assert.ok(b.y < a.y, `BT drew b at y=${b.y}, a at y=${a.y}`);
});

test("fallback iterative layout mirrors RL horizontally (b.x < a.x for a -> b)", () => {
  const spec = longChain("RL");
  const a = boxOf(spec, "n0");
  const b = boxOf(spec, "n1");
  assert.ok(b.x < a.x, `RL drew b at x=${b.x}, a at x=${a.x}`);
});

test("Mermaid style lists and the default class colour nodes and never become boxes", () => {
  const { nodes } = parseMermaid([
    "flowchart TD", "A-->B", "B-->C", "classDef default stroke:#111111", "classDef a,b fill:#ff0000",
    "class A a", "style B,C fill:blue", "classDef empty", "class A",
  ].join("\n"));
  assert.deepEqual(nodes.map((n) => [n.id, n.fillColor, n.strokeColor]),
    [["A", "#ff0000", "#111111"], ["B", "#0000ff", "#111111"], ["C", "#0000ff", "#111111"]]);
});
