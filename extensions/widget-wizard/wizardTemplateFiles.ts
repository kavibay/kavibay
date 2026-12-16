// SPDX-License-Identifier: MIT
import type { GeneratedFile } from "./widgetWizardLogic";

/** The template packages as text; loaded only when one is picked. */
const modules = import.meta.glob("./templates/*/**/*.{json,html,js,css,svg}", {
  query: "?raw",
  import: "default",
}) as Record<string, () => Promise<string>>;

/** Every file of one template, with paths relative to its package root. */
export async function loadTemplateFiles(id: string): Promise<GeneratedFile[]> {
  const prefix = `./templates/${id}/`;
  const paths = Object.keys(modules).filter((path) => path.startsWith(prefix)).sort();
  return Promise.all(
    paths.map(async (path) => ({ path: path.slice(prefix.length), contents: await modules[path]!() })),
  );
}
