// WCAG 2.1 colour luminance and contrast helpers.
import { COLOR_NAMES } from "./styles.mjs";

const NAMED_HEX = {
  black: "#0f172a",
  gray: "#475569",
  blue: "#2563eb",
  green: "#16a34a",
  red: "#dc2626",
  yellow: "#ca8a04",
  orange: "#ea580c",
  violet: "#7c3aed",
  teal: "#0d9488",
  pink: "#db2777",
};

function parseHex(hex) {
  if (!hex || typeof hex !== "string") return [0, 0, 0];
  if (COLOR_NAMES.includes(hex.toLowerCase())) {
    hex = NAMED_HEX[hex.toLowerCase()] || "#ffffff";
  }
  let h = hex.replace(/^#/, "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  if (h.length === 8) h = h.slice(0, 6);
  if (h.length !== 6) return [0, 0, 0];
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

function getChannelLuminance(val) {
  const s = val / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/** Return the WCAG 2.1 relative luminance (0..1) for a #hex or named colour. */
export function getRelativeLuminance(hex) {
  const [r, g, b] = parseHex(hex);
  return (
    0.2126 * getChannelLuminance(r) +
    0.7152 * getChannelLuminance(g) +
    0.0722 * getChannelLuminance(b)
  );
}

/** Return the WCAG 2.1 contrast ratio (1..21, rounded to 2 decimals) between two colours. */
export function getContrastRatio(hex1, hex2) {
  const l1 = getRelativeLuminance(hex1);
  const l2 = getRelativeLuminance(hex2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}
