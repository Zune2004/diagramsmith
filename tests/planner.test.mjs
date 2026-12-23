import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { planInteractive, MAX_CGROUPS } from "../skills/diagramsmith/tools/interactive.mjs";

test("planInteractive computes correct variant count for collapsible groups", () => {
  const spec = {
    title: "Order Flow",
    nodes: [
      { id: "a", label: "A" },
      { id: "b", label: "B" },
      { id: "c", label: "C" },
      { id: "d", label: "D" }
    ],
    edges: [
      { from: "a", to: "b" },
      { from: "b", to: "c" },
      { from: "c", to: "d" }
    ],
    groups: [
      { id: "g1", label: "Group 1", nodes: ["a", "b"] },
      { id: "g2", label: "Group 2", nodes: ["c", "d"] }
    ]
  };

  const warnings = [];
  const plan = planInteractive(spec, {
    rootFile: "test.json",
    loadSpec: () => ({}),
    warn: (m) => warnings.push(m)
  });

  assert.equal(plan.docs.length, 1);
  const doc = plan.docs[0];
  assert.equal(doc.cgroups.length, 2);
  // 2 collapsible groups -> 2^2 = 4 variants
  assert.equal(doc.variants.length, 4);
  assert.deepEqual(doc.variants.map(v => v.key), ["00", "01", "10", "11"]);
  assert.equal(warnings.length, 0);
});

test("planInteractive respects MAX_CGROUPS cap", () => {
  const spec = {
    title: "Cap Test",
    nodes: [
      { id: "n1", label: "1" }, { id: "n2", label: "2" },
      { id: "n3", label: "3" }, { id: "n4", label: "4" },
      { id: "n5", label: "5" }, { id: "n6", label: "6" },
      { id: "n7", label: "7" }, { id: "n8", label: "8" }
    ],
    groups: [
      { id: "g1", nodes: ["n1", "n2"] },
      { id: "g2", nodes: ["n3", "n4"] },
      { id: "g3", nodes: ["n5", "n6"] },
      { id: "g4", nodes: ["n7", "n8"] }
    ]
  };

  const warnings = [];
  const plan = planInteractive(spec, {
    rootFile: "test.json",
    loadSpec: () => ({}),
    warn: (m) => warnings.push(m)
  });

  assert.equal(plan.docs[0].cgroups.length, MAX_CGROUPS);
  assert.ok(warnings.some(w => w.includes(`only ${MAX_CGROUPS} collapsible zones`)));
});

test("planInteractive generates breadth-first autoTour when no steps are specified", () => {
  const spec = {
    title: "Pipeline",
    nodes: [
      { id: "in", label: "Input" },
      { id: "proc", label: "Process" },
      { id: "out", label: "Output" }
    ],
    edges: [
      { from: "in", to: "proc" },
      { from: "proc", to: "out" }
    ]
  };

  const plan = planInteractive(spec, {
    rootFile: "test.json",
    loadSpec: () => ({}),
    warn: () => {}
  });

  const doc = plan.docs[0];
  assert.equal(doc.autoSteps, true);
  assert.ok(doc.steps.length > 0);
  assert.equal(doc.steps[0].nodes[0], "in");
});

test("planInteractive handles nested drill diagrams up to MAX_DEPTH", () => {
  const leafSpec = {
    title: "Level 3",
    nodes: [{ id: "l1", label: "Leaf Node" }],
    edges: []
  };

  const midSpec = {
    title: "Level 2",
    nodes: [{ id: "m1", label: "Mid Node", drill: leafSpec }],
    edges: []
  };

  const rootSpec = {
    title: "Level 1",
    nodes: [{ id: "r1", label: "Root Node", drill: midSpec }],
    edges: []
  };

  const plan = planInteractive(rootSpec, {
    rootFile: "test.json",
    loadSpec: () => ({}),
    warn: () => {}
  });

  assert.equal(plan.docs.length, 3);
  assert.equal(plan.docs[0].depth, 0);
  assert.equal(plan.docs[1].depth, 1);
  assert.equal(plan.docs[2].depth, 2);
});

function drillFixture(t) {
  const tmp = path.resolve("_brief/tmp");
  fs.mkdirSync(tmp, { recursive: true });
  const base = fs.mkdtempSync(path.join(tmp, "drill-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const specs = path.join(base, "specs");
  fs.mkdirSync(specs);
  const outside = path.join(base, "outside");
  function write(name, label, drill) {
    const file = path.resolve(specs, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ nodes: [{ id: "entry", label, drill }] }));
    return file;
  }
  const secret = write("../outside/secret.json", "CANARY-OUTSIDE");
  function run(drill) {
    const rootFile = write("root.json", "Root", drill);
    const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
    const warnings = [], loads = [];
    const plan = planInteractive(read(rootFile), {
      rootFile,
      loadSpec(file) { loads.push(file); return read(file); },
      warn: message => warnings.push(message)
    });
    return { plan, warnings, loads };
  }
  return { specs, outside, secret, write, run };
}

function assertOutsideRejected({ plan, warnings, loads }) {
  assert.deepEqual(loads, []);
  assert.deepEqual(warnings, ['node "entry": drill files must live inside the root spec\'s folder, ignored']);
  assert.equal(plan.docs.length, 1);
  assert.doesNotMatch(JSON.stringify(plan), /CANARY-OUTSIDE/);
}

test("rejects relative escapes", t => {
  assertOutsideRejected(drillFixture(t).run("../outside/secret.json"));
});

test("rejects absolute outside paths", t => {
  const f = drillFixture(t);
  assertOutsideRejected(f.run(f.secret));
});

test("rejects outside junctions", t => {
  const f = drillFixture(t);
  try {
    fs.symlinkSync(f.outside, path.join(f.specs, "link"), "junction");
  } catch (error) {
    return t.skip(error.message);
  }
  assertOutsideRejected(f.run("link/secret.json"));
});

for (const target of [null, "../top-level-sibling.json", "deeper.json"]) {
  test("loads sub/child.json" + (target ? " then " + target : ""), t => {
    const f = drillFixture(t);
    f.write("sub/child.json", "Child", target);
    if (target) f.write("sub/" + target, "Nested");
    const { plan, warnings } = f.run("sub/child.json");
    assert.deepEqual(warnings, []);
    assert.deepEqual(plan.docs.map(d => d.spec.nodes[0].label),
      target ? ["Root", "Child", "Nested"] : ["Root", "Child"]);
  });
}

test("preserves missing file and loop warnings", t => {
  const { run } = drillFixture(t);
  assert.deepEqual(run("missing.json").warnings, ['node "entry": drill file not found: missing.json']);
  assert.deepEqual(run("root.json").warnings, ['node "entry": drill "root.json" would loop back to a parent diagram, ignored']);
});
