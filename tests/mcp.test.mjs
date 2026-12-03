import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { createRequire } from "node:module";
import { findChrome, launchArgs } from "../skills/diagramsmith/tools/browser.mjs";
import {
  UI_EXTENSION_ID,
  UI_MIME_TYPE,
  UI_RESOURCE_URI,
  MAX_INLINE_PAYLOAD_BYTES,
  buildInteractiveToolResult,
} from "../skills/diagramsmith/tools/mcp.mjs";

const CLI = path.resolve("skills/diagramsmith/tools/diagram.mjs");
const requireFromTools = createRequire(CLI);

function startMcpClient(extraEnv = {}) {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "ds-mcp-out-"));
  const child = spawn(process.execPath, [CLI, "mcp"], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, DIAGRAMSMITH_OUT: outDir, ...extraEnv },
  });

  const rawStdoutLines = [];
  let stdoutBuf = "";
  let stderrBuf = "";
  const waiters = [];

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    stdoutBuf += chunk;
    let idx;
    while ((idx = stdoutBuf.indexOf("\n")) !== -1) {
      const line = stdoutBuf.slice(0, idx).replace(/\r$/, "");
      stdoutBuf = stdoutBuf.slice(idx + 1);
      if (!line.trim()) continue;
      rawStdoutLines.push(line);
      const parsed = JSON.parse(line);
      if (waiters.length) {
        waiters.shift()(parsed);
      }
    }
  });

  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    stderrBuf += chunk;
  });

  const nextMessage = (timeoutMs = 60000) =>
    new Promise((resolve, reject) => {
      if (child.exitCode !== null) {
        reject(new Error(`MCP server exited early (${child.exitCode}). stderr:\n${stderrBuf}`));
        return;
      }
      const timer = setTimeout(() => reject(new Error(`MCP response timeout. stderr:\n${stderrBuf}`)), timeoutMs);
      waiters.push((msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
    });

  child.on("close", (code) => {
    while (waiters.length) {
      const w = waiters.shift();
      w({ __closed: true, code });
    }
  });

  const sendRaw = (line) => {
    child.stdin.write(line + "\n");
  };

  const request = async (method, params = {}, id) => {
    const reqId = id ?? Math.floor(Math.random() * 1e9);
    const p = nextMessage();
    sendRaw(JSON.stringify({ jsonrpc: "2.0", id: reqId, method, params }));
    const res = await p;
    assert.ok(!res.__closed, `MCP server closed unexpectedly (${res.code}). stderr:\n${stderrBuf}`);
    assert.equal(res.id, reqId);
    return res;
  };

  const notify = (method, params = {}) => {
    sendRaw(JSON.stringify({ jsonrpc: "2.0", method, params }));
  };

  const close = async () => {
    try { child.stdin.end(); } catch {}
    await Promise.race([
      new Promise((resolve) => (child.exitCode !== null ? resolve() : child.once("close", resolve))),
      new Promise((resolve) => setTimeout(() => { try { child.kill(); } catch {} resolve(); }, 3000)),
    ]);
    return { rawStdoutLines, stderrBuf };
  };

  const dispose = async () => {
    await close();
    fs.rmSync(outDir, { recursive: true, force: true });
  };

  return { outDir, child, request, notify, sendRaw, nextMessage, close, dispose };
}

test("MCP: initialize, tools/list, render_mermaid, render_diagram, render_interactive, and clean stdout", async () => {
  const client = startMcpClient();
  try {
    const init = await client.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1.0.0" },
    }, 1);
    assert.equal(init.result.protocolVersion, "2025-06-18");
    assert.deepEqual(init.result.capabilities, {
      tools: {},
      resources: {},
      extensions: {
        [UI_EXTENSION_ID]: { mimeTypes: [UI_MIME_TYPE] },
      },
    });
    assert.equal(init.result.serverInfo.name, "diagramsmith");
    assert.equal(init.result.serverInfo.version, "0.4.3");

    client.notify("notifications/initialized");

    const ping = await client.request("ping", {}, 2);
    assert.deepEqual(ping.result, {});

    const unknown = await client.request("nonexistent/method", {}, 3);
    assert.equal(unknown.error.code, -32601);

    const listed = await client.request("tools/list", {}, 4);
    assert.equal(listed.result.tools.length, 4);
    assert.deepEqual(
      listed.result.tools.map((t) => t.name),
      ["render_mermaid", "render_diagram", "render_interactive", "list_styles"]
    );
    for (const tool of listed.result.tools) {
      assert.equal(tool._meta, undefined, `non-UI client should not receive _meta on ${tool.name}`);
    }

    const stylesRes = await client.request("tools/call", { name: "list_styles", arguments: {} }, 5);
    assert.ok(!stylesRes.result.isError);
    assert.ok(stylesRes.result.content[0].text.includes("blueprint"));

    const mmdRes = await client.request("tools/call", {
      name: "render_mermaid",
      arguments: {
        source: "flowchart TB\n  A[Client] --> B[API]\n  B --> C[(DB)]\n",
        format: "png",
        name: "Three Node Flow",
      },
    }, 6);
    assert.ok(!mmdRes.result.isError, `render_mermaid failed: ${JSON.stringify(mmdRes)}`);
    assert.equal(mmdRes.result.content[0].type, "text");
    assert.equal(mmdRes.result.content[1].type, "image");
    assert.equal(mmdRes.result.content[1].mimeType, "image/png");
    const mmdFiles = fs.readdirSync(client.outDir).filter((f) => f.endsWith(".png"));
    assert.equal(mmdFiles.length, 1);
    assert.match(mmdFiles[0], /^three-node-flow-[0-9-]+\.png$/);

    const diagRes = await client.request("tools/call", {
      name: "render_diagram",
      arguments: {
        spec: {
          direction: "TB",
          nodes: [{ id: "a", label: "Start" }, { id: "b", label: "End" }],
          edges: [{ from: "a", to: "b" }],
        },
        format: "png",
        name: "My Diagram",
      },
    }, 7);
    assert.ok(!diagRes.result.isError, `render_diagram failed: ${JSON.stringify(diagRes)}`);
    assert.equal(diagRes.result.content[0].type, "text");
    assert.equal(diagRes.result.content[1].type, "image");

    const ixRes = await client.request("tools/call", {
      name: "render_interactive",
      arguments: {
        spec: {
          title: "Inline Drill Test",
          nodes: [
            {
              id: "a",
              label: "Service",
              drill: { nodes: [{ id: "x", label: "Sub" }], edges: [] },
            },
            { id: "b", label: "DB" },
          ],
          edges: [{ from: "a", to: "b" }],
        },
        name: "ix-test",
      },
    }, 8);
    assert.ok(!ixRes.result.isError, `render_interactive failed: ${JSON.stringify(ixRes)}`);
    assert.equal(ixRes.result.structuredContent, undefined);
    assert.ok(fs.readdirSync(client.outDir).some((f) => f.endsWith(".html")));

    const { rawStdoutLines } = await client.close();
    assert.ok(rawStdoutLines.length >= 8);
    for (const line of rawStdoutLines) {
      const obj = JSON.parse(line);
      assert.equal(obj.jsonrpc, "2.0");
    }
  } finally {
    await client.dispose();
  }
});

test("MCP: sanitises ../../evil name, refuses file drill, survives bad JSON (-32700), rejects duplicates", async () => {
  const client = startMcpClient();
  try {
    await client.request("initialize", { protocolVersion: "2025-06-18" }, 1);

    const evilRes = await client.request("tools/call", {
      name: "render_diagram",
      arguments: {
        spec: { nodes: [{ id: "a", label: "A" }], edges: [] },
        format: "svg",
        name: "../../evil",
      },
    }, 2);
    assert.ok(!evilRes.result.isError);
    const writtenFiles = fs.readdirSync(client.outDir);
    const evilSvg = writtenFiles.find((f) => f.endsWith(".svg"));
    assert.ok(evilSvg, "SVG must be written inside DIAGRAMSMITH_OUT");
    assert.match(evilSvg, /^[a-z0-9-]+\.svg$/);
    assert.ok(evilSvg.replace(/\.svg$/, "").length <= 60);
    assert.ok(evilSvg.startsWith("evil-"));

    const drillRes = await client.request("tools/call", {
      name: "render_interactive",
      arguments: {
        spec: {
          nodes: [{ id: "a", label: "A", drill: "other.json" }],
          edges: [],
        },
      },
    }, 3);
    assert.equal(drillRes.result.isError, true);
    assert.ok(drillRes.result.content[0].text.includes("inline drills only"));

    const dupRes = await client.request("tools/call", {
      name: "render_diagram",
      arguments: {
        spec: { nodes: [{ id: "a" }, { id: "a" }] },
      },
    }, 4);
    assert.equal(dupRes.result.isError, true);
    assert.ok(dupRes.result.content[0].text.includes('"a"'));

    const parseErrPromise = client.nextMessage();
    client.sendRaw("{not valid json");
    const parseErr = await parseErrPromise;
    assert.equal(parseErr.jsonrpc, "2.0");
    assert.equal(parseErr.id, null);
    assert.equal(parseErr.error.code, -32700);

    const pingAfter = await client.request("ping", {}, 5);
    assert.deepEqual(pingAfter.result, {});

    await client.close();
  } finally {
    await client.dispose();
  }
});

test("MCP: render_mermaid with missing CHROME_PATH returns fenced mermaid block and isError: true", async () => {
  const client = startMcpClient({ CHROME_PATH: path.join(os.tmpdir(), "no-such-chrome-bin") });
  try {
    await client.request("initialize", { protocolVersion: "2025-06-18" }, 1);
    const res = await client.request("tools/call", {
      name: "render_mermaid",
      arguments: {
        source: "flowchart TB\n  A --> B\n",
      },
    }, 2);
    assert.equal(res.result.isError, true);
    const txt = res.result.content[0].text;
    assert.ok(txt.includes("Chrome") || txt.includes("CHROME_PATH"));
    assert.ok(txt.includes("```mermaid\nflowchart TB\n  A --> B\n```"));
    await client.close();
  } finally {
    await client.dispose();
  }
});

test("MCP Apps: initialize, resources/list, resources/read, tools/list, and tools/call render_interactive payload", async () => {
  const client = startMcpClient();
  try {
    const init = await client.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {
        extensions: {
          [UI_EXTENSION_ID]: { mimeTypes: [UI_MIME_TYPE] },
        },
      },
      clientInfo: { name: "mcp-apps-test", version: "1.0.0" },
    }, 1);
    assert.deepEqual(init.result.capabilities.resources, {});
    assert.deepEqual(init.result.capabilities.extensions, {
      [UI_EXTENSION_ID]: { mimeTypes: [UI_MIME_TYPE] },
    });

    client.notify("notifications/initialized");

    const resList = await client.request("resources/list", {}, 2);
    assert.ok(Array.isArray(resList.result.resources));
    const uiRes = resList.result.resources.find((r) => r.uri === UI_RESOURCE_URI);
    assert.ok(uiRes, "resources/list must include ui://diagramsmith/explorer");
    assert.equal(uiRes.mimeType, UI_MIME_TYPE);

    const resRead = await client.request("resources/read", { uri: UI_RESOURCE_URI }, 3);
    assert.equal(resRead.result.contents.length, 1);
    const content = resRead.result.contents[0];
    assert.equal(content.uri, UI_RESOURCE_URI);
    assert.equal(content.mimeType, UI_MIME_TYPE);
    assert.match(content.text, /^<!doctype html>/i);
    assert.deepEqual(content._meta?.ui?.csp, {
      connectDomains: [],
      resourceDomains: [],
      frameDomains: [],
      baseUriDomains: [],
    });
    assert.deepEqual(content._meta?.ui?.permissions, {});

    const missingRead = await client.request("resources/read", { uri: "ui://diagramsmith/missing" }, 4);
    assert.ok(missingRead.error, "unknown resource URI must return JSON-RPC error");

    const listed = await client.request("tools/list", {}, 5);
    const ixTool = listed.result.tools.find((t) => t.name === "render_interactive");
    assert.equal(ixTool?._meta?.ui?.resourceUri, UI_RESOURCE_URI);
    for (const tool of listed.result.tools) {
      if (tool.name !== "render_interactive") {
        assert.equal(tool._meta, undefined, `${tool.name} must not have _meta`);
      }
    }

    const ixRes = await client.request("tools/call", {
      name: "render_interactive",
      arguments: {
        spec: {
          title: "Payment Pipeline",
          nodes: [
            { id: "gw", label: "Gateway Node" },
            { id: "db", label: "Ledger DB" },
          ],
          edges: [{ from: "gw", to: "db", label: "persist" }],
        },
        name: "payment-pipeline",
      },
    }, 6);
    assert.ok(!ixRes.result.isError, `render_interactive failed: ${JSON.stringify(ixRes)}`);
    assert.equal(ixRes.result.content[0].type, "text");
    assert.match(ixRes.result.content[0].text, /Wrote .*payment-pipeline-[0-9-]+\.html/);
    assert.equal(ixRes.result.structuredContent?.mimeType, "text/html");
    assert.equal(ixRes.result.structuredContent?.encoding, "gzip+base64");

    const decodedHtml = zlib
      .gunzipSync(Buffer.from(ixRes.result.structuredContent.payload, "base64"))
      .toString("utf8");
    assert.match(decodedHtml, /^<!doctype html>/i);
    assert.ok(decodedHtml.includes("<title>Payment Pipeline</title>"));
    const payloadMatch = decodedHtml.match(/<script[^>]*id="ix-payload"[^>]*>([^<]+)<\/script>/);
    assert.ok(payloadMatch, "decoded explorer HTML must contain #ix-payload");
    const unpacked = JSON.parse(
      zlib.gunzipSync(Buffer.from(payloadMatch[1].trim(), "base64")).toString("utf8")
    );
    const labels = unpacked.data.docs.d0.variants["sketch|x"].nodes.map((n) => n.label);
    assert.ok(labels.includes("Gateway Node"));
    assert.ok(labels.includes("Ledger DB"));

    await client.close();
  } finally {
    await client.dispose();
  }
});

test("MCP Apps: resource HTML has no external script/link URLs, no eval, and no new Function", async () => {
  const client = startMcpClient();
  try {
    await client.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: { extensions: { [UI_EXTENSION_ID]: { mimeTypes: [UI_MIME_TYPE] } } },
    }, 1);
    const resRead = await client.request("resources/read", { uri: UI_RESOURCE_URI }, 2);
    const html = resRead.result.contents[0].text;

    assert.equal(/<(?:script|link)\b[^>]*(?:src|href)\s*=\s*["']?\s*https?:\/\//i.test(html), false, "no http(s) script or link sources");
    assert.equal(/\beval\s*\(/.test(html), false, "no eval(");
    assert.equal(/\bnew\s+Function\b/.test(html), false, "no new Function");

    await client.close();
  } finally {
    await client.dispose();
  }
});

test("MCP Apps: > 5 MB payload falls back to file path and message without structuredContent", () => {
  const incompressibleHtml = crypto.randomBytes(5 * 1024 * 1024).toString("base64");
  const over = buildInteractiveToolResult("Wrote /tmp/huge.html", incompressibleHtml, true, MAX_INLINE_PAYLOAD_BYTES);
  assert.equal(over.structuredContent, undefined);
  assert.ok(over.content[0].text.includes("Wrote /tmp/huge.html"));
  assert.ok(over.content[0].text.includes("exceeds the 5 MB inline limit"));
});

test("MCP Apps: Puppeteer host simulation renders explorer in iframe, shows waiting state, follows theme & fullscreen, zero console errors", async () => {
  const chrome = findChrome();
  assert.ok(chrome, "Chrome/Edge must be available for host simulation");

  const client = startMcpClient();
  let server;
  let browser;
  try {
    await client.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: { extensions: { [UI_EXTENSION_ID]: { mimeTypes: [UI_MIME_TYPE] } } },
      clientInfo: { name: "puppeteer-host", version: "1.0.0" },
    }, 1);
    client.notify("notifications/initialized");

    const resRead = await client.request("resources/read", { uri: UI_RESOURCE_URI }, 2);
    const shellContent = resRead.result.contents[0];
    const shellHtml = shellContent.text;
    const cspMeta = shellContent._meta.ui.csp;

    const ixRes = await client.request("tools/call", {
      name: "render_interactive",
      arguments: {
        spec: {
          title: "Host Sim Diagram",
          nodes: [
            { id: "api", label: "API Gateway" },
            { id: "worker", label: "Queue Worker" },
          ],
          edges: [{ from: "api", to: "worker", label: "enqueue" }],
        },
        name: "host-sim",
      },
    }, 3);
    assert.ok(!ixRes.result.isError);

    // Build CSP header per spec Security Implications from resource _meta.ui.csp
    const cspHeader = [
      "default-src 'none'",
      `script-src 'self' 'unsafe-inline' ${(cspMeta.resourceDomains || []).join(" ")}`.trim(),
      `style-src 'self' 'unsafe-inline' ${(cspMeta.resourceDomains || []).join(" ")}`.trim(),
      `connect-src 'self' ${(cspMeta.connectDomains || []).join(" ")}`.trim(),
      `img-src 'self' data: ${(cspMeta.resourceDomains || []).join(" ")}`.trim(),
      `font-src 'self' data: ${(cspMeta.resourceDomains || []).join(" ")}`.trim(),
      `media-src 'self' data: ${(cspMeta.resourceDomains || []).join(" ")}`.trim(),
      `frame-src ${(cspMeta.frameDomains || []).join(" ") || "'none'"}`,
      "object-src 'none'",
      `base-uri ${(cspMeta.baseUriDomains || []).join(" ") || "'self'"}`,
    ].join("; ");

    const hostHtml = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>MCP Host Sim</title></head>
<body style="margin:0;padding:12px;">
  <iframe id="view" sandbox="allow-scripts allow-same-origin" style="width:900px;height:620px;border:1px solid #ccc;"></iframe>
  <script>
    window.__hostLog = [];
    window.__hostReady = new Promise((resolve) => { window.__resolveReady = resolve; });
    window.__displayModeRequests = [];
    window.__teardownReplies = [];
    const iframe = document.getElementById("view");
    window.addEventListener("message", (ev) => {
      const msg = ev.data;
      if (!msg || msg.jsonrpc !== "2.0") return;
      window.__hostLog.push(msg);
      if (msg.method === "ui/initialize" && msg.id !== undefined) {
        iframe.contentWindow.postMessage({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            protocolVersion: "2026-01-26",
            hostCapabilities: { openLinks: {} },
            hostInfo: { name: "claude-desktop-sim", version: "1.0.0" },
            hostContext: {
              theme: "dark",
              displayMode: "inline",
              availableDisplayModes: ["inline", "fullscreen"],
              containerDimensions: { width: 900, height: 620 },
              styles: {
                variables: {
                  "--color-background-primary": "#16181d",
                  "--color-text-primary": "#f3f4f6"
                }
              }
            }
          }
        }, "*");
      } else if (msg.method === "ui/notifications/initialized") {
        window.__resolveReady();
      } else if (msg.method === "ui/request-display-mode" && msg.id !== undefined) {
        window.__displayModeRequests.push(msg.params);
        iframe.contentWindow.postMessage({
          jsonrpc: "2.0",
          id: msg.id,
          result: { mode: msg.params.mode }
        }, "*");
      } else if (msg.id !== undefined && msg.method === undefined) {
        window.__teardownReplies.push(msg);
      }
    });
    iframe.src = "/shell";
  </script>
</body>
</html>`;

    server = http.createServer((req, res) => {
      if (req.url === "/shell") {
        res.writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          "content-security-policy": cspHeader,
        });
        res.end(shellHtml);
        return;
      }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(hostHtml);
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const hostUrl = `http://127.0.0.1:${server.address().port}/`;

    const puppeteer = requireFromTools("puppeteer-core");
    browser = await puppeteer.launch({ headless: true, executablePath: chrome, args: launchArgs() });
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(`console.error: ${m.text()}`);
    });

    await page.setViewport({ width: 1100, height: 800 });
    await page.goto(hostUrl);
    await page.evaluate(() => window.__hostReady);

    const frameEl = await page.$("#view");
    const frame = await frameEl.contentFrame();

    // Without tool-result, the shell must show the waiting message and honor host theme
    const waitingState = await frame.evaluate(() => ({
      state: document.documentElement.dataset.dsState,
      theme: document.documentElement.dataset.theme,
      waitText: document.getElementById("ds-wait")?.innerText || "",
      fsHidden: document.getElementById("b-fullscreen")?.hidden,
    }));
    assert.equal(waitingState.state, "waiting");
    assert.equal(waitingState.theme, "dark");
    assert.match(waitingState.waitText, /Waiting for diagram/i);
    assert.equal(waitingState.fsHidden, false);

    // Send tool-input and tool-result notifications
    await page.evaluate((toolResult) => {
      const cw = document.getElementById("view").contentWindow;
      cw.postMessage({
        jsonrpc: "2.0",
        method: "ui/notifications/tool-input",
        params: { arguments: { spec: { title: "Host Sim Diagram" } } },
      }, "*");
      cw.postMessage({
        jsonrpc: "2.0",
        method: "ui/notifications/tool-result",
        params: toolResult,
      }, "*");
    }, ixRes.result);

    await frame.waitForFunction(() => window.__ix && window.__ix.ready === true, { timeout: 15000 });
    const rendered = await frame.evaluate(() => ({
      state: document.documentElement.dataset.dsState,
      theme: document.documentElement.dataset.theme,
      svgText: document.querySelector("#stage svg")?.textContent || "",
      nodes: window.__ix.info().nodes,
    }));
    assert.equal(rendered.state, "ready");
    assert.equal(rendered.theme, "dark");
    assert.equal(rendered.nodes, 2);
    assert.ok(rendered.svgText.includes("API Gateway"));
    assert.ok(rendered.svgText.includes("Queue Worker"));

    // Test fullscreen display mode request
    await frame.click("#b-fullscreen");
    await frame.waitForFunction(() => document.getElementById("b-fullscreen")?.getAttribute("aria-pressed") === "true");
    const fsRequests = await page.evaluate(() => window.__displayModeRequests);
    assert.deepEqual(fsRequests, [{ mode: "fullscreen" }]);

    // Test host-context-changed theme switch to light
    await page.evaluate(() => {
      document.getElementById("view").contentWindow.postMessage({
        jsonrpc: "2.0",
        method: "ui/notifications/host-context-changed",
        params: { theme: "light" },
      }, "*");
    });
    await frame.waitForFunction(() => document.documentElement.dataset.theme === "light");

    // Test ui/resource-teardown
    await page.evaluate(() => {
      document.getElementById("view").contentWindow.postMessage({
        jsonrpc: "2.0",
        id: 99,
        method: "ui/resource-teardown",
        params: { reason: "test complete" },
      }, "*");
    });
    await page.waitForFunction(() => window.__teardownReplies.length === 1);
    const teardownReply = await page.evaluate(() => window.__teardownReplies[0]);
    assert.equal(teardownReply.id, 99);
    assert.deepEqual(teardownReply.result, {});

    assert.deepEqual(errors, [], `Unexpected browser errors:\n${errors.join("\n")}`);

    await client.close();
  } finally {
    if (browser) await browser.close();
    if (server) server.close();
    await client.dispose();
  }
});

test("MCP: render_diagram and render_interactive reject invalid preset and invalid styles with isError: true and list valid presets", async () => {
  const client = startMcpClient();
  const validPresets = ["sketch", "clean", "blueprint", "midnight", "mono", "corporate", "playful"];
  try {
    await client.request("initialize", { protocolVersion: "2025-06-18" }, 1);
    client.notify("notifications/initialized");

    const badPresetRes = await client.request("tools/call", {
      name: "render_diagram",
      arguments: {
        spec: { nodes: [{ id: "a", label: "A" }], edges: [] },
        format: "svg",
        preset: "nope",
      },
    }, 2);
    assert.equal(badPresetRes.result.isError, true, "render_diagram with preset: 'nope' must return isError: true");
    const badPresetText = badPresetRes.result.content[0].text;
    assert.ok(badPresetText.includes("nope"), `expected invalid preset name in error: ${badPresetText}`);
    for (const p of validPresets) {
      assert.ok(badPresetText.includes(p), `expected valid preset "${p}" in error: ${badPresetText}`);
    }
    assert.deepEqual(fs.readdirSync(client.outDir), [], "invalid preset must not write output files");

    const badStylesRes = await client.request("tools/call", {
      name: "render_interactive",
      arguments: {
        spec: { nodes: [{ id: "a", label: "A" }], edges: [] },
        styles: "sketch,nope",
      },
    }, 3);
    assert.equal(badStylesRes.result.isError, true, "render_interactive with styles: 'sketch,nope' must return isError: true");
    const badStylesText = badStylesRes.result.content[0].text;
    assert.ok(badStylesText.includes("nope"), `expected invalid style name in error: ${badStylesText}`);
    for (const p of validPresets) {
      assert.ok(badStylesText.includes(p), `expected valid preset "${p}" in error: ${badStylesText}`);
    }
    assert.deepEqual(fs.readdirSync(client.outDir), [], "invalid styles must not write output files");

    await client.close();
  } finally {
    await client.dispose();
  }
});
