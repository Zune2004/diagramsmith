import test from "node:test";
import assert from "node:assert/strict";
import { planInteractive } from "../skills/diagramsmith/tools/interactive.mjs";

test("interactive planner preserves and normalizes strings with hostile characters", () => {
  const hostileTitle = "<script>alert('xss')</script>";
  const hostileDetail = `<img src=x onerror=alert('pwned')> & "quotes"`;

  const spec = {
    title: hostileTitle,
    nodes: [
      { id: "n1", label: "<Node 1>", detail: hostileDetail }
    ],
    edges: []
  };

  const plan = planInteractive(spec, {
    rootFile: "test.json",
    loadSpec: () => ({}),
    warn: () => {}
  });

  const doc = plan.docs[0];
  assert.equal(doc.title, "<script>alert('xss')</script>");
  const variantNode = doc.variants[0].spec.nodes[0];
  assert.equal(variantNode.label, "<Node 1>");
  assert.equal(variantNode.detail, hostileDetail);
});
