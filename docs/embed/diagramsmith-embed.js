// diagramsmith embed loader: one script tag, one custom element, no dependencies and no build step.
//
//   <diagramsmith-explorer src="map.html" height="520" toolbar="min" theme="auto" title="Checkout map"></diagramsmith-explorer>
//
// The element renders a sandboxed, lazy-loaded iframe of the embed-ready HTML file built by
// `diagramsmith interactive map.json --embed -o map.html`, plus a visible title and a fullscreen button.
(() => {
  "use strict";
  if (window.customElements && customElements.get("diagramsmith-explorer")) return;

  const STYLE_ID = "diagramsmith-embed-style";
  const TOOLBARS = ["full", "min", "none"];
  const THEMES = ["light", "dark", "auto"];

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
diagramsmith-explorer { display: block; width: 100%; margin: 0 0 1em; }
.ds-embed { width: 100%; border: 1px solid rgba(120, 130, 145, .35); border-radius: 10px; overflow: hidden;
  background: transparent; color: inherit; font: 14px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
.ds-embed-head { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-bottom: 1px solid rgba(120, 130, 145, .25); }
.ds-embed-title { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.ds-embed-fs { flex: none; padding: 3px 9px; border: 1px solid rgba(120, 130, 145, .4); border-radius: 7px;
  background: transparent; color: inherit; font: inherit; cursor: pointer; }
.ds-embed-fs:hover { background: rgba(120, 130, 145, .15); }
.ds-embed-frame { position: relative; width: 100%; padding-top: 62.5%; }
.ds-embed-frame iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; display: block; }
diagramsmith-explorer:fullscreen { display: flex; flex-direction: column; background: Canvas; color: CanvasText; padding: 0; margin: 0; }
diagramsmith-explorer:fullscreen .ds-embed { flex: 1; display: flex; flex-direction: column; border: 0; border-radius: 0; }
diagramsmith-explorer:fullscreen .ds-embed-frame { flex: 1; padding-top: 0; }
`;
    document.head.appendChild(style);
  }

  // Join the loader's options onto the file's own URL, keeping any query it already has.
  function frameSrc(src, toolbar, theme, tour) {
    const params = new URLSearchParams();
    params.set("toolbar", toolbar);
    if (theme !== "auto") params.set("theme", theme);
    if (tour) params.set("tour", "1");
    const sep = src.includes("?") ? (src.endsWith("?") || src.endsWith("&") ? "" : "&") : "?";
    return src + sep + params.toString();
  }

  function titleOf(el, src) {
    const given = (el.getAttribute("title") || "").trim();
    if (given) return given;
    const file = src.split(/[?#]/)[0].split("/").pop() || "diagram";
    return file.replace(/\.html?$/i, "").replace(/[-_]+/g, " ") || "Interactive diagram";
  }

  class DiagramsmithExplorer extends HTMLElement {
    static get observedAttributes() {
      return ["src", "height", "toolbar", "theme", "title", "tour"];
    }

    connectedCallback() {
      if (!this.hasAttribute("role")) this.setAttribute("role", "group");
      this.render();
    }

    attributeChangedCallback() {
      if (this.isConnected) this.render();
    }

    render() {
      const src = this.getAttribute("src");
      if (!src) {
        this.textContent = "diagramsmith-explorer needs a src attribute (the map.html built with --embed).";
        return;
      }
      ensureStyles();

      const toolbar = TOOLBARS.includes(this.getAttribute("toolbar")) ? this.getAttribute("toolbar") : "min";
      const theme = THEMES.includes(this.getAttribute("theme")) ? this.getAttribute("theme") : "auto";
      const tour = this.hasAttribute("tour") && !/^(0|false|no)$/i.test(this.getAttribute("tour") || "");
      const title = titleOf(this, src);
      const href = frameSrc(src, toolbar, theme, tour);

      const box = document.createElement("div");
      box.className = "ds-embed";

      const head = document.createElement("div");
      head.className = "ds-embed-head";
      const name = document.createElement("span");
      name.className = "ds-embed-title";
      name.textContent = title;
      const fs = document.createElement("button");
      fs.type = "button";
      fs.className = "ds-embed-fs";
      fs.textContent = "Fullscreen";
      fs.title = "Show this diagram fullscreen";
      fs.addEventListener("click", () => {
        if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
        else this.requestFullscreen?.().catch(() => {});
      });
      head.append(name, fs);

      const frameBox = document.createElement("div");
      frameBox.className = "ds-embed-frame";
      const height = Number(this.getAttribute("height"));
      if (Number.isFinite(height) && height > 0) frameBox.style.height = `${height}px`;
      const frame = document.createElement("iframe");
      frame.src = href;
      frame.title = title;
      frame.loading = "lazy";
      frame.setAttribute("sandbox", "allow-scripts allow-popups");
      frame.setAttribute("allow", "fullscreen");
      frame.setAttribute("allowfullscreen", "");
      frameBox.appendChild(frame);

      // Without JavaScript the element never upgrades, so this is a plain declaration in the rendered
      // markup as well: a link to the diagram file itself.
      const fallback = document.createElement("noscript");
      const link = document.createElement("a");
      link.href = href;
      link.textContent = `Open "${title}"`;
      fallback.appendChild(link);

      this.replaceChildren(box);
      box.append(head, frameBox, fallback);
      this.setAttribute("aria-label", title);
    }
  }

  if (window.customElements) customElements.define("diagramsmith-explorer", DiagramsmithExplorer);
})();
