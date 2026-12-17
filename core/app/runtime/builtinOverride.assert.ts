/**
 * Run: npx tsx core/app/runtime/builtinOverride.assert.ts
 */
import {
  activeOverrides,
  isReplaceableBuiltin,
  overrideCandidates,
  seedCopyFromBuiltin,
  copyStateInstanceId,
  originalUpdated,
  acknowledgeOriginalVersion,
  acknowledgedOriginalVersion,
} from "./builtinOverride";
import { loadRuntimeInstanceJson, saveRuntimeInstanceJson } from "./runtimeStorage";
import type { RuntimeInstallRecord } from "./runtimeInstallLogic";
import type { ScannedRuntimeExtension } from "./runtimeTypes";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

function row(
  id: string,
  basedOn: string | null,
  extra: Partial<ScannedRuntimeExtension> = {},
): ScannedRuntimeExtension {
  return {
    id,
    name: id,
    version: "1.0.0",
    path: `/custom/${id}`,
    uiEntry: "index.html",
    permissions: [],
    commands: [],
    apiEndpoints: [],
    origin: "custom",
    format: "runtime",
    status: "ready",
    basedOn: basedOn ? { builtin: basedOn, version: "1.0.0" } : null,
    ...extra,
  };
}

function install(
  id: string,
  replacesBuiltin: string | null,
  enabled = true,
): RuntimeInstallRecord {
  return { id, enabled, grantedPermissions: [], replacesBuiltin };
}

const builtins = new Set(["clock", "todo", "gallery", "widget-wizard", "calculator"]);
const context = {
  isBuiltinWidget: (id: string) => builtins.has(id),
  isVisible: (r: ScannedRuntimeExtension) => r.origin === "custom",
};

// --- the happy path ---
{
  const map = activeOverrides([row("my-clock", "clock")], [install("my-clock", "clock")], context);
  assert(map.get("clock") === "my-clock", "an enabled, matching copy stands in");
}

// --- every condition falls back to the built-in ---
{
  const cases: [string, ScannedRuntimeExtension[], RuntimeInstallRecord[]][] = [
    ["not switched on", [row("c", "clock")], [install("c", null)]],
    ["disabled", [row("c", "clock")], [install("c", "clock", false)]],
    ["scan error", [row("c", "clock", { status: "error" })], [install("c", "clock")]],
    ["not visible", [row("c", "clock", { origin: "installed" })], [install("c", "clock")]],
    ["manifest no longer names it", [row("c", "todo")], [install("c", "clock")]],
    ["no basedOn at all", [row("c", null)], [install("c", "clock")]],
    ["package gone", [], [install("c", "clock")]],
    ["unknown built-in", [row("c", "nope")], [install("c", "nope")]],
    ["gallery is core's", [row("c", "gallery")], [install("c", "gallery")]],
    ["wizard is core's", [row("c", "widget-wizard")], [install("c", "widget-wizard")]],
    ["calculator is core's", [row("c", "calculator")], [install("c", "calculator")]],
  ];
  for (const [label, scanned, installs] of cases) {
    assert(activeOverrides(scanned, installs, context).size === 0, `no stand-in: ${label}`);
  }
}

// --- one stand-in per built-in, first record wins ---
{
  const map = activeOverrides(
    [row("a", "clock"), row("b", "clock")],
    [install("a", "clock"), install("b", "clock")],
    context,
  );
  assert(map.size === 1 && map.get("clock") === "a", "one stand-in per built-in");
}

assert(!isReplaceableBuiltin("gallery") && isReplaceableBuiltin("clock"), "replaceable set");

// --- candidates: enabled, ready, based on it ---
{
  const candidates = overrideCandidates(
    "clock",
    [row("a", "clock"), row("b", "clock"), row("c", "todo"), row("d", "clock", { status: "error" })],
    [install("a", null), install("b", null, false), install("c", null), install("d", null)],
  );
  assert(
    JSON.stringify(candidates.map((c) => c.id)) === JSON.stringify(["a"]),
    "only enabled, ready copies of that built-in",
  );
}

// --- seeding a copy with the built-in's data ---
class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(key: string) { return this.map.get(key) ?? null; }
  key(index: number) { return [...this.map.keys()][index] ?? null; }
  removeItem(key: string) { this.map.delete(key); }
  setItem(key: string, value: string) { this.map.set(key, value); }
}
{
  const storage = new MemoryStorage();
  storage.setItem("kavibay:widget-data:inst-1\0items", JSON.stringify(["milk"]));
  storage.setItem("kavibay:widget-data:inst-1\0broken", "{not json");
  storage.setItem("kavibay:widget-data:inst-2\0items", JSON.stringify(["other card"]));
  storage.setItem("kavibay:widget-config:inst-1", JSON.stringify({ showSeconds: false }));
  const before = storage.getItem("kavibay:widget-data:inst-1\0items");

  const wrote = seedCopyFromBuiltin("my-todo", { id: "todo", version: "1.2.0" }, "inst-1", storage);
  assert(wrote, "a card with built-in data is seeded");
  const seeded = loadRuntimeInstanceJson("my-todo", "inst-1", storage) as {
    fromBuiltin: { builtin: string; version: string; data: Record<string, unknown>; config: Record<string, unknown> };
  };
  assert(seeded.fromBuiltin.builtin === "todo" && seeded.fromBuiltin.version === "1.2.0", "envelope names its source");
  assert(JSON.stringify(seeded.fromBuiltin.data) === JSON.stringify({ items: ["milk"] }), "only this card's parseable cells");
  assert(seeded.fromBuiltin.config.showSeconds === false, "settings come along");
  assert(storage.getItem("kavibay:widget-data:inst-1\0items") === before, "the original is untouched");

  // Second activation: the copy's own state wins, nothing is overwritten.
  saveRuntimeInstanceJson("my-todo", "inst-1", { mine: true }, storage);
  assert(
    !seedCopyFromBuiltin("my-todo", { id: "todo", version: "1.2.0" }, "inst-1", storage),
    "a copy that already has data is left alone",
  );
  assert(
    JSON.stringify(loadRuntimeInstanceJson("my-todo", "inst-1", storage)) === JSON.stringify({ mine: true }),
    "and keeps its own state",
  );

  // A card the built-in never wrote to: nothing to carry, nothing written.
  assert(
    !seedCopyFromBuiltin("my-todo", { id: "todo", version: "1.2.0" }, "inst-9", storage),
    "empty card → no seed",
  );
  assert(loadRuntimeInstanceJson("my-todo", "inst-9", storage) === null, "and no storage created");
}

// --- contract copies keep their per-card state apart from the built-in ---
assert(
  copyStateInstanceId({ id: "weather-custom", packageFormat: "contract", basedOn: {} }, "i1") ===
    "weather-custom~i1",
  "contract copy → own state id",
);
assert(copyStateInstanceId({ id: "w", packageFormat: "contract" }, "i1") === "i1", "plain contract package unchanged");
assert(copyStateInstanceId({ id: "c", packageFormat: "runtime", basedOn: {} }, "i1") === "i1", "runtime copies are keyed by package already");
assert(
  activeOverrides([row("w", "clock", { format: "contract" })], [install("w", "clock")], context).get("clock") === "w",
  "contract copies may stand in now",
);
{
  const storage = new MemoryStorage();
  storage.setItem("kavibay:widget-data:i1\0places", JSON.stringify(["Berlin"]));
  storage.setItem("kavibay:widget-config:i1", JSON.stringify({ city: "Berlin" }));
  assert(
    seedCopyFromBuiltin("weather-custom", { id: "weather", version: "1.0.0" }, "i1", storage, "contract"),
    "contract copy seeded",
  );
  const cell = JSON.parse(storage.getItem("kavibay:widget-data:weather-custom~i1\0fromBuiltin")!);
  assert(JSON.stringify(cell.data) === JSON.stringify({ places: ["Berlin"] }), "data under the copy's own id");
  assert(storage.getItem("kavibay:widget-config:weather-custom~i1") === JSON.stringify({ city: "Berlin" }), "settings carried");
  assert(storage.getItem("kavibay:widget-config:i1") === JSON.stringify({ city: "Berlin" }), "original settings untouched");
  storage.setItem("kavibay:widget-data:weather-custom~i1\0places", JSON.stringify(["Paris"]));
  storage.removeItem("kavibay:widget-data:weather-custom~i1\0fromBuiltin");
  assert(
    !seedCopyFromBuiltin("weather-custom", { id: "weather", version: "1.0.0" }, "i1", storage, "contract"),
    "a contract copy with its own cells is left alone",
  );
}

{
  // Shared cells (Snippets' library) ride along, per card, even with no card data.
  const storage = new MemoryStorage();
  storage.setItem("kavibay:extension-data:kavibay.snippets\0snippets", JSON.stringify({ snippets: [{ id: "s1" }] }));
  storage.setItem("kavibay:extension-data:kavibay.other\0snippets", JSON.stringify("not ours"));
  assert(
    seedCopyFromBuiltin("snippets-custom", { id: "snippets", version: "1.0.0", sharedScope: "kavibay.snippets" }, "i1", storage),
    "shared-only built-in seeded",
  );
  const saved = loadRuntimeInstanceJson("snippets-custom", "i1", storage) as { fromBuiltin: { shared?: Record<string, unknown> } };
  assert(JSON.stringify(saved.fromBuiltin.shared) === JSON.stringify({ snippets: { snippets: [{ id: "s1" }] } }), "only its own scope");
  assert(
    !seedCopyFromBuiltin("clock-custom", { id: "clock", version: "1.0.0", sharedScope: "kavibay.clock" }, "i2", storage),
    "nothing anywhere → no seed",
  );
}

// --- "Original updated" ---
assert(!originalUpdated("1.0.0", "1.0.0", null), "same version → quiet");
assert(originalUpdated("1.0.0", "1.1.0", null), "newer original → tell");
assert(originalUpdated("1.1.0", "1.0.0", null), "older original → tell too");
assert(!originalUpdated("1.0.0", "1.1.0", "1.1.0"), "Keep mine for this version → quiet");
assert(originalUpdated("1.0.0", "1.2.0", "1.1.0"), "a later version speaks again");
assert(!originalUpdated("1.0.0", undefined, null), "built-in gone → nothing to compare");
{
  const storage = new MemoryStorage();
  assert(acknowledgedOriginalVersion("my-clock", storage) === null, "nothing acknowledged yet");
  acknowledgeOriginalVersion("my-clock", "1.1.0", storage);
  assert(acknowledgedOriginalVersion("my-clock", storage) === "1.1.0", "Keep mine is remembered");
}

console.log("builtinOverride.assert.ts: ok");
