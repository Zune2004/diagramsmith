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
  return Number(luminanceContrast(l1, l2).toFixed(2));
}

function luminanceContrast(a, b) {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const rgbHex = (channels) => "#" + channels
  .map((channel) => Math.round(Math.max(0, Math.min(255, channel))).toString(16).padStart(2, "0"))
  .join("");

/** Apply the SVG viewer's CSS filter to an opaque sRGB hex colour. */
export function applyDarkFilter(hex) {
  // invert(93%) is a component transfer from 0.93 to 0.07, already in range.
  const [r, g, b] = parseHex(hex).map((channel) => 0.93 * 255 - 0.86 * channel);
  // The CSS hue-rotate matrix at 180 degrees (cos = -1, sin = 0).
  return rgbHex([
    -0.574 * r + 1.430 * g + 0.144 * b,
     0.426 * r + 0.430 * g + 0.144 * b,
     0.426 * r + 1.430 * g - 0.856 * b,
  ]);
}

function luminances(hex) {
  return { ink: hex, light: getRelativeLuminance(hex), dark: getRelativeLuminance(applyDarkFilter(hex)) };
}

const extremes = ["#000000", "#ffffff"].map(luminances);
let tints;

/** Choose text readable over every listed background in each displayed mode. */
export function selectLabelColors(preferred, backgrounds, { nativeDark = false, target = 4.5 } = {}) {
  const fills = backgrounds.map(luminances);
  const contrast = (a, b) => nativeDark ? luminanceContrast(a.light, b.light)
    : Math.min(luminanceContrast(a.light, b.light), luminanceContrast(a.dark, b.dark));
  const score = (candidate) => {
    let worst = Infinity;
    for (const fill of fills) worst = Math.min(worst, contrast(candidate, fill));
    return worst;
  };
  const threshold = Math.max(4.5, target);
  const primary = [...preferred.filter(Boolean).map(luminances), ...extremes];
  for (const candidate of primary) {
    if (score(candidate) >= threshold) return { ink: candidate.ink };
  }

  if (!tints) {
    tints = Array.from({ length: 256 }, (_, grey) => luminances(rgbHex([grey, grey, grey])));
    // Include saturated and mixed tints: the filter changes their luminance
    // differently from a neutral grey of the same light-mode luminance.
    for (let r = 0; r <= 255; r += 17) {
      for (let g = 0; g <= 255; g += 17) {
        for (let b = 0; b <= 255; b += 17) tints.push(luminances(rgbHex([r, g, b])));
      }
    }
  }
  let best = primary[0];
  let outlined = primary.find((candidate) => extremes.some((color) => contrast(candidate, color) >= 4.5));
  let halo = extremes.find((color) => contrast(outlined, color) >= 4.5).ink;
  let bestScore = score(best);
  for (const candidate of primary.slice(1)) {
    const value = score(candidate);
    if (value > bestScore) {
      best = candidate;
      bestScore = value;
    }
  }
  let outlinedScore = score(outlined);
  for (const candidate of tints) {
    const value = score(candidate);
    if (value > bestScore) {
      best = candidate;
      bestScore = value;
    }
    if (value > outlinedScore) {
      const outline = extremes.find((color) => contrast(candidate, color) >= 4.5);
      if (outline) {
        outlined = candidate;
        outlinedScore = value;
        halo = outline.ink;
      }
    }
  }
  if (bestScore >= threshold) return { ink: best.ink };
  if (bestScore > outlinedScore) {
    const outline = tints.find((color) => contrast(best, color) >= 4.5);
    if (outline) return { ink: best.ink, halo: outline.ink };
  }
  // Opposite black/white always qualify as a halo pair, even after inversion.
  return { ink: outlined.ink, halo };
}

function hexToHsl(hex) {
  const [r, g, b] = parseHex(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  const l = (max + min) / 2;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }
  return { h: h * 360, s, l };
}

function hslToHex(h, s, l) {
  const hue2rgb = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  let r, g, b;
  if (s === 0) {
    r = g = b = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  const toHex = (v) => Math.round(Math.max(0, Math.min(255, v * 255))).toString(16).padStart(2, "0");
  return "#" + toHex(r) + toHex(g) + toHex(b);
}

/**
 * Adjust a text colour for WCAG 4.5:1 contrast against a background.
 * Darkens or lightens (keeping hue constant) depending on which direction can
 * reach higher contrast against the background.
 * Returns the input unchanged if it already meets the ratio.
 * @param {string} textHex - Text colour (#hex or named)
 * @param {string} bgHex - Background colour (#hex or named)
 * @param {number} [targetRatio=4.5] - Minimum contrast ratio
 * @returns {string} Adjusted #hex colour
 */
export function adjustTextColorForContrast(textHex, bgHex, targetRatio = 4.5) {
  const currentRatio = getContrastRatio(textHex, bgHex);
  if (currentRatio >= targetRatio) return textHex;

  const bgLum = getRelativeLuminance(bgHex);
  const darken = (bgLum + 0.05) / 0.05 >= 1.05 / (bgLum + 0.05);
  const { h, s } = hexToHsl(textHex);
  let l = hexToHsl(textHex).l;

  const step = darken ? -0.02 : 0.02;
  const limit = darken ? 0 : 1;
  let bestHex = textHex;
  let bestRatio = currentRatio;

  for (let i = 0; i < 50; i++) {
    l = darken ? Math.max(limit, l + step) : Math.min(limit, l + step);
    const candidate = hslToHex(h / 360, s, l);
    const ratio = getContrastRatio(candidate, bgHex);
    if (ratio >= targetRatio) {
      return candidate;
    }
    if (ratio > bestRatio) {
      bestRatio = ratio;
      bestHex = candidate;
    }
    if (l === limit) break;
  }

  return bestHex;
}
