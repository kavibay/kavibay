/**
 * "Customize…" on a built-in widget: what the Widget Wizard is told so that it
 * rebuilds the built-in as a sandboxed package the person can then change.
 *
 * Pure on purpose (no glob, no registry), so `customizeBuiltin.assert.ts` runs
 * under plain tsx. The Vite-only half that reads the source files is
 * `customizeBuiltinSource.ts`.
 *
 * The copy is an ordinary package: same sandbox, same consent dialog as any
 * widget made in the Wizard. A built-in without accounts becomes a runtime
 * package; one that reads a connected account (`requires.providers`) becomes a
 * contract package, the only format that can ask for providers. What the
 * built-in could do through host capabilities the copy can only do where its
 * format has an equivalent, which is why some built-ins cannot be customized.
 */

import type { BuiltinCustomizeFacts } from "../extension-host/cockpit";
import { isReplaceableBuiltin } from "./builtinOverride";

/**
 * Built-in capabilities a runtime package has a counterpart for, and which.
 * Anything not listed here has none, and a copy could not keep that feature.
 */
export const SANDBOX_EQUIVALENTS: Readonly<Record<string, string>> = {
  // Ringing at a set time with the widget hidden: `background.pop` + `kavibay.pop()`.
  alarm: "the background.pop permission and kavibay.pop()",
  // Host-listed keyless HTTP: a declared endpoint in api.json.
  http: "declared endpoints in api.json (network.declared)",
  // Copying text: the host writes the clipboard for the frame. Write only; a
  // copy cannot read the clipboard history.
  clipboard: "the clipboard.write permission and kavibay.clipboard.write(text)",
  // Https links in the browser: plain <a href>, window.open or kavibay.openExternal.
  openExternal: "the open.external permission and kavibay.openExternal(url) (https only)",
};

/**
 * The same for a contract package (the format of copies that use accounts).
 * It has `api.json` too, but nothing that rings with the widget hidden.
 */
export const CONTRACT_EQUIVALENTS: Readonly<Record<string, string>> = {
  http: "declared endpoints in api.json, called with ctx.endpoint()",
  // Links to the providers' own sites (`linkHosts`); the host checks the host.
  openExternal: "ctx.openExternal.open(url) or a plain <a href>, for https links to the providers' own sites",
};

/** Which package format a copy of `facts` is built in. */
export function copyFormatFor(facts: BuiltinCustomizeFacts): "runtime" | "contract" {
  return facts.providers.length > 0 ? "contract" : "runtime";
}

function equivalentsFor(facts: BuiltinCustomizeFacts): Readonly<Record<string, string>> {
  return copyFormatFor(facts) === "contract" ? CONTRACT_EQUIVALENTS : SANDBOX_EQUIVALENTS;
}

/**
 * Built-ins whose capability list looks sandbox-safe but which use something a
 * sandboxed copy cannot reach (bundled audio files, playing while hidden).
 */
const UNCOPYABLE_BUILTINS: Readonly<Record<string, string>> = {
  moodist: "A customized copy cannot play the bundled sounds or keep playing while hidden.",
};

/** Why `facts` cannot be customized, in a sentence for the person, or null. */
export function customizeBlocker(
  catalogId: string,
  facts: BuiltinCustomizeFacts | undefined,
): string | null {
  if (!isReplaceableBuiltin(catalogId)) return "This widget is part of Kavibay itself.";
  if (!facts) return "This is not a built-in widget.";
  const uncopyable = UNCOPYABLE_BUILTINS[catalogId];
  if (uncopyable) return uncopyable;
  const equivalents = equivalentsFor(facts);
  const missing = facts.capabilities.filter((name) => !(name in equivalents));
  if (missing.length > 0) {
    if (copyFormatFor(facts) === "contract" && missing.every((name) => name in SANDBOX_EQUIVALENTS)) {
      return `A customized copy that uses a connected account could not use ${missing.join(", ")}.`;
    }
    return `A customized copy could not use ${missing.join(", ")}, which only built-in widgets may.`;
  }
  return null;
}

/** One source file of a built-in, path relative to `extensions/`. */
export interface SourceFile {
  path: string;
  text: string;
}

/** Which files of a built-in's folder the model is shown. */
export function isCustomizeSourcePath(path: string): boolean {
  if (/\.assert\.(ts|mts|mjs)$/.test(path)) return false;
  if (/\/i18n\//.test(path)) return false;
  return /\.(ts|vue|json|css)$/.test(path);
}

/** Total characters of source sent with the request; the rest is cut. */
export const SOURCE_BUDGET_CHARS = 120_000;

/** The id the copy is asked to use: `<builtin>-custom`, kept a valid package id. */
export function customPackageIdFor(catalogId: string): string {
  return `${catalogId}-custom`.slice(0, 64);
}

/** What the Wizard shows in its composer and what it sends along unseen. */
export interface CustomizeStarter {
  /** Editable request in the composer; the person may add their changes. */
  prompt: string;
  /** Sent with the first turn only, after the person's text. Never shown. */
  context: string;
  /** The built-in's title, for the Wizard's "Customizing …" bar. */
  title: string;
  /**
   * A copy shipped ready-made in `builtin-copies/<id>/`: the Wizard opens it
   * as a draft at once and the model is only asked for changes. `prompt` is
   * empty then and `context` holds only the rules a copy must keep.
   */
  readyCopy?: ReadyCopy;
}

/** A ready-made copy's package, file paths relative to the package root. */
export interface ReadyCopy {
  packageId: string;
  files: { path: string; contents: string }[];
}

/**
 * The ready-made copy, when it is one for this built-in at this version.
 *
 * A copy whose `basedOn` names an older version is left out rather than
 * offered: it would start life as "Original updated". The check script keeps
 * that from shipping; this keeps a stale one from being used if it did.
 */
export function usableReadyCopy(
  builtin: { id: string; version: string },
  files: readonly { path: string; contents: string }[],
): ReadyCopy | null {
  const manifestFile = files.find((file) => file.path === "manifest.json");
  if (!manifestFile) return null;
  let manifest: { id?: unknown; name?: unknown; basedOn?: { builtin?: unknown; version?: unknown } };
  try {
    manifest = JSON.parse(manifestFile.contents);
  } catch {
    return null;
  }
  // Runtime packages are named by `id`, contract packages by `name`.
  const packageId = typeof manifest.id === "string" ? manifest.id : manifest.name;
  if (typeof packageId !== "string" || !packageId) return null;
  if (manifest.basedOn?.builtin !== builtin.id || manifest.basedOn?.version !== builtin.version) {
    return null;
  }
  return { packageId, files: files.map((file) => ({ ...file })) };
}

/** What change turns on a ready-made copy are told; the copy itself is in the files. */
export function composeCopyRules(builtin: { id: string; title: string; version: string }): string {
  return [
    `[This package is a customized copy of the built-in widget "${builtin.title}" (catalog id \`${builtin.id}\`)]`,
    "",
    "Change it as the person asks. Keep these, the host relies on them:",
    `- "basedOn": { "builtin": "${builtin.id}", "version": "${builtin.version}" } in manifest.json, unchanged.`,
    "- The package id (`id`, or `name` in a contract package), and the permissions or providers it declares.",
    "- The `fromBuiltin` handling on first load and the stored shape, so existing cards keep their data and settings.",
  ].join("\n");
}

/**
 * The starter for customizing one built-in.
 *
 * The context pins what the host relies on: the `basedOn` it checks, the
 * format (`copyFormatFor`), and the `fromBuiltin` envelope
 * `seedCopyFromBuiltin` writes, so the copy picks up the card's data.
 */
export function composeCustomizeStarter(
  builtin: { id: string; title: string; version: string },
  facts: BuiltinCustomizeFacts,
  files: readonly SourceFile[],
  budget = SOURCE_BUDGET_CHARS,
  /**
   * The `basedOn.version` of an existing copy, when the original has moved on
   * and the person asked to bring its changes over ("Update in Wizard").
   */
  updateFrom?: string,
): CustomizeStarter {
  const packageId = customPackageIdFor(builtin.id);
  const format = copyFormatFor(facts);
  const table = equivalentsFor(facts);
  const equivalents = facts.capabilities
    .filter((name) => name in table)
    .map((name) => `- \`${name}\` → ${table[name]}`);

  const sources: string[] = [];
  let used = 0;
  let omitted = 0;
  for (const file of files) {
    if (used + file.text.length > budget) {
      omitted += 1;
      continue;
    }
    used += file.text.length;
    sources.push(`--- extensions/${file.path} ---\n${file.text}`);
  }

  if (updateFrom !== undefined) {
    return {
      prompt: `The built-in ${builtin.title} was updated (${updateFrom} → ${builtin.version}). Bring its changes into this copy and keep my customizations.`,
      context: [
        `[Update a customized copy of built-in widget "${builtin.title}" (catalog id \`${builtin.id}\`) from version ${updateFrom} to ${builtin.version}]`,
        "",
        "The files above are the person's customized copy. Below is the original's current source. Carry over what changed in the original that the copy does not have yet, without undoing the person's customizations. Keep the package id and format.",
        "",
        `- Set "basedOn": { "builtin": "${builtin.id}", "version": "${builtin.version}" } in manifest.json.`,
        "- Keep reading `fromBuiltin` as before; storage of existing cards must keep working.",
        ...(format === "contract"
          ? [`- Keep requires.providers covering ${facts.providers.map((id) => `\`${id}\``).join(", ")} and the configuration field names.`]
          : []),
        ...(equivalents.length > 0
          ? ["- The original uses host capabilities; use their sandbox equivalents:", ...equivalents]
          : []),
        "",
        "The original's current source (Vue + TypeScript, for reference only):",
        "",
        ...sources,
        ...(omitted > 0 ? ["", `(${omitted} more file(s) left out for length.)`] : []),
      ].join("\n"),
      title: builtin.title,
    };
  }

  const formatRules =
    format === "contract"
      ? [
          "Rebuild this built-in Kavibay widget as a contract package (manifest `widget` with `requires.providers`, see the contract-package docs) so the person can change it. It reads a connected account, which only the contract format can. Unless they asked for changes above, it should look and behave like the original.",
          "",
          "Requirements the host checks:",
          `- Package name \`${packageId}\` (folder name = manifest name), a display name that says it is the customized ${builtin.title}.`,
          `- In manifest.json, at the top level, exactly: "basedOn": { "builtin": "${builtin.id}", "version": "${builtin.version}" }`,
          `- \`widget.requires.providers\` lists the same providers as the original: ${facts.providers.map((id) => `\`${id}\``).join(", ")}, with the queries the original's source uses.`,
          "- The original's settings become `widget.configuration` fields with the same names, so each card keeps its settings (they are carried over as they are).",
          "- On first load `await ctx.data.get(\"fromBuiltin\")` may hold `{ \"builtin\", \"version\", \"data\": { <ctx.data key>: value }, \"config\": { <setting>: value }, \"shared\": { <ctx.sharedData key>: value } (optional) }`: the original widget's data for this card. Read it into your own `ctx.data` keys, then `ctx.data.delete(\"fromBuiltin\")`.",
        ]
      : [
          "Rebuild this built-in Kavibay widget as a runtime package (the HTML/JS format, not the contract format) so the person can change it. Unless they asked for changes above, it should look and behave like the original.",
          "",
          "Requirements the host checks:",
          `- Package id \`${packageId}\` (folder name = manifest.id), a display name that says it is the customized ${builtin.title}.`,
          `- In manifest.json, exactly: "basedOn": { "builtin": "${builtin.id}", "version": "${builtin.version}" }`,
          "- Declare `storage.instance`. On first load the card's storage may hold `{ \"fromBuiltin\": { \"builtin\", \"version\", \"data\": { <ctx.data key>: value }, \"config\": { <setting>: value }, \"shared\": { <ctx.sharedData key>: value } (optional) } }`: the original widget's data for this card. Read it into your own state, then save your own shape (without `fromBuiltin`).",
        ];
  const context = [
    `[Customize built-in widget "${builtin.title}" (catalog id \`${builtin.id}\`, version ${builtin.version})]`,
    "",
    ...formatRules,
    ...(equivalents.length > 0
      ? ["- The original uses host capabilities; use their equivalents:", ...equivalents]
      : []),
    ...(format === "runtime"
      ? ["- The original's `configuration` fields are declared with kavibay.settings.define (same keys, labels, defaults and options) and applied in kavibay.settings.onChange, saved with kavibay.storage. The host shows them in the card menu's Settings popover, like the original's. No settings view, gear or settings button inside the widget."]
      : []),
    "",
    "The original's source (Vue + TypeScript, for reference only; it does not run in the sandbox):",
    "",
    ...sources,
    ...(omitted > 0 ? ["", `(${omitted} more file(s) left out for length.)`] : []),
  ].join("\n");

  return {
    prompt: `Make an editable copy of the built-in ${builtin.title} widget. Keep it looking and working like the original for now.`,
    context,
    title: builtin.title,
  };
}
