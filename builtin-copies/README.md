# Ready-made copies of built-in widgets

"Customize…" on a built-in's card opens the copy in this folder right away,
as a Wizard draft, instead of asking the model to rebuild the built-in. The
model is only used for the changes the person asks for afterwards. Built-ins
without a folder here fall back to the model-made copy.

Each folder is named after the built-in's catalog id and holds a complete
package in the built-in's copy format: a runtime package (see
`docs/runtime-packages.md`), or a contract package for built-ins that read a
connected account (`docs/contract-packages.md`; calendar, github-actions,
tado, weather):

- `manifest.json` with `"id": "<builtin>-custom"` (contract: `"name"`) and
  `"basedOn": { "builtin": "<builtin>", "version": "<the built-in's version>" }`.
  `scripts/builtinVersions.assert.mjs` fails when that version no longer
  matches the built-in's, so a copy is updated together with its original.
- It must look and behave like the original, read the original's data from
  the `fromBuiltin` envelope on first load (see `seedCopyFromBuiltin`;
  `shared` holds the built-in's `ctx.sharedData`), and keep the original's
  settings as controls inside the widget (contract copies keep them as
  `widget.configuration` with the same field names).
