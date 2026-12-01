// Hand-written MCP server over stdio (newline-delimited JSON-RPC 2.0, zero extra dependencies).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { renderMermaid, renderExcalidraw, renderInteractive } from "./diagram.mjs";
import { PRESETS, OPTIONS } from "./styles.mjs";

const require = createRequire(import.meta.url);
const PROTOCOL_VERSION = "2025-06-18";

const PRESET_IDS = Object.keys(PRESETS);

export const MCP_TOOLS = [
  {
    name: "render_mermaid",
    description: "Render Mermaid diagram source to PNG or SVG in the output directory.",
    inputSchema: {
      type: "object",
      properties: {
        source: { type: "string", description: "Mermaid diagram source text" },
        format: { type: "string", enum: ["svg", "png"], default: "png", description: "Output format (svg or png)" },
        theme: { type: "string", enum: ["default", "dark", "forest", "neutral"], description: "Optional Mermaid theme override" },
        name: { type: "string", description: "Optional output filename base (sanitised with timestamp)" },
      },
      required: ["source"],
    },
  },
  {
    name: "render_diagram",
    description: "Auto-layout and render an Excalidraw-style diagram spec JSON to PNG or SVG (plus editable .excalidraw).",
    inputSchema: {
      type: "object",
      properties: {
        spec: { type: "object", description: "Diagram spec object (nodes, edges, groups, direction, title, etc.)" },
        format: { type: "string", enum: ["png", "svg"], default: "png", description: "Output format (png or svg)" },
        preset: { type: "string", enum: PRESET_IDS, description: "Optional style preset" },
        name: { type: "string", description: "Optional output filename base (sanitised with timestamp)" },
      },
      required: ["spec"],
    },
  },
  {
    name: "render_interactive",
    description: "Render a diagram spec JSON into a self-contained interactive HTML explorer.",
    inputSchema: {
      type: "object",
      properties: {
        spec: { type: "object", description: "Diagram spec object (nodes, edges, groups, steps, inline drills)" },
        styles: { type: "string", description: 'Style presets to embed: "all" or a comma-separated list (e.g. "sketch,clean,midnight")' },
        name: { type: "string", description: "Optional output filename base (sanitised with timestamp)" },
      },
      required: ["spec"],
    },
  },
  {
    name: "list_styles",
    description: "List the available diagram style presets and customizable style options.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
];

let seq = 0;

export function getOutputDir(env = process.env) {
  const custom = env.DIAGRAMSMITH_OUT && env.DIAGRAMSMITH_OUT.trim();
  return path.resolve(custom || path.join(os.homedir(), "diagrams"));
}

export function sanitizeName(name, fallback = "diagram") {
  const cleaned = String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const suffix = `${Date.now()}-${++seq}`;
  const maxBase = Math.max(1, 60 - suffix.length - 1);
  const base = (cleaned || fallback).slice(0, maxBase).replace(/-+$/g, "") || fallback;
  return `${base}-${suffix}`;
}

function resolveSafeOutput(outDir, name, ext) {
  fs.mkdirSync(outDir, { recursive: true });
  const fileName = `${sanitizeName(name)}.${ext}`;
  const resolved = path.resolve(outDir, fileName);
  const rel = path.relative(outDir, resolved);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error("refusing to write outside output folder");
  }
  return resolved;
}

function assertNoFileDrill(spec) {
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return;
  for (const n of spec.nodes || []) {
    if (!n || typeof n !== "object") continue;
    if (typeof n.drill === "string") {
      throw new Error(`node "${n.id || ""}": file path drill "${n.drill}" is not allowed in MCP mode (inline drills only)`);
    }
    if (n.drill && typeof n.drill === "object") {
      assertNoFileDrill(n.drill);
    }
  }
}

function formatStylesList() {
  const presetLines = Object.entries(PRESETS).map(
    ([id, p]) => `- ${id} (${p.mode} mode): ${p.description}`
  );
  const optionLines = Object.entries(OPTIONS).map(
    ([k, o]) => `- ${k} (${Array.isArray(o.values) ? o.values.join(" | ") : o.values}): ${o.help}`
  );
  return `Style presets:\n${presetLines.join("\n")}\n\nCustomizable options:\n${optionLines.join("\n")}`;
}

function errorResult(message) {
  return {
    content: [{ type: "text", text: String(message) }],
    isError: true,
  };
}

async function callTool(name, args = {}) {
  const log = (...a) => console.error(...a);
  const outDir = getOutputDir();

  if (name === "list_styles") {
    return { content: [{ type: "text", text: formatStylesList() }] };
  }

  if (name === "render_mermaid") {
    const source = args?.source;
    if (typeof source !== "string" || !source.trim()) {
      return errorResult("render_mermaid requires a non-empty string 'source'");
    }
    const format = args?.format || "png";
    if (format !== "png" && format !== "svg") {
      return errorResult(`unsupported format "${format}": expected "png" or "svg"`);
    }
    if (args?.theme && !["default", "dark", "forest", "neutral"].includes(args.theme)) {
      return errorResult(`unsupported theme "${args.theme}"`);
    }
    const outPath = resolveSafeOutput(outDir, args?.name || "mermaid", format);
    const tmpMmd = path.join(os.tmpdir(), `diagramsmith-mcp-${process.pid}-${Date.now()}-${++seq}.mmd`);
    try {
      fs.writeFileSync(tmpMmd, source, "utf8");
      renderMermaid(tmpMmd, { out: outPath, theme: args?.theme, startDir: outDir, log });
    } catch (err) {
      if (err?.mermaidSource !== undefined) {
        return errorResult(
          `No Chrome or Edge found: install Chrome or Edge, or set CHROME_PATH.\n\n\`\`\`mermaid\n${String(err.mermaidSource).trimEnd()}\n\`\`\``
        );
      }
      return errorResult(err?.message || String(err));
    } finally {
      fs.rmSync(tmpMmd, { force: true });
    }
    const content = [{ type: "text", text: `Wrote ${outPath}` }];
    if (format === "png") {
      content.push({ type: "image", data: fs.readFileSync(outPath).toString("base64"), mimeType: "image/png" });
    }
    return { content };
  }

  if (name === "render_diagram") {
    const spec = args?.spec;
    if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
      return errorResult("render_diagram requires an object 'spec'");
    }
    const format = args?.format || "png";
    if (format !== "png" && format !== "svg") {
      return errorResult(`unsupported format "${format}": expected "png" or "svg"`);
    }
    try {
      assertNoFileDrill(spec);
      const outPath = resolveSafeOutput(outDir, args?.name || spec.title || "diagram", format);
      await renderExcalidraw(null, { raw: spec, out: outPath, preset: args?.preset, startDir: outDir, log });
      const editable = outPath.replace(/\.(svg|png)$/, ".excalidraw");
      const text = fs.existsSync(editable) ? `Wrote ${outPath}\nEditable source: ${editable}` : `Wrote ${outPath}`;
      const content = [{ type: "text", text }];
      if (format === "png") {
        content.push({ type: "image", data: fs.readFileSync(outPath).toString("base64"), mimeType: "image/png" });
      }
      return { content };
    } catch (err) {
      return errorResult(err?.message || String(err));
    }
  }

  if (name === "render_interactive") {
    const spec = args?.spec;
    if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
      return errorResult("render_interactive requires an object 'spec'");
    }
    try {
      assertNoFileDrill(spec);
      const outPath = resolveSafeOutput(outDir, args?.name || spec.title || "interactive", "html");
      await renderInteractive(null, {
        raw: spec,
        out: outPath,
        styles: args?.styles,
        startDir: outDir,
        rootFile: path.join(outDir, "spec.json"),
        loadSpec: () => {
          throw new Error("file path drills are not allowed in MCP mode (inline drills only)");
        },
        noExitCode: true,
        log,
      });
      const editable = outPath.replace(/\.html$/, ".excalidraw");
      const text = fs.existsSync(editable) ? `Wrote ${outPath}\nEditable source: ${editable}` : `Wrote ${outPath}`;
      return { content: [{ type: "text", text }] };
    } catch (err) {
      return errorResult(err?.message || String(err));
    }
  }

  return errorResult(`Unknown tool: ${name}`);
}

export async function startMcpServer() {
  const writeStdout = process.stdout.write.bind(process.stdout);
  // Ensure nothing outside JSON-RPC protocol lines ever touches stdout.
  console.log = (...args) => console.error(...args);
  console.info = (...args) => console.error(...args);
  console.warn = (...args) => console.error(...args);

  const pkg = require("./package.json");
  const send = (msg) => {
    writeStdout(JSON.stringify(msg) + "\n");
  };

  async function handleMessage(msg) {
    if (!msg || typeof msg !== "object" || Array.isArray(msg) || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
      if (msg && typeof msg === "object" && msg.id !== undefined) {
        send({ jsonrpc: "2.0", id: msg.id, error: { code: -32600, message: "Invalid Request" } });
      }
      return;
    }

    const { id, method, params } = msg;
    const isNotification = id === undefined;

    if (method === "notifications/initialized") {
      if (!isNotification) send({ jsonrpc: "2.0", id, result: {} });
      return;
    }

    if (method === "initialize") {
      if (!isNotification) {
        send({
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: { name: "diagramsmith", version: pkg.version || "0.2.1" },
          },
        });
      }
      return;
    }

    if (method === "ping") {
      if (!isNotification) send({ jsonrpc: "2.0", id, result: {} });
      return;
    }

    if (method === "tools/list") {
      if (!isNotification) send({ jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } });
      return;
    }

    if (method === "tools/call") {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      const result = await callTool(toolName, toolArgs);
      if (!isNotification) send({ jsonrpc: "2.0", id, result });
      return;
    }

    if (!isNotification) {
      send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  }

  let buffer = "";
  let queue = Promise.resolve();

  const enqueueLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    queue = queue.then(async () => {
      let msg;
      try {
        msg = JSON.parse(trimmed);
      } catch {
        send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
        return;
      }
      try {
        await handleMessage(msg);
      } catch (err) {
        console.error("mcp handler error:", err);
        if (msg && typeof msg === "object" && msg.id !== undefined) {
          send({ jsonrpc: "2.0", id: msg.id, error: { code: -32603, message: err?.message || "Internal error" } });
        }
      }
    });
  };

  process.stdin.setEncoding("utf8");
  await new Promise((resolve) => {
    process.stdin.on("data", (chunk) => {
      buffer += chunk;
      let idx;
      while ((idx = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, idx).replace(/\r$/, "");
        buffer = buffer.slice(idx + 1);
        enqueueLine(line);
      }
    });
    process.stdin.on("end", () => {
      if (buffer.trim()) {
        enqueueLine(buffer.replace(/\r$/, ""));
        buffer = "";
      }
      queue.then(resolve);
    });
  });
}
