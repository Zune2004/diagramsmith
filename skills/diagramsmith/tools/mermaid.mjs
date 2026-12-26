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
  { open: "[/", close: "\\]", shape: "rectangle" },
  { open: "[\\", close: "/]", shape: "rectangle" },
  { open: "[\\", close: "\\]", shape: "rectangle" },
  { open: "[", close: "]", shape: "rectangle" },
  { open: "(", close: ")", shape: "rectangle" },
  { open: "{", close: "}", shape: "diamond" },
  { open: ">", close: "]", shape: "rectangle" },
];

const CSS_NAMED = {
  aliceblue: "#f0f8ff", antiquewhite: "#faebd7", aqua: "#00ffff", aquamarine: "#7fffd4", azure: "#f0ffff",
  beige: "#f5f5dc", bisque: "#ffe4c4", black: "#000000", blanchedalmond: "#ffebcd", blue: "#0000ff",
  blueviolet: "#8a2be2", brown: "#a52a2a", burlywood: "#deb887", cadetblue: "#5f9ea0", chartreuse: "#7fff00",
  chocolate: "#d2691e", coral: "#ff7f50", cornflowerblue: "#6495ed", cornsilk: "#fff8dc", crimson: "#dc143c",
  cyan: "#00ffff", darkblue: "#00008b", darkcyan: "#008b8b", darkgoldenrod: "#b8860b", darkgray: "#a9a9a9",
  darkgreen: "#006400", darkgrey: "#a9a9a9", darkkhaki: "#bdb76b", darkmagenta: "#8b008b",
  darkolivegreen: "#556b2f", darkorange: "#ff8c00", darkorchid: "#9932cc", darkred: "#8b0000",
  darksalmon: "#e9967a", darkseagreen: "#8fbc8f", darkslateblue: "#483d8b", darkslategray: "#2f4f4f",
  darkslategrey: "#2f4f4f", darkturquoise: "#00ced1", darkviolet: "#9400d3", deeppink: "#ff1493",
  deepskyblue: "#00bfff", dimgray: "#696969", dimgrey: "#696969", dodgerblue: "#1e90ff",
  firebrick: "#b22222", floralwhite: "#fffaf0", forestgreen: "#228b22", fuchsia: "#ff00ff",
  gainsboro: "#dcdcdc", ghostwhite: "#f8f8ff", gold: "#ffd700", goldenrod: "#daa520", gray: "#808080",
  green: "#008000", greenyellow: "#adff2f", grey: "#808080", honeydew: "#f0fff0", hotpink: "#ff69b4",
  indianred: "#cd5c5c", indigo: "#4b0082", ivory: "#fffff0", khaki: "#f0e68c", lavender: "#e6e6fa",
  lavenderblush: "#fff0f5", lawngreen: "#7cfc00", lemonchiffon: "#fffacd", lightblue: "#add8e6",
  lightcoral: "#f08080", lightcyan: "#e0ffff", lightgoldenrodyellow: "#fafad2", lightgray: "#d3d3d3",
  lightgreen: "#90ee90", lightgrey: "#d3d3d3", lightpink: "#ffb6c1", lightsalmon: "#ffa07a",
  lightseagreen: "#20b2aa", lightskyblue: "#87cefa", lightslategray: "#778899", lightslategrey: "#778899",
  lightsteelblue: "#b0c4de", lightyellow: "#ffffe0", lime: "#00ff00", limegreen: "#32cd32", linen: "#faf0e6",
  magenta: "#ff00ff", maroon: "#800000", mediumaquamarine: "#66cdaa", mediumblue: "#0000cd",
  mediumorchid: "#ba55d3", mediumpurple: "#9370db", mediumseagreen: "#3cb371", mediumslateblue: "#7b68ee",
  mediumspringgreen: "#00fa9a", mediumturquoise: "#48d1cc", mediumvioletred: "#c71585", midnightblue: "#191970",
  mintcream: "#f5fffa", mistyrose: "#ffe4e1", moccasin: "#ffe4b5", navajowhite: "#ffdead", navy: "#000080",
  oldlace: "#fdf5e6", olive: "#808000", olivedrab: "#6b8e23", orange: "#ffa500", orangered: "#ff4500",
  orchid: "#da70d6", palegoldenrod: "#eee8aa", palegreen: "#98fb98", paleturquoise: "#afeeee",
  palevioletred: "#db7093", papayawhip: "#ffefd5", peachpuff: "#ffdab9", peru: "#cd853f", pink: "#ffc0cb",
  plum: "#dda0dd", powderblue: "#b0e0e6", purple: "#800080", rebeccapurple: "#663399", red: "#ff0000",
  rosybrown: "#bc8f8f", royalblue: "#4169e1", saddlebrown: "#8b4513", salmon: "#fa8072", sandybrown: "#f4a460",
  seagreen: "#2e8b57", seashell: "#fff5ee", sienna: "#a0522d", silver: "#c0c0c0", skyblue: "#87ceeb",
  slateblue: "#6a5acd", slategray: "#708090", slategrey: "#708090", snow: "#fffafa", springgreen: "#00ff7f",
  steelblue: "#4682b4", tan: "#d2b48c", teal: "#008080", thistle: "#d8bfd8", tomato: "#ff6347",
  turquoise: "#40e0d0", violet: "#ee82ee", wheat: "#f5deb3", white: "#ffffff", whitesmoke: "#f5f5f5",
  yellow: "#ffff00", yellowgreen: "#9acd32",
};

export function normalizeCssColor(raw) {
  let value = String(raw).trim().replace(/\s*!important\s*$/i, "");
  if (!value) return null;
  if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)) {
    let h = value.slice(1);
    if (h.length === 4) h = h.slice(0, 3);
    else if (h.length === 8) h = h.slice(0, 6);
    return "#" + h;
  }
  const lower = value.toLowerCase();
  if (lower === "transparent") return "transparent";
  if (Object.hasOwn(CSS_NAMED, lower)) return CSS_NAMED[lower];
  const rgb = value.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*[\d.]+\s*)?\)$/i);
  if (rgb) {
    return "#" + rgb.slice(1, 4).map((c) => Math.max(0, Math.min(255, Math.round(Number(c)))).toString(16).padStart(2, "0")).join("");
  }
  return null;
}

function parseStyleProps(raw) {
  const out = {};
  for (const part of String(raw).split(/,(?![^(]*\))/)) {
    const m = part.trim().match(/^([a-zA-Z-]+)\s*:\s*(.+)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (!["fill", "stroke", "color"].includes(key)) continue;
    if (key === "fill" && /^none(?:\s*!important)?$/i.test(m[2].trim())) {
      out.fillColor = "transparent";
      continue;
    }
    const color = normalizeCssColor(m[2]);
    if (color) out[{ fill: "fillColor", stroke: "strokeColor", color: "textColor" }[key]] = color;
  }
  return out;
}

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
function scanOutside(str, fn, onLine) {
  let inQuote = false;
  let inPipe = false;
  let quoteSpansLines = false;
  let nextQuote = -1;
  let lineEnd = -1;
  const shapeTail = /[ \t]*[\])},]/y;
  const pipeTail = /[ \t]*\|/y;
  const plainTail = /[ \t]*(?:\n|;|--|\.{1,}-|==|$)/y;
  const stack = [];
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (onLine && ch === "\n" && !inQuote && stack.length && closesBelow(str, i, stack[0])) continue;
    if (onLine && ch === "\n" && (!inQuote || !quoteSpansLines)) {
      onLine(i);
      inQuote = inPipe = false;
      stack.length = 0;
      continue;
    }
    if (inQuote) {
      if (ch === '"') inQuote = false;
      continue;
    }
    if (ch === '"') {
      inQuote = true;
      if (onLine) {
        // Cache both lookaheads so an unmatched quote never rescans the remaining input.
        if (nextQuote !== Infinity && nextQuote <= i) {
          const end = str.indexOf('"', i + 1);
          nextQuote = end === -1 ? Infinity : end;
        }
        if (lineEnd <= i) {
          const end = str.indexOf("\n", i + 1);
          lineEnd = end === -1 ? str.length : end;
        }
        const tail = stack.length ? shapeTail : inPipe ? pipeTail : plainTail;
        tail.lastIndex = nextQuote + 1;
        // Only a quote followed by the label's closing syntax can continue the line.
        quoteSpansLines = nextQuote > lineEnd && tail.test(str);
      }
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

// An open bracket goes on below its line when it closes within a few lines, before anything that looks like a link.
function closesBelow(str, from, close) {
  for (let n = 0, at = from + 1; n < 12 && at < str.length; n++) {
    const end = (str.indexOf("\n", at) + 1 || str.length + 1) - 1;
    const line = str.slice(at, end);
    const c = line.indexOf(close);
    if (/--|==|-\.|^\s*(?:subgraph|end)\b/.test(c === -1 ? line : line.slice(0, c))) return false;
    if (c !== -1) return true;
    at = end + 1;
  }
  return false;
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

function stripDirectives(src) {
  const chunks = [];
  let pos = 0;
  scanOutside(src, (i) => {
    if (src[i] !== "%" || src[i + 1] !== "%") return;
    if (src[i + 2] === "{") {
      const close = src.indexOf("}%%", i + 3);
      if (close === -1) {
        throw new Error("Unterminated Mermaid directive: %%{ ... }%% is missing its closing }%%");
      }
      chunks.push(src.slice(pos, i), src.slice(i, close + 3).replace(/[^\n]/g, " "));
      pos = close + 3;
      return close + 3;
    }
    const newline = src.indexOf("\n", i + 2);
    return newline === -1 ? src.length : newline;
  });
  chunks.push(src.slice(pos));
  return chunks.join("");
}

function splitStatements(line, multiline = false) {
  const stmts = [];
  let start = 0;
  const finish = (end) => {
    const part = line.slice(start, end).trim();
    if (part) stmts.push(part);
    start = end + 1;
  };
  scanOutside(line, (i) => {
    if (line[i] === "%" && line[i + 1] === "%") {
      finish(i);
      const newline = multiline ? line.indexOf("\n", i + 2) : -1;
      start = newline === -1 ? line.length : newline;
      return newline === -1 ? -1 : newline;
    }
    if (line[i] === ";") finish(i);
  }, multiline ? finish : undefined);
  finish(line.length);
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

function stripNodeClasses(token, classes) {
  let out = "";
  let pos = 0;
  scanOutside(token, (i) => {
    if (token.startsWith(":::", i)) {
      out += token.slice(pos, i);
      const m = token.slice(i + 3).match(/^[A-Za-z0-9_-]+/);
      if (m && classes) classes.push(m[0]);
      pos = i + 3 + (m ? m[0].length : 0);
      return pos;
    }
  });
  return (out + token.slice(pos)).trim();
}

const ROUND_NODE_SHAPES = new Set([
  "cyl", "cylinder", "db", "database", "disk", "h-cyl", "horizontal-cylinder", "lin-cyl", "lined-cylinder",
  "circle", "circ", "dbl-circ", "double-circle", "fr-circ", "framed-circle",
  "f-circ", "filled-circle", "sm-circ", "small-circle",
  "stadium", "terminal",
]);
const DECISION_NODE_SHAPES = new Set(["diam", "diamond", "hex", "hexagon", "decision"]);

function parseNodeToken(token) {
  const classes = [];
  const t = stripNodeClasses(token.trim(), classes);
  if (!t) return null;

  const modern = t.match(/^(.+?)@\s*\{([\s\S]*)\}$/);
  if (modern) {
    const id = cleanLabel(modern[1]);
    const props = new Map(Array.from(
      modern[2].matchAll(/(?:^|,)\s*([\w-]+)\s*:\s*("[^"]*"|[^",]*)/g),
      ([, key, value]) => [key, cleanLabel(value)],
    ));
    if (!id || (!props.has("shape") && !props.has("label"))) return null;
    const kind = props.get("shape")?.toLowerCase();
    const shape = ROUND_NODE_SHAPES.has(kind) ? "ellipse" : DECISION_NODE_SHAPES.has(kind) ? "diamond" : "rectangle";
    return { id, label: props.get("label") ?? id, shape, classes, defined: true };
  }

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
        return { id, label: cleanLabel(rawLabel), shape, classes, defined: true };
      }
    }
  }

  // Plain identifier without shape brackets
  const cleanId = cleanLabel(t);
  return cleanId ? { id: cleanId, label: cleanId, shape: "rectangle", classes } : null;
}

function matchLink(str, i) {
  const ch = str[i];
  if (ch !== "~" && ch !== "-" && ch !== "." && ch !== "=" && ch !== "<" && ch !== "o" && ch !== "x") {
    return null;
  }
  const prevIsId = i > 0 && /[A-Za-z0-9_-]/.test(str[i - 1]);
  if (ch === "." && !/\s/.test(str[i - 1] ?? "")) return null;
  if ((ch === "o" || ch === "x") && prevIsId) {
    return null;
  }

  const sub = str.slice(i);

  const inv = sub.match(/^~{3,}/);
  if (inv) {
    return { end: i + inv[0].length, invisible: true };
  }

  let m =
    sub.match(/^(?:(<)|([ox]))?(?:-{2,}(>)|-{2,}([xo])|-{3,})/) ||
    sub.match(/^([<ox])?(?:={2,}(>)|={2,}([xo])|={3,})/) ||
    sub.match(/^(?:(<)|([ox]))?(?:-?\.+-(>)|-?\.+-([xo])|-?\.+-)/);

  let style = "solid";
  let label = "";
  let leftHead = "";
  let rightTail = "";
  let end = 0;

  if (m) {
    if (m[0].includes(".")) style = "dashed";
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
    let inline = sub.match(/^(?:(<)|([ox]))?--(?![->])((?:"[^"]*"|[^"])+?)(?:-{2,}(>)|-{2,}([xo])|-{3,})/);
    if (inline) {
      leftHead = inline[1] || inline[2] || "";
      label = cleanLabel(inline[3]);
      rightTail = inline[4] || inline[5] || "";
      end = i + inline[0].length;
    } else if ((inline = sub.match(/^(?:(<)|([ox]))?-\.+(?![.\->])((?:"[^"]*"|[^"])+?)(?:\.+-(>)|\.+-([xo])|\.+-)/))) {
      style = "dashed";
      leftHead = inline[1] || inline[2] || "";
      label = cleanLabel(inline[3]);
      rightTail = inline[4] || inline[5] || "";
      end = i + inline[0].length;
    } else if ((inline = sub.match(/^([<ox])?={2,}(?![=>])((?:"[^"]*"|[^"])+?)(?:={2,}(>)|={2,}([xo])|={3,})/))) {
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

  const bodyLines = stripDirectives(rawLines.slice(startIdx).join("\n")).split("\n");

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
    const statements = splitStatements(bodyLines.slice(headerLineIdx).join("\n"), true).slice(1);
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
  const linkedIds = new Set();
  const declaredNodes = new Set();
  const classDefs = new Map();
  const nodeClasses = new Map();
  const nodeStyles = new Map();

  const addNodeClass = (id, cls) => {
    if (!nodeClasses.has(id)) nodeClasses.set(id, []);
    nodeClasses.get(id).push(cls);
  };
  const mergeNodeStyle = (id, props) => {
    if (!props || !Object.keys(props).length) return;
    nodeStyles.set(id, { ...(nodeStyles.get(id) || {}), ...props });
  };

  const registerNode = (nodeObj, standalone = false) => {
    if (!nodeObj) return;
    const { classes = [], defined, ...clean } = nodeObj;
    if (defined || standalone) declaredNodes.add(clean.id);
    for (const cls of classes) addNodeClass(clean.id, cls);
    if (!nodesMap.has(clean.id)) {
      nodesMap.set(clean.id, clean);
    } else if (defined) {
      nodesMap.get(clean.id).label = clean.label;
      nodesMap.get(clean.id).shape = clean.shape;
    }
    for (const grp of groupStack) {
      if (!grp.nodes.includes(clean.id)) grp.nodes.push(clean.id);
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
    const subLine = stmt.match(/^subgraph\s+([\s\S]+)$/);
    if (subLine) {
      const rest = subLine[1].trim();
      const idBracket = rest.match(/^([^\s"\[\]]+)\s*\[([\s\S]*)\]$/);
      const name = idBracket ? idBracket[1] : cleanLabel(rest);
      // Like Mermaid: a title with blanks is no id, and a second frame of the same name stays its own frame.
      const gId = /\s/.test(name) || groups.some((g) => g.id === name) ? `grp_${groups.length + 1}` : name;
      const gLabel = (idBracket && cleanLabel(idBracket[2])) || name;
      const grp = { id: gId, label: gLabel, nodes: [], color: "gray" };
      groups.push(grp);
      groupStack.push(grp);
      continue;
    }

    // Subgraph end
    if (stmt === "end") {
      if (groupStack.length > 0) {
        groupStack.pop();
      }
      continue;
    }

    // Class definitions and class assignments
    const classDefMatch = stmt.match(/^classDef\s+([A-Za-z0-9_-]+(?:\s*,\s*[A-Za-z0-9_-]+)*)\s+(.+)$/);
    if (classDefMatch) {
      for (const name of classDefMatch[1].split(/\s*,\s*/)) classDefs.set(name, parseStyleProps(classDefMatch[2]));
      continue;
    }
    const classMatch = stmt.match(/^class\s+(.+?)\s+([A-Za-z0-9_-]+)\s*$/);
    if (classMatch) {
      for (const id of classMatch[1].split(/[\s,]+/).map((x) => x.trim()).filter(Boolean)) {
        addNodeClass(id, classMatch[2]);
      }
      continue;
    }

    // Directives to skip
    if (/^(?:classDef|class|click|linkStyle)\s+/.test(stmt) || /^(?:accTitle|accDescr)\s*:/i.test(stmt)) {
      continue;
    }

    // Node styling directives (applied after parsing, so line order does not matter)
    const styleMatch = stmt.match(/^style\s+([A-Za-z0-9_-]+(?:\s*,\s*[A-Za-z0-9_-]+)*)\s+(.+)$/);
    if (styleMatch) {
      for (const id of styleMatch[1].split(/\s*,\s*/)) mergeNodeStyle(id, parseStyleProps(styleMatch[2]));
      continue;
    }
    if (/^style\s+/.test(stmt)) continue;

    const links = findLinks(stmt);

    if (links.length === 0) {
      // Standalone node definition(s): e.g. user([User]) or A & B
      for (const tok of splitAmpersand(stmt)) {
        registerNode(parseNodeToken(tok), true);
      }
      continue;
    }

    // Statement with one or more links: e.g. A --> B --> C
    const segmentTokens = [];
    let lastPos = 0;
    for (const lk of links) {
      const segment = stmt.slice(lastPos, lk.start);
      segmentTokens.push(segment.replace(/(?<=\s|[\])}])[\p{L}\p{N}_-]+@$/u, "").trim());
      lastPos = lk.end;
    }
    segmentTokens.push(stmt.slice(lastPos).trim());

    for (let j = 0; j < links.length; j++) {
      const lk = links[j];
      const leftNodes = splitAmpersand(segmentTokens[j]).map((tok) => parseNodeToken(tok)).filter(Boolean);
      const rightNodes = splitAmpersand(segmentTokens[j + 1]).map((tok) => parseNodeToken(tok)).filter(Boolean);

      for (const n of [...leftNodes, ...rightNodes]) {
        registerNode(n);
        linkedIds.add(n.id);
      }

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

  // Resolve compound endpoints after all declarations, including forward references.
  const byGroup = new Map(groups.map((g) => [g.id, g]));
  const usedIds = new Set([...nodesMap.keys(), ...byGroup.keys()]);
  for (const [id, group] of byGroup) {
    group.nodes = group.nodes.filter((member) => declaredNodes.has(member) || !byGroup.has(member));
    if (declaredNodes.has(id)) {
      let unique = "grp_" + id;
      while (usedIds.has(unique)) unique = "grp_" + unique;
      group.id = unique;
      usedIds.add(unique);
    } else if (!group.nodes.length && linkedIds.has(id)) {
      nodesMap.set(id, { id, label: group.label, shape: "rectangle" });
    } else {
      nodesMap.delete(id);
    }
  }
  for (const edge of edges) {
    const { from, to } = edge;
    const start = declaredNodes.has(from) ? null : byGroup.get(from)?.nodes;
    const end = declaredNodes.has(to) ? null : byGroup.get(to)?.nodes;
    if (start?.length) {
      edge.fromGroup = from;
      edge.from = start.at(-1) === to && start.length > 1 ? start.at(-2) : start.at(-1);
    }
    if (end?.length) {
      edge.toGroup = to;
      edge.to = end[0] === from && end.length > 1 ? end[1] : end[0];
    }
  }

  // Apply class styles first, then inline style directives, to nodes that exist.
  for (const [id, node] of nodesMap) {
    const merged = { ...classDefs.get("default") };
    for (const cls of nodeClasses.get(id) || []) Object.assign(merged, classDefs.get(cls) || {});
    Object.assign(merged, nodeStyles.get(id) || {});
    if (merged.fillColor === "transparent") node.fill = "none";
    else if (merged.fillColor) node.fillColor = merged.fillColor;
    if (merged.textColor) node.textColor = merged.textColor;
    if (merged.strokeColor) node.strokeColor = merged.strokeColor;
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
  const id = /(?:(?!-->)[^\s:{}"<\[\],;])+/.source;
  const suffix = `(?::::${id})?`;
  const endpoint = `(\\[\\*\\]|${id})${suffix}`;
  const transition = new RegExp(`^${endpoint}\\s*-->\\s*${endpoint}(?:\\s*:\\s*(.*))?$`);
  const declaration = new RegExp(`^(?:state\\s+(?:"(.*?)"\\s+as\\s+)?)?(${id})${suffix}\\s*(?:<<(choice|fork|join)>>|({)|:(.*))?$`, "i");
  // Reserve even names that appear after the corresponding marker.
  const reserved = new Set(lines.join("\n").match(new RegExp(id, "g")));
  const nodes = new Map();
  const edges = [];
  const stack = [];
  const composites = new Map();
  const counts = { start: 0, end: 0 };
  let direction = "TB";
  let skipUntil;

  function state(name, marker) {
    let node;
    if (name === "[*]") {
      do {
        const n = ++counts[marker];
        name = "_" + marker + (n === 1 ? "" : n);
      } while (reserved.has(name));
      const start = marker === "start";
      node = { id: name, label: start ? "Start" : "End", shape: "ellipse", color: start ? "blue" : "gray" };
      if (stack.length) stack.at(-1)[marker] ??= name;
    } else {
      if (nodes.has(name)) return nodes.get(name);
      node = { id: name, label: name, shape: "rectangle" };
    }
    nodes.set(name, node);
    for (const group of stack) group.nodes.push(name);
    return node;
  }

  for (const raw of lines) {
    const line = raw.replace(/\s*;+$/, "");
    if (skipUntil) {
      if (skipUntil.test(line)) skipUntil = null;
      continue;
    }
    if (/^note(?:\s|$)/i.test(line)) {
      if (!line.includes(":")) skipUntil = /^end\s+note$/i;
      continue;
    }
    if (/^accDescr\s*\{/i.test(line) && !line.includes("}")) skipUntil = /}/;
    if (/^(?:classDef|class|style|scale|hide empty description)(?:\s|$)|^acc(?:Title|Descr)(?:\s|:|\{|$)|^--$/i.test(line)) continue;
    if (line === "}") {
      stack.pop();
      continue;
    }
    const dir = line.match(/^direction\s+(LR|RL|TB|TD|BT)$/i);
    if (dir) {
      const d = dir[1].toUpperCase();
      if (!stack.length) direction = d === "TD" ? "TB" : d;
      continue;
    }
    const arrow = line.match(transition);
    if (arrow) {
      const from = state(arrow[1], "start").id;
      const to = state(arrow[2], "end").id;
      const label = cleanLabel(arrow[3]);
      edges.push(label ? { from, to, label } : { from, to });
      continue;
    }
    const match = line.match(declaration);
    if (!match) continue;
    const [, alias, name, kind, open, description] = match;
    const node = state(name);
    if (alias !== undefined || description !== undefined) node.label = cleanLabel(alias ?? description) || name;
    if (kind) node.shape = kind.toLowerCase() === "choice" ? "diamond" : "rectangle";
    if (open) {
      const group = composites.get(name) || { id: name, nodes: [] };         // a composite may be opened twice
      composites.set(name, group);
      stack.push(group);
    }
  }

  // Resolve inner groups first so empty composites remain ordinary members.
  const groups = [];
  for (const group of [...composites.values()].reverse()) {
    const members = group.nodes.filter(name => nodes.has(name));
    if (!members.length) {
      composites.delete(group.id);
      continue;
    }
    group.start ??= members[0];
    group.end ??= members.at(-1);
    groups.push({ id: group.id, label: nodes.get(group.id).label, nodes: members });
    nodes.delete(group.id);
  }
  for (const edge of edges) {
    edge.from = composites.get(edge.from)?.end ?? edge.from;
    edge.to = composites.get(edge.to)?.start ?? edge.to;
  }
  return { direction, nodes: [...nodes.values()], edges, ...(groups.length ? { groups: groups.reverse() } : {}) };
}
