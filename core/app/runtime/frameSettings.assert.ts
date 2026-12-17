/**
 * Run: npx tsx core/app/runtime/frameSettings.assert.ts
 */
import { frameSettingsFrom, frameSettingsValues } from "./frameSettings";

function eq(actual: unknown, expected: unknown, message: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${message}: got ${JSON.stringify(actual)}`);
  }
}

const clock = frameSettingsFrom(
  {
    locale: { type: "select", label: "Language", default: "de-DE", options: [{ value: "de-DE", label: "Deutsch" }] },
    hour12: { type: "boolean", label: "12-hour clock", default: false },
    bad: { type: "html", label: "x" },
    room: { type: "select", label: "Room", source: { provider: "tado", query: "rooms" } },
  },
  { locale: "en-US", hour12: true, bad: 1, extra: { nested: true } },
);
eq(Object.keys(clock?.schema ?? {}), ["locale", "hour12"], "unknown types and provider selects are dropped");
eq(clock?.values, { locale: "en-US", hour12: true }, "only declared primitive values are kept");
eq(frameSettingsFrom({}, {}), null, "no fields, no settings");
eq(frameSettingsFrom("nope", {}), null, "a non-object is refused");
eq(
  frameSettingsValues(clock!, { locale: "de-DE", hour12: false, other: "x", nested: { a: 1 } }),
  { locale: "de-DE", hour12: false },
  "saved values go back limited to declared keys",
);
console.log("frameSettings.assert.ts: ok");
