/**
 * Run: npx tsx core/app/host/widgetAppearance.assert.ts
 */
import { normalizeCatalogEntry } from "./deskLogic";
import { duplicateInstance, normalizeInstance } from "./layoutLogic";
// @ts-expect-error node:fs; the app tsconfig is browser-only (tsx runs this file).
import { readFileSync } from "node:fs";
import {
  effectiveWidgetAppearance,
  inkFor,
  inkStyle,
  normalizeWidgetAppearance,
  radiusStyle,
  surfaceStyle,
  toneFor,
  WIDGET_PALETTE,
} from "./widgetAppearance";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

assert(normalizeWidgetAppearance(undefined) === undefined, "no appearance stores nothing");
assert(normalizeWidgetAppearance({ blur: "x", background: "red" }) === undefined, "only invalid fields store nothing");

const clampedLook = normalizeWidgetAppearance({ background: "#ABC", opacity: 3, blur: 99, radius: -5 });
assert(clampedLook?.background === "#aabbcc", "short hex expands and lowercases");
assert(clampedLook?.opacity === 1, "opacity clamps to 1");
assert(clampedLook?.blur === 24, "blur clamps to the shared maximum");
assert(clampedLook?.radius === 0, "radius clamps to 0");

const manifest = { background: "#000000", opacity: 1, blur: 0, radius: 16 };
const mine = effectiveWidgetAppearance(manifest, { opacity: 0.4, blur: 12 });
assert(mine.background === "#000000" && mine.radius === 16, "the manifest fills what the instance leaves out");
assert(mine.opacity === 0.4 && mine.blur === 12, "the instance wins where it sets a value");

const glass = surfaceStyle({ background: "#102030", opacity: 0.4, blur: 12 });
assert(glass["--surface-bg-rgb"] === "16, 32, 48", "background becomes the rgb channels");
assert(glass["--surface-alpha"] === "0.4", "opacity becomes the surface alpha");
assert(
  glass["--surface-backdrop-filter"] === "blur(12px) saturate(var(--surface-saturate, 1))",
  "blur keeps the shared saturation lift",
);
assert(surfaceStyle({ blur: 0 })["--surface-backdrop-filter"] === "none", "blur 0 turns the filter off");
assert(surfaceStyle({ shadow: false })["--surface-box-shadow"] === "0 0 transparent", "shadow off drops the drop shadow");
assert(surfaceStyle({ shadow: false })["--surface-top-edge"] === "transparent", "shadow off drops the lit top edge too");
assert(!("--surface-box-shadow" in surfaceStyle({ shadow: true })), "shadow on keeps the shared one");
assert(normalizeWidgetAppearance({ shadow: false })?.shadow === false, "shadow off is stored");
assert(normalizeWidgetAppearance({ shadow: "no" }) === undefined, "a non-boolean shadow is not stored");
assert(Object.keys(surfaceStyle({})).length === 0, "no fields leave the shared look alone");

assert(radiusStyle({ radius: 16 }, "round", false)["--surface-radius"] === "16px", "round corners keep the radius");
assert(
  radiusStyle({ radius: 32 }, "squircle", false)["--surface-radius"] === "17px",
  "a squircle without engine support gets the shallower round arc",
);
assert(Object.keys(radiusStyle({}, "round", true)).length === 0, "no radius keeps the shared one");

const cover = {
  instanceId: "a",
  typeId: "redacted",
  offset: { x: 0, y: 0 },
  appearance: { background: "#224466", opacity: 0.4 },
};
assert(duplicateInstance(cover).appearance?.background === "#224466", "a duplicate keeps its source's look");
assert(duplicateInstance(cover).appearance !== cover.appearance, "a duplicate gets its own copy to change");
assert(normalizeInstance(cover).appearance?.opacity === 0.4, "a saved instance keeps its look");
assert(
  normalizeCatalogEntry({ instanceId: "a", typeId: "redacted", appearance: { blur: -3 } }).appearance?.blur === 0,
  "the catalog stores the look clamped",
);
assert(
  !("appearance" in normalizeCatalogEntry({ instanceId: "a", typeId: "redacted", appearance: {} })),
  "an empty look is not stored",
);

// Solid colours and their ink.
assert(normalizeWidgetAppearance({ accent: "#F2A" })?.accent === "#ff22aa", "an accent is stored like a background");
assert(normalizeWidgetAppearance({ accent: "pink" }) === undefined, "an accent must be hex");
assert(inkFor("#141a33") === "250, 249, 246", "a dark colour takes the light ink");
assert(inkFor("#dcef4c") === "35, 38, 12", "a light colour takes its own colour taken almost to black");
assert(inkFor("#000000") === "250, 249, 246" && inkFor("#ffffff") === "41, 41, 41", "the extremes pick the opposite ink");

const plum = inkStyle({ background: "#4a1442", accent: "#f2a6c9" });
assert(plum["--widget-ink-rgb"] === "250, 249, 246", "a solid card gets an ink");
assert(plum["--widget-accent-rgb"] === "242, 166, 201", "the accent becomes rgb channels");
assert(!("--widget-ink-rgb" in inkStyle({ background: "#4a1442", opacity: 0.3 })), "a faint tint keeps the mode's text");
assert(!("--widget-ink-rgb" in inkStyle({ opacity: 1 })), "no colour of its own, no ink");
assert(Object.keys(inkStyle({})).length === 0, "a card without its own look sets nothing");

const solid = surfaceStyle({ background: "#dcef4c", opacity: 1 });
assert(solid["--surface-border"] === "transparent", "a solid card drops the mode's rim");
assert(solid["--surface-sheen"] === "linear-gradient(transparent, transparent)", "a solid card drops the sheen");
assert(!("--surface-sheen" in surfaceStyle({ background: "#dcef4c", opacity: 0.3 })), "a tint keeps the glass lighting");

// The palette, and the copy of it that packages read in docs/DESIGN.md.
assert(new Set(WIDGET_PALETTE.map((t) => t.id)).size === WIDGET_PALETTE.length, "tone ids are unique");
for (const tone of WIDGET_PALETTE) {
  assert(normalizeWidgetAppearance({ background: tone.background })?.background === tone.background, `${tone.id} is normalized hex`);
  assert(toneFor(tone.background) === tone, `${tone.id} is found by its colour`);
}
assert(toneFor("#123456") === undefined, "a free colour is no tone");

const design = readFileSync(new URL("../../../docs/DESIGN.md", import.meta.url), "utf8");
for (const tone of WIDGET_PALETTE) {
  const row = `| ${tone.name} | \`${tone.background}\` | \`rgb(${inkFor(tone.background)})\` | \`${tone.accent}\` |`;
  assert(design.includes(row), `docs/DESIGN.md lists ${tone.name} as the host draws it: ${row}`);
}

console.log("widgetAppearance.assert.ts: ok");
