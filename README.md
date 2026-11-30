# diagramsmith

Draw diagrams locally from the terminal or through Claude Code: Mermaid flowcharts and state/sequence/ER diagrams, Excalidraw-style whiteboard diagrams with auto-layout, and self-contained interactive HTML explorers with 7 style presets.

## What it produces

Three ways to render a diagram from a small text or JSON spec:

1. **Mermaid SVG or PNG** (`mermaid`) — turns a `.mmd` file (for example a login/checkout flowchart with decision diamonds and database cylinders) into a crisp vector SVG or scaled PNG for docs and READMEs.
2. **Excalidraw-style diagram + editable source** (`excalidraw`) — auto-lays out a `spec.json` with Dagre into a hand-drawn whiteboard PNG/SVG alongside an editable `.excalidraw` file you can tweak by hand.
3. **Interactive HTML explorer** (`interactive`) — bundles a multi-level checkout architecture into a single offline `.html` file with pan/zoom, minimap, search, connection tracing, collapsible zones, nested drill-down diagrams, a guided tour, presenter mode, and a live 7-style switcher.

## Requirements

- **Node.js >= 20**
- **Google Chrome** or **Microsoft Edge** (used locally in headless mode; override with `CHROME_PATH` or `PUPPETEER_EXECUTABLE_PATH`)

## Installation

### Option 1: Claude Code plugin

```text
/plugin marketplace add Zune2004/diagramsmith
/plugin install diagramsmith@diagramsmith
```

On first use, if `doctor` reports missing npm packages, run `npm install --prefix <plugin-dir>/tools` once.

### Option 2: Clone as a skill or standalone CLI

```bash
git clone https://github.com/Zune2004/diagramsmith.git ~/.claude/skills/diagramsmith
npm install --prefix ~/.claude/skills/diagramsmith/tools
```

(If you cloned into the current directory instead, run `npm install --prefix tools`.)

Verify your setup:

```bash
node tools/diagram.mjs doctor
node tools/diagram.mjs check
```

## Standalone CLI

```bash
node tools/diagram.mjs mermaid     tools/examples/auth-flow.mmd         -o auth-flow.svg
node tools/diagram.mjs excalidraw  tools/examples/payments-detail.json  -o payments.png
node tools/diagram.mjs interactive tools/examples/interactive-demo.json -o demo.html --styles all
node tools/diagram.mjs presets     -o style-gallery.html
node tools/diagram.mjs style       list
node tools/diagram.mjs style       set blueprint
node tools/diagram.mjs check
node tools/diagram.mjs doctor
```

Or via npm scripts from the repository root:

```bash
npm test
npm run check
npm run demo
npm run gallery
```

## The 7 style presets

| Preset | Look |
|---|---|
| `sketch` (default) | Hand-drawn whiteboard with soft pastels |
| `clean` | Crisp straight lines and a modern UI palette |
| `blueprint` | White technical linework on engineering blue, monospace labels, sharp corners |
| `midnight` | Dark canvas with bright neon accents |
| `mono` | Black-and-white with hatching for print |
| `corporate` | Muted tones, thin sharp lines, roomy spacing |
| `playful` | Chunky sketchy lines and bright colours on a warm page |

Customize any part with `node tools/diagram.mjs style options` and `node tools/diagram.mjs style set <preset> [key=value ...] [--project]`, or pass `--preset <name>` on a single render.

## Privacy

Everything runs locally on your machine — no web services, no telemetry, nothing is uploaded.

## License

MIT — see [LICENSE](LICENSE) and [THIRD_PARTY.md](THIRD_PARTY.md).
