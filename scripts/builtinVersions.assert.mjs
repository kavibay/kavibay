/**
 * A built-in widget that changes must say so in its version.
 *
 * Customized copies record the version of the built-in they were made from
 * (`basedOn.version`), and the host tells the person "Original updated" when
 * the shipping version differs. That only works if a change to a widget bumps
 * `version` in its `manifest.json` — so this check fails when an extension's
 * source differs from `extensions/versions.lock.json` while its version does not.
 *
 *   node scripts/builtinVersions.assert.mjs            check (run by test:assert)
 *   node scripts/builtinVersions.assert.mjs --update   after bumping, record it
 *
 * Text files are hashed with CRLF folded to LF, so a Windows checkout and a
 * Linux one agree. Assert files and READMEs are left out: they change what is
 * tested or said about a widget, not what a copy was made from.
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const extensionsDir = join(repoRoot, "extensions");
const lockPath = join(extensionsDir, "versions.lock.json");
const TEXT = /\.(ts|vue|json|css|js|mjs|html|svg)$/;

function files(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files(path, out);
    else if (TEXT.test(entry.name) && !/\.assert\./.test(entry.name)) out.push(path);
  }
  return out;
}

/** Hash of one extension folder's source, independent of line endings and OS. */
function folderHash(folder) {
  const hash = createHash("sha256");
  const root = join(extensionsDir, folder);
  for (const path of files(root).sort()) {
    hash.update(relative(root, path).split(sep).join("/"));
    hash.update("\0");
    hash.update(readFileSync(path, "utf8").replace(/\r\n/g, "\n"));
    hash.update("\0");
  }
  return hash.digest("hex").slice(0, 16);
}

function current() {
  const out = {};
  for (const entry of readdirSync(extensionsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifest = join(extensionsDir, entry.name, "manifest.json");
    if (!existsSync(manifest)) continue;
    const { version } = JSON.parse(readFileSync(manifest, "utf8"));
    out[entry.name] = { version: String(version), hash: folderHash(entry.name) };
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

const now = current();

if (process.argv.includes("--update")) {
  writeFileSync(lockPath, `${JSON.stringify(now, null, 2)}\n`);
  console.log(`builtinVersions: recorded ${Object.keys(now).length} extensions`);
  process.exit(0);
}

if (!existsSync(lockPath)) {
  console.error("builtinVersions: extensions/versions.lock.json is missing; run with --update");
  process.exit(1);
}

const locked = JSON.parse(readFileSync(lockPath, "utf8"));
const problems = [];
for (const [folder, { version, hash }] of Object.entries(now)) {
  const before = locked[folder];
  if (!before) {
    problems.push(`${folder}: new extension, not in the lock — run with --update`);
  } else if (before.hash !== hash && before.version === version) {
    problems.push(`${folder}: source changed but version is still ${version} — bump manifest.json, then --update`);
  } else if (before.hash !== hash || before.version !== version) {
    problems.push(`${folder}: version ${before.version} → ${version} not recorded — run with --update`);
  }
}
for (const folder of Object.keys(locked)) {
  if (!(folder in now)) problems.push(`${folder}: removed — run with --update`);
}

/**
 * Ready-made copies (`builtin-copies/<catalog id>/`) are made from one version
 * of their built-in. When the built-in's version moves, its copy has to be
 * brought along, or "Customize…" falls back to the slow model-made copy.
 */
const copiesDir = join(repoRoot, "builtin-copies");
if (existsSync(copiesDir)) {
  /** Which extension folder ships catalog id `id`: same name, or a widget that `replaces` it. */
  const versionOfBuiltin = (id) => {
    for (const folder of Object.keys(now)) {
      const manifest = JSON.parse(readFileSync(join(extensionsDir, folder, "manifest.json"), "utf8"));
      const widgets = Object.values(manifest.widgets ?? {});
      if (folder === id || widgets.some((widget) => widget?.replaces === id)) return now[folder].version;
    }
    return undefined;
  };
  for (const entry of readdirSync(copiesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifestPath = join(copiesDir, entry.name, "manifest.json");
    if (!existsSync(manifestPath)) {
      problems.push(`builtin-copies/${entry.name}: no manifest.json`);
      continue;
    }
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const builtinVersion = versionOfBuiltin(entry.name);
    if (builtinVersion === undefined) {
      problems.push(`builtin-copies/${entry.name}: no built-in widget "${entry.name}"`);
    } else if (manifest.basedOn?.builtin !== entry.name) {
      problems.push(`builtin-copies/${entry.name}: basedOn.builtin must be "${entry.name}"`);
    } else if (manifest.basedOn?.version !== builtinVersion) {
      problems.push(
        `builtin-copies/${entry.name}: made from ${manifest.basedOn?.version}, built-in is ${builtinVersion} — update the copy and its basedOn.version`,
      );
    }
  }
}

if (problems.length > 0) {
  console.error(`builtinVersions:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log("builtinVersions.assert.mjs: ok");
