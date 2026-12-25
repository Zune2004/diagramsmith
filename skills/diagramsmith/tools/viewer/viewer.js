(async () => {
"use strict";
const $ = (s, r = document) => r.querySelector(s);
// The page ships ONE gzip blob (every SVG + all metadata); unpack it before anything else.
async function waitForPayloadText() {
  const existing = $("#ix-payload")?.textContent?.trim();
  if (existing) return existing;
  return await new Promise((resolve) => {
    window.__dsBoot = (payloadText) => {
      delete window.__dsBoot;
      resolve(String(payloadText || "").trim());
    };
  });
}
async function loadPayload() {
  if (typeof DecompressionStream === "undefined") throw new Error("this page needs a current browser (Chrome, Edge, Firefox or Safari 16.4+)");
  const rawText = await waitForPayloadText();
  const bin = atob(rawText), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
}
const PAYLOAD = await loadPayload();
const D = PAYLOAD.data, SV = PAYLOAD.svgs, EMBED = D.embed || null;
const svgFrom = (docId, key) => { const t = document.createElement("template"); t.innerHTML = SV[`${docId}|${key}`]; return t.content.firstElementChild; };
const SVGNS = "http://www.w3.org/2000/svg";
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const oneLine = (s) => String(s).replace(/\s*\n\s*/g, " ").trim();
const narrow = () => innerWidth <= 640;
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};
const stageEl = $("#stage"), bar = $("#bar"), panel = $("#panel"), pBody = $("#p-body"), tip = $("#tip");
const mini = $("#mini"), miniVp = $("#mini-vp"), search = $("#q"), cardsEl = $("#cards"), stepbar = $("#stepbar");
const push = (m, k, v) => (m.get(k) || m.set(k, []).get(k)).push(v);
const topInset = () => bar.getBoundingClientRect().bottom + 10;

// ------------------------------------------------------------ small helpers
function md(src) {
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const inline = (s) => {
    let t = esc(s), p = "\x00MD";
    while (t.includes(p)) p += "_";
    const saved = [];
    const stash = (v) => `${p}${saved.push(v) - 1}\x01`;
    const bold = (x) => x.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    t = t.replace(/`([^`]+)`/g, (_, c) => stash(`<code>${c}</code>`));
    t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g, (_, label, url) =>
      stash(`<a href="${url}" target="_blank" rel="noopener noreferrer">${bold(label)}</a>`));
    t = bold(t);
    const reTok = new RegExp(p + "(\\d+)\x01", "g");
    while (t.includes(p)) t = t.replace(reTok, (_, i) => saved[+i]);
    return t;
  };
  let html = "", para = [], list = null, code = null;
  const flushP = () => { if (para.length) { html += "<p>" + inline(para.join(" ")) + "</p>"; para = []; } };
  const flushL = () => { if (list) { html += "<ul>" + list.map((x) => "<li>" + inline(x) + "</li>").join("") + "</ul>"; list = null; } };
  for (const ln of String(src).replace(/\r/g, "").split("\n")) {
    if (code) {
      if (/^```/.test(ln)) { html += "<pre><code>" + esc(code.join("\n")) + "</code></pre>"; code = null; } else code.push(ln);
      continue;
    }
    if (/^```/.test(ln)) { flushP(); flushL(); code = []; continue; }
    const li = ln.match(/^\s*[-*]\s+(.*)$/);
    if (li) { flushP(); (list || (list = [])).push(li[1]); continue; }
    if (!ln.trim()) { flushP(); flushL(); continue; }
    flushL(); para.push(ln.trim());
  }
  if (code) html += "<pre><code>" + esc(code.join("\n")) + "</code></pre>";
  flushP(); flushL();
  return html;
}

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === "class") el.className = v; else if (k === "html") el.innerHTML = v; else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null) el.append(c);
  return el;
}

function copyText(text, btn) {
  const done = () => { const o = btn.textContent; btn.textContent = "Copied"; setTimeout(() => (btn.textContent = o), 1400); };
  const fallback = () => {
    const ta = h("textarea", { style: "position:fixed;left:-999px" }); ta.value = text;
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); done(); } catch { /* nothing else to try */ }
    ta.remove();
  };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
}

function firstLine(src) {
  const l = String(src).split("\n").map((s) => s.trim()).find((s) => s && !s.startsWith("```")) || "";
  const t = l.replace(/^[-*]\s+/, "").replace(/[*`]/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  return t.length > 140 ? t.slice(0, 137) + "..." : t;
}

// ------------------------------------------------------------ tooltip
function showTip([a, b, c], e) {
  tip.replaceChildren();
  tip.appendChild(h("b", {}, a));
  if (b) tip.appendChild(h("span", {}, b));
  if (c) tip.appendChild(h("small", {}, c));
  tip.classList.add("show");
  const r = tip.getBoundingClientRect();
  tip.style.transform = `translate(${Math.min(e.clientX + 16, innerWidth - r.width - 8)}px, ${Math.min(e.clientY + 18, innerHeight - r.height - 8)}px)`;
}
function hideTip() { tip.classList.remove("show"); }

function edgeEnd(c, e, side) {
  const group = c.groups.get(e[side + "Group"]);
  if (group) return { k: "group", id: group.id, label: oneLine(group.label) || group.id };
  const id = e[side], node = c.nodes.get(id);
  const label = node?.isGroup ? c.foldedLabels.get(node.gid) : node?.label;
  return { k: "node", id, label: oneLine(label ?? "") || id };
}

function edgeTitle(c, e) {
  return `${edgeEnd(c, e, "from").label} → ${edgeEnd(c, e, "to").label}`;
}

function tipFor(V, t) {
  const c = V.cur();
  if (t.k === "node") {
    const n = c.nodes.get(t.id), i = (c.inn.get(t.id) || []).length, o = (c.out.get(t.id) || []).length;
    const extra = n.isGroup ? " · collapsed zone (double-click)" : n.drill ? " · opens a deeper diagram (double-click)" : "";
    return [oneLine(n.label), n.tooltip || firstLine(n.detail), `${i} in · ${o} out${extra}`];
  }
  if (t.k === "edge") {
    const e = c.data.edges[+t.id];
    return [edgeTitle(c, e), e.label ? oneLine(e.label) : firstLine(e.detail), ""];
  }
  const g = c.groups.get(t.id);
  return [oneLine(g.label), firstLine(g.detail), `${g.nodes.length} components${g.collapsible ? " · double-click to collapse" : ""}`];
}

// ------------------------------------------------------------ the diagram view
// One instance per displayed diagram: the main stage stacks them (drill-down), floating cards each hold one.
let wSeq = 0;
function createView(host, docId, o, styleId = curStyleId) {
  const doc = D.docs[docId];
  const V = { doc, docId, host, o, alive: true };
  host.classList.add("vhost");
  const view = { cx: 0, cy: 0, k: 1 };
  let cur = null, key = styleId + "|" + doc.initial;               // "<style id>|<collapsed-zone bits>"
  const sidOf = () => key.split("|")[0], bitsOf = () => key.split("|")[1];
  let touched = false, initial = true, minK = 0.1, maxK = 8, anim = 0;
  let hover = null, sel = null, query = "", matches = null, stepKeep = null, curStep = null;
  const pointers = new Map();
  let drag = null, pinchDist = 0, suppressClick = false;

  const hostSize = () => ({ w: host.clientWidth, h: host.clientHeight });
  const inset = (mode) => (o.inset ? o.inset(mode) : { t: 8, r: 8, b: 8, l: 8 });
  function area(mode) {
    const r = host.getBoundingClientRect(), i = inset(mode);
    return { l: r.left + i.l, t: r.top + i.t, r: r.right - i.r, b: r.bottom - i.b, hr: r };
  }

  // ---- build one pre-rendered variant (a collapsed-zone combination) from its <template>
  function build(k) {
    const data = doc.variants[k];
    const svg = document.importNode(svgFrom(docId, k), true);
    const vb = svg.getAttribute("viewBox").split(/\s+/).map(Number);
    svg.removeAttribute("width"); svg.removeAttribute("height");
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    svg.querySelector(":scope > rect")?.remove();                         // canvas colour comes from CSS
    const world = document.createElementNS(SVGNS, "g");
    world.id = "ix-w" + ++wSeq;
    [...svg.children].filter((c) => !/^(defs|style|metadata)$/i.test(c.localName)).forEach((c) => world.appendChild(c));
    svg.appendChild(world);
    const c = {
      key: k, data, svg, world, W: vb[2], H: vb[3], gs: [...world.children].filter((x) => x.localName === "g"),
      entries: new Map(), list: [], out: new Map(), inn: new Map(),
      nodes: new Map(data.nodes.map((n) => [n.id, n])), groups: new Map(data.groups.map((g) => [g.id, g])),
      foldedLabels: new Map(doc.cgroups.map((g) => [g.id, g.label])),
    };
    c.aligned = c.gs.length === data.meta.length;
    data.edges.forEach((e, i) => { push(c.out, e.from, i); push(c.inn, e.to, i); });
    return c;
  }

  const entryOf = (c, k, id) => {
    const kk = k + ":" + id;
    if (!c.entries.has(kk)) c.entries.set(kk, { k, id: String(id), els: [] });
    return c.entries.get(kk);
  };

  function prepare(c) {                                                   // needs the svg to be in the DOM
    if (!c.aligned) return;
    const translate = (g) => {
      const m = /translate\(\s*(-?[\d.]+)[ ,]+(-?[\d.]+)/.exec(g.getAttribute("transform") || "");
      return m ? [+m[1], +m[2]] : null;
    };
    const badges = [];
    c.data.meta.forEach((m, i) => {
      if (!["node", "edge", "group"].includes(m.k)) return;
      const g = c.gs[i];
      g.dataset.k = m.k; g.dataset.id = m.id;
      if (m.lbl) g.dataset.lbl = "1";
      const en = entryOf(c, m.k, m.id);
      en.els.push(g);
      const pos = translate(g);
      if (m.k === "node" && !m.lbl) {
        const n = c.nodes.get(m.id);
        g.setAttribute("tabindex", "0"); g.setAttribute("role", "button"); g.setAttribute("aria-label", oneLine(n.label) || n.id);
        if (n.drill) {                                                    // a deck of cards behind the box says "there is more inside"
          [[14, "s2"], [7, "s1"]].forEach(([off, cls]) => {
            const back = g.cloneNode(true);
            for (const a of ["data-k", "data-id", "data-lbl", "tabindex", "role", "aria-label"]) back.removeAttribute(a);
            back.setAttribute("class", "ix-stack " + cls);
            back.setAttribute("transform", (back.getAttribute("transform") || "").replace(/translate\(\s*(-?[\d.]+)[ ,]+(-?[\d.]+)\)/, (_, x, y) => `translate(${+x + off} ${+y + off})`));
            g.before(back);
            en.els.push(back);
          });
        }
        if (pos && m.w && n.isGroup) badges.push({ kind: "expand", id: n.gid, en, x: pos[0] + m.w, y: pos[1], title: "Expand this zone" });
        else if (pos && m.w && n.drill) badges.push({ kind: "drill", id: n.id, en, x: pos[0] + m.w, y: pos[1], title: "Open the nested diagram" });
      }
      if (m.k === "group" && !m.lbl && pos && m.w && c.groups.get(m.id)?.collapsible) {
        badges.push({ kind: "collapse", id: m.id, en, x: pos[0] + m.w - 18, y: pos[1] + 18, title: "Collapse this zone" });
      }
      if (m.k === "edge" && !m.lbl) {
        const edge = c.data.edges[+m.id];
        g.setAttribute("aria-label", edgeTitle(c, edge) + (edge.label ? `: ${oneLine(edge.label)}` : ""));
        let best = null, bl = -1;                                         // the longest path is the shaft; the rest are arrowhead strokes
        for (const p of g.querySelectorAll("path")) {
          let len = 0;
          try { len = p.getTotalLength(); } catch { /* not rendered */ }
          if (len > bl) { bl = len; best = p; }
        }
        if (best) {                                                       // animated overlay for the Flow mode and guided steps
          const f = best.cloneNode();
          for (const a of ["stroke", "stroke-dasharray", "stroke-width"]) f.removeAttribute(a);
          f.setAttribute("fill", "none"); f.setAttribute("class", "ix-flowline");
          best.after(f);                                                  // same parent: arrows can sit in a nested <g transform>
        }
        g.querySelectorAll("path:not(.ix-flowline)").forEach((p) => {     // fat invisible stroke so thin arrows are hoverable
          const hit = p.cloneNode();
          hit.removeAttribute("stroke-dasharray");
          hit.setAttribute("stroke", "transparent"); hit.setAttribute("stroke-width", "16"); hit.setAttribute("fill", "none");
          hit.classList.add("ix-hit");
          p.after(hit);
        });
      }
    });
    for (const b of badges) {
      const el = document.createElementNS(SVGNS, "g");
      el.setAttribute("class", "ix-badge"); el.dataset.badge = b.kind; el.dataset.id = b.id;
      el.setAttribute("transform", `translate(${b.x} ${b.y})`);
      const big = b.kind === "drill", rad = big ? 15 : 11;
      const d = { expand: "M-5 0H5M0 -5V5", collapse: "M-5 0H5", drill: "M-5.5 -5.5L5.5 5.5M5.5 -4.5V5.5H-4.5" }[b.kind];
      el.append(Object.assign(document.createElementNS(SVGNS, "title"), { textContent: b.title }));
      const hit = document.createElementNS(SVGNS, "circle");                    // invisible target: at least 24x24 CSS px at zoom 1, drawn behind the visible circle
      hit.setAttribute("class", "ix-hh"); hit.setAttribute("r", String(big ? 20 : 12)); hit.setAttribute("pointer-events", "all");
      el.append(hit);
      if (big) { const ring = document.createElementNS(SVGNS, "circle"); ring.setAttribute("class", "ix-ring"); ring.setAttribute("r", String(rad)); el.append(ring); }
      const circ = document.createElementNS(SVGNS, "circle"); circ.setAttribute("r", String(rad)); el.append(circ);
      const p = document.createElementNS(SVGNS, "path"); p.setAttribute("d", d); el.append(p);
      c.world.appendChild(el);
      b.en.els.push(el);
    }
    c.list = [...c.entries.values()];
  }

  function mount(k) {
    const c = build(k);
    host.appendChild(c.svg);
    prepare(c);
    return c;
  }

  // ---- camera
  function fitTarget() {
    const { w, h } = hostSize(), i = inset("fit");
    const aw = Math.max(40, w - i.l - i.r), ah = Math.max(40, h - i.t - i.b);
    const k = Math.min(1.5, aw / cur.W, ah / cur.H);
    const sx = i.l + aw / 2 - w / 2, sy = i.t + ah / 2 - h / 2;            // area centre, relative to the host centre
    return { k, cx: cur.W / 2 - sx / k, cy: cur.H / 2 - sy / k };
  }
  function initialTarget() {
    const f = fitTarget();
    const { w, h } = hostSize(), i = inset("fit");
    const aw = Math.max(40, w - i.l - i.r);
    const kw = aw / cur.W;
    if (f.k < 0.6 && kw > f.k) {
      const k = Math.min(1, kw);
      const sx = i.l + aw / 2 - w / 2;
      return { k, cx: cur.W / 2 - sx / k, cy: (h / 2 - i.t) / k };
    }
    return f;
  }
  function updateLimits() { const f = fitTarget().k; minK = Math.min(0.1, f * 0.4); maxK = Math.max(8, f * 8); }

  function applyView() {
    const { w, h } = hostSize();
    if (!w || !h) return;
    const vw = w / view.k, vh = h / view.k;
    const vbs = `${view.cx - vw / 2} ${view.cy - vh / 2} ${vw} ${vh}`;
    for (const s of host.querySelectorAll(":scope > svg")) s.setAttribute("viewBox", vbs);
    let step = 24 * view.k;
    while (step < 10) step *= 4;
    host.style.backgroundSize = `${step}px ${step}px`;
    host.style.backgroundPosition = `${w / 2 - view.cx * view.k}px ${h / 2 - view.cy * view.k}px`;
    o.onViewChange?.(V, vw, vh);
  }

  function animateTo(t, ms = 320) {
    cancelAnimationFrame(anim);
    if (reduced || !ms) { Object.assign(view, t); applyView(); return; }
    const s = { ...view }, t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - p, 3);
      view.k = s.k * Math.pow(t.k / s.k, e);
      view.cx = s.cx + (t.cx - s.cx) * e;
      view.cy = s.cy + (t.cy - s.cy) * e;
      applyView();
      if (p < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }

  function zoomAt(clientX, clientY, factor) {
    cancelAnimationFrame(anim);
    touched = true;
    const r = host.getBoundingClientRect(), { w, h } = hostSize();
    const sx = clientX - r.left - w / 2, sy = clientY - r.top - h / 2;
    const wx = view.cx + sx / view.k, wy = view.cy + sy / view.k;
    const nk = clamp(view.k * factor, minK, maxK);
    view.k = nk; view.cx = wx - sx / nk; view.cy = wy - sy / nk;
    applyView();
  }
  function zoomCenter(factor) { const r = host.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, factor); }
  function fit(animated = true) { initial = false; touched = false; animateTo(fitTarget(), animated ? 320 : 0); }
  function layout() {
    const { w, h } = hostSize();
    if (!w || !h || !cur) return;
    updateLimits();
    if (!touched) Object.assign(view, initial ? initialTarget() : fitTarget());
    applyView();
  }

  const unionRect = (els) => {
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (const g of els) {
      const q = g.getBoundingClientRect();
      if (!q.width && !q.height) continue;
      l = Math.min(l, q.left); t = Math.min(t, q.top); r = Math.max(r, q.right); b = Math.max(b, q.bottom);
    }
    return l === Infinity ? null : { l, t, r, b };
  };

  // Bring elements into the free area (not under the toolbar / panel). `fit` zooms to frame them; `force` always centres.
  function focus(els, opt = {}) {
    const u = unionRect(els);
    if (!u) return;
    const a = area(), hr = a.hr, { w, h } = hostSize();
    const aw = a.r - a.l, ah = a.b - a.t;
    let k = view.k;
    if (opt.fit) k = clamp(Math.min(aw * 0.82 / ((u.r - u.l) / view.k), ah * 0.82 / ((u.b - u.t) / view.k)), minK, 1.4);
    else {
      const inside = u.l >= a.l && u.r <= a.r && u.t >= a.t && u.b <= a.b;
      if (inside && !opt.force) return;
      k = Math.max(view.k, Math.min(1, fitTarget().k * 1.6));
    }
    touched = true;
    const mx = (u.l + u.r) / 2, my = (u.t + u.b) / 2;
    const wx = view.cx + (mx - hr.left - w / 2) / view.k, wy = view.cy + (my - hr.top - h / 2) / view.k;
    const tx = (a.l + a.r) / 2, ty = (a.t + a.b) / 2;
    animateTo({ k, cx: wx - (tx - hr.left - w / 2) / k, cy: wy - (ty - hr.top - h / 2) / k });
  }

  // ---- highlight model
  const same = (a, b) => (!a && !b) || (a && b && a.k === b.k && a.id === b.id);
  const targetOf = (el) => { const g = el.closest?.("[data-k]"); return g ? { k: g.dataset.k, id: g.dataset.id } : null; };

  function related(t) {
    const nodes = new Set(), edges = new Set(), d = cur.data;
    if (t.k === "node") {
      nodes.add(t.id);
      d.edges.forEach((e, i) => { if (e.from === t.id || e.to === t.id) { edges.add(i); nodes.add(e.from); nodes.add(e.to); } });
    } else if (t.k === "edge") {
      const e = d.edges[+t.id]; edges.add(+t.id); nodes.add(e.from); nodes.add(e.to);
    } else if (t.k === "group") {
      cur.groups.get(t.id).nodes.forEach((n) => nodes.add(n));
      d.edges.forEach((e, i) => { if (nodes.has(e.from) && nodes.has(e.to)) edges.add(i); });
    }
    return { nodes, edges };
  }

  function render() {
    const act = hover || sel;
    const keep = act ? related(act) : stepKeep || matches;
    for (const en of cur.list) {
      const dim = !!keep && ((en.k === "node" && !keep.nodes.has(en.id)) || (en.k === "edge" && !keep.edges.has(+en.id)));
      const isSel = !!sel && sel.k === en.k && sel.id === en.id;
      const stepEdge = en.k === "edge" && !!stepKeep && stepKeep.edges.has(+en.id);
      for (const g of en.els) {
        g.classList.toggle("ix-dim", dim);
        g.classList.toggle("ix-sel", isSel && !!g.dataset.k && !g.dataset.lbl);
        g.classList.toggle("ix-stepedge", stepEdge);
      }
    }
  }
  function setHover(t, e) {
    if (!same(t, hover)) { hover = t; render(); }
    if (t && e) showTip(tipFor(V, t), e); else if (!t) hideTip();
  }

  function select(t, opt = {}) {
    if (!cur.entries.has(t.k + ":" + t.id)) return;
    sel = t; hover = null; hideTip();
    render();
    o.onSelect?.(V, t);                                                   // may open the panel, which changes the free area
    focus(cur.entries.get(t.k + ":" + t.id).els, { force: !!opt.center });
  }
  function deselect() { if (!sel) return; sel = null; render(); o.onSelect?.(V, null); }

  // ---- search / steps
  function setQuery(q) {
    query = q.trim().toLowerCase();
    if (!query) { matches = null; render(); return -1; }
    const base = doc.variants[sidOf() + "|" + doc.base] || Object.values(doc.variants)[0];
    const nodes = matchNodesInVariant(cur.data, base, query);
    const edges = new Set();
    cur.data.edges.forEach((e, i) => { if (nodes.has(e.from) && nodes.has(e.to)) edges.add(i); });
    matches = { nodes, edges };
    render();
    return nodes.size;
  }
  const resolve = (id) => (cur.nodes.has(id) ? id : cur.data.alias?.[id] || null);   // nodes inside a collapsed zone resolve to the zone
  function setStep(step) {
    curStep = step; stepKeep = null;
    if (step) {
      const nodes = new Set(step.nodes.map(resolve).filter(Boolean)), edges = new Set();
      for (const [f, t] of step.edges) {
        const a = resolve(f), b = resolve(t);
        if (!a || !b || a === b) continue;
        cur.data.edges.forEach((e, i) => { if (e.from === a && e.to === b) { edges.add(i); nodes.add(a); nodes.add(b); } });
      }
      stepKeep = { nodes, edges };
    }
    render();
  }
  function focusStep() {
    if (!stepKeep) return;
    const els = [];
    for (const en of cur.list) if ((en.k === "node" && stepKeep.nodes.has(en.id)) || (en.k === "edge" && stepKeep.edges.has(+en.id))) els.push(...en.els);
    focus(els, { fit: true });
  }

  // ---- collapsible zones: swap to the pre-rendered variant and cross-fade
  function setKey(nk, opt = {}) {
    if (nk === key || !doc.variants[nk]) return;
    finishSpring();
    if (opt.refit) touched = false;                                       // layout changed a lot: frame it again
    const old = cur;
    key = nk;
    cur = mount(nk);
    cur.svg.style.opacity = "0";
    old.svg.style.pointerEvents = "none";
    if (hover && !cur.entries.has(hover.k + ":" + hover.id)) hover = null;
    if (sel && !cur.entries.has(sel.k + ":" + sel.id)) { sel = null; o.onSelect?.(V, null); }
    if (query) setQuery(query);
    setStep(curStep);
    if (!touched) animateTo(initial ? initialTarget() : fitTarget()); else applyView();
    requestAnimationFrame(() => { cur.svg.style.opacity = "1"; old.svg.style.opacity = "0"; });
    setTimeout(() => old.svg.remove(), 340);
    o.onVariant?.(V);
    if (opt.focusEntry && touched) requestAnimationFrame(() => { const en = cur.entries.get(opt.focusEntry); if (en) focus(en.els, { force: true }); });
  }
  function toggleGroup(gid, state) {
    const i = doc.cgroups.findIndex((g) => g.id === gid);
    if (i < 0) return;
    const bits = bitsOf().split("");
    bits[i] = state ?? (bits[i] === "1" ? "0" : "1");
    setKey(sidOf() + "|" + bits.join(""), { focusEntry: bits[i] === "1" ? `node:__grp_${gid}` : `group:${gid}` });
  }
  const allCollapsed = () => doc.cgroups.length > 0 && !bitsOf().includes("0");
  function setAllCollapsed(on) { if (doc.cgroups.length) setKey(sidOf() + "|" + (on ? "1" : "0").repeat(doc.cgroups.length), { refit: true }); }
  function setStyle(id) { setKey(id + "|" + bitsOf(), { refit: true }); }

  // ---- rubber-band drag: a node follows the pointer with growing resistance, its arrows stretch, and it springs back on release
  let nd = null, springRaf = 0;
  const STRETCH = 60;                                                     // max displacement, in diagram units
  const svgEl = (name) => document.createElementNS(SVGNS, name);
  const shapeEls = (en) => en.els.filter((g) => g.dataset.k && !g.dataset.lbl);
  function toWorld(cx, cy) {
    const r = host.getBoundingClientRect(), { w, h } = hostSize();
    return { x: view.cx + (cx - r.left - w / 2) / view.k, y: view.cy + (cy - r.top - h / 2) / view.k };
  }
  function worldBox(els) {
    const u = unionRect(els);
    if (!u) return null;
    const a = toWorld(u.l, u.t), b = toWorld(u.r, u.b);
    return { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
  }
  function outline(box, shape, tx, ty, off, gap = 5) {                     // point on the node's outline, facing (tx,ty)
    const cx = (box.x0 + box.x1) / 2 + off.x, cy = (box.y0 + box.y1) / 2 + off.y;
    const a = (box.x1 - box.x0) / 2, b = (box.y1 - box.y0) / 2;
    const dx = tx - cx, dy = ty - cy, len = Math.hypot(dx, dy) || 1;
    let t;
    if (shape === "diamond") t = 1 / (Math.abs(dx) / a + Math.abs(dy) / b);
    else if (shape === "ellipse") t = 1 / Math.sqrt((dx / a) ** 2 + (dy / b) ** 2);
    else t = 1 / Math.max(Math.abs(dx) / a, Math.abs(dy) / b);
    t += gap / len;
    return [cx + dx * t, cy + dy * t];
  }
  function beginNodeDrag(id) {
    finishSpring();
    const en = cur.entries.get("node:" + id), box = en && worldBox(shapeEls(en));
    if (!box) return false;
    const edges = [];
    for (const i of [...(cur.out.get(id) || []), ...(cur.inn.get(id) || [])]) {
      const e = cur.data.edges[i], otherId = e.from === id ? e.to : e.from, ee = cur.entries.get("edge:" + i), oEn = cur.entries.get("node:" + otherId);
      const oBox = oEn && worldBox(shapeEls(oEn));
      if (!ee || !oBox || otherId === id) continue;
      const shaft = ee.els.find((g) => !g.dataset.lbl), label = ee.els.find((g) => g.dataset.lbl);
      const ref = shaft?.querySelector("path:not(.ix-hit):not(.ix-flowline)");
      const live = svgEl("g"), line = svgEl("path"), head = svgEl("path");
      live.setAttribute("class", "ix-live");
      for (const p of [line, head]) {
        p.setAttribute("stroke", ref?.getAttribute("stroke") || "#888"); p.setAttribute("stroke-width", ref?.getAttribute("stroke-width") || "2");
      }
      if (ref?.getAttribute("stroke-dasharray")) line.setAttribute("stroke-dasharray", ref.getAttribute("stroke-dasharray"));
      live.append(line, head);
      cur.world.insertBefore(live, label || null);
      if (shaft) shaft.style.opacity = "0";                                 // the pre-drawn arrow is replaced while stretched
      edges.push({ outgoing: e.from === id, other: { box: oBox, shape: cur.nodes.get(otherId).shape }, line, head, live, shaft, label });
    }
    nd = { id, els: en.els, box, shape: cur.nodes.get(id).shape, edges, off: { x: 0, y: 0 } };
    return true;
  }
  function drawLive() {
    const me = [(nd.box.x0 + nd.box.x1) / 2 + nd.off.x, (nd.box.y0 + nd.box.y1) / 2 + nd.off.y];
    for (const ed of nd.edges) {
      const ob = ed.other.box, them = [(ob.x0 + ob.x1) / 2, (ob.y0 + ob.y1) / 2];
      const pMe = outline(nd.box, nd.shape, them[0], them[1], nd.off), pThem = outline(ob, ed.other.shape, me[0], me[1], { x: 0, y: 0 });
      const [a, b] = ed.outgoing ? [pMe, pThem] : [pThem, pMe];             // a -> b is the arrow's direction
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len, hs = 11;
      ed.line.setAttribute("d", `M${a[0]} ${a[1]} L${b[0]} ${b[1]}`);
      ed.head.setAttribute("d", `M${b[0] - ux * hs - uy * hs * 0.5} ${b[1] - uy * hs + ux * hs * 0.5} L${b[0]} ${b[1]} L${b[0] - ux * hs + uy * hs * 0.5} ${b[1] - uy * hs - ux * hs * 0.5}`);
      if (ed.label) ed.label.style.translate = `${nd.off.x / 2}px ${nd.off.y / 2}px`;
    }
  }
  function setOff(x, y) {
    nd.off.x = x; nd.off.y = y;
    for (const g of nd.els) g.style.translate = `${x}px ${y}px`;
    drawLive();
  }
  function dragNodeBy(dxClient, dyClient) {
    if (!nd) return;
    const dx = dxClient / view.k, dy = dyClient / view.k, r = Math.hypot(dx, dy) || 1, m = STRETCH * Math.tanh(r / STRETCH);
    setOff(dx * m / r, dy * m / r);
  }
  function finishSpring() {
    cancelAnimationFrame(springRaf);
    if (!nd) return;
    for (const g of nd.els) g.style.translate = "";
    for (const ed of nd.edges) { ed.live.remove(); if (ed.shaft) ed.shaft.style.opacity = ""; if (ed.label) ed.label.style.translate = ""; }
    nd = null;
  }
  function releaseNode() {
    if (!nd) return;
    if (reduced) { finishSpring(); return; }
    const n = nd;
    let vx = 0, vy = 0, last = performance.now();
    const K = 220, C = 15;                                                  // slightly under-damped: one small overshoot
    const tick = (now) => {
      const dt = Math.min(0.032, (now - last) / 1000); last = now;
      vx += (-K * n.off.x - C * vx) * dt; vy += (-K * n.off.y - C * vy) * dt;
      setOff(n.off.x + vx * dt, n.off.y + vy * dt);
      if (Math.hypot(n.off.x, n.off.y) < 0.4 && Math.hypot(vx, vy) < 3) finishSpring(); else springRaf = requestAnimationFrame(tick);
    };
    springRaf = requestAnimationFrame(tick);
  }

  // ---- pointer + keyboard input
  const pointerDist = () => { const p = [...pointers.values()]; return Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y); };
  const pointerCenter = () => { const p = [...pointers.values()]; return { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 }; };

  host.addEventListener("wheel", (e) => {
    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    zoomAt(e.clientX, e.clientY, Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0016)));
  }, { passive: false });
  host.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    cancelAnimationFrame(anim);
    suppressClick = false;
    if (pointers.size === 1) {
      const ng = e.target.closest?.('[data-k="node"]');
      drag = { x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy, on: false, node: ng && !e.target.closest(".ix-badge") ? ng.dataset.id : null };
    } else { releaseNode(); drag = null; pinchDist = pointerDist(); }
  });
  host.addEventListener("pointermove", (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const d = pointerDist(), c = pointerCenter();
      if (pinchDist) zoomAt(c.x, c.y, d / pinchDist);
      pinchDist = d; suppressClick = true;
      return;
    }
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.on && Math.hypot(dx, dy) > 4) {
        drag.on = true; suppressClick = true;
        host.setPointerCapture(e.pointerId); hideTip(); setHover(null);
        if (drag.node && beginNodeDrag(drag.node)) host.classList.add("dragging");
        else { drag.node = null; touched = true; host.classList.add("panning"); }
      }
      if (drag.on) {
        if (drag.node) dragNodeBy(dx, dy);
        else { view.cx = drag.cx - dx / view.k; view.cy = drag.cy - dy / view.k; applyView(); }
      }
      return;
    }
    if (e.pointerType === "mouse") setHover(targetOf(e.target), e);
  });
  const endPointer = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchDist = 0;
    if (!pointers.size) { if (drag?.on && drag.node) releaseNode(); drag = null; host.classList.remove("panning", "dragging"); }
  };
  host.addEventListener("pointerup", endPointer);
  host.addEventListener("pointercancel", endPointer);
  host.addEventListener("pointerleave", () => { if (!drag?.on) setHover(null); });

  const drillMode = () => (o.isMain ? "here" : "stage");
  function badgeAct(b) {
    const kind = b.dataset.badge;
    if (kind === "drill") o.onDrill?.(V, b.dataset.id, drillMode());
    else if (kind === "expand") toggleGroup(b.dataset.id, "0");
    else if (kind === "collapse") toggleGroup(b.dataset.id, "1");
  }
  host.addEventListener("click", (e) => {
    if (suppressClick) { suppressClick = false; return; }
    const badge = e.target.closest?.(".ix-badge");
    if (badge) { badgeAct(badge); return; }
    const t = targetOf(e.target);
    if (t) select(t); else deselect();
  });
  host.addEventListener("dblclick", (e) => {
    const t = targetOf(e.target);
    if (!t) return;
    if (t.k === "node") {
      const n = cur.nodes.get(t.id);
      if (n.isGroup) toggleGroup(n.gid, "0"); else if (n.drill) o.onDrill?.(V, n.id, drillMode());
    } else if (t.k === "group" && cur.groups.get(t.id)?.collapsible) toggleGroup(t.id, "1");
  });
  host.addEventListener("keydown", (e) => {
    const t = e.target.dataset?.k ? targetOf(e.target) : null;
    if ((e.key === "Enter" || e.key === " ") && t) { e.preventDefault(); select(t, { center: true }); }
  });
  host.addEventListener("focusin", (e) => { const t = e.target.dataset?.k ? targetOf(e.target) : null; if (t && !sel) setHover(t); });
  host.addEventListener("focusout", () => { if (!sel) setHover(null); });

  // ---- export of the visible variant
  function svgString() {
    const c = cur.svg.cloneNode(true);
    c.setAttribute("xmlns", SVGNS);
    c.removeAttribute("class"); c.removeAttribute("style"); c.removeAttribute("preserveAspectRatio");
    c.setAttribute("viewBox", `0 0 ${cur.W} ${cur.H}`); c.setAttribute("width", cur.W); c.setAttribute("height", cur.H);
    c.querySelectorAll(".ix-hit, .ix-flowline, .ix-badge, .ix-stack").forEach((n) => n.remove());
    c.querySelectorAll("[data-k]").forEach((g) => {
      g.classList.remove("ix-dim", "ix-sel", "ix-stepedge");
      for (const a of ["data-k", "data-id", "data-lbl", "tabindex", "role", "aria-label"]) g.removeAttribute(a);
      if (!g.getAttribute("class")) g.removeAttribute("class");
    });
    let defs = c.querySelector("defs");
    if (!defs) { defs = document.createElementNS(SVGNS, "defs"); c.insertBefore(defs, c.firstChild); }
    const st = document.createElementNS(SVGNS, "style");
    const body = cur.svg.innerHTML;                                       // only the font subsets this svg actually uses
    st.setAttribute("class", "style-fonts");
    st.textContent = ($("#ix-fonts").textContent.match(/@font-face\s*\{[^}]*\}/g) || [])
      .filter((b) => body.includes('font-family="' + (b.match(/font-family:\s*([^;]+);/) || [])[1].trim())).join("\n");
    defs.appendChild(st);
    const r = document.createElementNS(SVGNS, "rect");
    const inverted = document.documentElement.dataset.theme === "dark" && !isNative();
    r.setAttribute("width", cur.W); r.setAttribute("height", cur.H); r.setAttribute("fill", inverted ? "#ffffff" : curStyle().canvas);
    c.insertBefore(r, c.querySelector("#" + cur.world.id));
    if (inverted) c.setAttribute("style", "filter:invert(93%) hue-rotate(180deg)");
    return new XMLSerializer().serializeToString(c);
  }

  function destroy() {
    V.alive = false;
    ro.disconnect(); cancelAnimationFrame(anim); finishSpring();
    host.remove();
  }

  const ro = new ResizeObserver(layout);
  cur = mount(key);
  ro.observe(host);
  Object.assign(view, initialTarget());
  applyView();

  Object.assign(V, {
    cur: () => cur, key: () => key, sid: sidOf, setStyle, viewState: () => ({ ...view }), getSel: () => sel,
    select, deselect, setKey, toggleGroup, setAllCollapsed, allCollapsed, setQuery, setStep, focusStep, focus,
    fit, zoomCenter, zoomAt, layout, svgString, destroy,
    camState: () => ({ ...view, touched }),
    restoreCam(c) { if (!c) return; touched = c.touched; animateTo(touched ? { k: c.k, cx: c.cx, cy: c.cy } : (initial ? initialTarget() : fitTarget())); },
    setCenter(x, y) { touched = true; cancelAnimationFrame(anim); view.cx = x; view.cy = y; applyView(); },
    pan(dx, dy) { touched = true; cancelAnimationFrame(anim); view.cx += dx / view.k; view.cy += dy / view.k; applyView(); },
    setFlow(on) { host.classList.toggle("flow-on", on); },
    nodeCentre(id) {
      const en = cur.entries.get("node:" + id), u = en && unionRect(en.els);
      return u && { x: (u.l + u.r) / 2, y: (u.t + u.b) / 2 };
    },
    focusEntry(k, id, opt) { const en = cur.entries.get(k + ":" + id); if (en) focus(en.els, opt); },
  });
  return V;
}

// ------------------------------------------------------------ detail renderer (docked panel, card drawer, note card)
function renderDetail(box, V, t, where) {
  box.replaceChildren();
  const c = V.cur(), data = c.data;
  const nm = (id) => oneLine(c.nodes.get(id)?.label ?? "") || id;
  const go = (k, id) => V.alive && V.select({ k, id: String(id) }, { center: true });
  const row = (label, sub, k, id) => h("button", { class: "row", type: "button", onclick: () => go(k, id) }, h("span", {}, label), sub ? h("small", {}, sub) : null);
  const rows = (...r) => h("div", { class: "rows" }, r);
  const edgeRow = (e, side, sub) => {
    const end = edgeEnd(c, e, side);
    return row(end.label, sub, end.k, end.id);
  };
  const acts = h("div", { class: "acts" });
  const btn = (act, label, fn, primary) => h("button", { type: "button", "data-act": act, class: primary ? "primary" : "", onclick: (ev) => fn(ev.currentTarget) }, label);
  const ask = (txt) => btn("ask", "Copy question for an AI", (b) => copyText(txt, b), true);
  const pin = () => where === "panel" && acts.append(btn("pin", "Pin as card", () => openNoteCard(V, t)));

  if (t.k === "node") {
    const n = c.nodes.get(t.id);
    if (!n) { box.append(h("p", { class: "muted" }, "This item is not visible any more (its zone was collapsed).")); return; }
    const ins = c.inn.get(t.id) || [], outs = c.out.get(t.id) || [];
    box.append(h("div", { class: "p-head" }, h("span", { class: "dot", style: `background:${n.bg || "transparent"};border-color:${n.stroke}` }), h("h2", {}, oneLine(n.label))));
    const pills = [];
    if (n.shape === "diamond") pills.push(h("span", { class: "pill" }, "Decision"));
    if (n.isGroup) pills.push(h("span", { class: "pill" }, `Collapsed zone · ${n.count} components`));
    if (n.drill) pills.push(h("span", { class: "pill" }, "Has a nested diagram"));
    data.groups.filter((g) => g.nodes.includes(n.id)).forEach((g) => pills.push(h("span", { class: "pill" }, oneLine(g.label))));
    if (pills.length) box.append(h("div", {}, pills));
    if (n.detail || n.tooltip) box.append(h("div", { html: md(n.detail || n.tooltip) }));
    if (n.isGroup) {
      const base = V.doc.variants[V.sid() + "|" + V.doc.base].nodes;
      const members = (V.doc.cgroups.find((g) => g.id === n.gid)?.nodes || []).map((id) => oneLine(base.find((x) => x.id === id)?.label ?? "") || id);
      box.append(h("h3", {}, "Contains"), h("ul", {}, members.map((m) => h("li", {}, oneLine(m)))));
    }
    if (ins.length) box.append(h("h3", {}, "Receives from"), rows(...ins.map((i) => edgeRow(data.edges[i], "from", oneLine(data.edges[i].label)))));
    if (outs.length) box.append(h("h3", {}, "Sends to"), rows(...outs.map((i) => edgeRow(data.edges[i], "to", oneLine(data.edges[i].label)))));
    const lines = (list, key) => list.map((i) => `${edgeEnd(c, data.edges[i], key).label}${data.edges[i].label ? ` (${oneLine(data.edges[i].label)})` : ""}`).join(", ") || "nothing";
    if (n.drill) {
      acts.append(btn("drill", where === "panel" ? "Open nested diagram" : "Open in stage", () => V.o.onDrill?.(V, n.id, V.o.isMain ? "here" : "stage"), true));
      acts.append(btn("pop", "Pop out", () => V.o.onDrill?.(V, n.id, "pop")));
    }
    if (n.isGroup) acts.append(btn("expand", "Expand zone", () => V.alive && V.toggleGroup(n.gid, "0"), true));
    acts.append(btn("ask", "Copy question for an AI", (b) => copyText(`In my "${D.docs[V.docId].title}" diagram, explain the component "${oneLine(n.label)}".${n.detail ? " Notes: " + oneLine(n.detail) : ""} It receives from: ${lines(ins, "from")}. It sends to: ${lines(outs, "to")}. What is its job, how can it fail, and what should I check first?`, b)));
    pin();
    if (/^https?:\/\//.test(n.link)) acts.append(h("a", { href: n.link, target: "_blank", rel: "noopener noreferrer" }, "Open link"));
  } else if (t.k === "edge") {
    const e = data.edges[+t.id];
    if (!e) { box.append(h("p", { class: "muted" }, "This item is not visible any more.")); return; }
    box.append(h("h2", {}, edgeTitle(c, e)));
    if (e.label) box.append(h("div", {}, h("span", { class: "pill" }, oneLine(e.label))));
    if (e.detail) box.append(h("div", { html: md(e.detail) }));
    box.append(h("h3", {}, "Endpoints"), rows(edgeRow(e, "from", "from"), edgeRow(e, "to", "to")));
    acts.append(ask(`In my "${D.docs[V.docId].title}" diagram, explain the connection from "${edgeEnd(c, e, "from").label}" to "${edgeEnd(c, e, "to").label}"${e.label ? ` (${oneLine(e.label)})` : ""}. What data or calls flow over it and what can go wrong?`));
    pin();
  } else {
    const g = c.groups.get(t.id);
    if (!g) { box.append(h("p", { class: "muted" }, "This zone is collapsed.")); return; }
    box.append(h("h2", {}, oneLine(g.label)));
    if (g.detail) box.append(h("div", { html: md(g.detail) }));
    box.append(h("h3", {}, "Contains"), rows(...g.nodes.filter((id) => c.nodes.has(id)).map((id) => row(nm(id), "", "node", id))));
    if (g.collapsible) acts.append(btn("collapse", "Collapse zone", () => V.alive && V.toggleGroup(g.id, "1"), true));
    acts.append(btn("ask", "Copy question for an AI", (b) => copyText(`In my "${D.docs[V.docId].title}" diagram, explain the "${oneLine(g.label)}" zone containing: ${g.nodes.map(nm).join(", ")}. What are its responsibilities and boundaries?`, b)));
    pin();
  }
  box.append(acts);
}

// ------------------------------------------------------------ floating cards
const cards = [];
let zTop = 1;

function bringFront(card) {
  card.el.style.zIndex = String(++zTop);
  cards.forEach((c) => c.el.classList.toggle("focus", c === card));
}

function placeCard(el) {
  const n = cards.length % 6, w = Math.min(460, innerWidth - 24), ht = Math.min(360, innerHeight - 120);
  const right = panel.classList.contains("open") && !narrow() ? innerWidth - 404 : innerWidth - 12;   // keep clear of the docked panel
  el.style.width = w + "px"; el.style.height = ht + "px";
  el.style.left = clamp(right - w - n * 30, 12, Math.max(12, innerWidth - w - 12)) + "px";
  el.style.top = clamp(topInset() + n * 30, 8, Math.max(8, innerHeight - ht - 12)) + "px";
}

function makeCard(title, body, extraBtns, onClose) {
  const card = { el: null, view: null, docId: null };
  const head = h("div", { class: "chead" }, h("span", { class: "ctitle", title: oneLine(title) }, oneLine(title)), extraBtns,
    h("button", { type: "button", class: "cmin", "aria-label": "Minimize", title: "Minimize", onclick: () => card.el.classList.toggle("min") }, "–"),
    h("button", { type: "button", class: "cclose", "aria-label": "Close card", title: "Close", onclick: () => closeCard(card) }, "×"));
  card.el = h("section", { class: "card", role: "dialog", "aria-label": oneLine(title) }, head, body);
  card.onClose = onClose;
  placeCard(card.el);
  cardsEl.appendChild(card.el);
  cards.push(card);
  bringFront(card);
  card.el.addEventListener("pointerdown", () => bringFront(card), true);
  head.addEventListener("dblclick", (e) => { if (!e.target.closest("button")) card.el.classList.toggle("min"); });
  head.addEventListener("pointerdown", (e) => {                           // drag by the header, kept (mostly) on screen
    if (e.target.closest("button") || narrow()) return;
    const r = card.el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    head.setPointerCapture(e.pointerId);
    const move = (ev) => {
      card.el.style.left = clamp(ev.clientX - dx, 70 - card.el.offsetWidth, innerWidth - 70) + "px";
      card.el.style.top = clamp(ev.clientY - dy, 8, innerHeight - 40) + "px";
    };
    const up = () => { head.removeEventListener("pointermove", move); head.removeEventListener("pointerup", up); head.removeEventListener("pointercancel", up); };
    head.addEventListener("pointermove", move); head.addEventListener("pointerup", up); head.addEventListener("pointercancel", up);
  });
  return card;
}

function closeCard(card) {
  card.view?.destroy();
  card.el.remove();
  cards.splice(cards.indexOf(card), 1);
}

function openDiagramCard(docId) {
  const existing = cards.find((c) => c.docId === docId);
  if (existing) { existing.el.classList.remove("min"); bringFront(existing); return existing; }
  const chost = h("div", { class: "chost" }), drawer = h("div", { class: "cdrawer" });
  const body = h("div", { class: "cbody" }, chost, drawer);
  let card;
  const fitBtn = h("button", { type: "button", title: "Fit to card", onclick: () => card.view.fit() }, "Fit");
  const openBtn = h("button", { type: "button", title: "Open in the main stage", onclick: () => openInStage(docId) }, "Open");
  card = makeCard(D.docs[docId].title, body, [fitBtn, openBtn]);
  card.docId = docId;
  const opts = {
    isMain: false,
    inset: (mode) => ({ t: 8, r: 8, l: 8, b: mode !== "fit" && drawer.classList.contains("open") ? drawer.offsetHeight + 8 : 8 }),
    onSelect: (vw, t) => {
      if (!t) { drawer.classList.remove("open"); return; }
      renderDetail(drawer, vw, t, "drawer");
      drawer.append(h("button", { class: "dclose", type: "button", "aria-label": "Close details", onclick: () => vw.deselect() }, "×"));
      drawer.classList.add("open");
    },
    onDrill: (vw, id, mode) => { const child = vw.cur().nodes.get(id)?.drill; if (!child) return; if (mode === "pop") openDiagramCard(child); else openInStage(child); },
  };
  const inner = h("div");
  chost.append(inner);
  card.view = createView(inner, docId, opts);
  if (flowOn) card.view.setFlow(true);
  return card;
}

function openNoteCard(V, t) {
  const note = h("div", { class: "cnote" });
  renderDetail(note, V, t, "note");
  const label = t.k === "node" ? V.cur().nodes.get(t.id)?.label : t.k === "group" ? V.cur().groups.get(t.id)?.label : "Connection";
  makeCard(label || "Details", note, []);
}

// ------------------------------------------------------------ main stage: stack of views (drill-down), toolbar, panel
let flowOn = false;
const mainStack = [];
const activeMain = () => mainStack[mainStack.length - 1]?.V;

const mainOpts = {
  isMain: true,
  inset(mode) {
    const i = { t: rootEl.classList.contains("presenting") ? 16 : topInset(), r: 16, b: 16, l: rootEl.classList.contains("toc-open") && !narrow() ? 276 : 16 };
    if (stepbar.classList.contains("show")) i.b = stepbar.offsetHeight + 28;
    if (mode !== "fit" && panel.classList.contains("open")) { if (narrow()) i.b = Math.max(i.b, innerHeight * 0.55 + 16); else i.r = 396; }
    return i;
  },
  onSelect(V, t) {
    if (V !== activeMain()) return;
    if (!t) { closePanel(); syncUrlHash(); return; }
    renderDetail(pBody, V, t, "panel");
    panel.classList.add("open"); panel.setAttribute("aria-hidden", "false");
    pBody.scrollTop = 0;
    syncUrlHash();
  },
  onDrill(V, nodeId, mode) {
    const child = V.cur().nodes.get(nodeId)?.drill;
    if (!child) return;
    if (mode === "pop") openDiagramCard(child); else pushDoc(child, nodeId, V);
  },
  onViewChange(V, vw, vh) {
    if (V !== activeMain()) return;
    $("#zoom").textContent = Math.round(V.viewState().k * 100) + "%";
    updateMini(V, vw, vh);
  },
  onVariant(V) { if (V === activeMain()) { syncToolbar(); if (search.value.trim()) runSearch(); } },
};

function closePanel() { panel.classList.remove("open"); panel.setAttribute("aria-hidden", "true"); }
$("#p-close").addEventListener("click", () => activeMain().deselect());

function pushDoc(docId, nodeId, fromV, opt = {}) {
  const parent = mainStack[mainStack.length - 1];
  if (parent) {
    parent.V.deselect(); closePanel();
    if (story.on) parent.V.setStep(null); else stepsStop();
    rootEl.classList.add("no-pulse"); store.set(pulseKey, "1");                // they found a nested diagram: stop pulsing
  }
  const host = h("div");
  stageEl.appendChild(host);
  const V = createView(host, docId, mainOpts);
  mainStack.push({ V, host, docId });
  if (flowOn) V.setFlow(true);
  if (parent) {
    const r = stageEl.getBoundingClientRect(), c = (fromV || parent.V).nodeCentre(nodeId) || { x: r.width / 2, y: r.height / 2 };
    const origin = `${c.x - r.left}px ${c.y - r.top}px`;
    if (opt.instant || reduced) parent.host.classList.add("leaving", "gone");
    else {
      host.style.transformOrigin = origin; parent.host.style.transformOrigin = origin;
      host.classList.add("enter"); parent.host.classList.add("leaving");
      void host.offsetWidth;
      host.classList.remove("enter");
      setTimeout(() => { if (mainStack[mainStack.length - 2] === parent) parent.host.classList.add("gone"); }, 380);
    }
  }
  syncStack();
}

function popDoc(opt = {}) {
  if (mainStack.length < 2) return;
  if (story.on) activeMain().setStep(null); else stepsStop();
  const child = mainStack.pop(), parent = mainStack[mainStack.length - 1];
  closePanel(); search.value = ""; $("#qn").textContent = "";
  parent.host.classList.remove("gone");
  void parent.host.offsetWidth;
  if (opt.instant || reduced) { parent.host.classList.remove("leaving"); child.V.destroy(); }
  else {
    child.host.style.transformOrigin = parent.host.style.transformOrigin;
    child.host.classList.add("exit"); parent.host.classList.remove("leaving");
    setTimeout(() => child.V.destroy(), 400);
  }
  syncStack();
}
function popTo(i) { while (mainStack.length > i + 1) popDoc({ instant: mainStack.length > i + 2 }); }

function openInStage(docId) {                                              // from a card: rebuild the stack along the parent chain
  const path = [];
  for (let d = D.docs[docId]; d; d = d.parent && D.docs[d.parent.doc]) path.unshift(d.id);
  let i = 0;
  while (i < path.length && i < mainStack.length && mainStack[i].docId === path[i]) i++;
  while (mainStack.length > Math.max(i, 1)) popDoc({ instant: true });
  for (; i < path.length; i++) { if (i === 0) continue; pushDoc(path[i], D.docs[path[i]].parent.node, null, { instant: i < path.length - 1 }); }
}

function syncStack() {
  const V = activeMain();
  const crumbs = $("#crumbs");
  crumbs.replaceChildren();
  mainStack.forEach((e, i) => {
    const t = oneLine(D.docs[e.docId].title);
    if (i) crumbs.append(h("span", { class: "sep" }, "›"));
    crumbs.append(i === mainStack.length - 1 ? h("strong", {}, t) : h("button", { type: "button", onclick: () => popTo(i) }, t));
  });
  $("#b-back").hidden = mainStack.length < 2;
  $("#sub").textContent = V.doc.subtitle;
  visited.add(V.docId); markToc();
  search.value = ""; runSearch();
  syncToolbar();
  V.layout();
}

function syncToolbar() {
  const V = activeMain();
  // a page with nested diagrams gets one Tour through all of them; a single diagram keeps its own Steps
  $("#b-tour").hidden = !nested || !D.story.length;
  $("#b-steps").hidden = nested || !V.doc.steps.length;
  $("#b-steps").textContent = V.doc.autoSteps ? "Tour" : "Steps";
  $("#b-present").hidden = !(nested ? D.story.length : V.doc.steps.length);
  $("#b-flow").hidden = !V.cur().data.edges.length;
  $("#b-zones").hidden = !V.doc.cgroups.length;
  $("#b-zones").textContent = V.allCollapsed() ? "Expand zones" : "Collapse zones";
  bindMini(V);
  syncUrlHash();
}

$("#b-back").addEventListener("click", () => popDoc());

// ---- minimap (follows the visible main view)
let miniScale = { x: 1, y: 1 };
function bindMini(V) {
  const c = V.cur();
  const long = innerWidth <= 900 ? 150 : 200;
  const w = Math.max(60, c.W >= c.H ? long : Math.round(long * c.W / c.H)), hh = Math.max(40, c.W >= c.H ? Math.round(long * c.H / c.W) : long);
  mini.style.width = w + "px"; mini.style.height = hh + "px";
  const s = $("svg", mini);
  s.setAttribute("viewBox", `0 0 ${c.W} ${c.H}`); s.setAttribute("preserveAspectRatio", "none");
  $("use", mini).setAttribute("href", "#" + c.world.id);
  miniScale = { x: w / c.W, y: hh / c.H };
  const k = V.viewState().k;
  if (V.host.clientWidth && V.host.clientHeight && k) {
    updateMini(V, V.host.clientWidth / k, V.host.clientHeight / k);
  }
}
function updateMini(V, vw, vh) {
  const v = V.viewState();
  miniVp.style.left = (v.cx - vw / 2) * miniScale.x + "px";
  miniVp.style.top = (v.cy - vh / 2) * miniScale.y + "px";
  miniVp.style.width = vw * miniScale.x + "px";
  miniVp.style.height = vh * miniScale.y + "px";
}
function miniMove(e) {
  const r = mini.getBoundingClientRect();
  activeMain().setCenter((e.clientX - r.left) / miniScale.x, (e.clientY - r.top) / miniScale.y);
}
mini.addEventListener("pointerdown", (e) => { mini.setPointerCapture(e.pointerId); mini.dataset.drag = "1"; miniMove(e); });
mini.addEventListener("pointermove", (e) => { if (mini.dataset.drag) miniMove(e); });
mini.addEventListener("pointerup", () => delete mini.dataset.drag);

// ---- guided steps, and the tour: one continuous walk through every nested diagram
const step = { on: false, i: 0, timer: 0 };
const story = { on: false, k: 0, wait: 0 };
const nested = Object.keys(D.docs).length > 1;
const chapterOf = (k) => D.story[k].path.map((id) => oneLine(D.docs[id].title)).join(" › ");
function stepsStart(startAt = 0) {
  const V = activeMain(), n = V.doc.steps.length;
  if (!n) return;
  V.deselect(); closePanel();
  step.on = true; step.cam = V.camState();
  stepbar.classList.add("show"); $("#b-steps").setAttribute("aria-pressed", "true"); $("#st-skip").hidden = true;
  $("#st-dots").replaceChildren(...V.doc.steps.map((s, i) => h("button", { type: "button", title: s.title, "aria-label": `Step ${i + 1}: ${s.title}`, onclick: () => showStep(i) })));
  showStep(clamp(startAt, 0, n - 1));
}
// The caption bar. Painted the instant a step is chosen (even while the camera is still travelling there),
// so the words never lag behind the picture.
function paintStepbar(docId, i) {
  const steps = D.docs[docId].steps, s = steps[i];
  if (!s) return null;
  const total = story.on ? D.story.length : steps.length, pos = story.on ? story.k + 1 : i + 1;
  $("#st-idx").textContent = `${pos}/${total}`;
  $("#st-chapter").textContent = story.on ? chapterOf(story.k) : "";
  $("#st-title").textContent = s.title;
  $("#st-text").innerHTML = md(s.text);
  $("#st-text").hidden = !s.text;
  $("#st-notes").innerHTML = md(s.notes || "");
  $("#present-progress").style.width = (pos / total) * 100 + "%";
  [...$("#st-dots").children].forEach((d, j) => d.classList.toggle("on", j === i));
  $("#st-prev").disabled = story.on ? story.k === 0 : i === 0;
  $("#st-next").disabled = story.on ? story.k === total - 1 : i === steps.length - 1;
  return s;
}
function showStep(i) {
  const V = activeMain();
  V.deselect(); closePanel();
  const s = paintStepbar(V.docId, i);
  if (!s) return;
  step.i = i;
  syncUrlHash();
  V.setStep(s);
  requestAnimationFrame(() => V.focusStep());
}
function stepNav(d) {
  stepPlay(false);
  if (story.on) storyGo(clamp(story.k + d, 0, D.story.length - 1)); else showStep(step.i + d);
}
function stepPlay(on) {
  clearTimeout(step.timer); step.timer = 0;
  $("#st-play").textContent = on ? "Pause" : "Play";
  if (!on) return;
  const dwell = (doc, s) => doc.stepMs + Math.min(5000, (s?.text?.length || 0) * 30);   // longer text, longer pause
  const advance = () => {
    const V = activeMain();
    if (story.on) {
      if (story.k >= D.story.length - 1) { stepPlay(false); return; }
      const switching = D.story[story.k + 1].doc !== D.story[story.k].doc;
      storyGo(story.k + 1);
      const E = D.story[story.k];
      step.timer = setTimeout(advance, dwell(D.docs[E.doc], D.docs[E.doc].steps[E.i]) + (switching ? 900 : 0));
    } else if (step.i < V.doc.steps.length - 1) { showStep(step.i + 1); step.timer = setTimeout(advance, dwell(V.doc, V.doc.steps[step.i])); }
    else stepPlay(false);
  };
  if (story.on ? story.k >= D.story.length - 1 : step.i >= activeMain().doc.steps.length - 1) { if (story.on) storyGo(0); else showStep(0); }
  { const V = activeMain(), E = story.on && D.story[story.k]; step.timer = setTimeout(advance, story.on ? dwell(D.docs[E.doc], D.docs[E.doc].steps[E.i]) : dwell(V.doc, V.doc.steps[step.i])); }
}

// Move the stage to `path` (a list of doc ids from the root): zoom into each new level, pop out of the old ones.
function navigatePath(path) {
  const cur = mainStack.map((e) => e.docId);
  let c = 0;
  while (c < cur.length && c < path.length && cur[c] === path[c]) c++;
  let moved = false;
  while (mainStack.length > c) { popDoc({ instant: mainStack.length - 1 > c }); moved = true; }
  for (let j = c; j < path.length; j++) { pushDoc(path[j], D.docs[path[j]].parent?.node, null, { instant: j < path.length - 1 }); moved = true; }
  return moved;
}
function storyGo(k) {
  const E = D.story[k];
  if (!E) return;
  activeMain().deselect(); closePanel();
  story.k = k;
  syncUrlHash();
  clearTimeout(story.wait);
  const moved = navigatePath(E.path);
  paintStepbar(E.doc, E.i);                                                        // words first, camera follows
  const show = () => { if (story.on) { activeMain().layout(); showStep(E.i); } };
  if (moved && !reduced) story.wait = setTimeout(show, 450); else show();            // let the zoom finish, then frame the step
}
const firstEntryOf = (docId) => Math.max(0, D.story.findIndex((e) => e.doc === docId));
function storyStart(k = 0) {
  if (!D.story.length) return;
  if (step.on) stepsStop();
  activeMain().deselect(); closePanel();
  story.on = true; step.on = true; step.cam = null;
  story.tocWas = rootEl.classList.contains("toc-open");
  if (story.tocWas) setToc(false, false);
  stepbar.classList.add("show"); $("#b-tour").setAttribute("aria-pressed", "true"); $("#st-skip").hidden = false;
  $("#st-dots").replaceChildren();
  rootEl.classList.add("no-pulse");
  storyGo(k);
}
function storyChapter(dir) {                                                       // chapter = the run of steps inside one diagram
  const cur = D.story[story.k].doc;
  let k = story.k;
  if (dir > 0) { while (k < D.story.length - 1 && D.story[k].doc === cur) k++; if (D.story[k].doc !== cur) { stepPlay(false); storyGo(k); } return; }
  while (k > 0 && D.story[k - 1].doc === cur) k--;
  if (k === story.k) { if (k === 0) return; const prev = D.story[k - 1].doc; k--; while (k > 0 && D.story[k - 1].doc === prev) k--; }
  stepPlay(false); storyGo(k);
}
function stepsStop() {
  if (!step.on) return;
  stopPresent(false);
  stepPlay(false);
  const wasStory = story.on;
  step.on = false; story.on = false; clearTimeout(story.wait);
  stepbar.classList.remove("show");
  $("#b-steps").setAttribute("aria-pressed", "false"); $("#b-tour").setAttribute("aria-pressed", "false"); $("#st-skip").hidden = true;
  if (wasStory && story.tocWas) { story.tocWas = false; setToc(true, false); }
  const V = activeMain();
  V?.setStep(null);
  if (V && step.cam && !wasStory) V.restoreCam(step.cam);                          // back to where the user was before the walkthrough
  else if (V && wasStory) V.fit();
  step.cam = null;
  syncUrlHash();
}
$("#b-steps").addEventListener("click", () => (step.on ? stepsStop() : stepsStart()));
$("#b-tour").addEventListener("click", () => (story.on ? stepsStop() : storyStart(firstEntryOf(activeMain().docId))));

// ---- presenter mode: full screen, no chrome, big caption, progress bar, laser pointer, auto-hiding controls
const present = { on: false, last: 0, timer: 0 };
const laser = $("#laser"), lctx = laser.getContext("2d");
let trail = [], laserRaf = 0;
function sizeLaser() { laser.width = innerWidth; laser.height = innerHeight; }
function drawLaser(now) {
  lctx.clearRect(0, 0, laser.width, laser.height);
  trail = trail.filter((p) => now - p.t < 450);
  for (const p of trail) {
    const a = 1 - (now - p.t) / 450;
    lctx.fillStyle = `rgba(255, 40, 40, ${a * 0.9})`;
    lctx.beginPath(); lctx.arc(p.x, p.y, 2 + 6 * a, 0, Math.PI * 2); lctx.fill();
  }
  laserRaf = trail.length ? requestAnimationFrame(drawLaser) : 0;
}
document.addEventListener("pointermove", (e) => {
  if (!present.on) return;
  present.last = Date.now(); rootEl.classList.remove("idle");
  trail.push({ x: e.clientX, y: e.clientY, t: performance.now() });
  if (!laserRaf) laserRaf = requestAnimationFrame(drawLaser);
});
function startPresent() {
  const V = activeMain();
  if (present.on || !(nested ? D.story.length : V.doc.steps.length)) return;
  V.deselect(); closePanel();
  if (!step.on) { if (nested) storyStart(0); else stepsStart(); }
  present.on = true; present.last = Date.now();
  present.tocWas = rootEl.classList.contains("toc-open");
  if (present.tocWas) setToc(false, false);
  rootEl.classList.add("presenting");
  $("#b-present").setAttribute("aria-pressed", "true");
  sizeLaser();
  try { rootEl.requestFullscreen?.().catch(() => {}); } catch { /* not allowed here */ }
  present.timer = setInterval(() => rootEl.classList.toggle("idle", Date.now() - present.last > 2500), 600);
  V.layout(); showStep(step.i);
}
function stopPresent(refocus = true) {
  if (!present.on) return;
  present.on = false;
  clearInterval(present.timer);
  rootEl.classList.remove("presenting", "idle");
  if (present.tocWas && !story.on) { present.tocWas = false; setToc(true, false); }
  $("#b-present").setAttribute("aria-pressed", "false");
  trail = []; lctx.clearRect(0, 0, laser.width, laser.height);
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  if (refocus && step.on) { activeMain().layout(); showStep(step.i); }
}
$("#b-present").classList.add("tog");
$("#b-present").addEventListener("click", () => (present.on ? stopPresent() : startPresent()));
document.addEventListener("fullscreenchange", () => { if (present.on && !document.fullscreenElement) stopPresent(); });
addEventListener("resize", () => { if (present.on) sizeLaser(); });
$("#st-x").addEventListener("click", stepsStop);
$("#st-prev").addEventListener("click", () => stepNav(-1));
$("#st-next").addEventListener("click", () => stepNav(1));
$("#st-skip").addEventListener("click", () => storyChapter(1));
$("#st-play").addEventListener("click", () => stepPlay(!step.timer));

// ---- toolbar
// ---- style preset: canvas colour, accent, and presets that are dark by design (no colour inversion, no theme toggle)
const styleMap = new Map(D.styles.map((s) => [s.id, s]));
const styleKey = "ix-style:" + D.docs[D.root].title;
let curStyleId = (() => { const saved = store.get(styleKey); return saved && styleMap.has(saved) ? saved : D.style; })();
const curStyle = () => styleMap.get(curStyleId);
const isNative = () => curStyle().mode === "dark";
const hexRgb = (hx) => { let t = hx.slice(1); if (t.length === 3) t = [...t].map((c) => c + c).join(""); return [0, 2, 4].map((i) => parseInt(t.slice(i, i + 2), 16)); };
const mixHex = (a, b, k) => { const x = hexRgb(a), y = hexRgb(b); return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, "0")).join(""); };
const lum = (hx) => { const [r, g, b] = hexRgb(hx); return 0.299 * r + 0.587 * g + 0.114 * b; };
const rootEl = document.documentElement;
let themePref = window.__dsHostTheme || D.theme || store.get("ix-theme") || (D.dark ? "dark" : (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
// Applies the current style's colours to the page chrome. A style with a dark canvas forces the dark chrome and hides the toggle.
function setTheme(t, persist = true) {
  const ST = curStyle(), nat = isNative();
  if (persist && !nat) { themePref = t; store.set("ix-theme", t); }
  const eff = nat ? "dark" : t;
  rootEl.dataset.theme = eff;
  if (nat) rootEl.dataset.native = "1"; else delete rootEl.dataset.native;
  $("#b-theme").hidden = nat;
  rootEl.style.setProperty("--preset-canvas", ST.canvas);
  rootEl.style.setProperty("--ix-accent", ST.accent);
  rootEl.style.setProperty("--ix-accent2", mixHex(ST.accent, nat ? "#ffffff" : "#000000", 0.35));
  // the dot grid follows the style's canvas, except in the colour-inverted dark theme (which has its own)
  if (nat) rootEl.style.setProperty("--dot", mixHex(ST.canvas, "#ffffff", 0.1));
  else if (eff === "light" && ST.canvas.toLowerCase() !== "#ffffff") rootEl.style.setProperty("--dot", mixHex(ST.canvas, "#000000", 0.14));
  else rootEl.style.removeProperty("--dot");
  if (eff === "dark" && !nat) { rootEl.style.removeProperty("--accent"); rootEl.style.removeProperty("--accent-ink"); }
  else { rootEl.style.setProperty("--accent", ST.accent); rootEl.style.setProperty("--accent-ink", lum(ST.accent) > 150 ? "#101114" : "#ffffff"); }
}
setTheme(themePref, false);
window.__dsSetTheme = (t) => { if (t === "light" || t === "dark") { themePref = t; setTheme(t, false); } };
$("#b-theme").addEventListener("click", () => setTheme(themePref === "dark" ? "light" : "dark"));

// ---- live style menu: every style is pre-rendered, so switching is a cross-fade
const styleSel = $("#b-style");
const allViews = () => [...mainStack.map((e) => e.V), ...cards.map((c) => c.view).filter(Boolean)];
function switchStyle(id, persist = true) {
  if (!styleMap.has(id) || id === curStyleId) return;
  curStyleId = id;
  if (persist) store.set(styleKey, id);
  setTheme(themePref, false);
  allViews().forEach((V) => V.setStyle(id));
  styleSel.value = id;
  syncUrlHash();
}
if (D.styles.length > 1) {
  styleSel.hidden = false;
  D.styles.forEach((s) => styleSel.append(h("option", { value: s.id }, s.name)));
  styleSel.value = curStyleId;
  styleSel.addEventListener("change", () => switchStyle(styleSel.value));
}
if (EMBED) {
  $("#b-fullscreen").addEventListener("click", () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {});
  });
  document.addEventListener("fullscreenchange", () => $("#b-fullscreen").setAttribute("aria-pressed", String(Boolean(document.fullscreenElement))));
}
$("#b-in").addEventListener("click", () => activeMain().zoomCenter(1.25));
$("#b-out").addEventListener("click", () => activeMain().zoomCenter(0.8));
$("#b-fit").addEventListener("click", () => activeMain().fit());
$("#b-map").addEventListener("click", (e) => { e.currentTarget.setAttribute("aria-pressed", String(mini.classList.toggle("off") === false)); });
function toggleFlow() {
  flowOn = !flowOn;
  $("#b-flow").setAttribute("aria-pressed", String(flowOn));
  mainStack.forEach((e) => e.V.setFlow(flowOn));
  cards.forEach((c) => c.view?.setFlow(flowOn));
}
$("#b-flow").classList.add("tog"); $("#b-steps").classList.add("tog");
$("#b-flow").setAttribute("aria-pressed", "false");
$("#b-flow").addEventListener("click", toggleFlow);
$("#b-zones").addEventListener("click", () => { const V = activeMain(); V.setAllCollapsed(!V.allCollapsed()); });
// ---- contents: every diagram inside the page, as a tree you can jump around
const tocKey = "ix-toc:" + D.docs[D.root].title, pulseKey = "ix-seen-drill:" + D.docs[D.root].title;
const visited = new Set([D.root]);
const tocList = $("#toc-list");
const docDepth = (id) => { let d = 0; for (let x = D.docs[id]; x?.parent; x = D.docs[x.parent.doc]) d++; return d; };
function buildToc() {
  tocList.replaceChildren();
  for (const id of Object.keys(D.docs)) {
    tocList.append(h("button", { type: "button", class: "toc-item", "data-doc": id, style: `padding-left:${10 + docDepth(id) * 16}px`,
      onclick: () => { if (story.on) stepsStop(); openInStage(id); if (narrow()) setToc(false); } },
      h("span", { class: "toc-dot" }), h("span", { class: "toc-t" }, oneLine(D.docs[id].title))));
  }
  $("#toc-title").textContent = `${Object.keys(D.docs).length} diagrams inside`;
  $("#toc-n").textContent = String(Object.keys(D.docs).length);
}
function markToc() {
  const cur = mainStack.length ? activeMain().docId : D.root;
  for (const b of tocList.children) { b.classList.toggle("cur", b.dataset.doc === cur); b.classList.toggle("seen", visited.has(b.dataset.doc)); }
}
function setToc(on, persist = true) {
  rootEl.classList.toggle("toc-open", on);
  $("#toc").setAttribute("aria-hidden", String(!on));
  $("#b-toc").setAttribute("aria-expanded", String(on));
  if (persist) store.set(tocKey, on ? "1" : "0");
  if (mainStack.length) activeMain().layout();
}
if (nested) {
  buildToc();
  $("#b-toc").hidden = false;
  $("#toc-tour").hidden = !D.story.length;
  $("#b-toc").addEventListener("click", () => setToc(!rootEl.classList.contains("toc-open")));
  $("#toc-close").addEventListener("click", () => setToc(false));
  $("#toc-tour").addEventListener("click", () => { if (narrow()) setToc(false); storyStart(firstEntryOf(activeMain().docId)); });
  // first visit on a roomy screen: open it, so it is obvious there is more than one diagram.
  // Embedded pages never auto-open it: the site's own page already sets the context.
  const pref = store.get(tocKey);
  setToc(EMBED ? false : pref ? pref === "1" : innerWidth > 1000, false);
  if (store.get(pulseKey)) rootEl.classList.add("no-pulse");
}
const helpEl = $("#help");
$("#b-help").addEventListener("click", () => (helpEl.hidden = !helpEl.hidden));
$("#h-close").addEventListener("click", () => (helpEl.hidden = true));
helpEl.addEventListener("click", (e) => { if (e.target === helpEl) helpEl.hidden = true; });

function matchNodesInVariant(variantData, baseData, q) {
  const hit = (n) => (n.label + " " + (n.tooltip || "") + " " + (n.detail || "")).toLowerCase().includes(q);
  const nodes = new Set();
  for (const n of variantData.nodes) if (hit(n)) nodes.add(n.id);
  if (baseData && variantData.alias) {
    for (const n of baseData.nodes) {
      const hostId = variantData.alias[n.id];
      if (hostId && hit(n)) nodes.add(hostId);
    }
  }
  return nodes;
}

let nextMatch = 0;
let searchMatches = [];
function runSearch() {
  const q = search.value.trim().toLowerCase();
  if (!q) {
    activeMain().setQuery("");
    $("#qn").textContent = "";
    searchMatches = [];
    nextMatch = 0;
    return;
  }
  const curV = activeMain();
  curV.setQuery(q);

  searchMatches = [];
  for (const [docId, docObj] of Object.entries(D.docs)) {
    const baseVar = docObj.variants[`${curStyleId}|${docObj.base}`] || Object.values(docObj.variants)[0];
    if (!baseVar) continue;
    const live = docId === curV.docId ? curV : mainStack.find((e) => e.docId === docId)?.V;
    const targetVar = live ? live.cur().data : (docObj.variants[`${curStyleId}|${docObj.initial}`] || baseVar);
    for (const id of matchNodesInVariant(targetVar, baseVar, q)) {
      const node = targetVar.nodes.find((n) => n.id === id);
      searchMatches.push({ docId, id, label: node?.label || id });
    }
  }

  const total = searchMatches.length;
  if (total === 0) {
    $("#qn").textContent = "no match";
  } else if (searchMatches.every((m) => m.docId === curV.docId)) {
    $("#qn").textContent = `${total} found`;
  } else {
    const here = searchMatches.filter((m) => m.docId === curV.docId).length;
    $("#qn").textContent = `${total} found (${here} here, ↵ jump)`;
  }
}
search.addEventListener("input", () => { nextMatch = 0; runSearch(); });
search.addEventListener("keydown", (e) => {
  // Enter that confirms an IME composition (Chinese, Japanese, Korean input) is not a search jump
  if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
    if (searchMatches.length > 0) {
      const m = searchMatches[nextMatch++ % searchMatches.length];
      if (activeMain().docId !== m.docId) {
        const q = search.value, next = nextMatch;
        openInStage(m.docId);                                        // clears the search; a search jump keeps its query and place
        search.value = q; runSearch(); nextMatch = next;
      }
      setTimeout(() => {
        const V = activeMain();
        V.setQuery(search.value);
        V.select({ k: "node", id: V.cur().data.alias?.[m.id] || m.id }, { center: true });
      }, 70);
    }
  } else if (e.key === "Escape") { search.value = ""; runSearch(); search.blur(); }
});

// ---- export
function download(name, blob) {
  const a = h("a", { href: URL.createObjectURL(blob), download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
function exportAs(kind, btn) {
  const V = activeMain(), c = V.cur();
  const slug = (D.docs[V.docId].title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "diagram");
  if (kind === "link") {
    copyText(location.href, btn);
    return;
  }
  if (kind === "embed") {
    const code = `<iframe src="${location.href}" width="100%" height="600" style="border:1px solid #ccc;border-radius:8px;" allowfullscreen></iframe>`;
    copyText(code, btn);
    return;
  }
  if (kind === "svg") download(slug + ".svg", new Blob([V.svgString()], { type: "image/svg+xml" }));
  else if (kind === "excalidraw") download(slug + ".excalidraw", new Blob([JSON.stringify(V.doc.scenes[V.sid()], null, 2)], { type: "application/json" }));
  else {
    const s = Math.min(2, 8192 / Math.max(c.W, c.H)), img = new Image();
    img.onload = () => {
      const cv = h("canvas", { width: Math.round(c.W * s), height: Math.round(c.H * s) });
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
      cv.toBlob((b) => b && download(slug + ".png", b), "image/png");
    };
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(V.svgString());
  }
}
const exp = $("#exp");
function placeExportMenu() {
  const menu = $("#exp .menu");
  if (!menu || !exp.open) return;
  menu.style.right = "";
  const r = menu.getBoundingClientRect(), pad = 8;
  let dx = 0;
  if (r.right > innerWidth - pad) dx = innerWidth - pad - r.right;
  if (r.left + dx < pad) dx = pad - r.left;
  if (dx) menu.style.right = -dx + "px";
}
exp.addEventListener("toggle", placeExportMenu);
exp.addEventListener("click", (e) => {
  const b = e.target.closest("[data-exp]");
  if (b) {
    exportAs(b.dataset.exp, b);
    if (b.dataset.exp === "embed" || b.dataset.exp === "link") {
      setTimeout(() => (exp.open = false), 1400);
    } else {
      exp.open = false;
    }
  }
});
document.addEventListener("click", (e) => { if (!exp.contains(e.target)) exp.open = false; });

// ---- keyboard
document.addEventListener("keydown", (e) => {
  if (e.target === search || e.defaultPrevented) return;                // e.g. Space or Enter on a focused box already opened it
  if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const V = activeMain();
  switch (e.key) {
    case "Escape":
      if (!helpEl.hidden) { const inside = helpEl.contains(document.activeElement); helpEl.hidden = true; if (inside) $("#b-help").focus(); }
      else if (rootEl.classList.contains("toc-open") && $("#toc").contains(document.activeElement)) { setToc(false); $("#b-toc").focus(); }
      else if (exp.open && exp.contains(document.activeElement)) { exp.open = false; exp.querySelector("summary").focus(); }
      else if (present.on) stopPresent();
      else if (search.value) { search.value = ""; runSearch(); }
      else if (V.getSel()) V.deselect();
      else if (step.on) stepsStop();
      else if (mainStack.length > 1) popDoc();
      break;
    case "f": case "F": case "0": V.fit(); break;
    case "+": case "=": V.zoomCenter(1.25); break;
    case "-": case "_": V.zoomCenter(0.8); break;
    case "ArrowLeft": if (step.on) stepNav(-1); else V.pan(-80, 0); break;
    case "ArrowRight": if (step.on) stepNav(1); else V.pan(80, 0); break;
    case "ArrowUp": V.pan(0, -80); break;
    case "ArrowDown": V.pan(0, 80); break;
    case " ": if (step.on && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); stepPlay(!step.timer); } break;
    case "/": e.preventDefault(); search.focus(); break;
    case "m": case "M": $("#b-map").click(); break;
    case "d": case "D": $("#b-theme").click(); break;
    case "s": case "S": if (!$("#b-tour").hidden) $("#b-tour").click(); else if (!$("#b-steps").hidden) $("#b-steps").click(); break;
    case "]": if (story.on) storyChapter(1); break;
    case "[": if (story.on) storyChapter(-1); break;
    case "o": case "O": if (nested) setToc(!rootEl.classList.contains("toc-open")); break;
    case "p": case "P": if (!$("#b-present").hidden) $("#b-present").click(); break;
    case "n": case "N": if (step.on) stepbar.classList.toggle("notes"); break;
    case "t": case "T": if (!styleSel.hidden) { const ids = D.styles.map((s) => s.id); switchStyle(ids[(ids.indexOf(curStyleId) + 1) % ids.length]); } break;
    case "a": case "A": if (!$("#b-flow").hidden) toggleFlow(); break;
    case "c": case "C": if (!$("#b-zones").hidden) $("#b-zones").click(); break;
    case "?": helpEl.hidden = !helpEl.hidden; break;
    default: return;
  }
});

// ------------------------------------------------------------ deep linking (#doc=...&step=...&style=...)
let noHashSync = false;
function syncUrlHash() {
  if (noHashSync) return;
  const p = new URLSearchParams();
  const V = activeMain();
  if (V && V.docId !== D.root) p.set("doc", V.docId);
  if (story.on) p.set("step", String(story.k));
  else if (step.on) p.set("step", String(step.i));
  if (curStyleId && curStyleId !== D.style) p.set("style", curStyleId);
  const sel = V?.getSel?.();
  if (sel?.k === "node") p.set("select", sel.id);

  const hash = p.toString();
  const target = hash ? "#" + hash : (location.pathname + location.search);
  try { history.replaceState(null, "", target); } catch { /* sandboxed or file: origin */ }
}

let hashSelTimer = 0;
function applyUrlHash(fromHashChange = false) {
  noHashSync = true;
  clearTimeout(hashSelTimer);
  try {
    if (!location.hash || location.hash.length <= 1) {
      if (!fromHashChange) return;
      switchStyle(D.style, false);
      if (step.on) stepsStop();
      if (activeMain().docId !== D.root) openInStage(D.root);
      activeMain().deselect();
      return;
    }
    const p = new URLSearchParams(location.hash.slice(1));
    if (!["doc", "step", "select", "style"].some((k) => p.has(k))) return;

    const style = p.get("style");
    if (style && styleMap.has(style)) switchStyle(style, false);
    else if (fromHashChange) switchStyle(D.style, false);

    const stepParam = p.get("step");
    const hasStep = stepParam != null && stepParam.trim() !== "" && !isNaN(+stepParam);
    const docId = p.get("doc");
    const targetDoc = (docId && D.docs[docId]) ? docId : (fromHashChange ? D.root : null);

    if (hasStep && nested && D.story.length) {
      const idx = clamp(+stepParam, 0, D.story.length - 1);
      if (story.on) storyGo(idx);
      else storyStart(idx);
    } else {
      if (!hasStep && fromHashChange && step.on) stepsStop();
      if (targetDoc && targetDoc !== activeMain().docId) openInStage(targetDoc);
      if (hasStep && activeMain().doc.steps.length) {
        const idx = clamp(+stepParam, 0, activeMain().doc.steps.length - 1);
        if (step.on && !story.on) showStep(idx);
        else stepsStart(idx);
      }
    }

    const selNode = p.get("select");
    if (selNode) {
      hashSelTimer = setTimeout(() => {
        const V = activeMain();
        const targetId = V.cur().nodes.has(selNode) ? selNode : V.cur().data.alias?.[selNode];
        if (targetId) V.select({ k: "node", id: targetId }, { center: true });
      }, 100);
    } else if (fromHashChange) {
      activeMain().deselect();
    }
  } finally {
    noHashSync = false;
  }
}

// ------------------------------------------------------------ embed options (view-time URL parameters)
function applyToolbarMode(mode) {
  if (mode !== "full" && mode !== "min" && mode !== "none") return;
  rootEl.dataset.toolbar = mode;
  $("#bar").hidden = mode === "none";
}
function applyEmbedOptions() {
  if (!EMBED) return;
  const q = new URLSearchParams(location.search);
  applyToolbarMode(q.get("toolbar") || EMBED.toolbar || "min");       // bad values are ignored by applyToolbarMode
  const theme = q.get("theme");
  if (theme === "light" || theme === "dark") { themePref = theme; setTheme(theme, false); }
  if (EMBED.fullUrl) { const a = $("#b-fullview"); a.href = EMBED.fullUrl; a.hidden = false; }
  if (rootEl.dataset.toolbar !== "none" && q.get("fs") !== "0") $("#b-fullscreen").hidden = false;   // fs=0: a host page (the loader) draws its own Fullscreen button
  if (q.get("tour") === "1") {
    if (nested && D.story.length) storyStart(0);
    else if (activeMain().doc.steps.length) stepsStart();
  }
}

// ------------------------------------------------------------ boot
function relayout() {
  document.documentElement.style.setProperty("--top", bar.getBoundingClientRect().bottom + 8 + "px");
  if (exp.open) placeExportMenu();
  const V = activeMain();
  if (V) { bindMini(V); V.layout(); }
}
{
  noHashSync = true;
  const host = h("div");
  stageEl.appendChild(host);
  mainStack.push({ V: createView(host, D.root, mainOpts), host, docId: D.root });
  syncStack();
  new ResizeObserver(relayout).observe(bar);
  addEventListener("resize", relayout);
  relayout();
  applyEmbedOptions();
  const hadHash = location.hash.length > 1;
  applyUrlHash(false);
  if (!hadHash) syncUrlHash();
  addEventListener("hashchange", () => applyUrlHash(true));
  const outline = $("#ix-outline");
  if (outline) outline.hidden = true;                                // stays in the DOM for crawlers, out of the way for readers
}

// ------------------------------------------------------------ test hooks (used by `diagram.mjs interactive` self-test)
window.__ix = {
  ready: true,
  view: () => activeMain().viewState(),
  stack: () => mainStack.length,
  cards: () => cards.length,
  info() {
    const V = activeMain(), c = V.cur();
    return { doc: V.docId, docs: Object.keys(D.docs).length, key: V.key(), nested, story: story.on, k: story.k, storyLen: D.story.length, toc: rootEl.classList.contains("toc-open"), style: curStyleId, styles: D.styles.map((s) => s.id), presenting: present.on, nodes: c.data.nodes.length, zones: V.doc.cgroups.length, steps: V.doc.steps.length,
      drills: c.data.nodes.filter((n) => n.drill).length, step: step.i };
  },
  // a point that really lies on the first arrow's shaft (client coordinates), to test edge hovering
  edgePoint() {
    const g = activeMain().cur().svg.querySelector('[data-k="edge"]:not([data-lbl])');
    if (!g) return null;
    let best = null, bl = -1;
    for (const p of g.querySelectorAll("path:not(.ix-hit):not(.ix-flowline)")) { const l = p.getTotalLength(); if (l > bl) { bl = l; best = p; } }
    const pt = best.getPointAtLength(bl / 2), m = best.getScreenCTM();
    return { x: pt.x * m.a + pt.y * m.c + m.e, y: pt.x * m.b + pt.y * m.d + m.f };
  },
  selectDrillNode() { const V = activeMain(), n = V.cur().data.nodes.find((x) => x.drill); if (n) V.select({ k: "node", id: n.id }, { center: true }); },
  // every pre-rendered variant: top-level <g> order must match the scene metadata, text must match
  checkAll() {
    const norm = (s) => String(s).replace(/\s+/g, ""), problems = [];
    for (const [id, doc] of Object.entries(D.docs)) {
      for (const [k, v] of Object.entries(doc.variants)) {
        if (!SV[`${id}|${k}`]) { problems.push(`${id}/${k}: missing SVG`); continue; }
        const gs = [...svgFrom(id, k).children].filter((c) => c.localName === "g");
        if (gs.length !== v.meta.length) { problems.push(`${id}/${k}: SVG has ${gs.length} groups but the scene has ${v.meta.length} elements`); continue; }
        v.meta.forEach((m, i) => { if (m.txt != null && norm(gs[i].textContent) !== norm(m.txt)) problems.push(`${id}/${k}: element #${i} "${m.txt}" does not match the SVG (order mismatch)`); });
      }
    }
    return problems;
  },
};
})().catch((e) => { document.body.textContent = "Could not start this diagram: " + e.message; });
