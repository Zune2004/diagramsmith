// Finds a Chrome / Edge / Chromium to draw with. Honours PUPPETEER_EXECUTABLE_PATH and CHROME_PATH.
import fs from "node:fs";
import path from "node:path";

export function findChrome() {
  const env = process.env.PUPPETEER_EXECUTABLE_PATH || process.env.CHROME_PATH;
  if (env) return fs.existsSync(env) ? env : undefined;
  const local = process.env.LOCALAPPDATA || "";
  const candidates = {
    win32: [
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      path.join(local, "Google\\Chrome\\Application\\chrome.exe"),
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    ],
    darwin: [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    ],
    linux: ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge"],
  }[process.platform] || [];
  return candidates.find((p) => p && fs.existsSync(p)); // undefined -> callers say how to install a browser
}

// Chrome refuses to start sandboxed as root and in Linux CI containers (GitHub Actions); keep the sandbox everywhere else.
export function launchArgs(env = process.env, platform = process.platform, uid = process.getuid?.()) {
  return platform === "linux" && (env?.CI || uid === 0) ? ["--no-sandbox"] : [];
}
