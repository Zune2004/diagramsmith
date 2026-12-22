import test from "node:test";
import assert from "node:assert/strict";
import { PRESETS, COLOR_NAMES } from "../skills/diagramsmith/tools/styles.mjs";
import { getContrastRatio, adjustTextColorForContrast } from "../skills/diagramsmith/tools/color.mjs";

const PALETTE_SNAPSHOT = {
  sketch: {
    black: ["#1e1e1e", "#e9ecef"],
    gray: ["#495057", "#e9ecef"],
    blue: ["#1971c2", "#a5d8ff"],
    green: ["#2f9e44", "#b2f2bb"],
    red: ["#e03131", "#ffc9c9"],
    yellow: ["#f08c00", "#ffec99"],
    orange: ["#e8590c", "#ffd8a8"],
    violet: ["#6741d9", "#d0bfff"],
    teal: ["#0c8599", "#96f2d7"],
    pink: ["#c2255c", "#fcc2d7"],
  },
  clean: {
    black: ["#0f172a", "#e2e8f0"],
    gray: ["#475569", "#e2e8f0"],
    blue: ["#2563eb", "#dbeafe"],
    green: ["#16a34a", "#dcfce7"],
    red: ["#dc2626", "#fee2e2"],
    yellow: ["#ca8a04", "#fef9c3"],
    orange: ["#ea580c", "#ffedd5"],
    violet: ["#7c3aed", "#ede9fe"],
    teal: ["#0d9488", "#ccfbf1"],
    pink: ["#db2777", "#fce7f3"],
  },
  blueprint: {
    black: ["#e8f1ff", "#0b2545"],
    gray: ["#adb5bd", "#1d3557"],
    blue: ["#8ecae6", "#134074"],
    green: ["#b7e4c7", "#16423c"],
    red: ["#ffadad", "#5c1a1b"],
    yellow: ["#ffe66d", "#4a3f0a"],
    orange: ["#ffb86b", "#4d2a07"],
    violet: ["#cdb4db", "#3a2a5a"],
    teal: ["#7ae7d9", "#0d4a4a"],
    pink: ["#ffafcc", "#5a1a3a"],
  },
  midnight: {
    black: ["#e6e8ee", "#1d2129"],
    gray: ["#9aa4b2", "#1d2129"],
    blue: ["#4cc9f0", "#12303d"],
    green: ["#80ed99", "#12331d"],
    red: ["#ff6b6b", "#3a1517"],
    yellow: ["#ffd166", "#3a2e0c"],
    orange: ["#ff9f45", "#3a2410"],
    violet: ["#b388ff", "#271a45"],
    teal: ["#2dd4bf", "#0c3330"],
    pink: ["#ff6fb5", "#3a1428"],
  },
  mono: {
    black: ["#111111", "#bbbbbb"],
    gray: ["#333333", "#dcdcdc"],
    blue: ["#111111", "#c8c8c8"],
    green: ["#111111", "#e0e0e0"],
    red: ["#111111", "#a8a8a8"],
    yellow: ["#111111", "#f0f0f0"],
    orange: ["#111111", "#b8b8b8"],
    violet: ["#111111", "#d8d8d8"],
    teal: ["#111111", "#cfcfcf"],
    pink: ["#111111", "#e8e8e8"],
  },
  corporate: {
    black: ["#111827", "#e5e7eb"],
    gray: ["#374151", "#e5e7eb"],
    blue: ["#1e3a8a", "#dbe4f5"],
    green: ["#166534", "#dcefe2"],
    red: ["#9f1239", "#f8dce3"],
    yellow: ["#92400e", "#fdf0cf"],
    orange: ["#9a3412", "#fde3d0"],
    violet: ["#4c1d95", "#e6defa"],
    teal: ["#115e59", "#d5eeeb"],
    pink: ["#9d174d", "#f9dbe8"],
  },
  playful: {
    black: ["#212529", "#adb5bd"],
    gray: ["#495057", "#ced4da"],
    blue: ["#1c7ed6", "#74c0fc"],
    green: ["#2b8a3e", "#8ce99a"],
    red: ["#e03131", "#ff8787"],
    yellow: ["#e67700", "#ffd43b"],
    orange: ["#e8590c", "#ffa94d"],
    violet: ["#7048e8", "#b197fc"],
    teal: ["#0c8599", "#66d9e8"],
    pink: ["#d6336c", "#faa2c1"],
  },
};

test("palette snapshot matches current PRESETS", () => {
  for (const [presetId, preset] of Object.entries(PRESETS)) {
    const snapshot = PALETTE_SNAPSHOT[presetId];
    assert.ok(snapshot, `snapshot missing for preset ${presetId}`);
    for (const colorName of COLOR_NAMES) {
      const presetPalette = preset.palette[colorName];
      const snapPalette = snapshot[colorName];
      assert.ok(presetPalette, `preset ${presetId} missing palette for ${colorName}`);
      assert.ok(snapPalette, `snapshot missing palette for ${presetId}.${colorName}`);
      assert.deepEqual(presetPalette, snapPalette, `palette mismatch for ${presetId}.${colorName}`);
    }
  }
});

test("adjustTextColorForContrast returns input unchanged when contrast already passes", () => {
  // Black on white (21:1)
  assert.equal(adjustTextColorForContrast("#000000", "#ffffff"), "#000000");
  // White on black (21:1)
  assert.equal(adjustTextColorForContrast("#ffffff", "#000000"), "#ffffff");
  // Dark gray on white (12.6:1)
  assert.equal(adjustTextColorForContrast("#333333", "#ffffff"), "#333333");
  // Light gray on black (12.6:1)
  assert.equal(adjustTextColorForContrast("#cccccc", "#000000"), "#cccccc");
});

test("adjustTextColorForContrast darkens text on light background to meet 4.5:1", () => {
  // Green on white (sketch green #2f9e44 on #ffffff = 3.45:1)
  const adjusted = adjustTextColorForContrast("#2f9e44", "#ffffff");
  const ratio = getContrastRatio(adjusted, "#ffffff");
  assert.ok(ratio >= 4.5, `adjusted green on white: ${ratio}:1 (expected >= 4.5), got ${adjusted}`);
  // Hue should be preserved (within 10 degrees)
  const origHue = hexToHue("#2f9e44");
  const adjHue = hexToHue(adjusted);
  assert.ok(Math.abs(origHue - adjHue) <= 10, `hue shifted from ${origHue} to ${adjHue}`);

  // Clean green #16a34a on #ffffff = 3.30:1
  const adjusted2 = adjustTextColorForContrast("#16a34a", "#ffffff");
  const ratio2 = getContrastRatio(adjusted2, "#ffffff");
  assert.ok(ratio2 >= 4.5, `adjusted clean green on white: ${ratio2}:1 (expected >= 4.5), got ${adjusted2}`);

  // Playful green #2b8a3e on #fffdf5 = 4.29:1
  const adjusted3 = adjustTextColorForContrast("#2b8a3e", "#fffdf5");
  const ratio3 = getContrastRatio(adjusted3, "#fffdf5");
  assert.ok(ratio3 >= 4.5, `adjusted playful green on warm white: ${ratio3}:1 (expected >= 4.5), got ${adjusted3}`);
});

test("adjustTextColorForContrast lightens text on dark background to meet 4.5:1", () => {
  // Light gray on dark background
  const adjusted = adjustTextColorForContrast("#888888", "#111111");
  const ratio = getContrastRatio(adjusted, "#111111");
  assert.ok(ratio >= 4.5, `adjusted light gray on dark: ${ratio}:1 (expected >= 4.5), got ${adjusted}`);
});

test("group label text contrast >= 4.5 for all presets and all palette colours against canvas", () => {
  for (const [presetId, preset] of Object.entries(PRESETS)) {
    const canvas = preset.canvas;
    for (const colorName of COLOR_NAMES) {
      const [stroke, fill] = preset.palette[colorName];
      const adjusted = adjustTextColorForContrast(stroke, canvas);
      const ratio = getContrastRatio(adjusted, canvas);
      assert.ok(
        ratio >= 4.5,
        `preset ${presetId}, colour ${colorName}: contrast ${ratio}:1 on canvas ${canvas} (text: ${adjusted}, original stroke: ${stroke})`
      );
      // Also verify hue is preserved (within 10 degrees)
      const origHue = hexToHue(stroke);
      const adjHue = hexToHue(adjusted);
      assert.ok(
        Math.abs(origHue - adjHue) <= 10,
        `preset ${presetId}, colour ${colorName}: hue shifted from ${origHue} to ${adjHue}`
      );
    }
  }
});

function hexToHue(hex) {
  const h = hex.replace(/^#/, "");
  let r, g, b;
  if (h.length === 3) {
    r = parseInt(h[0] + h[0], 16) / 255;
    g = parseInt(h[1] + h[1], 16) / 255;
    b = parseInt(h[2] + h[2], 16) / 255;
  } else {
    r = parseInt(h.slice(0, 2), 16) / 255;
    g = parseInt(h.slice(2, 4), 16) / 255;
    b = parseInt(h.slice(4, 6), 16) / 255;
  }
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === min) return 0;
  const d = max - min;
  let hue;
  if (max === r) hue = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) hue = (b - r) / d + 2;
  else hue = (r - g) / d + 4;
  hue *= 60;
  return Math.round(hue);
}