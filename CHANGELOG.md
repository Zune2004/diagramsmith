# Changelog

## 0.3.0 (2026-12-01)

- **MCP Apps interactive explorer (`io.modelcontextprotocol/ui`):** `diagramsmith mcp` now advertises the `resources` capability and the `io.modelcontextprotocol/ui` extension (`text/html;profile=mcp-app`), negotiates UI capability with MCP clients, serves the self-contained `ui://diagramsmith/explorer` shell via `resources/list` and `resources/read` with strict zero-external-domain CSP and permissions `_meta`, attaches `_meta.ui.resourceUri` to `render_interactive`, and returns gzip-packed HTML in `structuredContent` (falling back to file path + message when over 5 MB).
- **MCP Apps shell:** handles the `ui/initialize` / `ui/notifications/initialized` handshake over `postMessage` JSON-RPC 2.0, shows a waiting message until `ui/notifications/tool-result` arrives, unpacks the explorer without `eval` or remote scripts, adapts to `containerDimensions` (including `ui/notifications/size-changed`), follows host `theme` and CSS variables (`ui/notifications/host-context-changed`), and supports `fullscreen` mode (`ui/request-display-mode`).
- **Backwards compatibility & version bump:** hosts without MCP Apps receive text-only tool metadata and results as before, CLI behavior is unchanged, and versions across `package.json`, `skills/diagramsmith/tools/package.json`, `.claude-plugin/`, `gemini-extension.json`, and `server.json` are updated to `0.3.0`.

## 0.2.3 (2026-12-01)

- Listed in the official MCP Registry as io.github.Zune2004/diagramsmith (server.json; mcpName in package.json).

## 0.2.2

- **npm packaging & release:** exclude `skills/diagramsmith/tools/node_modules` from the published tarball, remove the root `SKILL.md` stub so `npx skills add` installs only `skills/diagramsmith/`, and use Node 24 (npm 11+) in `.github/workflows/release.yml` for npm trusted publishing.
- **Blueprint & midnight Mermaid ER diagrams:** set `darkMode: true`, `rowOdd`, and `rowEven` in `blueprint` and `midnight` Mermaid `themeVariables` so ER entity attribute rows stay dark with readable light text in Mermaid 12.2.0.
- **Wide / CJK text sizing:** count CJK Unified Ideographs, Hiragana/Katakana, Hangul, full-width forms, and emoji as wide (~2x Latin lowercase width) in `textSize()` so boxes fit multi-byte labels cleanly.
- **`doctor` and `setup.mjs` diagnostics:** print the real resolved `setup.mjs` path regardless of install layout, replace the broken `npm i -g @mermaid-js/mermaid-cli` suggestion with the local setup path, stop claiming `setup.mjs` downloads a ~150 MB Chromium when `.puppeteerrc.cjs` skips browser downloads, hide `Try: npm run demo` outside the repo clone, and name invalid `CHROME_PATH` / `PUPPETEER_EXECUTABLE_PATH` values in errors.
- **Third-party notices:** clarify Excalifont's license as SIL Open Font License 1.1 in `THIRD_PARTY.md`.

## 0.2.1

- **README with real output:** a recorded demo GIF and a gallery of the checkout example in three presets, the Mermaid sequence and the interactive explorer. Images use absolute URLs so they also show on npmjs.com.
- **`docs/demo/make_media.mjs`:** one script regenerates every image and the GIF (puppeteer + ffmpeg), with a realistic checkout platform spec and an OAuth sequence.
- **CI and release workflows:** tests on Node 20 and 22 for every push and pull request, and npm trusted publishing on a published release. Chrome gets `--no-sandbox` only on Linux CI.
- **Version bumped to 0.2.1.**

## 0.2.0

- **Self-contained skill folder:** moved renderer tools and examples into `skills/diagramsmith/tools/` so `npx skills add` and manual skill copies work standalone.
- **MCP server (`diagramsmith mcp`):** hand-written stdio JSON-RPC 2.0 server exposing `render_mermaid`, `render_diagram`, `render_interactive`, and `list_styles`, writing to `DIAGRAMSMITH_OUT` (or `~/diagrams`) with sanitised filenames and inline-only drills.
- **npm package & Gemini CLI extension:** added root `package.json` `bin`/`files`/`dependencies`, `gemini-extension.json`, and `.puppeteerrc.cjs` (`skipDownload: true`) at root and in `skills/diagramsmith/tools/`.
- **Renderer and UX fixes:**
  - Top-down default on shipped examples and `check` sample so they render without wide-aspect warnings.
  - Reject duplicate node IDs in specs with a clear error and non-zero exit (and `isError` in MCP).
  - Catch oversized PNG canvas export failures with an actionable message (`-o file.svg`, lower `--scale`, or split the diagram).
  - Set `attributeBackgroundColorOdd` and `attributeBackgroundColorEven` on `blueprint` and `midnight` Mermaid presets (note: Mermaid 12's ER renderer instead reads `rowOdd` and `rowEven`, which is fixed in 0.2.2).
  - Strict `CHROME_PATH` handling in `browser.mjs`, and graceful Mermaid fallback printing a fenced ```` ```mermaid ```` block with exit code 2 (or `isError` in MCP) when no browser is found.
  - Less pushy skill defaults: unprompted diagrams save to the OS temp folder instead of creating `diagrams/` in the user's repo.

## 0.1.0

- Initial release with local `mermaid`, `excalidraw`, `interactive`, `presets`, `style`, `check`, and `doctor` commands, 7 style presets, and Claude Code plugin metadata.
