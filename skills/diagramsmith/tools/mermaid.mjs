// Mermaid to Diagram Spec converter
// Converts Mermaid flowcharts (flowchart LR/TD) and state diagrams (stateDiagram-v2)
// into the diagram spec JSON format used by diagramsmith.

const SHAPES = [
  { open: "[[", close: "]]", shape: "rectangle" },
  { open: "[(", close: ")]", shape: "ellipse" },
  { open: "([", close: "])", shape: "ellipse" },
  { open: "(((", close: ")))", shape: "ellipse" },
  { open: "((", close: "))", shape: "ellipse" },
  { open: "{{", close: "}}", shape: "diamond" },
  { open: "[/", close: "/]", shape: "rectangle" },
  { open: "[\\", close: "\\]", shape: "rectangle" },
  { open: "[", close: "]", shape: "rectangle" },
  { open: "(", close: ")", shape: "rectangle" },
  { open: "{", close: "}", shape: "diamond" },
  { open: ">", close: "]", shape: "rectangle" },
];

function cleanLabel(raw) {
  if (!raw) return "";
  let s = raw.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    s = s.slice(1, -1);
  }
  return s.replace(/<br\s*\/?>/gi, "\n").trim();
}

// Single quote/bracket/pipe-aware scanner used by comment stripping, statement splitting,
// link scanning, ampersand splitting, and :::class stripping.
function scanOutside(str, fn) {
  let inQuote = false;
  let inPipe = false;
  const stack = [];
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inQuote) {
      if (ch === '"') inQuote = false;
      continue;
    }
    if (ch === '"') {
      inQuote = true;
      continue;
    }
    if (inPipe) {
      if (ch === "|") inPipe = false;
      continue;
    }
    if (stack.length > 0) {
      if (ch === "[" || ch === "(" || ch === "{") {
        stack.push(ch === "[" ? "]" : ch === "(" ? ")" : "}");
      } else if (ch === "]" || ch === ")" || ch === "}") {
        const idx = stack.lastIndexOf(ch);
        if (idx !== -1) stack.length = idx;
      }
      continue;
    }
    if (ch === "|") {
      inPipe = true;
      continue;
    }
    if (ch === "[" || ch === "(" || ch === "{") {
      stack.push(ch === "[" ? "]" : ch === "(" ? ")" : "}");
      continue;
    }
    if (ch === ">" && i > 0 && /[A-Za-z0-9_]/.test(str[i - 1])) {
      stack.push("]");
      continue;
    }
    const next = fn(i);
    if (next === -1) return;
    if (typeof next === "number" && next > i) i = next - 1;
  }
}

function stripComment(line) {
  let end = line.length;
  scanOutside(line, (i) => {
    if (line[i] === "%" && line[i + 1] === "%") {
      end = i;
      return -1;
    }
  });
  return line.slice(0, end).trim();
}

function splitStatements(line) {
  const stmts = [];
  let start = 0;
  let end = line.length;
  scanOutside(line, (i) => {
    if (line[i] === "%" && line[i + 1] === "%") {
      end = i;
      return -1;
    }
    if (line[i] === ";") {
      const part = line.slice(start, i).trim();
      if (part) stmts.push(part);
      start = i + 1;
    }
  });
  const tail = line.slice(start, end).trim();
  if (tail) stmts.push(tail);
  return stmts;
}

function splitAmpersand(part) {
  const out = [];
  let start = 0;
  scanOutside(part, (i) => {
    if (part[i] === "&") {
      const s = part.slice(start, i).trim();
      if (s) out.push(s);
      start = i + 1;
    }
  });
  const tail = part.slice(start).trim();
  if (tail) out.push(tail);
  return out;
}

function stripNodeClasses(token) {
  let out = "";
  let pos = 0;
  scanOutside(token, (i) => {
    if (token.startsWith(":::", i)) {
      out += token.slice(pos, i);
      const m = token.slice(i + 3).match(/^[A-Za-z0-9_-]+/);
      pos = i + 3 + (m ? m[0].length : 0);
      return pos;
    }
  });
  return (out + token.slice(pos)).trim();
}

function parseNodeToken(token) {
  const t = stripNodeClasses(token.trim());
  if (!t) return null;

  let openerIdx = -1;
  if (!t.startsWith('"')) {
    let inQ = false;
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (inQ) {
        if (ch === '"') inQ = false;
        continue;
      }
      if (ch === '"') { inQ = true; continue; }
      if (ch === "[" || ch === "(" || ch === "{" || (ch === ">" && i > 0)) {
        openerIdx = i;
        break;
      }
    }
  }

  if (openerIdx > 0) {
    const id = t.slice(0, openerIdx).trim();
    const rest = t.slice(openerIdx);
    for (const { open, close, shape } of SHAPES) {
      if (rest.startsWith(open) && rest.endsWith(close) && rest.length >= open.length + close.length) {
        const rawLabel = rest.slice(open.length, rest.length - close.length);
        return { id, label: cleanLabel(rawLabel) || id, shape };
      }
    }
  }

  // Plain identifier without shape brackets
  const cleanId = cleanLabel(t);
  return cleanId ? { id: cleanId, label: cleanId, shape: "rectangle" } : null;
}

function matchLink(str, i) {
  const ch = str[i];
  if (ch !== "~" && ch !== "-" && ch !== "=" && ch !== "<" && ch !== "o" && ch !== "x") {
    return null;
  }
  const prevIsId = i > 0 && /[A-Za-z0-9_-]/.test(str[i - 1]);
  if ((ch === "o" || ch === "x") && prevIsId) {
    return null;
  }

  const sub = str.slice(i);

  const inv = sub.match(/^~{3,}/);
  if (inv) {
    return { end: i + inv[0].length, invisible: true };
  }

  let m =
    sub.match(/^(?:(<)|([ox]))?(?:-{2,}(>)|-{3,}|-{2,}([xo])(?=$|\s|\|))/) ||
    sub.match(/^(<)?(?:={2,}(>)|={3,}|={2,}([xo])(?=$|\s|\|))/) ||
    sub.match(/^(?:(<)|([ox]))?(?:-\.+-(>)|-\.+-|-\.+-([xo])(?=$|\s|\|))/);

  let style = "solid";
  let label = "";
  let leftHead = "";
  let rightTail = "";
  let end = 0;

  if (m) {
    if (m[0].includes("-.")) style = "dashed";
    if (m.length === 5) {
      leftHead = m[1] || m[2] || "";
      rightTail = m[3] || m[4] || "";
    } else {
      leftHead = m[1] || "";
      rightTail = m[2] || m[3] || "";
    }
    end = i + m[0].length;

    const pipeStartMatch = str.slice(end).match(/^\s*\|/);
    if (pipeStartMatch) {
      const pipeOpen = end + pipeStartMatch[0].length - 1;
      let inQ = false;
      let pipeClose = -1;
      for (let p = pipeOpen + 1; p < str.length; p++) {
        const c = str[p];
        if (inQ) {
          if (c === '"') inQ = false;
        } else if (c === '"') {
          inQ = true;
        } else if (c === "|") {
          pipeClose = p;
          break;
        }
      }
      if (pipeClose !== -1) {
        label = cleanLabel(str.slice(pipeOpen + 1, pipeClose));
        end = pipeClose + 1;
      }
    }
  } else {
    let inline = sub.match(/^(?:(<)|([ox]))?--(?![->])(.+?)(?:-{2,}(>)|-{3,}|-{2,}([xo])(?=$|\s|\|))/);
    if (inline) {
      leftHead = inline[1] || inline[2] || "";
      label = cleanLabel(inline[3]);
      rightTail = inline[4] || inline[5] || "";
      end = i + inline[0].length;
    } else if ((inline = sub.match(/^(?:(<)|([ox]))?-\.+(?![.\->])(.+?)(?:\.+-(>)|\.+-|\.+-([xo])(?=$|\s|\|))/))) {
      style = "dashed";
      leftHead = inline[1] || inline[2] || "";
      label = cleanLabel(inline[3]);
      rightTail = inline[4] || inline[5] || "";
      end = i + inline[0].length;
    } else if ((inline = sub.match(/^(<)?={2,}(?![=>])(.+?)(?:={2,}(>)|={3,}|={2,}([xo])(?=$|\s|\|))/))) {
      leftHead = inline[1] || "";
      label = cleanLabel(inline[2]);
      rightTail = inline[3] || inline[4] || "";
      end = i + inline[0].length;
    } else {
      return null;
    }
  }

  const hasStart = Boolean(leftHead);
  const hasEnd = Boolean(rightTail);
  const arrow = hasStart && hasEnd ? "both" : hasStart || hasEnd ? "end" : "none";
  return { end, style, arrow, label, invisible: false };
}

function findLinks(stmt) {
  const links = [];
  scanOutside(stmt, (i) => {
    const link = matchLink(stmt, i);
    if (link) {
      links.push({ start: i, ...link });
      return link.end;
    }
  });
  return links;
}

export function parseMermaid(src) {
  if (!src || typeof src !== "string") {
    throw new Error("Mermaid source must be a non-empty string");
  }

  const rawLines = src.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");

  // Skip leading blank lines and optional YAML front matter (--- ... ---)
  let startIdx = 0;
  while (startIdx < rawLines.length && !rawLines[startIdx].trim()) startIdx++;
  if (startIdx < rawLines.length && rawLines[startIdx].trim() === "---") {
    let endIdx = startIdx + 1;
    while (endIdx < rawLines.length && rawLines[endIdx].trim() !== "---") endIdx++;
    if (endIdx < rawLines.length) startIdx = endIdx + 1;
  }

  const bodyLines = rawLines.slice(startIdx);

  // Find the first non-empty line (stripping %% comments outside protected text)
  let headerLineIdx = -1;
  let firstStmts = [];
  for (let i = 0; i < bodyLines.length; i++) {
    const stmts = splitStatements(bodyLines[i]);
    if (stmts.length > 0) {
      headerLineIdx = i;
      firstStmts = stmts;
      break;
    }
  }

  if (headerLineIdx === -1) {
    throw new Error("Empty Mermaid diagram source");
  }

  const firstLine = firstStmts[0];
  const headerMatch = firstLine.match(/^([a-zA-Z0-9_-]+)(?:\s+(.*))?$/);
  if (!headerMatch) {
    throw new Error(`Unable to determine Mermaid diagram type from "${firstLine}"`);
  }

  const type = headerMatch[1].toLowerCase();
  const headerRest = (headerMatch[2] || "").trim().toUpperCase();

  if (type === "statediagram" || type === "statediagram-v2") {
    const stateLines = [];
    for (let i = headerLineIdx + 1; i < bodyLines.length; i++) {
      const cleaned = stripComment(bodyLines[i]);
      if (cleaned) stateLines.push(cleaned);
    }
    return parseStateDiagram(stateLines);
  }

  if (type === "flowchart" || type === "graph") {
    const statements = [...firstStmts.slice(1)];
    for (let i = headerLineIdx + 1; i < bodyLines.length; i++) {
      statements.push(...splitStatements(bodyLines[i]));
    }
    return parseFlowchart(statements, headerRest || "TB");
  }

  throw new Error(
    `Unsupported Mermaid diagram type "${headerMatch[1]}". Interactive conversion currently supports flowcharts (flowchart LR/TD) and state diagrams (stateDiagram-v2).\nTo render this diagram as a static image, run: node skills/diagramsmith/tools/diagram.mjs mermaid <file.mmd>`
  );
}

function parseFlowchart(statements, defaultDir) {
  let direction = defaultDir === "LR" || defaultDir === "RL" || defaultDir === "BT" ? defaultDir : "TB";
  const nodesMap = new Map();
  const edges = [];
  const groups = [];
  const groupStack = [];

  const registerNode = (nodeObj) => {
    if (!nodeObj) return;
    if (!nodesMap.has(nodeObj.id)) {
      nodesMap.set(nodeObj.id, nodeObj);
    } else if (nodeObj.label !== nodeObj.id) {
      nodesMap.get(nodeObj.id).label = nodeObj.label;
      nodesMap.get(nodeObj.id).shape = nodeObj.shape;
    }
    if (groupStack.length > 0) {
      const currentGrp = groupStack[groupStack.length - 1];
      if (!currentGrp.nodes.includes(nodeObj.id)) currentGrp.nodes.push(nodeObj.id);
    }
  };

  for (const stmt of statements) {
    if (/^direction\s+(LR|RL|TB|TD|BT)$/i.test(stmt)) {
      if (groupStack.length === 0) {
        const d = stmt.match(/^direction\s+(LR|RL|TB|TD|BT)$/i)[1].toUpperCase();
        direction = d === "TD" ? "TB" : d;
      }
      continue;
    }

    // Subgraph start
    const subLine = stmt.match(/^subgraph\s+(.+)$/i);
    if (subLine) {
      const rest = subLine[1].trim();
      let gId, gLabel;
      const quoted = rest.match(/^"(.*)"$/);
      const idBracket = rest.match(/^([A-Za-z0-9_-]+)\s*\[(.*)\]$/);
      if (quoted) {
        gLabel = quoted[1];
        gId = `grp_${groups.length + 1}`;
      } else if (idBracket) {
        gId = idBracket[1];
        gLabel = cleanLabel(idBracket[2]) || gId;
      } else if (/^[A-Za-z0-9_-]+$/.test(rest)) {
        gId = rest;
        gLabel = rest;
      } else {
        gLabel = rest;
        gId = `grp_${groups.length + 1}`;
      }
      const grp = { id: gId, label: gLabel, nodes: [], color: "gray" };
      groups.push(grp);
      groupStack.push(grp);
      continue;
    }

    // Subgraph end
    if (/^end$/i.test(stmt)) {
      if (groupStack.length > 0) {
        groupStack.pop();
      }
      continue;
    }

    // Directives to skip
    if (/^(?:classDef|class|click|linkStyle)\s+/i.test(stmt) || /^(?:accTitle|accDescr)\s*:/i.test(stmt)) {
      continue;
    }

    // Node styling directives
    const styleMatch = stmt.match(/^style\s+([A-Za-z0-9_-]+)\s+(.+)$/i);
    if (styleMatch) {
      const id = styleMatch[1];
      const props = styleMatch[2];
      const fillMatch = props.match(/fill:\s*(#[0-9a-fA-F]{3,8}|[a-zA-Z]+)/);
      if (fillMatch && nodesMap.has(id)) {
        nodesMap.get(id).color = fillMatch[1];
      }
      continue;
    }

    const links = findLinks(stmt);

    if (links.length === 0) {
      // Standalone node definition(s): e.g. user([User]) or A & B
      for (const tok of splitAmpersand(stmt)) {
        registerNode(parseNodeToken(tok));
      }
      continue;
    }

    // Statement with one or more links: e.g. A --> B --> C
    const segmentTokens = [];
    let lastPos = 0;
    for (const lk of links) {
      segmentTokens.push(stmt.slice(lastPos, lk.start).trim());
      lastPos = lk.end;
    }
    segmentTokens.push(stmt.slice(lastPos).trim());

    for (let j = 0; j < links.length; j++) {
      const lk = links[j];
      const leftNodes = splitAmpersand(segmentTokens[j]).map(parseNodeToken).filter(Boolean);
      const rightNodes = splitAmpersand(segmentTokens[j + 1]).map(parseNodeToken).filter(Boolean);

      for (const ln of leftNodes) registerNode(ln);
      for (const rn of rightNodes) registerNode(rn);

      if (lk.invisible) continue;

      for (const ln of leftNodes) {
        for (const rn of rightNodes) {
          const edge = { from: ln.id, to: rn.id };
          if (lk.label) edge.label = lk.label;
          if (lk.style !== "solid") edge.style = lk.style;
          if (lk.arrow !== "end") edge.arrow = lk.arrow;
          edges.push(edge);
        }
      }
    }
  }

  // Filter empty groups
  const validGroups = groups.filter((g) => g.nodes.length > 0);

  return {
    direction,
    nodes: Array.from(nodesMap.values()),
    edges,
    ...(validGroups.length ? { groups: validGroups } : {})
  };
}

function parseStateDiagram(lines) {
  let direction = "TB";
  const nodesMap = new Map();
  const edges = [];
  let startCount = 0;
  let endCount = 0;
  let inNote = false;

  for (const line of lines) {
    if (inNote) {
      if (/^end\s+note$/i.test(line)) inNote = false;
      continue;
    }

    if (/^note\b/i.test(line)) {
      if (!line.includes(":")) inNote = true;
      continue;
    }

    if (/^direction\s+(LR|RL|TB|TD|BT)$/i.test(line)) {
      const d = line.match(/^direction\s+(LR|RL|TB|TD|BT)$/i)[1].toUpperCase();
      direction = d === "TD" ? "TB" : d;
      continue;
    }

    // State description: state "Desc" as S1
    const stateMatch = line.match(/^state\s+"(.*?)"\s+as\s+([A-Za-z0-9_-]+)/i);
    if (stateMatch) {
      nodesMap.set(stateMatch[2], {
        id: stateMatch[2],
        label: cleanLabel(stateMatch[1]),
        shape: "rectangle"
      });
      continue;
    }

    // Transition line: S1 --> S2 : Label
    const transMatch = line.match(/^(\[\*\]|[A-Za-z0-9_-]+)\s*-->\s*(\[\*\]|[A-Za-z0-9_-]+)(?:\s*:\s*(.*))?$/);
    if (transMatch) {
      let from = transMatch[1];
      let to = transMatch[2];
      const label = cleanLabel(transMatch[3] || "");

      if (from === "[*]") {
        const startId = "_start" + (++startCount > 1 ? startCount : "");
        nodesMap.set(startId, { id: startId, label: "Start", shape: "ellipse", color: "blue" });
        from = startId;
      } else if (!nodesMap.has(from)) {
        nodesMap.set(from, { id: from, label: from, shape: "rectangle" });
      }

      if (to === "[*]") {
        const endId = "_end" + (++endCount > 1 ? endCount : "");
        nodesMap.set(endId, { id: endId, label: "End", shape: "ellipse", color: "gray" });
        to = endId;
      } else if (!nodesMap.has(to)) {
        nodesMap.set(to, { id: to, label: to, shape: "rectangle" });
      }

      const edge = { from, to };
      if (label) edge.label = label;
      edges.push(edge);
      continue;
    }

    // State description: Id : description
    const descMatch = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (descMatch) {
      const id = descMatch[1];
      const desc = cleanLabel(descMatch[2]);
      if (nodesMap.has(id)) {
        nodesMap.get(id).label = desc || id;
      } else {
        nodesMap.set(id, { id, label: desc || id, shape: "rectangle" });
      }
    }
  }

  return {
    direction,
    nodes: Array.from(nodesMap.values()),
    edges
  };
}
