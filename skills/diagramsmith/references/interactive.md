Same `spec.json` as SKILL.md section 6 (and styled by SKILL.md section 7), rendered as a page the user can explore. Offline, no CDN, works from `file://`.

**Use it when** the user says interactive / explorable / clickable / hoverable / "let me drill in", or when the system is too big for a static 15-node picture and per-node explanations matter. **Default stays static.** Don't use it for diagrams that go in a README/PR (use Mermaid or a PNG/SVG there).

```text
node $TOOL interactive diagrams/checkout-flow.json -o diagrams/checkout-flow.html --shot diagrams/checkout-flow-preview.png --open
```
It writes `.html` plus an editable `.excalidraw`, then **self-tests the page in headless Chrome** (every pre-rendered variant's SVG-to-spec alignment, hovering a real point on an arrow, click opens the panel, Esc closes, wheel zooms, plus - when the spec uses them - flow, zone collapse, drill-down, pop-out cards, and steps). If it prints `FAILED`, fix that before telling the user it's done. `--shot x.png` also saves `x-selected.png` and one screenshot per feature the spec uses (`-flow`, `-zones`, `-drill`, `-card`, `-steps`): Read them and check layout like in SKILL.md section 4.

**What the user gets (basics):** drag to pan, wheel/pinch to zoom, minimap, hover to trace a node's connections (the rest dims) with a tooltip, click a node/edge/zone label for a detail panel (with clickable "Receives from / Sends to" lists), search (`/`), dark mode (`D`), keyboard focus (Tab, Enter), rubber-band node drag, and export to SVG / PNG / editable `.excalidraw`.

**Going further (all optional, add only what fits the diagram):**
| Feature | Spec | What the user does |
|---|---|---|
| **Nested diagram** ("a graph inside a node") | node `"drill": {inline spec}` or `"drill": "other-spec.json"` (path relative to this spec, file must stay inside the root spec's folder or its subfolders) | click the pulsing badge or double-click: the camera zooms into the node and the nested diagram takes over (breadcrumb + Esc to go back). **Pop out** in the panel opens it as a draggable, resizable, minimizable floating card instead. Nest up to 3 levels. A **Contents** drawer lists every diagram in the page as a tree with a "Take the tour" button. |
| **Collapsible zones** | groups are collapsible by default (max 3 per diagram; set `"collapsible": false` to opt out, `"collapsed": true` to start folded). Give the group a `detail`. | click the − / + badge, double-click, or the **Zones** button. A folded zone becomes one node and its edges merge. |
| **Guided steps** | top level `"steps": [{"title", "text", "nodes": [ids], "edges": [[from,to]], "notes", "dive"}]` (`"stepMs"` = base autoplay pause, default 3500) | **Steps** button: the camera flies to each step, everything else dims, the step's arrows animate. Prev / Next / Play / dots, arrow keys, Space, Esc. |
| **Tour** (pages with nested diagrams) | on a step, `"dive": ["nodeId", ...]` names the nested diagrams to play right after it. Unlisted nested diagrams play after the last step of their parent. | one continuous walk across parent and nested diagrams with breadcrumb path and **Next chapter »** (`]` / `[`). |
| **Flow** | nothing to add | **Flow** button (`A`): dashes travel along every arrow in its direction. |
| **Present** | optional `"notes"` per step (`N`); `"tour": false` disables auto-steps | **Present** (`P`) runs the tour/steps full screen with progress bar and red laser-pointer trail. |
| **Live Style menu** | build with `--styles all` or `--styles sketch,clean,midnight` | a **Style** menu (`T`) in the toolbar re-skins the whole diagram and nested views with a cross-fade. |

**`--styles`:** for any page that will be shared or presented, pass **`--styles all`**: since the page is gzip-packed and fonts are embedded once per typeface, all 7 styles cost little, and viewers can pick the look they like from the Style menu. Needs a current browser (`DecompressionStream`: Chrome/Edge, Firefox 113+, Safari 16.4+).

**Write steps for any flow-like diagram** (request lifecycle, pipeline, auth, CI/CD): 4-8 short steps in the order things happen. **Use `drill` when a node hides real structure** instead of cramming it into the parent.

**For a multi-diagram page, design the story:** give the root a short step per child with `"dive": ["childNode"]` on the step that introduces it, give each nested diagram 2-6 steps, and end the root with a recap step (aim for 30-45 steps total). Mention the Contents drawer and Tour button in your reply.

**Detail fields (all optional):**
- node: `tooltip` (short hover line), `detail` (longer panel text), `link` (`https://` URL button); edge: `detail`; group: `detail`; top level: `subtitle`
- `detail`/step `text` support a small markdown subset: paragraphs, `- bullets`, `**bold**`, inline code in backticks, fenced code blocks, `[text](https://...)`. Everything is HTML-escaped; non-http(s) links are dropped.

Example specs: `<skill-dir>/tools/examples/interactive-demo.json`, `<skill-dir>/tools/examples/payments-detail.json`, and `<skill-dir>/tools/examples/auth-flow.mmd`.
