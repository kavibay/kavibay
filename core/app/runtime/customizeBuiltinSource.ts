/**
 * The Vite-only half of "Customize…": reads a built-in's source and builds the
 * Wizard's starter (see `customizeBuiltin.ts` for the pure half).
 *
 * Lazy on purpose. The source of every bundled widget as text is a lot of
 * bytes, and only someone who clicks "Customize…" needs one folder of it, so
 * nothing here is on the start-up path.
 */

import { getExtension } from "../extensions/registry";
import { builtinCustomizeFacts } from "../extension-host/cockpit";
import {
  composeCopyRules,
  composeCustomizeStarter,
  customizeBlocker,
  usableReadyCopy,
  isCustomizeSourcePath,
  type CustomizeStarter,
  type SourceFile,
} from "./customizeBuiltin";

const sourceModules = import.meta.glob("/extensions/*/**/*.{ts,vue,json,css}", {
  query: "?raw",
  import: "default",
}) as Record<string, () => Promise<string>>;

/** Ready-made copies (`builtin-copies/<catalog id>/`), as text. */
const readyCopyModules = import.meta.glob("/builtin-copies/*/**/*.{json,html,js,css,svg}", {
  query: "?raw",
  import: "default",
}) as Record<string, () => Promise<string>>;

async function loadReadyCopyFiles(catalogId: string): Promise<{ path: string; contents: string }[]> {
  const prefix = `/builtin-copies/${catalogId}/`;
  const paths = Object.keys(readyCopyModules).filter((path) => path.startsWith(prefix)).sort();
  return Promise.all(
    paths.map(async (path) => ({
      path: path.slice(prefix.length),
      contents: await readyCopyModules[path]!(),
    })),
  );
}

/** The customizable files of one extension folder, sorted by path. */
async function loadSourceFiles(folder: string): Promise<SourceFile[]> {
  const prefix = `/extensions/${folder}/`;
  const paths = Object.keys(sourceModules)
    .filter((path) => path.startsWith(prefix))
    .map((path) => path.slice("/extensions/".length))
    .filter(isCustomizeSourcePath)
    .sort((a, b) => {
      // The manifest and the widget definition first: they say what it is.
      const rank = (path: string) =>
        path.endsWith("manifest.json") ? 0 : path.includes("/widgets/") ? 1 : 2;
      return rank(a) - rank(b) || a.localeCompare(b);
    });
  return Promise.all(
    paths.map(async (path) => ({ path, text: await sourceModules[`/extensions/${path}`]!() })),
  );
}

/** Why a built-in cannot be customized, or null when it can. */
export function builtinCustomizeBlocker(catalogId: string): string | null {
  return customizeBlocker(catalogId, builtinCustomizeFacts(catalogId));
}

/**
 * The Wizard starter for one built-in, or null when it cannot be customized.
 * With `updateFrom` (an existing copy's `basedOn.version`) it asks to bring the
 * original's newer changes into that copy instead of making a new one.
 */
export async function builtinCustomizeStarter(
  catalogId: string,
  updateFrom?: string,
): Promise<CustomizeStarter | null> {
  const facts = builtinCustomizeFacts(catalogId);
  const extension = getExtension(catalogId);
  if (!facts || !extension || customizeBlocker(catalogId, facts) !== null) return null;
  const builtin = { id: catalogId, title: extension.title, version: facts.version };
  if (updateFrom === undefined) {
    const readyCopy = usableReadyCopy(builtin, await loadReadyCopyFiles(catalogId));
    if (readyCopy) {
      return { prompt: "", context: composeCopyRules(builtin), title: builtin.title, readyCopy };
    }
  }
  const files = await loadSourceFiles(facts.folder);
  return composeCustomizeStarter(
    { id: catalogId, title: extension.title, version: facts.version },
    facts,
    files,
    undefined,
    updateFrom,
  );
}
