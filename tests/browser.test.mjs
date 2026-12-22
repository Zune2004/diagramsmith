import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { findChrome } from "../skills/diagramsmith/tools/browser.mjs";

const noopExists = () => false;
const noopReaddir = () => { throw new Error("ENOENT"); };
const noopHomedir = () => "/home/test";

function makeExists(files) {
  return (p) => files.has(p);
}

function makeReaddir(dirs) {
  return (d) => {
    const entries = dirs.get(d);
    if (!entries) throw new Error("ENOENT");
    return entries;
  };
}

// Example 1: CHROME_PATH env var
test("env var CHROME_PATH points to existing file returns it", () => {
  const exists = makeExists(new Set(["/custom/chrome"]));
  const result = findChrome({
    env: { CHROME_PATH: "/custom/chrome" },
    platform: "linux",
    exists,
    homedir: noopHomedir,
    readdir: noopReaddir,
  });
  assert.equal(result, "/custom/chrome");
});

test("env var CHROME_PATH points to missing file returns undefined (no fallback)", () => {
  const exists = makeExists(new Set([]));
  const result = findChrome({
    env: { CHROME_PATH: "/missing/chrome" },
    platform: "linux",
    exists,
    homedir: noopHomedir,
    readdir: noopReaddir,
  });
  assert.equal(result, undefined);
});

test("env var PUPPETEER_EXECUTABLE_PATH takes precedence over CHROME_PATH", () => {
  const exists = makeExists(new Set(["/puppeteer/chrome"]));
  const result = findChrome({
    env: { PUPPETEER_EXECUTABLE_PATH: "/puppeteer/chrome", CHROME_PATH: "/chrome/path" },
    platform: "linux",
    exists,
    homedir: noopHomedir,
    readdir: noopReaddir,
  });
  assert.equal(result, "/puppeteer/chrome");
});

// Example 2: Linux PATH lookup
const linuxPathNames = [
  "google-chrome-stable",
  "google-chrome",
  "chromium",
  "chromium-browser",
  "chrome",
  "microsoft-edge-stable",
  "microsoft-edge",
  "brave-browser",
];

for (const name of linuxPathNames) {
  test(`linux PATH lookup finds ${name}`, () => {
    const exists = makeExists(new Set([`/usr/local/bin/${name}`]));
    const result = findChrome({
      env: { PATH: "/usr/local/bin:/usr/bin" },
      platform: "linux",
      exists,
      homedir: noopHomedir,
      readdir: noopReaddir,
      arch: "x64",
    });
    assert.equal(result, `/usr/local/bin/${name}`);
  });
}

test("linux PATH lookup respects order of names", () => {
  const exists = makeExists(new Set([
    "/usr/local/bin/google-chrome",
    "/usr/local/bin/chromium",
  ]));
  const result = findChrome({
    env: { PATH: "/usr/local/bin:/usr/bin" },
    platform: "linux",
    exists,
    homedir: noopHomedir,
    readdir: noopReaddir,
    arch: "x64",
  });
  assert.equal(result, "/usr/local/bin/google-chrome");
});

test("linux PATH uses colon separator and path.posix", () => {
  const exists = makeExists(new Set(["/opt/bin/chromium"]));
  const result = findChrome({
    env: { PATH: "/usr/bin:/opt/bin" },
    platform: "linux",
    exists,
    homedir: noopHomedir,
    readdir: noopReaddir,
    arch: "x64",
  });
  assert.equal(result, "/opt/bin/chromium");
});

// Example 3: Linux fixed paths (snap, flatpak, chromium-browser)
const linuxFixedPaths = [
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/microsoft-edge",
  "/snap/bin/chromium",
  "/var/lib/flatpak/exports/bin/org.chromium.Chromium",
];

for (const fixedPath of linuxFixedPaths) {
  test(`linux fixed path ${fixedPath}`, () => {
    const exists = makeExists(new Set([fixedPath]));
    const result = findChrome({
      env: {},
      platform: "linux",
      exists,
      homedir: noopHomedir,
      readdir: noopReaddir,
      arch: "x64",
    });
    assert.equal(result, fixedPath);
  });
}

test("linux fixed paths respect order", () => {
  const exists = makeExists(new Set([
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
  ]));
  const result = findChrome({
    env: {},
    platform: "linux",
    exists,
    homedir: noopHomedir,
    readdir: noopReaddir,
    arch: "x64",
  });
  assert.equal(result, "/usr/bin/google-chrome");
});

// Example 4: Puppeteer cache
test("linux puppeteer cache newest version", () => {
  const readdir = makeReaddir(new Map([
    ["/home/test/.cache/puppeteer/chrome", ["chrome-120", "chrome-119", "chrome-121"]],
    ["/home/test/.cache/puppeteer/chrome/chrome-121", ["chrome-linux64"]],
    ["/home/test/.cache/puppeteer/chrome/chrome-121/chrome-linux64", ["chrome"]],
  ]));
  const exists = makeExists(new Set([
    "/home/test/.cache/puppeteer/chrome/chrome-121/chrome-linux64/chrome",
  ]));
  const result = findChrome({
    env: {},
    platform: "linux",
    exists,
    homedir: () => "/home/test",
    readdir,
    arch: "x64",
  });
  assert.equal(result, "/home/test/.cache/puppeteer/chrome/chrome-121/chrome-linux64/chrome");
});

test("win32 puppeteer cache", () => {
  const readdir = makeReaddir(new Map([
    ["C:\\Users\\test\\.cache\\puppeteer\\chrome", ["chrome-120", "chrome-121"]],
    ["C:\\Users\\test\\.cache\\puppeteer\\chrome\\chrome-121", ["chrome-win64"]],
    ["C:\\Users\\test\\.cache\\puppeteer\\chrome\\chrome-121\\chrome-win64", ["chrome.exe"]],
  ]));
  const exists = makeExists(new Set([
    "C:\\Users\\test\\.cache\\puppeteer\\chrome\\chrome-121\\chrome-win64\\chrome.exe",
  ]));
  const result = findChrome({
    env: {},
    platform: "win32",
    exists,
    homedir: () => "C:\\Users\\test",
    readdir,
    arch: "x64",
  });
  assert.equal(result, "C:\\Users\\test\\.cache\\puppeteer\\chrome\\chrome-121\\chrome-win64\\chrome.exe");
});

test("darwin puppeteer cache x64", () => {
  const readdir = makeReaddir(new Map([
    ["/Users/test/.cache/puppeteer/chrome", ["chrome-120", "chrome-121"]],
    ["/Users/test/.cache/puppeteer/chrome/chrome-121", ["chrome-mac-x64"]],
    ["/Users/test/.cache/puppeteer/chrome/chrome-121/chrome-mac-x64", ["Google Chrome for Testing.app"]],
    ["/Users/test/.cache/puppeteer/chrome/chrome-121/chrome-mac-x64/Google Chrome for Testing.app", ["Contents"]],
    ["/Users/test/.cache/puppeteer/chrome/chrome-121/chrome-mac-x64/Google Chrome for Testing.app/Contents", ["MacOS"]],
    ["/Users/test/.cache/puppeteer/chrome/chrome-121/chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS", ["Google Chrome for Testing"]],
  ]));
  const exists = makeExists(new Set([
    "/Users/test/.cache/puppeteer/chrome/chrome-121/chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  ]));
  const result = findChrome({
    env: {},
    platform: "darwin",
    exists,
    homedir: () => "/Users/test",
    readdir,
    arch: "x64",
  });
  assert.equal(result, "/Users/test/.cache/puppeteer/chrome/chrome-121/chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
});

test("darwin puppeteer cache arm64", () => {
  const readdir = makeReaddir(new Map([
    ["/Users/test/.cache/puppeteer/chrome", ["chrome-121"]],
    ["/Users/test/.cache/puppeteer/chrome/chrome-121", ["chrome-mac-arm64"]],
    ["/Users/test/.cache/puppeteer/chrome/chrome-121/chrome-mac-arm64", ["Google Chrome for Testing.app"]],
    ["/Users/test/.cache/puppeteer/chrome/chrome-121/chrome-mac-arm64/Google Chrome for Testing.app", ["Contents"]],
    ["/Users/test/.cache/puppeteer/chrome/chrome-121/chrome-mac-arm64/Google Chrome for Testing.app/Contents", ["MacOS"]],
    ["/Users/test/.cache/puppeteer/chrome/chrome-121/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS", ["Google Chrome for Testing"]],
  ]));
  const exists = makeExists(new Set([
    "/Users/test/.cache/puppeteer/chrome/chrome-121/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  ]));
  const result = findChrome({
    env: {},
    platform: "darwin",
    exists,
    homedir: () => "/Users/test",
    readdir,
    arch: "arm64",
  });
  assert.equal(result, "/Users/test/.cache/puppeteer/chrome/chrome-121/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing");
});

// Example 5: Win32 PATH lookup
test("win32 PATH lookup finds chrome.exe", () => {
  const exists = makeExists(new Set(["C:\\Program Files\\Chrome\\chrome.exe"]));
  const result = findChrome({
    env: { PATH: "C:\\Windows\\system32;C:\\Program Files\\Chrome" },
    platform: "win32",
    exists,
    homedir: () => "C:\\Users\\test",
    readdir: noopReaddir,
    arch: "x64",
  });
  assert.equal(result, "C:\\Program Files\\Chrome\\chrome.exe");
});

test("win32 PATH lookup finds msedge.exe", () => {
  const exists = makeExists(new Set(["C:\\Program Files\\Edge\\msedge.exe"]));
  const result = findChrome({
    env: { PATH: "C:\\Windows\\system32;C:\\Program Files\\Edge" },
    platform: "win32",
    exists,
    homedir: () => "C:\\Users\\test",
    readdir: noopReaddir,
    arch: "x64",
  });
  assert.equal(result, "C:\\Program Files\\Edge\\msedge.exe");
});

test("win32 PATH uses semicolon separator and path.win32", () => {
  const exists = makeExists(new Set(["C:\\Custom\\Bin\\chrome.exe"]));
  const result = findChrome({
    env: { PATH: "C:\\Windows;C:\\Custom\\Bin" },
    platform: "win32",
    exists,
    homedir: () => "C:\\Users\\test",
    readdir: noopReaddir,
    arch: "x64",
  });
  assert.equal(result, "C:\\Custom\\Bin\\chrome.exe");
});

// Example 6: Order of preference
test("preference order: env var over fixed paths", () => {
  const exists = makeExists(new Set([
    "/custom/chrome",
    "/usr/bin/google-chrome",
  ]));
  const result = findChrome({
    env: { CHROME_PATH: "/custom/chrome" },
    platform: "linux",
    exists,
    homedir: noopHomedir,
    readdir: noopReaddir,
    arch: "x64",
  });
  assert.equal(result, "/custom/chrome");
});

test("preference order: fixed paths over PATH", () => {
  const exists = makeExists(new Set([
    "/usr/bin/google-chrome",
    "/usr/local/bin/google-chrome-stable",
  ]));
  const result = findChrome({
    env: { PATH: "/usr/local/bin" },
    platform: "linux",
    exists,
    homedir: noopHomedir,
    readdir: noopReaddir,
    arch: "x64",
  });
  assert.equal(result, "/usr/bin/google-chrome");
});

test("preference order: PATH over puppeteer cache", () => {
  const readdir = makeReaddir(new Map([
    ["/home/test/.cache/puppeteer/chrome", ["chrome-121"]],
    ["/home/test/.cache/puppeteer/chrome/chrome-121", ["chrome-linux64"]],
    ["/home/test/.cache/puppeteer/chrome/chrome-121/chrome-linux64", ["chrome"]],
  ]));
  const exists = makeExists(new Set([
    "/usr/local/bin/chromium",
    "/home/test/.cache/puppeteer/chrome/chrome-121/chrome-linux64/chrome",
  ]));
  const result = findChrome({
    env: { PATH: "/usr/local/bin" },
    platform: "linux",
    exists,
    homedir: () => "/home/test",
    readdir,
    arch: "x64",
  });
  assert.equal(result, "/usr/local/bin/chromium");
});

// Callers with no arguments must keep working
test("findChrome() with no arguments returns undefined when nothing exists (does not throw)", () => {
  // This uses real process.env, process.platform, etc.
  // Just verify it doesn't throw and returns something valid
  const result = findChrome();
  assert.ok(result === undefined || typeof result === "string");
});

// Edge cases
test("readdir throwing is treated as empty directory", () => {
  const readdir = () => { throw new Error("ENOENT"); };
  const exists = makeExists(new Set([]));
  const result = findChrome({
    env: {},
    platform: "linux",
    exists,
    homedir: () => "/home/test",
    readdir,
    arch: "x64",
  });
  assert.equal(result, undefined);
});

test("puppeteer cache missing directory returns undefined", () => {
  const readdir = makeReaddir(new Map([]));
  const exists = makeExists(new Set([]));
  const result = findChrome({
    env: {},
    platform: "linux",
    exists,
    homedir: () => "/home/test",
    readdir,
    arch: "x64",
  });
  assert.equal(result, undefined);
});

test("darwin fixed paths unchanged", () => {
  const exists = makeExists(new Set(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]));
  const result = findChrome({
    env: {},
    platform: "darwin",
    exists,
    homedir: noopHomedir,
    readdir: noopReaddir,
    arch: "x64",
  });
  assert.equal(result, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
});

test("win32 fixed paths unchanged", () => {
  const exists = makeExists(new Set(["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"]));
  const result = findChrome({
    env: {},
    platform: "win32",
    exists,
    homedir: () => "C:\\Users\\test",
    readdir: noopReaddir,
    arch: "x64",
  });
  assert.equal(result, "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe");
});

test("linux honors PUPPETEER_CACHE_DIR", () => {
  const result = findChrome({
    platform: "linux",
    env: { PUPPETEER_CACHE_DIR: "/c" },
    readdir: makeReaddir(new Map([["/c/chrome", ["130.0"]]])),
    exists: makeExists(new Set(["/c/chrome/130.0/chrome-linux64/chrome"])),
  });
  assert.equal(result, "/c/chrome/130.0/chrome-linux64/chrome");
});

test("win32 uses USERPROFILE without probing the AppData cache", () => {
  const base = "C:\\Users\\x\\.cache\\puppeteer\\chrome";
  const expected = base + "\\130.0\\chrome-win64\\chrome.exe";
  const probes = [];
  const result = findChrome({
    platform: "win32",
    env: { USERPROFILE: "C:\\Users\\x" },
    readdir(dir) {
      probes.push(dir);
      return dir === base ? ["130.0"] : [];
    },
    exists(file) {
      probes.push(file);
      return file === expected;
    },
  });
  assert.equal(result, expected);
  assert.deepEqual(probes.filter(p => /AppData\\Local\\puppeteer/i.test(p)), []);
});

for (const arch of ["arm64", "x64"]) {
  test("darwin selects cached 130.0 for " + arch, () => {
    const base = "/Users/x/.cache/puppeteer/chrome";
    const prefix = base + "/130.0/chrome-mac-";
    const exe = "/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
    const result = findChrome({
      platform: "darwin",
      arch,
      env: { HOME: "/Users/x" },
      readdir: makeReaddir(new Map([[base, ["130.0"]]])),
      exists: makeExists(new Set([prefix + "arm64" + exe, prefix + "x64" + exe])),
    });
    assert.equal(result, prefix + arch + exe);
  });
}

test("cache skips missing executables in descending string order", () => {
  const probes = [];
  const result = findChrome({
    platform: "linux",
    env: { HOME: "/x" },
    readdir: () => ["129", "131", "130"],
    exists(file) {
      if (file.startsWith("/x/")) probes.push(file);
      return file === "/x/.cache/puppeteer/chrome/130/chrome-linux64/chrome";
    },
  });
  assert.equal(result, "/x/.cache/puppeteer/chrome/130/chrome-linux64/chrome");
  assert.deepEqual(probes, [
    "/x/.cache/puppeteer/chrome/131/chrome-linux64/chrome",
    "/x/.cache/puppeteer/chrome/130/chrome-linux64/chrome",
  ]);
});
