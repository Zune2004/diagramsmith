---
name: diagramsmith
description: "Draw diagrams locally (Mermaid, Excalidraw-style, interactive HTML explorers, 7 style presets). Use when a picture explains better than prose: architecture overviews, pipelines, flows with branches, call sequences, state machines, ER diagrams and schemas, timelines, and plans - roughly 4+ interacting parts, or interactive explorable diagrams. Also when the user says diagram, flowchart, visualize, draw, map out, mermaid, or excalidraw. Skip for trivial or 2-3 step answers."
---

# diagramsmith - local Mermaid + Excalidraw-style diagrams

You decide **when** a diagram helps, **which** tool fits, and **what** goes in it.
The local tools only render. Rendering is local: no account, no API key, no telemetry; your diagrams are not sent anywhere (the renderer starts a local 127.0.0.1 server only).

Run `node <skill-dir>/tools/diagram.mjs`, where `<skill-dir>` is the folder this `SKILL.md` is in (use forward slashes in Bash).
On first use, if `node <skill-dir>/tools/diagram.mjs doctor` reports missing packages, run `node <skill-dir>/tools/setup.mjs` once (it runs `npm install --prefix <skill-dir>/tools` while reusing your installed Chrome or Edge).

```text
TOOL = <skill-dir>/tools/diagram.mjs
node $TOOL mermaid     <file.mmd>                  [-o out.svg|out.png] [--theme default|dark|forest|neutral] [--bg transparent] [--open]
node $TOOL excalidraw  <spec.json|file.excalidraw> [-o out.svg|out.png] [--dark] [--bg transparent] [--scale 2] [--open]
node $TOOL interactive <spec.json|.mmd>            [-o out.html] [--dark] [--styles all|a,b,c] [--shot preview.png] [--open]
node $TOOL presets     [-o diagrams/style-gallery.html] [--shot gallery.png] [--open]
node $TOOL style       list | options | show [preset] | set <preset> [key=value ...] [--project] | reset [--project]
   (mermaid / excalidraw / interactive also accept --preset <name> to restyle one render)
node $TOOL check       # self-test all renderers
node $TOOL doctor      # check Node, dependencies, and Chrome/Edge
```

## 1. Decide: is a diagram worth it?
Draw one, unprompted, when the answer involves:
- 4+ components that talk to each other (services, modules, agents, queues, DBs)
- a process or flow with branches, loops, retries, or error paths
- an ordering of calls between actors (request lifecycle, OAuth, webhook, CI/CD)
- states and transitions, an ER/schema and its relationships, a class hierarchy, or a timeline/plan
- a design proposal or refactor where before/after structure matters

Don't draw for one-line answers, simple edits, or a 2-3 step linear list. Draw **one** good diagram, not several.
Keep it to **≤ 15 nodes**. Split bigger systems into an overview plus one zoom-in (or nested `drill` diagrams in interactive mode).

## 2. Pick the tool
| Use **Mermaid** when | Use **Excalidraw-style** when |
|---|---|
| sequence, ER, class, state, gantt, timeline, mindmap, gitGraph | architecture / system overviews, "whiteboard" explanations |
| the diagram belongs in a Markdown doc, README, PR, or issue (GitHub renders ```` ```mermaid ```` natively) | the user may want to open and hand-edit the `.excalidraw` file |
| precise, formal, text-diffable | zones/groups (e.g. "Local machine" vs "Cloud"), friendly hand-drawn look |

If unsure: flowcharts in docs → Mermaid. Explanations in the conversation → Excalidraw-style (or interactive HTML if explorable).

## 3. Where files go
- **When the user asked for a diagram:** save in the relevant project folder (`diagrams/` at the root of the project you're working in — git root, else the current directory — or `docs/diagrams/` if the project already has a docs folder (`docs/`, `doc/`) or the diagram belongs to a specific doc/feature folder). Use a descriptive kebab-case name: `diagrams/checkout-flow.mmd` + `.png`. When the working directory is the home directory itself or a system/temp folder, use `~/diagrams/`.
- **When the user did NOT ask for a diagram** (you drew one unprompted to clarify an answer): save to the OS temp folder (e.g. `$TMPDIR` / `%TEMP%`) and show the path, instead of writing `diagrams/` into their repo.
- Keep the editable source (`.mmd`, `.excalidraw`, spec `.json`) next to the image. Don't commit diagrams unless asked. Mention the path in your reply.
- For Markdown docs, also embed the Mermaid source in a ```` ```mermaid ```` block and link the SVG if needed.
- If the repo root is published as-is (e.g. Netlify/GitHub Pages with no build step), say once that `diagrams/` will go live on the next deploy.

## 4. Render → LOOK → fix (mandatory)
1. Write the source file, then render to **PNG** (`-o x.png`). Also render SVG when it goes into docs.
2. **Read the PNG with the Read tool and actually inspect it.** Check for overlapping labels, crossing arrows, unreadable text, a wrong direction, and missing edges.
   The tool prints `size WxH (aspect N:1)`. **A `WARNING: very wide` line is a mandatory fix**, even if the PNG looks fine to you: the Read preview hides how tiny the text gets in a README or viewer.
   Chains of 5+ steps should default to top-down (`flowchart TB`, no `direction LR` in a stateDiagram, `"direction": "TB"` in a spec).
3. If anything is off, adjust: change `direction`, reorder nodes/edges, shorten labels, split the diagram, add a group. Then re-render. One or two passes is normal.
4. Tell the user the file path(s) and give a 1-2 line summary of what the diagram shows. If the diagram is the main deliverable, pass `--open` so it opens in their default viewer.

If a render fails, run `node $TOOL check` or `node $TOOL doctor`. On first use, if `doctor` reports missing packages, run `node <skill-dir>/tools/setup.mjs` once. The renderers use the installed Chrome/Edge (override with `CHROME_PATH` or `PUPPETEER_EXECUTABLE_PATH`).

## 5. Mermaid authoring notes
- Start with the diagram type: `flowchart LR|TD`, `sequenceDiagram`, `erDiagram`, `classDiagram`, `stateDiagram-v2`, `gantt`, `timeline`, `mindmap`.
- Quote labels with punctuation: `A["Parse (JSON)"]`. Edge labels: `A -->|yes| B`. Use `subgraph Name ... end` for zones.
- Use readable ids (`api`, `db`), not `A1`. Keep labels ≤ 4 words. Put detail in your prose.
- Example:
```mermaid
flowchart LR
  user([User]) --> api[API Gateway]
  api --> auth{Token valid?}
  auth -->|yes| svc[Orders service] --> db[(Postgres)]
  auth -->|no| err[401]
```

## 6. Spec format for Excalidraw-style & interactive diagrams
Don't hand-write raw `.excalidraw` JSON. Write a small **spec.json**: the tool auto-lays it out (dagre), binds arrows to shapes, and writes a real editable `<name>.excalidraw` next to the image.

```json
{
  "title": "Checkout flow",
  "direction": "LR",
  "nodes": [
    {"id": "web",  "label": "Web app",        "color": "blue"},
    {"id": "api",  "label": "API\n(FastAPI)", "color": "violet"},
    {"id": "ok",   "label": "Paid?",          "shape": "diamond", "color": "orange"},
    {"id": "db",   "label": "Postgres",       "shape": "ellipse", "color": "green"},
    {"id": "note", "label": "retries x3",     "shape": "text",    "color": "gray"}
  ],
  "edges": [
    {"from": "web", "to": "api", "label": "POST /order"},
    {"from": "api", "to": "ok"},
    {"from": "ok",  "to": "db",  "label": "yes"},
    {"from": "ok",  "to": "web", "label": "no", "style": "dashed"}
  ],
  "groups": [{"id": "cloud", "label": "Cloud", "nodes": ["api", "ok", "db"], "color": "gray"}],
  "annotations": [{"text": "p95 < 200ms", "x": 0, "y": 0, "color": "red"}]
}
```
- `direction`: `LR` for pipelines/flows, `TB` for hierarchies/decision trees, plus `RL` and `BT`.
- node `shape`: `rectangle` (default), `ellipse` (actors, endpoints, data stores), `diamond` (decisions), `text` (free label).
- `color`: `blue green red yellow orange violet teal pink gray black` or a `#hex`. Use color to encode meaning (one color per layer or role), not decoration.
- edge `style`: `solid|dashed|dotted`. `arrow`: `end|both|none`. Edges can also take an optional `color`.
- node optional: `width`, `height`, `fontSize`, `fill` (`solid|hachure|cross-hatch`), `x`/`y` to override the auto position.
- top-level optional: `fontSize`, `nodeSpacing`, `rankSpacing`, `font`, `sketchy`. **These are hard overrides of the style preset (section 7): leave them out and let the preset decide.** Use `preset` / `style` instead.
- `color` names (`blue green red ...`) are looked up in the active preset's palette, so one spec looks right in every preset. Use names, not hex, unless custom hex colours are requested.
- You can also re-render an existing `.excalidraw` file the user edited: `node $TOOL excalidraw file.excalidraw -o file.png`.

## 7. Styles: presets + customization
Every Excalidraw-style render (static and interactive) and every Mermaid render has a **style**: a preset plus optional per-part overrides. Note: for Mermaid, a style preset changes Mermaid colours and fonts only, not the hand-drawn look (the hand-drawn look is the Excalidraw-style renderer).

| preset | look |
|---|---|
| `sketch` (default) | hand-drawn whiteboard, soft pastels |
| `clean` | crisp lines, modern UI palette, sans-serif (docs, READMEs, Notion) |
| `blueprint` | white linework on engineering blue, monospace, sharp corners (dark canvas) |
| `midnight` | dark canvas, neon accents (dark docs, slides) |
| `mono` | black and white with hatching (print, photocopy) |
| `corporate` | muted, thin sharp lines, roomy spacing (decks, reports) |
| `playful` | chunky, very sketchy, bright on a warm page |

**Customizable parts** (`node $TOOL style options` prints them): `font` (hand|normal|code|mono), `roughness` (0 straight, 1 hand-drawn, 2 very sketchy), `strokeWidth` (1-4), `fill` (solid|hachure|cross-hatch|none), `corners` (round|sharp), `density` (compact|comfortable|spacious: text size and spacing), `arrowhead` (arrow|triangle|bar|dot), `groupStyle` (dashed|solid|filled), `canvas`, `ink` (text/line colour), `accent` (interactive highlight colour), `palette` (recolour a named colour: `{"blue": "#0b6bcb"}`; the fill is derived).

**Set it in the spec:** `"preset": "blueprint"` and/or `"style": {"font": "normal", "roughness": 1, "palette": {"blue": "#0b6bcb"}}`.
**Remember it:** `style set <preset> [key=value ...]` saves the user's default style file (`DIAGRAMS_CONFIG`, else `%APPDATA%\diagrams\style.json` / `~/.config/diagrams/style.json`); add `--project` to save it for this repo (`.diagrams-style.json`, commit it so a team shares one look). Precedence: `--preset` flag > spec > project file > user file > `sketch`.

**How to behave (do not interrupt the work to ask):**
- A style is already saved (project or user)? Use it silently and name it in one clause of your reply ("styled blueprint").
- Nothing saved and the user did not mention looks? Render with the default, and after delivering add one line: "Styled `sketch`; say 'show styles' to see the others." Never block a diagram on a style question.
- The user cares about looks (style, theme, colours, fonts, "dark", "for print", "less hand-drawn", "make it look like...") or asks to see options? Run `presets -o diagrams/style-gallery.html --shot diagrams/style-gallery.png --open`, Read the PNG, then ask: (1) which preset and (2) which parts to customize (font / line style / colours / density & corners / arrowheads & zones / nothing). Apply it, re-render, then ask once whether to save it as their default (`style set`, or `--project`).
- To compare looks of the same diagram, re-render with `--preset <name>` (no spec edits).
- Mapping words to parts: "less hand-drawn / cleaner lines" -> roughness 0 (or `clean`); "more sketchy" -> roughness 2; "bigger/smaller text" -> density; "bolder lines" -> strokeWidth 3-4; "dark mode" -> `midnight` or `blueprint`; "for print / black and white" -> `mono`; "formal / for the board" -> `corporate`; "custom colours" -> palette (hex per named colour) + canvas/ink; "square boxes" -> corners sharp; "code font" -> font mono.
- Dark presets (`blueprint`, `midnight`) already draw for a dark canvas: do not also pass `--dark`. In interactive mode their theme toggle is hidden.
- Style the whole diagram through the preset, not per node. Use colour *names* so the meaning (one colour per layer) survives a preset switch.

## 8. Interactive mode (self-contained HTML explorer)
Same `spec.json` as section 6 (and styled by section 7), rendered as a page the user can explore. Offline, no CDN, works from `file://`.

**Use it when** the user says interactive / explorable / clickable / hoverable / "let me drill in", or when the system is too big for a static 15-node picture and per-node explanations matter. **Default stays static.** Don't use it for diagrams that go in a README/PR (use Mermaid or a PNG/SVG there).

```text
node $TOOL interactive diagrams/checkout-flow.json -o diagrams/checkout-flow.html --shot diagrams/checkout-flow-preview.png --open
```
It writes `.html` plus an editable `.excalidraw`, then **self-tests the page in headless Chrome** (every pre-rendered variant's SVG-to-spec alignment, hovering a real point on an arrow, click opens the panel, Esc closes, wheel zooms, plus - when the spec uses them - flow, zone collapse, drill-down, pop-out cards, and steps). If it prints `FAILED`, fix that before telling the user it's done. `--shot x.png` also saves `x-selected.png` and one screenshot per feature the spec uses (`-flow`, `-zones`, `-drill`, `-card`, `-steps`): Read them and check layout like in section 4.

**What the user gets (basics):** drag to pan, wheel/pinch to zoom, minimap, hover to trace a node's connections (the rest dims) with a tooltip, click a node/edge/zone label for a detail panel (with clickable "Receives from / Sends to" lists), search (`/`), dark mode (`D`), keyboard focus (Tab, Enter), rubber-band node drag, and export to SVG / PNG / editable `.excalidraw`.

**Going further (all optional, add only what fits the diagram):**
| Feature | Spec | What the user does |
|---|---|---|
| **Nested diagram** ("a graph inside a node") | node `"drill": {inline spec}` or `"drill": "other-spec.json"` (path relative to this spec) | click the pulsing badge or double-click: the camera zooms into the node and the nested diagram takes over (breadcrumb + Esc to go back). **Pop out** in the panel opens it as a draggable, resizable, minimizable floating card instead. Nest up to 3 levels. A **Contents** drawer lists every diagram in the page as a tree with a "Take the tour" button. |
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
