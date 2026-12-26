export function nodeVersionSupported(version = process.versions.node) {
  const [major, minor] = String(version).split(".").map(Number);
  return major > 22 || (major === 22 && minor >= 13);
}
