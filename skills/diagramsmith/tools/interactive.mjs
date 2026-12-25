// Interactive mode, build side (pure functions, no browser):
//   planInteractive()        spec -> docs (root + nested "drill" diagrams) -> variants (one per collapsed-zone combination)
//   buildInteractiveHtml()   rendered SVGs + metadata -> one self-contained HTML file
// The viewer itself lives in tools/viewer/.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { hoistFonts } from "./fonts.mjs";
import { getRelativeLuminance } from "./color.mjs";

const VIEWER = path.join(path.dirname(fileURLToPath(import.meta.url)), "viewer");
const read = (f) => fs.readFileSync(path.join(VIEWER, f), "utf8");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const str = (v) => (v == null ? "" : String(v));
const oneLine = (s) => str(s).replace(/\s*\n\s*/g, " ").trim();

export const MAX_DEPTH = 3;      // nested diagrams below the root
export const MAX_CGROUPS = 3;    // collapsible zones per diagram (each combination is pre-rendered: 2^n variants)

// ------------------------------------------------------------------ plan

export function planInteractive(rootSpec, { rootFile, loadSpec, warn }) {
  if (!rootSpec || typeof rootSpec !== "object") {
    throw new Error("invalid diagram spec: expected an object");
  }
  if (rootSpec.nodes !== undefined && !Array.isArray(rootSpec.nodes)) {
    throw new Error('invalid diagram spec: "nodes" must be an array');
  }
  const docs = [];
  let realRoot;

  const visit = (spec, dir, parent, chain, depth, fallbackTitle) => {
    const id = `d${docs.length}`;
    const doc = { id, spec, parent, depth, title: oneLine(spec.title) || fallbackTitle || "Diagram", drills: Object.create(null) };
    docs.push(doc);
    doc.stepMs = Number(spec.stepMs) > 400 ? Number(spec.stepMs) : (parent ? docs.find((d) => d.id === parent.doc).stepMs : 3500);
    const nodeIds = new Set();
    for (const n of spec.nodes || []) {
      if (nodeIds.has(n.id)) {
        throw new Error(`duplicate node id "${n.id}"`);
      }
      nodeIds.add(n.id);
    }

    // --- nested diagrams: node.drill = inline spec object, or a path to another spec.json
    for (const n of spec.nodes || []) {
      if (!n.drill) continue;
      if (depth >= MAX_DEPTH) { warn(`node "${n.id}": drill is nested deeper than ${MAX_DEPTH} levels, ignored`); continue; }
      let child, childDir = dir, nextChain = chain;
      if (typeof n.drill === "string") {
        const f = path.resolve(dir, n.drill);
        if (chain.includes(f)) { warn(`node "${n.id}": drill "${n.drill}" would loop back to a parent diagram, ignored`); continue; }
        if (!fs.existsSync(f)) { warn(`node "${n.id}": drill file not found: ${n.drill}`); continue; }
        realRoot ??= fs.realpathSync(path.dirname(rootFile));
        const realFile = fs.realpathSync(f);
        const rel = path.relative(realRoot, realFile);
        if (!rel || rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel)) {
          warn(`node "${n.id}": drill files must live inside the root spec's folder, ignored`);
          continue;
        }
        child = loadSpec(realFile); childDir = path.dirname(f); nextChain = [...chain, f];
      } else child = n.drill;
      if (!child || !Array.isArray(child.nodes) || !child.nodes.length) { warn(`node "${n.id}": drill needs a spec with "nodes", ignored`); continue; }
      doc.drills[n.id] = visit(child, childDir, { doc: id, node: n.id }, nextChain, depth + 1, oneLine(n.label ?? n.id)).id;
    }

    // --- collapsible zones (groups). Outermost/disjoint groups only; every combination is rendered ahead of time.
    const rawGroups = (spec.groups || []).map((g, idx) => {
      const members = [...new Set((g.nodes || []).filter((m) => nodeIds.has(m)))];
      return { g, idx, members, memberSet: new Set(members) };
    });
    const isNested = (entry) => entry.members.length > 0 && rawGroups.some((other) =>
      other !== entry &&
      (other.members.length > entry.members.length || (other.members.length === entry.members.length && other.idx < entry.idx)) &&
      entry.members.every((m) => other.memberSet.has(m))
    );
    const taken = new Set();
    doc.cgroups = [];
    for (const entry of rawGroups) {
      const { g, members } = entry;
      if (g.collapsible === false) continue;
      if (members.length === 0 || (members.length === 1 && g.collapsed !== true)) continue;
      if (isNested(entry)) continue;
      if (members.some((m) => taken.has(m))) { warn(`group "${g.id}" shares nodes with another group, not collapsible`); continue; }
      if (doc.cgroups.length >= MAX_CGROUPS) { warn(`group "${g.id}": only ${MAX_CGROUPS} collapsible zones per diagram, not collapsible`); continue; }
      members.forEach((m) => taken.add(m));
      doc.cgroups.push({ id: g.id, label: oneLine(g.label ?? g.id), color: g.color || "gray", nodes: members, detail: str(g.detail), collapsed: g.collapsed === true });
    }
    const n = doc.cgroups.length;
    doc.initial = n ? doc.cgroups.map((g) => (g.collapsed ? "1" : "0")).join("") : "x";
    doc.base = n ? "0".repeat(n) : "x";
    doc.variants = [];
    for (let m = 0; m < 2 ** n; m++) {
      const key = n ? m.toString(2).padStart(n, "0") : "x";
      const collapsed = new Set(doc.cgroups.filter((_, i) => key[i] === "1").map((g) => g.id));
      doc.variants.push({ key, ...variantSpec(spec, doc.cgroups, collapsed) });
    }

    // --- guided steps
    doc.steps = (spec.steps || []).map((s, i) => normalizeStep(s, i, spec, nodeIds, warn, doc.drills));
    doc.autoSteps = false;
    const inTree = Boolean(parent) || Object.keys(doc.drills).length > 0;
    if (!doc.steps.length && spec.tour !== false) { doc.steps = autoTour(spec, { allowSmall: inTree }); doc.autoSteps = doc.steps.length > 0; }
    return doc;
  };

  visit(rootSpec, path.dirname(rootFile), null, [rootFile], 0, "");
  return { docs, story: buildStory(docs) };
}

// No explicit steps: walk the graph breadth-first from its sources, one step per level, so every diagram can be presented.
function autoTour(spec, { allowSmall = false } = {}) {
  const nodes = (spec.nodes || []).filter((n) => n.shape !== "text"), edges = spec.edges || [];
  if (!nodes.length || (!allowSmall && nodes.length < 3)) return [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const incoming = new Set(edges.filter((e) => e.from !== e.to && byId.has(e.from)).map((e) => e.to));
  const roots = nodes.filter((n) => !incoming.has(n.id)).map((n) => n.id);
  let level = roots.length ? roots : [nodes[0].id];
  const seen = new Set(level), levels = [];
  while (level.length) {
    levels.push(level);
    const next = [];
    for (const id of level) for (const e of edges) if (e.from === id && byId.has(e.to) && !seen.has(e.to)) { seen.add(e.to); next.push(e.to); }
    level = next;
  }
  const rest = nodes.map((n) => n.id).filter((id) => !seen.has(id));
  if (rest.length) levels.push(rest);
  const MAX = 12;
  const merged = [];
  const per = Math.ceil(levels.length / MAX);
  for (let i = 0; i < levels.length; i += per) merged.push(levels.slice(i, i + per).flat());
  const done = new Set();
  return merged.map((ids) => {
    ids.forEach((id) => done.add(id));
    const into = edges.filter((e) => ids.includes(e.to) && done.has(e.from) && !ids.includes(e.from)).map((e) => [e.from, e.to]);
    const within = edges.filter((e) => ids.includes(e.from) && ids.includes(e.to)).map((e) => [e.from, e.to]);
    const names = ids.map((id) => oneLine(byId.get(id).label ?? id));
    const title = names.join(" · ");
    const text = ids.map((id) => str(byId.get(id).tooltip) || firstLine(byId.get(id).detail)).filter(Boolean).join(" ");
    return { title: title.length > 70 ? Array.from(title).slice(0, 67).join("") + "..." : title, text, notes: "", dive: [], nodes: ids, edges: [...into, ...within] };
  });
}
const firstLine = (md) => {
  const l = str(md).split("\n").map((x) => x.trim()).find((x) => x && !x.startsWith("```")) || "";
  return Array.from(l.replace(/^[-*]\s+/, "").replace(/[*`]/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")).slice(0, 160).join("");
};

// One continuous walk through every diagram: a doc's steps in order, diving into the nested diagrams a step
// names (or, if none are named, after the last step), then coming back for the next step.
function buildStory(docs) {
  const byId = new Map(docs.map((d) => [d.id, d]));
  const out = [];
  const walk = (doc, path) => {
    const here = [...path, doc.id], seen = new Set();
    doc.steps.forEach((s, i) => {
      out.push({ doc: doc.id, i, path: here });
      for (const nodeId of s.dive || []) { const child = doc.drills[nodeId]; if (child && !seen.has(child)) { seen.add(child); walk(byId.get(child), here); } }
    });
    for (const child of Object.values(doc.drills)) if (!seen.has(child)) { seen.add(child); walk(byId.get(child), here); }
  };
  walk(docs[0], []);
  return out;
}

function normalizeStep(s, i, spec, nodeIds, warn, drills = Object.create(null)) {
  const ok = (id) => (nodeIds.has(id) ? true : (warn(`step ${i + 1}: unknown node "${id}", ignored`), false));
  const edges = [];
  for (const e of s.edges || []) {
    if (Array.isArray(e)) edges.push([e[0], e[1]]);
    else if (typeof e === "number") { const ed = (spec.edges || [])[e]; if (ed) edges.push([ed.from, ed.to]); else warn(`step ${i + 1}: no edge #${e}`); }
    else if (e && e.from) edges.push([e.from, e.to]);
  }
  const nodes = (s.nodes || []).filter(ok);
  for (const [a, b] of edges) for (const x of [a, b]) if (ok(x) && !nodes.includes(x)) nodes.push(x);
  if (!s.edges && nodes.length > 1) {
    for (const e of spec.edges || []) if (nodes.includes(e.from) && nodes.includes(e.to)) edges.push([e.from, e.to]);
  }
  const dive = (Array.isArray(s.dive) ? s.dive : s.dive ? [s.dive] : []).filter((id) => drills[id] || (warn(`step ${i + 1}: dive "${id}" has no nested diagram, ignored`), false));
  return { title: oneLine(s.title) || `Step ${i + 1}`, text: str(s.text), notes: str(s.notes), dive, nodes, edges: edges.filter(([a, b]) => nodeIds.has(a) && nodeIds.has(b)) };
}

// A copy of the spec with some zones collapsed to a single node. Edges into/out of a zone are re-pointed at it and merged.
function variantSpec(spec, cgroups, collapsedIds) {
  const aliasMap = new Map();
  const collapsed = cgroups.filter((g) => collapsedIds.has(g.id));
  for (const g of collapsed) {
    for (const m of g.nodes) {
      aliasMap.set(m, `__grp_${g.id}`);
    }
  }

  const nodes = (spec.nodes || []).filter((n) => !aliasMap.has(n.id));
  for (const g of collapsed) {
    const noun = g.nodes.length === 1 ? "component" : "components";
    nodes.push({
      id: `__grp_${g.id}`, label: `${g.label}\n+${g.nodes.length} ${noun}`, color: g.color, fill: "hachure",
      tooltip: `${g.nodes.length} ${noun}, collapsed`, detail: g.detail, isGroup: true, gid: g.id, count: g.nodes.length,
    });
  }

  const knownIds = new Set((spec.nodes || []).map((n) => n.id));
  const removedGroups = new Set();
  const groups = [];
  for (const g of spec.groups || []) {
    const remaining = (g.nodes || []).filter((m) => !aliasMap.has(m));
    if (collapsedIds.has(g.id) || (aliasMap.size && !remaining.some((m) => knownIds.has(m)))) {
      removedGroups.add(g.id);
      continue;
    }
    groups.push(remaining.length === (g.nodes || []).length ? g : { ...g, nodes: remaining });
  }

  const rawEdges = [];
  const merged = new Map();
  const mergedRecords = new Set();
  for (const e of spec.edges || []) {
    const repointed = aliasMap.has(e.from) || aliasMap.has(e.to);
    if (!repointed) {
      rawEdges.push(e);
      continue;
    }
    const from = aliasMap.get(e.from) || e.from;
    const to = aliasMap.get(e.to) || e.to;
    if (from === to) continue;
    const edge = { ...e, from, to };
    if (removedGroups.has(edge.fromGroup)) delete edge.fromGroup;
    if (removedGroups.has(edge.toGroup)) delete edge.toGroup;
    const k = JSON.stringify([from, to, edge.fromGroup, edge.toGroup]);
    let m = merged.get(k);
    if (!m) {
      m = { ...edge, labels: e.label ? [e.label] : [], dashed: e.style === "dashed", n: 1 };
      merged.set(k, m);
      mergedRecords.add(m);
      rawEdges.push(m);
    } else {
      if (e.label && !m.labels.includes(e.label)) m.labels.push(e.label);
      if (e.detail) m.detail = [m.detail, e.detail].filter(Boolean).join("\n\n");
      m.dashed = m.dashed && e.style === "dashed"; m.n++;
    }
  }
  const edges = rawEdges.map((item) => {
    if (!mergedRecords.has(item)) return item;
    const { labels, dashed, n, ...e } = item;
    return {
      ...e, label: labels.length > 2 ? `${labels.slice(0, 2).join(", ")} +${labels.length - 2}` : labels.join(", "),
      style: dashed ? "dashed" : e.style === "dashed" ? "solid" : e.style,
    };
  });

  const alias = Object.create(null);
  for (const [k, v] of aliasMap) {
    alias[k] = v;
  }
  return { spec: { ...spec, nodes, edges, groups, steps: undefined }, alias };
}

// ------------------------------------------------------------------ html

// styles[0] is the one shown first; every other style is pre-rendered too, for the live Style menu.
// Each variant carries `render[styleId] = { meta, scene, svg }` (filled in by the caller).
// `embed` turns the page into an embed-ready file: one style by default, no auto-open contents drawer,
// a compact toolbar and a container-filling body. `outline` adds a plain, escapable HTML outline for
// search engines and screen readers (removed from view, not the DOM, once the viewer starts).
export function buildInteractiveHtml({ plan, styles, colorOf, dark, carriers = [], theme = undefined, embed = false, toolbar = "full", fullUrl = "", bg = "" }) {
  const order = [];                                     // every svg, in a fixed order, so fonts can be hoisted together
  for (const doc of plan.docs) for (const v of doc.variants) for (const st of styles) order.push(v.render[st.id]);
  const { svgs, css: fonts } = hoistFonts(order.map((r) => r.svg), carriers);
  order.forEach((r, i) => (r.svg = svgs[i]));

  const svgMap = {};
  const docs = {};
  for (const doc of plan.docs) {
    const variants = {};
    for (const v of doc.variants) {
      for (const st of styles) {
        const r = v.render[st.id];
        svgMap[`${doc.id}|${st.id}|${v.key}`] = r.svg;
        variants[`${st.id}|${v.key}`] = {
          meta: r.meta,
          alias: v.alias,
          nodes: (v.spec.nodes || []).map((n) => {
            const [baseStroke, baseBg] = colorOf(st, n.color);
            const stroke = n.strokeColor || baseStroke;
            const bg = n.fillColor || baseBg;
            return {
              id: n.id, label: str(n.label ?? n.id), shape: n.shape || "rectangle", stroke, bg: bg === "transparent" ? null : bg,
              tooltip: str(n.tooltip), detail: str(n.detail), link: str(n.link), drill: doc.drills[n.id] || "",
              isGroup: !!n.isGroup, gid: n.gid || "", count: n.count || 0,
            };
          }),
          edges: (v.spec.edges || []).map((e) => ({
            from: e.from, to: e.to, fromGroup: e.fromGroup, toGroup: e.toGroup,
            label: str(e.label), detail: str(e.detail), style: e.style || "solid",
          })),
          groups: (v.spec.groups || []).map((g) => ({ id: g.id, label: str(g.label ?? g.id), nodes: g.nodes || [], detail: str(g.detail), collapsible: doc.cgroups.some((c) => c.id === g.id) })),
        };
      }
    }
    const base = doc.variants.find((v) => v.key === doc.base);
    docs[doc.id] = {
      id: doc.id, title: doc.title, subtitle: str(doc.spec.subtitle), parent: doc.parent, steps: doc.steps, autoSteps: doc.autoSteps, stepMs: doc.stepMs,
      cgroups: doc.cgroups.map(({ id, label, nodes, detail }) => ({ id, label, nodes, detail })),
      initial: doc.initial, base: doc.base, variants,
      scenes: Object.fromEntries(styles.map((st) => [st.id, base.render[st.id].scene])),
    };
  }

  const root = plan.docs[0];
  const primaryStyle = styles[0];
  const isDarkCanvas = primaryStyle.mode === "dark" || getRelativeLuminance(primaryStyle.canvas) <= 0.5;

  const data = {
    root: root.id,
    dark: dark != null ? !!dark : isDarkCanvas,
    style: primaryStyle.id,
    styles: styles.map((st) => ({ id: st.id, name: st.name, mode: st.mode, canvas: st.canvas, ink: st.ink, accent: st.accent })),
    docs,
    story: plan.story,
  };
  if (theme !== undefined) {
    data.theme = theme;
  }
  if (embed) {
    data.embed = { toolbar, fullUrl: str(fullUrl) };
  }
  // Everything big (SVGs + metadata) travels as one gzip blob: the page unpacks it at start-up. ~5x smaller than inline.
  const payload = zlib.gzipSync(Buffer.from(JSON.stringify({ data, svgs: svgMap })), { level: 9 }).toString("base64");

  const parts = {
    TITLE: esc(root.title),
    CSS: read("viewer.css"),
    JS: read("viewer.js"),
    FONTS: fonts,
    PAYLOAD: payload,
    OUTLINE: buildOutline(plan),
    HTML_ATTRS: embed ? ` data-embed="1" data-toolbar="${esc(toolbar)}"${bg === "transparent" ? ' data-bg="transparent"' : ""}` : "",
    LOGO: "",
  };
  // One pass, so inserted content (which may contain "{{") is never re-scanned.
  return read("template.html").replace(/\{\{(TITLE|CSS|JS|FONTS|PAYLOAD|OUTLINE|HTML_ATTRS|LOGO)\}\}/g, (_, k) => parts[k]);
}

// A plain-text outline of everything the page shows: titles, nodes with their detail, edges, nested
// diagrams as nested lists, and steps in order. Uncompressed and escaped, so crawlers and screen
// readers get the content without running the viewer.
function buildOutline(plan) {
  const byId = new Map(plan.docs.map((d) => [d.id, d]));
  const renderDoc = (doc) => {
    const spec = doc.spec || {};
    const nodes = new Map((spec.nodes || []).map((n) => [n.id, n]));
    const groups = new Map((spec.groups || []).map((g) => [g.id, g]));
    const labelOf = (id, group) => {
      const item = groups.get(group) ?? nodes.get(id);
      return oneLine(item?.label) || item?.id || id;
    };
    const out = [`<section>`, `<h2>${esc(doc.title)}</h2>`];
    if (spec.subtitle) out.push(`<p>${esc(oneLine(spec.subtitle))}</p>`);
    out.push("<ul>");
    for (const n of spec.nodes || []) {
      const child = doc.drills[n.id];
      out.push(
        `<li><strong>${esc(labelOf(n.id))}</strong>` +
          (n.detail ? `<span>${esc(str(n.detail))}</span>` : "") +
          (child && byId.has(child) ? renderDoc(byId.get(child)) : "") +
          "</li>"
      );
    }
    out.push("</ul>");
    if ((spec.edges || []).length) {
      out.push("<ul>");
      for (const e of spec.edges) {
        out.push(`<li>${esc(labelOf(e.from, e.fromGroup))} -&gt; ${esc(labelOf(e.to, e.toGroup))}${e.label ? ": " + esc(oneLine(e.label)) : ""}</li>`);
      }
      out.push("</ul>");
    }
    if (doc.steps.length) {
      out.push("<ol>");
      for (const s of doc.steps) out.push(`<li><strong>${esc(s.title)}</strong>${s.text ? " " + esc(str(s.text)) : ""}</li>`);
      out.push("</ol>");
    }
    out.push("</section>");
    return out.join("\n");
  };
  return ["<section id=\"ix-outline\" class=\"visually-hidden\" aria-label=\"Page text outline\">", `<h1>${esc(oneLine(plan.docs[0].title))}</h1>`, renderDoc(plan.docs[0]), "</section>"].join("\n");
}
