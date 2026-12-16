// @ts-nocheck — node:assert/node:fs; the app tsconfig is browser-only.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WIZARD_TEMPLATES } from "./wizardTemplates";

const here = dirname(fileURLToPath(import.meta.url));
const templatesDir = join(here, "templates");
// The palette, as docs/DESIGN.md lists it (widgetAppearance.assert.ts keeps that table honest).
const design = readFileSync(join(here, "..", "..", "docs", "DESIGN.md"), "utf8");

const folders = readdirSync(templatesDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
assert.deepEqual(
  [...folders].sort(),
  WIZARD_TEMPLATES.map((t) => t.id).sort(),
  "every template folder is in the gallery, and every gallery entry has a folder",
);

for (const template of WIZARD_TEMPLATES) {
  const dir = join(templatesDir, template.id);
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  assert.equal(manifest.id, template.id, `${template.id}: manifest id is the folder name`);
  assert.deepEqual(manifest.permissions, ["storage.instance"], `${template.id}: storage only, so it needs no consent`);
  assert.ok(existsSync(join(dir, manifest.ui.entry)), `${template.id}: entry exists`);
  assert.equal(manifest.ui.appearance.background, template.background, `${template.id}: gallery tone = card tone`);
  assert.equal(manifest.ui.appearance.accent, template.accent, `${template.id}: gallery accent = card accent`);
  const row = new RegExp(`\\| \`${template.background}\` \\| \`([^\`]+)\` \\| \`${template.accent}\` \\|`);
  const match = design.match(row);
  assert.ok(match, `${template.id}: ${template.background}/${template.accent} is a row of DESIGN.md's Tones`);
  assert.equal(match![1], template.ink, `${template.id}: ink matches DESIGN.md`);
  const html = readFileSync(join(dir, manifest.ui.entry), "utf8");
  assert.ok(!/<script>(?!\s*<\/script>)/.test(html) && !/<script>[^<]/.test(html), `${template.id}: no inline script`);
  assert.ok(!/\son[a-z]+=/.test(html), `${template.id}: no inline event handlers`);
  assert.ok(html.includes('src="@kavibay/runtime.js"'), `${template.id}: loads the runtime`);
  const js = readFileSync(join(dir, "ui", "app.js"), "utf8");
  assert.ok(js.includes("kavibay.storage.get()"), `${template.id}: restores its state`);
}
console.log("wizardTemplates asserts passed");
