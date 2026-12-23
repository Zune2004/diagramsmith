import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CLI = path.resolve("skills/diagramsmith/tools/diagram.mjs");
const SPEC_DIR = "skills/diagramsmith/tools/examples";
const GALLERY_DIR = "docs/gallery";

const specs = [
  { name: "k8s-deploy", file: "k8s-deploy.json", title: "Kubernetes deployment" },
  { name: "etl-pipeline", file: "etl-pipeline.json", title: "ETL pipeline" },
  { name: "incident-response", file: "incident-response.json", title: "Incident response" }
];

for (const spec of specs) {
  test(`gallery: builds ${spec.name} interactive page`, () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `ds-gallery-${spec.name}-`));
    const outHtml = path.join(tmp, `${spec.name}.html`);
    try {
      const r = spawnSync(
        process.execPath,
        [CLI, "interactive", path.join(SPEC_DIR, spec.file), "-o", outHtml],
        { encoding: "utf8", timeout: 240000 }
      );
      assert.equal(r.status, 0, `${spec.name} build failed: ${r.stderr}\nstdout: ${r.stdout}`);
      assert.ok(r.stdout.includes("self-test OK"), `${spec.name}: expected "self-test OK" in stdout, got: ${r.stdout}`);
      assert.ok(fs.existsSync(outHtml), `${spec.name}: output HTML not found`);
      const stats = fs.statSync(outHtml);
      assert.ok(stats.size < 400 * 1024, `${spec.name}: HTML size ${stats.size} bytes exceeds 400 KB limit`);
      if (process.env.BUILD_GALLERY === "1") {
        fs.mkdirSync(GALLERY_DIR, { recursive: true });
        const dest = path.join(GALLERY_DIR, `${spec.name}.html`);
        fs.copyFileSync(outHtml, dest);
        assert.ok(fs.existsSync(dest), `${spec.name}: gallery copy not found at ${dest}`);
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
}

test("gallery: index.html links all three spec pages", () => {
  const indexPath = path.join(GALLERY_DIR, "index.html");
  assert.ok(fs.existsSync(indexPath), "docs/gallery/index.html must exist");
  const html = fs.readFileSync(indexPath, "utf8");
  for (const spec of specs) {
    const expectedLink = `./${spec.name}.html`;
    assert.ok(html.includes(expectedLink), `index.html missing link to ${expectedLink}`);
  }
});