import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CLI = path.resolve("skills/diagramsmith/tools/diagram.mjs");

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
    assert.deepEqual(init.result.capabilities, { tools: {} });
    assert.equal(init.result.serverInfo.name, "diagramsmith");
    assert.equal(init.result.serverInfo.version, "0.2.1");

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
