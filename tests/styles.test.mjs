import test from "node:test";
import assert from "node:assert/strict";
import { resolveStyle } from "../skills/diagramsmith/tools/styles.mjs";

test("resolveStyle defaults to sketch preset", () => {
  const style = resolveStyle({}, {});
  assert.equal(style.id, "sketch");
  assert.equal(style.roughness, 1);
  assert.equal(style.font, "hand");
});

test("resolveStyle respects CLI preset override", () => {
  const style = resolveStyle({ preset: "sketch" }, { preset: "blueprint" });
  assert.equal(style.id, "blueprint");
  assert.equal(style.roughness, 0);
  assert.equal(style.font, "mono");
  assert.equal(style.mode, "dark");
});

test("resolveStyle applies custom style overrides on top of preset", () => {
  const style = resolveStyle({
    preset: "clean",
    style: {
      font: "code",
      roughness: 2,
      strokeWidth: 3
    }
  }, {});

  assert.equal(style.id, "clean");
  assert.equal(style.font, "code");
  assert.equal(style.roughness, 2);
  assert.equal(style.strokeWidth, 3);
});

test("resolveStyle provides complete palette for named colors", () => {
  const style = resolveStyle({}, { preset: "midnight" });
  assert.ok(style.palette.blue);
  assert.ok(Array.isArray(style.palette.blue));
  assert.equal(style.palette.blue.length, 2);
});

test("resolveStyle emits warnings for unrecognized preset and options", () => {
  const warnings = [];
  resolveStyle({
    preset: "nonexistent",
    style: { invalidProp: 123 }
  }, { warn: (w) => warnings.push(w) });

  assert.ok(warnings.some(w => w.includes('unknown preset "nonexistent"')));
  assert.ok(warnings.some(w => w.includes('unknown option "invalidProp"')));
});

test("resolveStyle colour validation rejects invalid colours and url beacons", () => {
  assert.throws(
    () => resolveStyle({ style: { canvas: "url(http://x)" } }),
    /style: canvas/i
  );

  assert.throws(
    () => resolveStyle({ style: { ink: "red;}" } }),
    /style: ink/i
  );

  assert.throws(
    () => resolveStyle({ style: { accent: "#12345g" } }),
    /style: accent/i
  );

  assert.throws(
    () => resolveStyle({ style: { palette: { blue: ["url(http://x)", "#ffffff"] } } }),
    /style: palette\.blue\[0\]/i
  );

  assert.throws(
    () => resolveStyle({ style: { palette: { blue: ["#000000", "url(http://x)"] } } }),
    /style: palette\.blue\[1\]/i
  );

  assert.throws(
    () => resolveStyle({ style: { palette: { blue: "url(http://x)" } } }),
    /style: palette\.blue/i
  );
});

test("resolveStyle accepts valid hex forms (#rgb, #rrggbb, #rrggbbaa) and named colours", () => {
  const style = resolveStyle({
    style: {
      canvas: "#fff",
      ink: "#123456",
      accent: "#12345678",
      palette: {
        blue: ["#123", "#456789"],
        green: "teal",
        red: "#ff0000aa"
      }
    }
  });

  assert.equal(style.canvas, "#fff");
  assert.equal(style.ink, "#123456");
  assert.equal(style.accent, "#12345678");
  assert.deepEqual(style.palette.blue, ["#123", "#456789"]);
});
