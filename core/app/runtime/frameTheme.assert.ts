/**
 * Run: npx tsx core/app/runtime/frameTheme.assert.ts
 *
 * Runtime frames apply the host's tokens in frameGestures.js, a plain script
 * the host serves into every package; contract frames apply them through their
 * guest. Both must accept the same names, or a token reaches one format and
 * silently not the other.
 */
// @ts-expect-error node:fs; the app tsconfig is browser-only (tsx runs this file).
import { readFileSync } from "node:fs";
import { SANDBOX_THEME_TOKENS } from "../../../sdk/extension/contract/sandbox-guest";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const script = readFileSync(new URL("./frameGestures.js", import.meta.url), "utf8");
const list = /var TOKENS = \[([\s\S]*?)\];/.exec(script);
assert(list, "frameGestures.js declares its token list");
const tokens = [...list[1].matchAll(/"(--[a-z-]+)"/g)].map((m) => m[1]);
assert(
  JSON.stringify([...tokens].sort()) === JSON.stringify([...SANDBOX_THEME_TOKENS].sort()),
  `frameGestures.js tokens ${tokens.join(", ")} match SANDBOX_THEME_TOKENS`,
);
assert(script.includes('event.source !== parent'), "only the parent may set the theme");
assert(script.includes('"kavibay.ext.theme"'), "the message type is the one RuntimeExtensionFrame posts");

const frame = readFileSync(new URL("./RuntimeExtensionFrame.vue", import.meta.url), "utf8");
assert(frame.includes('type: "kavibay.ext.theme"'), "RuntimeExtensionFrame posts the theme");

console.log("frameTheme.assert.ts: ok");
