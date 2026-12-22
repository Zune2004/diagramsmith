# Embed the explorer on any site

The interactive explorer is one self-contained HTML file: no server, no CDN, no account. Since 0.4.0 it also has an
embed mode, so the same file can sit inside a docs page, a blog post or a wiki page without dragging in the full
toolbar, every style and a contents drawer that opens by itself.

The page still gets built once, at build time, by the CLI or the MCP server (headless Chrome pre-renders the
drawings). Embedding only adds a compact file and a tiny loader: nothing is rendered in the visitor's browser beyond
what the explorer already does.

## 1. Build an embed-ready file

```bash
diagramsmith interactive map.json --embed -o static/map.html
```

`--embed` gives you:

- **one style**: the resolved preset (pass `--styles` yourself to include more);
- **no auto-opened Contents drawer**, and a body that fills its container (100% width and height, no margins, no
  scrollbars);
- **a compact toolbar** (`--toolbar min` by default): fit, zoom in/out, fullscreen, and an "Open full view" link when
  you pass `--full-url <url>`.

Useful options:

| Option | What it does |
|---|---|
| `--toolbar full\|min\|none` | How much chrome the embedded page shows. `none` hides the toolbar completely. |
| `--full-url <url>` | Adds an "Open full view" link to the compact toolbar, usually the standalone explorer page. |
| `--bg transparent` | A transparent page background, so the host page's colour shows through. |
| `--preset <name>` | Which of the 7 styles the embed uses. |

The command prints the output size. An embed of `docs/demo/checkout-platform.json` is a small fraction of the same
page built with `--styles all`; a test asserts it stays under 40%.

## 2. Put it on the page

### With the loader (recommended)

Copy the loader into the same place as your diagram file:

```bash
diagramsmith embed-script -o static
```

That writes `static/diagramsmith-embed.js` (about 150 lines, no dependencies, no build step). Then add one script tag
and one element:

```html
<script src="/static/diagramsmith-embed.js" defer></script>

<diagramsmith-explorer
  src="/static/map.html"
  height="520"
  toolbar="min"
  theme="auto"
  title="Checkout platform"
></diagramsmith-explorer>
```

You can place as many elements on a page as you like; each gets its own sandboxed, lazy-loaded iframe.

| Attribute | Meaning |
|---|---|
| `src` | The file built with `--embed`. Required. |
| `title` | Visible title and the iframe's accessible name. Defaults to the file name. |
| `height` | Frame height in pixels. Without it the frame keeps a 16:10 aspect ratio. |
| `toolbar` | `full`, `min` (default) or `none`. |
| `theme` | `auto` (default), `light` or `dark`. `auto` reads the page's first non-transparent background colour and picks `dark` for a dark page, `light` otherwise; with no background colour the viewer decides from the visitor's OS. |
| `tour` | Add `tour` to start the guided tour when the page loads. |

### With a plain iframe

No script needed:

```html
<iframe
  src="/static/map.html?toolbar=min"
  title="Checkout platform"
  loading="lazy"
  sandbox="allow-scripts allow-popups"
  allow="fullscreen"
  allowfullscreen
  style="width: 100%; height: 520px; border: 1px solid #ccc; border-radius: 10px;"
></iframe>
```

## 3. Change options at view time

The embedded file also reads URL parameters, so one file can serve several pages:

| Parameter | Values | Effect |
|---|---|---|
| `toolbar` | `none`, `min`, `full` | Overrides the built-in toolbar mode. |
| `theme` | `light`, `dark` | Forces the page theme. |
| `tour` | `1` | Starts the guided tour. |
| `fs` | `0` | Hides the explorer's own Fullscreen button, for a host page that draws one (the loader always sends it). |

Unknown or invalid values are ignored; the page still loads.

## 4. Site recipes

Each recipe was tested on 2026-12-02 in a fresh site built with that tool, served as static files and opened in
headless Chrome, both by loading the page directly and by navigating to it from another page. The tested versions are
named under each heading.

### GitHub Pages

Put `map.html` and `diagramsmith-embed.js` in the folder Pages serves (the repository root, or `docs/`), then in your
`index.html`:

```html
<script src="diagramsmith-embed.js" defer></script>
<diagramsmith-explorer src="map.html" height="520" title="My architecture"></diagramsmith-explorer>
```

This is exactly how the live demo works: <https://zune2004.github.io/diagramsmith/>.

### Docusaurus

Tested with Docusaurus 3.10 (classic template). Put both files in `static/`. Load the script from
`docusaurus.config.js`, not from the page: a `<script>` written inside MDX never runs, so the diagram would not
appear when a reader arrives through the sidebar.

```js
// docusaurus.config.js
export default {
  // ...
  scripts: [{ src: "/diagramsmith-embed.js", defer: true }],
};
```

Then in any MDX page:

```mdx
<diagramsmith-explorer src="/map.html" height="520" title="My architecture"></diagramsmith-explorer>
```

With a `baseUrl` other than `/`, put it in front of both paths (for example `/my-repo/map.html`).

### MkDocs Material

Tested with MkDocs 1.6 and Material 9.8, with and without `navigation.instant`. Put both files in `docs/` and load the
script from `mkdocs.yml`, which gets the path right on every page:

```yaml
extra_javascript:
  - diagramsmith-embed.js
```

Then in a page:

```html
<diagramsmith-explorer src="map.html" height="520" title="My architecture"></diagramsmith-explorer>
```

`src` is relative to the page's address. MkDocs serves `architecture.md` at `architecture/`, so on any page other than
the home page write `src="../map.html"` (one `../` per folder level).

### VitePress

Tested with VitePress 1.6. Put both files in `docs/public/`, then either use the plain iframe from section 2 in Markdown
(no configuration), or load the script and tell Vue the element is not a component in `docs/.vitepress/config.mts`:

```ts
export default {
  head: [["script", { src: "/diagramsmith-embed.js", defer: "" }]],
  vue: { template: { compilerOptions: { isCustomElement: (tag) => tag === "diagramsmith-explorer" } } },
};
```

Then in Markdown:

```html
<diagramsmith-explorer src="/map.html" height="520" title="My architecture"></diagramsmith-explorer>
```

### A fallback for readers without JavaScript

Anything you put inside the element stays in the page as written and is shown only when the loader does not run:

```html
<diagramsmith-explorer src="map.html" title="My architecture"><a href="map.html">Open the diagram</a></diagramsmith-explorer>
```

## What does not work

- **Sites that strip `<script>` or iframes** (many wikis, some CMS rich-text editors, GitHub issue and PR comments).
  Nothing renders there; use the static PNG/SVG output of the same spec instead.
- **Email.** Mail clients strip scripts and usually iframes.
- **Sites with a strict Content-Security-Policy** that blocks inline scripts or third-party frames. The explorer's
  payload is inline by design, so allow it or host it on a page of its own.
- **`file://` if you move only the HTML file** away from the loader or from its fonts; the explorer embeds its fonts,
  but `src` paths are still relative to the page.

## What the page gives search engines and screen readers

Every page (embedded or not) carries a plain HTML outline, uncompressed, with the title, every node's label and
detail, every edge (`from -> to: label`), nested diagrams as nested lists and the steps in order. It is visually
hidden with the standard visually-hidden pattern, then hidden from assistive technology (not removed from the DOM)
once the explorer starts: from then on the same content is available through the focusable nodes, the details panel
and the keyboard shortcuts, and the outline is kept for crawlers only.
