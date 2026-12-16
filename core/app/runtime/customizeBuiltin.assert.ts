/**
 * Run: npx tsx core/app/runtime/customizeBuiltin.assert.ts
 */
import {
  composeCopyRules,
  composeCustomizeStarter,
  copyFormatFor,
  usableReadyCopy,
  customPackageIdFor,
  customizeBlocker,
  isCustomizeSourcePath,
} from "./customizeBuiltin";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

const facts = (over: Partial<{ providers: string[]; capabilities: string[] }> = {}) => ({
  folder: "clock",
  version: "1.0.0",
  sharedScope: "kavibay.clock",
  providers: [],
  capabilities: [],
  ...over,
});

// --- who can be customized ---
assert(customizeBlocker("clock", facts()) === null, "a plain widget can");
assert(customizeBlocker("alarm", facts({ capabilities: ["alarm"] })) === null, "alarm → background.pop");
assert(customizeBlocker("stocks", facts({ capabilities: ["http"] })) === null, "http → api.json");
assert(customizeBlocker("emoji-picker", facts({})) === null, "emoji picker copies with clipboard.write");
assert(customizeBlocker("notes", facts({ capabilities: ["clipboard", "openExternal"] })) === null, "notes: clipboard + links have sandbox twins");
assert(customizeBlocker("github-actions", facts({ providers: ["kavibay.github/github"], capabilities: ["openExternal"] })) === null, "contract copies open provider links");
assert(customizeBlocker("moodist", facts({}))!.includes("sounds"), "moodist cannot carry its sound files");
assert(customizeBlocker("clipboard", facts({ capabilities: ["clipboard", "launcher"] }))!.includes("launcher"), "host-only capabilities are named");
assert(customizeBlocker("weather", facts({ providers: ["kavibay.weather/weather"] })) === null, "accounts → contract copy");
assert(customizeBlocker("weather", facts({ providers: ["kavibay.weather/weather"], capabilities: ["http"] })) === null, "contract has api.json");
assert(customizeBlocker("reminders", facts({ providers: ["kavibay.todo/todo"], capabilities: ["alarm"] }))!.includes("connected account"), "no background.pop in a contract copy");
assert(copyFormatFor(facts()) === "runtime", "no account → runtime");
assert(copyFormatFor(facts({ providers: ["p"] })) === "contract", "account → contract");
assert(customizeBlocker("gallery", facts()) !== null, "core's own widgets never");
assert(customizeBlocker("clock", undefined) !== null, "unknown widget");

// --- which files the model sees ---
assert(isCustomizeSourcePath("clock/widgets/ClockView.vue"), "views");
assert(isCustomizeSourcePath("clock/manifest.json"), "manifest");
assert(!isCustomizeSourcePath("clock/widgets/clock.assert.ts"), "no asserts");
assert(!isCustomizeSourcePath("notes/i18n/de.ts"), "no translations");
assert(!isCustomizeSourcePath("notes/intro.mp4"), "no media");

assert(customPackageIdFor("clock") === "clock-custom", "copy id");

// --- the starter pins what the host relies on ---
{
  const starter = composeCustomizeStarter(
    { id: "alarm", title: "Alarm", version: "1.2.0" },
    facts({ capabilities: ["alarm"] }),
    [
      { path: "alarm/manifest.json", text: "{}" },
      { path: "alarm/widgets/big.ts", text: "x".repeat(50) },
    ],
    20,
  );
  assert(starter.prompt.includes("Alarm"), "composer names the widget");
  assert(!starter.prompt.includes("basedOn"), "rules stay out of the composer");
  assert(
    starter.context.includes('"basedOn": { "builtin": "alarm", "version": "1.2.0" }'),
    "exact basedOn",
  );
  assert(starter.context.includes("`alarm-custom`"), "package id");
  assert(starter.context.includes("fromBuiltin"), "data envelope explained");
  assert(starter.context.includes("background.pop"), "capability equivalent named");
  assert(starter.context.includes("--- extensions/alarm/manifest.json ---"), "small file included");
  assert(!starter.context.includes("x".repeat(50)), "over-budget file left out");
  assert(starter.context.includes("1 more file(s) left out"), "and said so");
}

{
  const starter = composeCustomizeStarter(
    { id: "weather", title: "Weather", version: "2.0.0" },
    facts({ providers: ["kavibay.weather/weather"], capabilities: ["http"] }),
    [],
  );
  assert(starter.context.includes("contract package"), "contract format asked for");
  assert(!starter.context.includes("runtime package"), "not the runtime format");
  assert(starter.context.includes("`kavibay.weather/weather`"), "same providers");
  assert(starter.context.includes('ctx.data.get("fromBuiltin")'), "contract reads fromBuiltin from ctx.data");
  assert(starter.context.includes("ctx.endpoint"), "contract http equivalent");
  assert(starter.context.includes('"basedOn": { "builtin": "weather", "version": "2.0.0" }'), "exact basedOn");
  const update = composeCustomizeStarter(
    { id: "weather", title: "Weather", version: "2.1.0" },
    facts({ providers: ["kavibay.weather/weather"] }),
    [],
    undefined,
    "2.0.0",
  );
  assert(update.context.includes("requires.providers"), "update keeps providers");
}

// --- ready-made copies ---
{
  const manifest = (basedOn: unknown) =>
    JSON.stringify({ id: "clock-custom", basedOn });
  const files = (m: string) => [
    { path: "manifest.json", contents: m },
    { path: "ui/index.html", contents: "<p></p>" },
  ];
  const clock = { id: "clock", version: "1.0.0" };
  const ready = usableReadyCopy(clock, files(manifest({ builtin: "clock", version: "1.0.0" })));
  assert(ready?.packageId === "clock-custom" && ready.files.length === 2, "matching copy is used");
  assert(usableReadyCopy(clock, files(manifest({ builtin: "clock", version: "0.9.0" }))) === null, "stale copy is not");
  assert(usableReadyCopy(clock, files(manifest({ builtin: "notes", version: "1.0.0" }))) === null, "another built-in's is not");
  assert(usableReadyCopy(clock, files("{")) === null, "broken manifest is not");
  assert(usableReadyCopy(clock, []) === null, "no folder, no copy");
  const contract = usableReadyCopy(
    { id: "weather", version: "1.0.0" },
    files(JSON.stringify({ name: "weather-custom", basedOn: { builtin: "weather", version: "1.0.0" } })),
  );
  assert(contract?.packageId === "weather-custom", "contract copies are named by `name`");
  const rules = composeCopyRules({ ...clock, title: "Clock" });
  assert(rules.includes('"basedOn": { "builtin": "clock", "version": "1.0.0" }'), "rules pin basedOn");
  assert(rules.includes("fromBuiltin"), "rules keep the data hand-over");
}

console.log("customizeBuiltin.assert.ts: ok");
