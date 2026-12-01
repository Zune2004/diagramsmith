(() => {
  "use strict";

  const root = document.documentElement;
  if (root.dataset.dsMode !== "mcp-app") return;

  const PROTOCOL_VERSION = "2026-01-26";
  const APP_VERSION = root.dataset.dsVersion || "0.4.0";
  const SUPPORTED_MODES = ["inline", "fullscreen"];

  const waitTitle = document.getElementById("ds-wait-title");
  const waitSub = document.getElementById("ds-wait-sub");
  const fullscreenBtn = document.getElementById("b-fullscreen");

  let nextId = 1;
  const pending = new Map();
  let hostContext = {};
  let hostCapabilities = {};
  let currentDisplayMode = "inline";
  let availableDisplayModes = [];
  let lastReportedSize = { width: 0, height: 0 };
  let resizeRaf = 0;
  let resizeObserver = null;
  let booted = false;

  function setWaitingText(title, sub) {
    if (waitTitle && title != null) waitTitle.textContent = String(title);
    if (waitSub && sub != null) waitSub.textContent = String(sub);
  }

  function post(msg) {
    window.parent.postMessage(msg, "*");
  }

  function sendRequest(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      post({ jsonrpc: "2.0", id, method, params });
    });
  }

  function sendNotification(method, params = {}) {
    post({ jsonrpc: "2.0", method, params });
  }

  function applyTheme(theme) {
    if (theme !== "light" && theme !== "dark") return;
    window.__dsHostTheme = theme;
    if (typeof window.__dsSetTheme === "function") {
      window.__dsSetTheme(theme);
    } else {
      root.dataset.theme = theme;
    }
  }

  function applyHostStyles(styles) {
    if (!styles || typeof styles !== "object") return;
    const vars = styles.variables;
    if (vars && typeof vars === "object") {
      for (const [key, val] of Object.entries(vars)) {
        if (typeof key === "string" && key.startsWith("--") && typeof val === "string") {
          root.style.setProperty(key, val);
        }
      }
    }
    const fontCss = styles.css?.fonts;
    if (typeof fontCss === "string" && fontCss.trim() && !fontCss.includes("<")) {
      let el = document.getElementById("ds-host-fonts");
      if (!el) {
        el = document.createElement("style");
        el.id = "ds-host-fonts";
        document.head.appendChild(el);
      }
      el.textContent = fontCss;
    }
  }

  function applyContainerDimensions(cd) {
    if (currentDisplayMode === "fullscreen") {
      root.style.width = "100vw";
      root.style.height = "100vh";
      root.style.maxWidth = "";
      root.style.maxHeight = "";
      return;
    }
    if (!cd || typeof cd !== "object") {
      if (root.dataset.dsState === "ready") {
        root.style.height = "540px";
      }
      return;
    }

    if ("height" in cd && typeof cd.height === "number") {
      root.style.height = "100vh";
      root.style.maxHeight = "";
    } else {
      const maxH = typeof cd.maxHeight === "number" && cd.maxHeight > 0 ? cd.maxHeight : null;
      root.style.maxHeight = maxH ? `${maxH}px` : "";
      if (root.dataset.dsState === "ready") {
        root.style.height = `${maxH ? Math.min(540, maxH) : 540}px`;
      } else {
        root.style.height = "";
      }
    }

    if ("width" in cd && typeof cd.width === "number") {
      root.style.width = "100vw";
      root.style.maxWidth = "";
    } else {
      const maxW = typeof cd.maxWidth === "number" && cd.maxWidth > 0 ? cd.maxWidth : null;
      root.style.maxWidth = maxW ? `${maxW}px` : "";
      root.style.width = "100%";
    }
  }

  function updateDisplayModeUi() {
    root.dataset.displayMode = currentDisplayMode;
    if (!fullscreenBtn) return;
    const canFullscreen = availableDisplayModes.includes("fullscreen");
    fullscreenBtn.hidden = !canFullscreen;
    const isFs = currentDisplayMode === "fullscreen";
    fullscreenBtn.setAttribute("aria-pressed", String(isFs));
    fullscreenBtn.textContent = isFs ? "Exit fullscreen" : "Fullscreen";
    fullscreenBtn.title = isFs ? "Exit fullscreen" : "Fullscreen";
  }

  function applyHostContext(partial) {
    if (!partial || typeof partial !== "object") return;
    hostContext = { ...hostContext, ...partial };
    if (partial.theme) applyTheme(partial.theme);
    if (partial.styles) applyHostStyles(partial.styles);
    if (Array.isArray(partial.availableDisplayModes)) {
      availableDisplayModes = partial.availableDisplayModes.filter((m) => typeof m === "string");
    }
    if (typeof partial.displayMode === "string") {
      currentDisplayMode = partial.displayMode;
    }
    updateDisplayModeUi();
    applyContainerDimensions(hostContext.containerDimensions);
    window.dispatchEvent(new Event("resize"));
  }

  function reportSizeIfChanged() {
    const rect = root.getBoundingClientRect();
    const width = Math.round(rect.width || document.body?.scrollWidth || 0);
    const height = Math.round(rect.height || document.body?.scrollHeight || 0);
    if (!width || !height) return;
    if (width === lastReportedSize.width && height === lastReportedSize.height) return;
    lastReportedSize = { width, height };
    sendNotification("ui/notifications/size-changed", { width, height });
  }

  function scheduleSizeReport() {
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      reportSizeIfChanged();
    });
  }

  async function gunzipBase64ToText(b64) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("DecompressionStream is required to unpack the diagram");
    }
    const bin = atob(String(b64 || "").trim());
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return await new Response(stream).text();
  }

  async function handleToolResult(params) {
    if (!params || typeof params !== "object") return;
    if (params.isError) {
      const errText = Array.isArray(params.content)
        ? params.content.map((c) => c?.text || "").filter(Boolean).join("\n")
        : "Diagram rendering failed.";
      setWaitingText("Could not render diagram", errText || "Unknown error");
      return;
    }

    const sc = params.structuredContent;
    if (!sc || typeof sc !== "object" || typeof sc.payload !== "string" || !sc.payload.trim()) {
      const msgText = Array.isArray(params.content)
        ? params.content.map((c) => c?.text || "").filter(Boolean).join("\n")
        : "";
      setWaitingText(
        "Diagram saved to file",
        msgText || "No inline preview payload was provided; open the generated HTML file."
      );
      scheduleSizeReport();
      return;
    }

    try {
      const decoded = await gunzipBase64ToText(sc.payload);
      let payloadB64 = "";
      let fontsCss = "";
      let title = "Interactive Diagram";

      if (decoded.trimStart().startsWith("<")) {
        const doc = new DOMParser().parseFromString(decoded, "text/html");
        payloadB64 = doc.getElementById("ix-payload")?.textContent?.trim() || "";
        fontsCss = doc.getElementById("ix-fonts")?.textContent || "";
        title = doc.title || title;
      } else {
        // Fallback if raw gzipped JSON payload was passed directly
        payloadB64 = sc.payload.trim();
      }

      if (!payloadB64 || !/^[A-Za-z0-9+/=\s]+$/.test(payloadB64)) {
        throw new Error("Invalid explorer payload");
      }

      const fontsEl = document.getElementById("ix-fonts");
      if (fontsEl && fontsCss && !fontsCss.includes("<")) {
        fontsEl.textContent = fontsCss;
      }
      const payloadEl = document.getElementById("ix-payload");
      if (payloadEl) {
        payloadEl.textContent = payloadB64;
      }
      document.title = title;

      root.dataset.dsState = "ready";
      applyContainerDimensions(hostContext.containerDimensions);
      updateDisplayModeUi();

      if (!booted && typeof window.__dsBoot === "function") {
        booted = true;
        window.__dsBoot(payloadB64);
      }
      if (hostContext.theme) applyTheme(hostContext.theme);
      scheduleSizeReport();
    } catch (err) {
      root.dataset.dsState = "waiting";
      setWaitingText("Could not load diagram", err?.message || String(err));
    }
  }

  if (fullscreenBtn) {
    fullscreenBtn.addEventListener("click", async () => {
      const targetMode = currentDisplayMode === "fullscreen" ? "inline" : "fullscreen";
      if (!availableDisplayModes.includes(targetMode) && targetMode === "fullscreen") return;
      try {
        const res = await sendRequest("ui/request-display-mode", { mode: targetMode });
        if (res && typeof res.mode === "string") {
          currentDisplayMode = res.mode;
          updateDisplayModeUi();
          applyContainerDimensions(hostContext.containerDimensions);
          window.dispatchEvent(new Event("resize"));
          scheduleSizeReport();
        }
      } catch {
        // Host declined or unsupported; keep current state.
      }
    });
  }

  document.addEventListener("click", (e) => {
    if (!hostCapabilities?.openLinks) return;
    const anchor = e.target instanceof Element ? e.target.closest("a[href]") : null;
    if (!anchor) return;
    const href = anchor.getAttribute("href") || "";
    if (!/^https?:\/\//i.test(href)) return;
    e.preventDefault();
    sendRequest("ui/open-link", { url: href }).catch(() => {});
  });

  window.addEventListener("message", (event) => {
    if (event.source && event.source !== window.parent) return;
    const msg = event.data;
    if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0") return;

    // Response to our request
    if (msg.id !== undefined && msg.method === undefined) {
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.error) entry.reject(new Error(msg.error.message || "RPC error"));
      else entry.resolve(msg.result);
      return;
    }

    // Request from host
    if (typeof msg.method === "string" && msg.id !== undefined) {
      if (msg.method === "ping") {
        post({ jsonrpc: "2.0", id: msg.id, result: {} });
        return;
      }
      if (msg.method === "ui/resource-teardown") {
        if (resizeObserver) {
          resizeObserver.disconnect();
          resizeObserver = null;
        }
        if (resizeRaf) {
          cancelAnimationFrame(resizeRaf);
          resizeRaf = 0;
        }
        post({ jsonrpc: "2.0", id: msg.id, result: {} });
        return;
      }
      post({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: `Method not found: ${msg.method}` } });
      return;
    }

    // Notification from host
    if (typeof msg.method === "string") {
      if (msg.method === "ui/notifications/tool-input") {
        const title = msg.params?.arguments?.spec?.title;
        if (root.dataset.dsState === "waiting" && typeof title === "string" && title.trim()) {
          setWaitingText("Waiting for diagram...", `Rendering "${title.trim()}"`);
        }
      } else if (msg.method === "ui/notifications/tool-input-partial") {
        // Intentionally ignored until complete tool-result arrives.
      } else if (msg.method === "ui/notifications/tool-result") {
        handleToolResult(msg.params);
      } else if (msg.method === "ui/notifications/tool-cancelled") {
        const reason = msg.params?.reason ? ` (${String(msg.params.reason)})` : "";
        setWaitingText("Diagram cancelled", `Rendering was cancelled${reason}.`);
      } else if (msg.method === "ui/notifications/host-context-changed") {
        applyHostContext(msg.params);
      }
    }
  });

  async function init() {
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(scheduleSizeReport);
      resizeObserver.observe(root);
    }
    try {
      const result = await sendRequest("ui/initialize", {
        protocolVersion: PROTOCOL_VERSION,
        appInfo: { name: "diagramsmith-explorer", version: APP_VERSION },
        appCapabilities: {
          availableDisplayModes: SUPPORTED_MODES,
        },
      });
      if (result && typeof result === "object") {
        hostCapabilities = result.hostCapabilities || {};
        if (result.hostContext) applyHostContext(result.hostContext);
      }
      sendNotification("ui/notifications/initialized", {});
      scheduleSizeReport();
    } catch {
      // If opened outside an MCP Apps host, keep waiting message visible.
    }
  }

  init();
})();
