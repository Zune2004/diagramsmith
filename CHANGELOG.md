# Changelog

## 0.5.0 (2026-12-28)

- **Node.js:** diagramsmith now requires Node 22.13 or newer. If you use Node 20, install Node 22.13 or newer, or stay on 0.4.6. Its packages already required a newer Node even though 0.4.6 declared Node 20.
- **Mermaid imports:** parse `%%{init}%%` directives over multiple lines. The `subgraph` and `end` keywords are case-sensitive, following Mermaid 12. In 0.4.6 these keywords also worked with capitals.
- **JSON edges:** use `fromGroup` and `toGroup` to attach arrows to zone frames.
- **Readable labels:** labels on coloured boxes stay readable in light and dark. Where no text colour works on the fill, the label gets an outline in SVG, PNG and interactive output. `color:` in Mermaid styles is used when it is readable, `fill:none` gives a box without fill, and UTF-16 files with a byte-order mark can be read.
- **First run:** printed setup commands work in a folder with spaces; a wrong or empty input file is named before missing packages are.
- **Mermaid subgraph links:** arrows connect to zone frames, use zone titles in the explorer, and follow zones when they collapse.
- **Mermaid flowchart labels and shapes:** quoted labels can span lines, modern node shapes and edge IDs import, and blank labels stay blank on the diagram. Circle and cross line ends (`--oB`, `--xB`, `o-.-o`) and trapezoids are read like Mermaid does.
- **MCP `render_interactive`:** accepts `preset` in its input schema and passes it to the interactive renderer, opening in that preset and embedding it alongside any `styles`.
- **Mermaid node styling:** `style` fill/stroke directives and `classDef`/`class`/`A:::class` (lists such as `style A,B` and `classDef default` included) now draw the requested fill and stroke regardless of line order, map named colours to real CSS colours, and keep box text readable on light and dark fills.
- **Prototype-key colour names:** node colours such as `constructor`, `toString` and `__proto__` no longer crash and fall back to the default colour pair.
- **Fallback layout directions:** `BT` and `RL` diagrams drawn by the iterative fallback layout are mirrored to the requested direction.

## 0.4.6 (2026-12-24)

- **Mermaid flowcharts import correctly in `interactive` and `excalidraw`:** `&`, `-->`, `;` and `%%` inside a label stay text; `classDef`, `class`, `click` and `linkStyle` lines no longer show up as boxes; trailing `;`, `:::class`, `A --yes--> B`, `--> |yes|`, longer arrows, `--x`/`--o` ends, `~~~`, `[[ ]]`, `((( )))` and `>flag]` shapes, multi-word subgraph titles and YAML front matter are read as Mermaid reads them. `direction` inside a subgraph no longer turns the whole diagram.
- **Mermaid state diagrams** import properly: state names in any script, states without arrows, composite states (drawn as zones, nested ones too), `<<choice>>`, descriptions such as `Idle : Waiting for input`, and trailing `;`. Notes and styling lines are skipped, and `direction` inside a composite no longer turns the whole diagram.
- **Embeds with `theme="auto"`** also recognise dark pages whose colours are written as `oklch()`, `lab()` and similar.
- **Re-rendering a `.excalidraw` file** to an image with the same base name works again (it stopped with "output file would overwrite input file").
- **Per-node `fontSize`** now also sizes the box, so large labels no longer overflow.
- **Group label contrast** reaches 4.5:1 on mid-tone canvases too.
- **Links into an explorer work:** `map.html#doc=...`, `#step=`, `#select=` and `#style=` open that diagram, step, box or style. Before, every such link opened the plain overview.
- **Explorer keeps every arrow:** two arrows between the same boxes stay separate with their own label and style (a folded zone still merges them), and an arrow from a box to itself (a retry) is drawn, as a clean loop in static images too.
- **Tour:** nested diagrams with one or two boxes are no longer skipped.
- **Search:** Enter on an empty search box no longer jumps to an old result, and the query stays visible while Enter walks through results in other diagrams.
- **Embeds:** `tour="false"` turns off a `?tour=1` in the `src`, and the theme button reacts to the first click when the theme came from the URL.
- **MCP server:** a malformed message without an id gets an `Invalid Request` reply instead of silence.

- **Nested zones:** a zone inside a bigger zone (nested Mermaid `subgraph`s, or a group whose nodes are all listed in another group too) is drawn inside it. Before, one of the two was lost. In the explorer the outermost zone folds, with everything in it.
- **Pinned nodes (`x`/`y`):** arrows, labels, zones and the title now follow a pinned node instead of staying where the automatic layout had put it.
- **Links to a step (`#step=`) on a page with a single diagram** open the step bar, and changing the `#...` part of the address (or going Back) returns the diagram, step, selection and style to match.
- **Search and folded zones:** searching for something inside a folded zone highlights and opens that zone. Before, the whole diagram went dim and Enter did nothing.
- **Tour and Presenter mode:** clicking a box during a tour no longer keeps the next steps dimmed, and Space on a focused box no longer starts autoplay.
- **Explorer details:** bold markers inside `code` or link addresses are left alone; a visitor's light/dark choice survives a reload of a `--dark` page; the Export menu stays on screen on small phones; the minimap frame is right after folding a zone; typing in the style menu no longer triggers shortcuts.
- **A one-node zone marked `"collapsed": true`** starts folded.
- **Mermaid:** a quoted link label may contain an arrow (`A -- "send --> receive" --> B`), and a custom `ink` colour also reaches static Mermaid renders when it stays readable on the preset's boxes.
- **`check`** exits 1 when a renderer fails because no browser was found (it returned 2).

## 0.4.5 (2026-12-23)

- **Security:** a node `"drill": "file.json"` can no longer pull in a file from outside the folder of the root spec (`../x.json`, absolute or UNC paths, symlinks and junctions are all checked). The planner prints a warning and skips that drill. **Behaviour change:** keep drill files inside the spec's folder or a subfolder of it.
- **Contrast:** group label text is raised to at least 4.5:1 against the canvas without changing fills or strokes.
- **Explorer accessibility:** the contents button reports `aria-expanded`/`aria-controls`, and the drill badge keeps a 24px hit area.
- **Examples:** new Kubernetes deploy, ETL pipeline and incident-response examples and a `docs/gallery/` page.
- **CI:** tests run on Ubuntu (Node 20 and 22) and Windows (Node 22).

## 0.4.4 (2026-12-22)

- **Finds a browser on more systems:** besides the fixed paths, `findChrome` now looks for `google-chrome-stable`, `chromium`, `chromium-browser`, `microsoft-edge` and `brave-browser` on `PATH` (and `chrome.exe`/`msedge.exe` on Windows), checks the snap and flatpak Chromium, and falls back to a Chrome downloaded by Puppeteer (`~/.cache/puppeteer`, or `PUPPETEER_CACHE_DIR`). An explicit `CHROME_PATH` still wins and is never second-guessed.
- **Embed loader:** a `src` with a `#hash` deep link (`map.html#doc=d1`) keeps working (the options used to end up inside the hash), and the element's own `toolbar`, `theme` and `tour` attributes now win over the same parameters already present in the `src` query.
- **Explorer accessibility:** Escape closes the shortcut overlay, the contents drawer and the Export menu and returns focus to the control that opened them; the details panel is announced politely when its text changes; `prefers-reduced-motion` stops transitions and the looping flow and drill animations; breadcrumb and step-dot hit areas reach 24x24 CSS px. The embed docs now say the outline is for crawlers only once the explorer starts.
- **Skill is 40% smaller:** the style and interactive sections of `SKILL.md` moved to `references/styles.md` and `references/interactive.md`, which the agent opens only when the user asks for them.
- **Dependencies:** the tools lockfile is refreshed (`npm audit` reports 0 vulnerabilities; dompurify and ws were flagged).

## 0.4.3 (2026-12-03)

- **One Fullscreen button in embeds:** the explorer accepts `?fs=0`, which hides its own Fullscreen button, and the loader always adds it, so a reader sees only the loader's button in the title bar. A plain `<iframe src="map.html?toolbar=min">` still shows the explorer's own button.
- **`theme="auto"` now matches the page, not the operating system:** the loader walks up from the element (then `body`, then `html`) to the first non-transparent background colour and passes `theme=dark` when it is dark, `theme=light` otherwise; with no background colour it passes nothing, as before. A dark diagram no longer appears on a light site when the visitor's OS is in dark mode.

## 0.4.2 (2026-12-02)

- **Embeds work in Docusaurus, MkDocs Material and VitePress (tested in each):** the loader now draws inside a shadow
  root and never changes the page's own markup inside the element, so React and Vue no longer report a hydration
  mismatch (Docusaurus logged React error #418 and built the iframe twice), and site CSS cannot restyle the embed.
- **`height` is the real height:** a fixed `height` replaced the 16:10 padding only on sites that set
  `box-sizing: border-box` everywhere; elsewhere the frame was about twice as tall as asked.
- **docs/EMBED.md recipes rewritten from real sites:** Docusaurus loads the script from `docusaurus.config.js` (a
  `<script>` in MDX never runs, so the diagram was missing after sidebar navigation), MkDocs uses `extra_javascript`
  and page-relative `src` (the old relative paths 404ed on every page but the home page), VitePress gets a working
  loader setup next to the iframe. Content inside the element is now a no-JavaScript fallback.

## 0.4.1 (2026-12-02)

- **Tall diagrams in wide embeds:** when whole-diagram fit falls below 60% because of height, the initial view now opens at the width-fit scale (capped at 100%) anchored at the top of the diagram; Fit (`F`) still fits the whole diagram, and wide or square diagrams behave as before.
- **Output extension validation:** `mermaid` and `excalidraw` now reject unsupported output extensions (such as `.jpg`) before rendering, naming the supported formats (`.svg`, `.png`, plus `.json` for `excalidraw`) and exiting non-zero without writing a file.
- **MCP preset validation:** `render_diagram` and `render_interactive` now validate `preset` and `styles` (except `"all"`) against the preset list and return `isError: true` with the valid presets on invalid values.
- **Unsupported Mermaid message & docs favicon:** fixed the stale `node tools/diagram.mjs` path in the unsupported Mermaid diagram type error to `node skills/diagramsmith/tools/diagram.mjs`, added an inline SVG `<link rel="icon">` data URI to `docs/index.html`, and bumped the version to `0.4.1`.

## 0.4.0 (2026-12-01)

- **Embed mode for `interactive`:** `--embed` builds a compact, embed-ready page with one style, no auto-opened Contents drawer, a body that fills its container, `--toolbar full|min|none` (default `min`: fit, zoom, fullscreen and an optional "Open full view" link), `--full-url <url>` and `--bg transparent`. View-time URL parameters override it: `?toolbar=`, `?theme=`, `?tour=1` (invalid values are ignored). The CLI prints the output size.
- **Loader:** `skills/diagramsmith/tools/embed/diagramsmith-embed.js` is a 150-line, dependency-free custom element `<diagramsmith-explorer src height toolbar theme title tour>` that renders a sandboxed, lazy-loaded iframe (no `allow-same-origin`), a visible title, a fullscreen button, a responsive 16:10 frame and a `<noscript>` link fallback. `diagramsmith embed-script -o <dir>` copies it next to your files.
- **Readable outline:** every page now ships a plain, uncompressed HTML outline (titles, node labels and details, edges, nested diagrams as nested lists, steps in order), visually hidden and removed from view but not the DOM once the explorer starts, so search engines and screen readers can read it. All text is escaped.
- **Docs and live demo:** `docs/EMBED.md` (build, loader and iframe snippets, GitHub Pages, Docusaurus, MkDocs and VitePress recipes) plus a GitHub Pages landing page in `docs/index.html` that embeds `docs/embed/checkout.html` twice; `docs/demo/make_media.mjs` now also writes the embed page and its loader copy.
- **Touch:** pointer/touch handling (one-finger pan, two-finger pinch) is now covered by a test.
- **Version bumped to 0.4.0.**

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
