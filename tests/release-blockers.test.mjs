import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderExcalidraw, renderInteractive, specToScene } from "../skills/diagramsmith/tools/diagram.mjs";
import { adjustTextColorForContrast, applyDarkFilter, getContrastRatio, selectLabelColors } from "../skills/diagramsmith/tools/color.mjs";
import { PRESETS, resolveStyle } from "../skills/diagramsmith/tools/styles.mjs";
import { parseMermaid } from "../skills/diagramsmith/tools/mermaid.mjs";

test("a Mermaid zone and a box can share a name without redirecting an arrow", () => {
  const spec = parseMermaid("flowchart LR\n source --> DB\n subgraph DB\n DB[(Database)] --> Store\n end");
  assert.deepEqual(spec.nodes.map(({ id, label }) => [id, label]), [
    ["source", "source"], ["DB", "Database"], ["Store", "Store"],
  ]);
  assert.notEqual(spec.groups[0].id, "DB");
  assert.deepEqual(spec.groups[0].nodes, ["DB", "Store"]);
  assert.deepEqual(spec.edges, [{ from: "source", to: "DB" }, { from: "DB", to: "Store" }]);
});

test("a bare zone endpoint still targets the zone frame", () => {
  const spec = parseMermaid("flowchart LR\n source --> DB\n subgraph DB\n Store\n end");
  assert.deepEqual(spec.edges, [{ from: "source", to: "Store", toGroup: "DB" }]);
});

test("Mermaid style fill:none overrides the default class fill and keeps text color", () => {
  const { nodes } = parseMermaid("flowchart LR\n A --> B\n classDef default fill:navy,color:white\n style A fill:none,color:black");
  assert.equal(nodes[0].fill, "none");
  assert.equal(nodes[0].textColor, "#000000");
  assert.equal(nodes[1].fillColor, "#000080");
  assert.equal(nodes[1].textColor, "#ffffff");
});

test("capitalized Subgraph and End are ordinary node identifiers", () => {
  const spec = parseMermaid("flowchart LR\n Subgraph --> End\n subgraph lower\n A\n end");
  assert.deepEqual(spec.nodes.map(({ id }) => id), ["Subgraph", "End", "A"]);
  assert.deepEqual(spec.groups, [{ id: "lower", label: "lower", nodes: ["A"], color: "gray" }]);
});

test("Unreleased starts with the Node requirement and names the import additions", () => {
  const notes = fs.readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8").split(/^## /m)[1];
  const first = notes.split(/\r?\n/).find((line) => line.startsWith("- "));
  assert.match(first, /22\.13 or newer.*Node 20.*22\.13.*0\.4\.6/);
  assert.match(notes, /%%\{init\}%%.*multiple lines/);
  assert.match(notes, /fromGroup.*toGroup/);
});

test("CSS dark conversion uses the filter's sRGB matrix and clamps saturated colors", () => {
  assert.deepEqual(["#000", "#fff", "#f00", "#0f0", "#00f", "#808080"].map(applyDarkFilter),
    ["#ededed", "#121212", "#ff9090", "#008f00", "#ceceff", "#7f7f7f"]);
});

test("filled red labels handle the dark filter as well as the original fill", () => {
  const fill = "#ff0000";
  const { ink, halo } = selectLabelColors(["#1e1e1e"], [fill]);
  for (const display of [(color) => color, applyDarkFilter]) {
    const direct = getContrastRatio(display(ink), display(fill));
    const outlined = halo && getContrastRatio(display(ink), display(halo));
    assert.ok(direct >= 4.5 || outlined >= 4.5, "text must have a contrasting fill or halo");
  }
});

const cssNames = `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue
blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson
cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen
darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey
darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite
forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink
indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral
lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen
lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta
maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue
mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin
navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen
paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple
red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue
slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet
wheat white whitesmoke yellow yellowgreen`.split(/\s+/);

let seed = 0x23ae3751;
const randomFills = Array.from({ length: 200 }, () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return "#" + (seed >>> 8).toString(16).padStart(6, "0");
});
const spec = parseMermaid("flowchart LR\n" + [...cssNames, ...randomFills]
  .map((fill, i) => `n${i}[Label]\nstyle n${i} fill:${fill}`).join("\n"));

function displayedBackgrounds(preset, fillKind, fill) {
  if (fillKind === "none") return [preset.canvas];
  if (fillKind === "solid") return [fill];
  return [preset.canvas, fill];
}

function assertReadable(ink, halo, backgrounds, preset, message) {
  const dark = preset.mode === "dark" ? (hex) => hex : applyDarkFilter;
  for (const display of [(hex) => hex, dark]) {
    if (halo) assert.ok(getContrastRatio(display(ink), display(halo)) >= 4.5, message);
    else for (const bg of backgrounds) {
      assert.ok(getContrastRatio(display(ink), display(bg)) >= 4.5, message);
    }
  }
}

test("all CSS names and 200 seeded RGB fills stay readable in every preset", (t) => {
  assert.equal(new Set(cssNames).size, 148);
  assert.equal(new Set(randomFills).size, 200);
  assert.equal(spec.nodes.length, 348);
  const counts = {};
  for (const [name, preset] of Object.entries(PRESETS)) {
    counts[name] = {};
    for (const fillKind of ["solid", "hachure", "none"]) {
      let named = 0;
      let random = 0;
      for (const [i, node] of spec.nodes.entries()) {
        assert.match(node.fillColor, /^#[a-f0-9]{6}$/i);
        const backgrounds = displayedBackgrounds(preset, fillKind, node.fillColor);
        const previous = fillKind === "none" ? preset.ink : adjustTextColorForContrast(preset.ink, node.fillColor);
        const { ink, halo } = selectLabelColors([previous, preset.ink], backgrounds, { nativeDark: preset.mode === "dark" });
        assertReadable(ink, halo, backgrounds, preset, `${name} ${fillKind} ${node.fillColor}`);
        if (halo && i < cssNames.length) named++;
        if (halo && i >= cssNames.length) random++;
      }
      counts[name][fillKind] = [named, random];
    }
  }
  t.diagnostic(JSON.stringify(counts));
});

const dagreAvailable = ["../node_modules/@dagrejs/dagre", "../skills/diagramsmith/tools/node_modules/@dagrejs/dagre"]
  .some((dir) => fs.existsSync(new URL(dir, import.meta.url)));

test("actual rendered scene colors expose contrast or a halo for every fill and preset", {
  skip: dagreAvailable ? false : "@dagrejs/dagre is missing from this checkout",
}, () => {
  for (const [name, preset] of Object.entries(PRESETS)) {
    for (const fillKind of ["solid", "hachure", "none"]) {
      const nodes = spec.nodes.map((node) => ({ ...node, fill: fillKind }));
      const { elements } = specToScene({ nodes }, undefined, resolveStyle({}, { preset: name }), () => {});
      assert.equal(elements.length, nodes.length * 2);
      for (const [i, node] of nodes.entries()) {
        const box = elements[i * 2];
        const label = elements[i * 2 + 1];
        assert.equal(box.backgroundColor, fillKind === "none" ? "transparent" : node.fillColor);
        assert.equal(box.fillStyle, fillKind === "hachure" ? "hachure" : "solid");
        assert.equal(label.type, "text");
        assertReadable(label.strokeColor, label.customData?.labelHalo,
          displayedBackgrounds(preset, fillKind, box.backgroundColor), preset, `${name} ${fillKind} ${node.fillColor}`);
      }
    }
  }
});

test("a readable custom label takes precedence and a low-contrast one is replaced", {
  skip: dagreAvailable ? false : "@dagrejs/dagre is missing from this checkout",
}, () => {
  const styled = parseMermaid("flowchart LR\n A --> B\n classDef default fill:navy,color:white\n style B color:navy");
  const meta = [];
  const { elements } = specToScene(styled, meta, resolveStyle({}, { preset: "sketch" }));
  const labels = elements.filter((_, i) => meta[i].k === "node" && meta[i].lbl);
  assert.equal(labels[0].strokeColor, "#ffffff");
  assert.notEqual(labels[1].strokeColor, "#000080");
  assertReadable(labels[1].strokeColor, labels[1].customData?.labelHalo, ["#000080"], PRESETS.sketch, "B");
});

function scratch(t) {
  const prefix = fileURLToPath(new URL("./ds4-scratch-", import.meta.url));
  const folder = fs.mkdtempSync(prefix);
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  return folder;
}

test("interactive reads UTF-16 LE and BE with a BOM in Mermaid and JSON", async (t) => {
  const dir = scratch(t);
  for (const [ext, text, expected] of [
    ["mmd", "flowchart LR\nA[Grüße] --> B[明日]", { id: "A", label: "Grüße", shape: "rectangle" }],
    ["json", '{"nodes":[{"id":"A","label":"明日"}]}', { id: "A", label: "明日" }],
  ]) {
    for (const bigEndian of [false, true]) {
      const input = path.join(dir, bigEndian ? `be.${ext}` : `le.${ext}`);
      const data = Buffer.from("\uFEFF" + text, "utf16le");
      fs.writeFileSync(input, bigEndian ? data.swap16() : data);
      const out = path.join(dir, "out.json");
      await renderInteractive(input, { out, json: true, log: () => {} });
      assert.deepEqual(JSON.parse(fs.readFileSync(out, "utf8")).nodes[0], expected);
    }
  }
});

test("a UTF-16 input without a BOM gives one actionable diagnostic", async (t) => {
  const file = path.join(scratch(t), "without-bom.json");
  fs.writeFileSync(file, '{"nodes":[{"id":"A"}]}', "utf16le");
  await assert.rejects(renderInteractive(file, { out: file + ".out.json" }), {
    message: file + ": UTF-16 input needs a byte-order mark (BOM); save it with a BOM or as UTF-8",
  });
});

test("large charts announce exact counts before layout and quick charts stay quiet", async (t) => {
  const messages = t.mock.method(console, "error", () => {});
  const dir = scratch(t);
  for (const count of [2, 3000]) {
    const nodes = Array.from({ length: count }, (_, i) => ({ id: `n${i}` }));
    const edges = nodes.slice(1).map((node, i) => ({ from: nodes[i].id, to: node.id }));
    // A bad endpoint aborts before Dagre. The progress line must already have been emitted.
    edges.push({ from: "n0", to: "missing" });
    await assert.rejects(renderExcalidraw(null, { raw: { nodes, edges }, out: path.join(dir, "layout.json"), log: () => {} }),
      { message: 'edge references unknown node "missing"' });
    assert.deepEqual(messages.mock.calls.map(({ arguments: args }) => args), count === 2 ? [] : [
      ["diagramsmith: laying out 3000 boxes and 3000 arrows. Large charts can take minutes."],
    ]);
  }
});
