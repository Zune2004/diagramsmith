// Finds a Chrome / Edge / Chromium to draw with. Honours PUPPETEER_EXECUTABLE_PATH and CHROME_PATH.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const LINUX_FIXED_PATHS = [
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/microsoft-edge",
  "/snap/bin/chromium",
  "/var/lib/flatpak/exports/bin/org.chromium.Chromium",
];

const LINUX_PATH_NAMES = [
  "google-chrome-stable",
  "google-chrome",
  "chromium",
  "chromium-browser",
  "chrome",
  "microsoft-edge-stable",
  "microsoft-edge",
  "brave-browser",
];

const WIN32_PATH_NAMES = ["chrome.exe", "msedge.exe"];

const WIN32_FIXED_PATHS = (localAppData) => [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  path.win32.join(localAppData, "Google\\Chrome\\Application\\chrome.exe"),
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
];

const DARWIN_FIXED_PATHS = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
];

export function findChrome({
  env = process.env,
  platform = process.platform,
  exists = fs.existsSync,
  homedir,
  readdir = fs.readdirSync,
  arch = process.arch,
} = {}) {
  const override = env.PUPPETEER_EXECUTABLE_PATH || env.CHROME_PATH;
  if (override) return exists(override) ? override : undefined;

  const paths = platform === "win32" ? path.win32 : path.posix;
  const fixed = {
    linux: LINUX_FIXED_PATHS,
    win32: WIN32_FIXED_PATHS(env.LOCALAPPDATA || ""),
    darwin: DARWIN_FIXED_PATHS,
  };
  for (const candidate of fixed[platform] || []) {
    if (exists(candidate)) return candidate;
  }

  const names = { linux: LINUX_PATH_NAMES, win32: WIN32_PATH_NAMES };
  for (const dir of (env.PATH || "").split(paths.delimiter).filter(Boolean)) {
    for (const name of names[platform] || []) {
      const candidate = paths.join(dir, name);
      if (exists(candidate)) return candidate;
    }
  }

  const layouts = {
    linux: { dir: "chrome-linux64", exe: "chrome" },
    win32: { dir: "chrome-win64", exe: "chrome.exe" },
    darwin: {
      dir: arch === "arm64" ? "chrome-mac-arm64" : "chrome-mac-x64",
      exe: "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    },
  };
  const { dir, exe } = layouts[platform] || layouts.linux;
  const home = homedir ? homedir() : env.HOME || env.USERPROFILE || os.homedir();
  const base = paths.join(env.PUPPETEER_CACHE_DIR || paths.join(home, ".cache", "puppeteer"), "chrome");
  let versions;
  try {
    versions = readdir(base);
  } catch {
    return undefined;
  }
  for (const version of [...(versions || [])].sort().reverse()) {
    const candidate = paths.join(base, version, dir, exe);
    if (exists(candidate)) return candidate;
  }
}

// Chrome refuses to start sandboxed as root and in Linux CI containers (GitHub Actions); keep the sandbox everywhere else.
export function launchArgs(env = process.env, platform = process.platform, uid = process.getuid?.()) {
  return platform === "linux" && (env?.CI || uid === 0) ? ["--no-sandbox"] : [];
}
