# Changelog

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
  - Fixed `blueprint` and `midnight` Mermaid ER diagram theme variables so attribute rows and text keep high contrast.
  - Strict `CHROME_PATH` handling in `browser.mjs`, and graceful Mermaid fallback printing a fenced ```` ```mermaid ```` block with exit code 2 (or `isError` in MCP) when no browser is found.
  - Less pushy skill defaults: unprompted diagrams save to the OS temp folder instead of creating `diagrams/` in the user's repo.

## 0.1.0

- Initial release with local `mermaid`, `excalidraw`, `interactive`, `presets`, `style`, `check`, and `doctor` commands, 7 style presets, and Claude Code plugin metadata.
