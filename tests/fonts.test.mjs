import test from "node:test";
import assert from "node:assert/strict";
import { hoistFonts } from "../skills/diagramsmith/tools/fonts.mjs";

test("hoistFonts renames conflicting font families and hoists CSS", () => {
  const svg1 = `<svg><style class="style-fonts">@font-face { font-family: "Excalifont"; src: url("data:1"); }</style><text font-family="Excalifont">Hello</text></svg>`;
  const svg2 = `<svg><style class="style-fonts">@font-face { font-family: "Excalifont"; src: url("data:2"); }</style><text font-family="Excalifont">World</text></svg>`;

  const result = hoistFonts([svg1, svg2]);

  assert.ok(result.css.includes("font-family: Excalifont-1;"));
  assert.ok(result.css.includes("font-family: Excalifont-2;"));
  assert.ok(result.svgs[0].includes('font-family="Excalifont-1"'));
  assert.ok(result.svgs[1].includes('font-family="Excalifont-2"'));
  assert.ok(!result.svgs[0].includes('<style class="style-fonts">'));
  assert.ok(!result.svgs[1].includes('<style class="style-fonts">'));
});

test("hoistFonts uses carrier definitions across all SVGs", () => {
  const carrier = `<svg><style class="style-fonts">@font-face { font-family: "Cascadia"; src: url("data:carrier"); }</style></svg>`;
  const svg = `<svg><style class="style-fonts">@font-face { font-family: "Cascadia"; src: url("data:subset"); }</style><text font-family="Cascadia">Code snippet</text></svg>`;

  const result = hoistFonts([svg], [carrier]);

  assert.ok(result.css.includes("font-family: Cascadia-1;"));
  assert.ok(result.svgs[0].includes('font-family="Cascadia-1"'));
});
