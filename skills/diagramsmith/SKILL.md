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
- Edge `from` and `to` name layout nodes. Optional `fromGroup` and `toGroup` name zone frames for those endpoints, using member nodes for layout.
- edge `style`: `solid|dashed|dotted`. `arrow`: `end|both|none`. Edges can also take an optional `color`.
- node optional: `width`, `height`, `fontSize`, `fill` (`solid|hachure|cross-hatch`), `x`/`y` to override the auto position.
- Zones can be nested by listing the inner zone's nodes in the outer one too (in interactive mode, only the outermost folds).
- top-level optional: `fontSize`, `nodeSpacing`, `rankSpacing`, `font`, `sketchy`. **These are hard overrides of the style preset (section 7): leave them out and let the preset decide.** Use `preset` / `style` instead.
- `color` names (`blue green red ...`) are looked up in the active preset's palette, so one spec looks right in every preset. Use names, not hex, unless custom hex colours are requested.
- You can also re-render an existing `.excalidraw` file the user edited: `node $TOOL excalidraw file.excalidraw -o file.png`.

## 7. Styles: presets + customization
Read [references/styles.md](references/styles.md) when the user asks about looks, style, or themes, or to see the preset table and customization parts.
- Use a saved style silently; never interrupt the work to ask about style.
- Dark presets (`blueprint`, `midnight`) already draw for a dark canvas: do not also pass `--dark`. In interactive mode their theme toggle is hidden.

## 8. Interactive mode (self-contained HTML explorer)
Read [references/interactive.md](references/interactive.md) when the user wants interactive, explorable, clickable, drill-down, a tour, or the system is too big for a static picture.
- The default stays static, and never use interactive mode for diagrams that go in a README/PR (use Mermaid or a PNG/SVG).
- The page self-tests in headless Chrome: if it prints `FAILED`, fix that before saying the diagram is done.
- For any page that will be shared or presented, pass `--styles all` so viewers can pick a style from the Style menu.
Example specs: `<skill-dir>/tools/examples/interactive-demo.json`, `<skill-dir>/tools/examples/payments-detail.json`, `<skill-dir>/tools/examples/auth-flow.mmd`.
