# diagramsmith

Draw diagrams locally from any agent CLI, MCP chat app, or your terminal: Mermaid flowcharts and state/sequence/ER diagrams, Excalidraw-style whiteboard diagrams with auto-layout, and self-contained interactive HTML explorers with 7 style presets.

## Requirements

- **Node.js >= 20**
- **Google Chrome** or **Microsoft Edge** (used locally in headless mode; override with `CHROME_PATH` or `PUPPETEER_EXECUTABLE_PATH`)

On first run, `setup.mjs` installs a few hundred MB of npm packages (without downloading a browser, reusing your installed Chrome or Edge).

## Pick your setup

### 1. Any agent (`npx skills`)

Works with Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot, OpenCode, Goose, Amp, and other Agent Skills clients:

```bash
npx skills add Zune2004/diagramsmith
```

On first use, if `doctor` reports missing packages, run the first-run setup once:

```bash
node <skill-dir>/tools/setup.mjs
```

### 2. Claude Code plugin

```text
/plugin marketplace add Zune2004/diagramsmith
/plugin install diagramsmith@diagramsmith
```

On first use, run:

```bash
node <plugin-dir>/skills/diagramsmith/tools/setup.mjs
```

### 3. Gemini CLI extension

```bash
gemini extensions install https://github.com/Zune2004/diagramsmith
```

Gemini CLI auto-discovers `skills/*/SKILL.md`. On first use, run:

```bash
node <extension-dir>/skills/diagramsmith/tools/setup.mjs
```

### 4. Manual copy of `skills/diagramsmith`

Copy the `skills/diagramsmith` folder into your client's skills folder:

| Client | Skills folder |
|---|---|
| Claude Code | `~/.claude/skills` |
| Codex | `~/.codex/skills` |
| Cursor | `~/.cursor/skills` |
| Gemini CLI | `~/.gemini/skills` |
| GitHub Copilot | `~/.copilot/skills` |
| OpenCode | `~/.config/opencode/skills` |

Then run the first-run setup once:

```bash
node <skills-folder>/diagramsmith/tools/setup.mjs
```

### 5. MCP for chat apps

Run diagramsmith as a stdio MCP server with `"command": "npx"` and `"args": ["-y", "diagramsmith", "mcp"]`. Rendered files are written to `DIAGRAMSMITH_OUT` if set, or `~/diagrams` by default (`<home>/diagrams`). Available tools: `render_mermaid`, `render_diagram`, `render_interactive`, and `list_styles`.

If you want to pre-install packages or check your browser beforehand, run `npx -y diagramsmith doctor` (or `node <package-dir>/skills/diagramsmith/tools/setup.mjs`).

**Claude Desktop** (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "diagramsmith": {
      "command": "npx",
      "args": ["-y", "diagramsmith", "mcp"]
    }
  }
}
```

**Cursor** (`~/.cursor/mcp.json` or `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "diagramsmith": {
      "command": "npx",
      "args": ["-y", "diagramsmith", "mcp"]
    }
  }
}
```

**VS Code** (`.vscode/mcp.json`):

```json
{
  "servers": {
    "diagramsmith": {
      "command": "npx",
      "args": ["-y", "diagramsmith", "mcp"]
    }
  }
}
```

**Windsurf** (`~/.codeium/windsurf/mcp_config.json`):

```json
{
  "mcpServers": {
    "diagramsmith": {
      "command": "npx",
      "args": ["-y", "diagramsmith", "mcp"]
    }
  }
}
```

### 6. No agent (terminal / `npx`)

```bash
npx diagramsmith mermaid     flow.mmd         -o flow.svg
npx diagramsmith excalidraw  spec.json        -o diagram.png
npx diagramsmith interactive spec.json        -o explorer.html --styles all
npx diagramsmith presets     -o style-gallery.html
npx diagramsmith style       list
npx diagramsmith style       set blueprint
npx diagramsmith check
npx diagramsmith doctor
```

If you cloned the repository directly, run the first-run setup once and invoke the CLI or npm scripts:

```bash
node skills/diagramsmith/tools/setup.mjs
node skills/diagramsmith/tools/diagram.mjs mermaid     skills/diagramsmith/tools/examples/auth-flow.mmd         -o auth-flow.svg
node skills/diagramsmith/tools/diagram.mjs excalidraw  skills/diagramsmith/tools/examples/payments-detail.json  -o payments.png
node skills/diagramsmith/tools/diagram.mjs interactive skills/diagramsmith/tools/examples/interactive-demo.json -o demo.html --styles all
npm test
npm run check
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

Note: for Mermaid, a style preset changes Mermaid colours and fonts only, not the hand-drawn look (the hand-drawn look is the Excalidraw-style renderer).

Customize any part with `npx diagramsmith style options` and `npx diagramsmith style set <preset> [key=value ...] [--project]`, or pass `--preset <name>` on a single render.

## Privacy

Rendering is local: no account, no API key, no telemetry; your diagrams are not sent anywhere (the renderer starts a local `127.0.0.1` server only).

## License

MIT — see [LICENSE](LICENSE) and [THIRD_PARTY.md](THIRD_PARTY.md).
