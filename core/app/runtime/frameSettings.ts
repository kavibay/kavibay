import type { ConfigField, ConfigOption } from "@sdk/contract/sdk";

/**
 * A runtime package's settings, as it declared them with
 * `kavibay.settings.define`. The host draws them with the same `ConfigForm`
 * a built-in widget's settings use, in the card menu's Settings popover, so a
 * customized copy looks and behaves like its original.
 */
export interface FrameSettings {
  schema: Record<string, ConfigField>;
  values: Record<string, unknown>;
}

const MAX_FIELDS = 24;
const MAX_OPTIONS = 100;
const MAX_TEXT = 200;
const FIELD_TYPES = new Set<ConfigField["type"]>(["string", "number", "boolean", "select"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** A primitive (or array of them) the form can show; anything else is dropped. */
function formValue(value: unknown): unknown {
  if (typeof value === "string") return value.slice(0, 2000);
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    return value.filter((item) => typeof item === "string" || typeof item === "number").slice(0, MAX_OPTIONS);
  }
  return undefined;
}

function option(raw: unknown): ConfigOption | null {
  if (!isPlainObject(raw)) return null;
  const { value, label } = raw;
  if (typeof value !== "string" && typeof value !== "number") return null;
  return { value, label: typeof label === "string" ? label.slice(0, MAX_TEXT) : String(value) };
}

function field(raw: unknown): ConfigField | null {
  if (!isPlainObject(raw)) return null;
  const type = raw.type as ConfigField["type"];
  if (!FIELD_TYPES.has(type) || typeof raw.label !== "string") return null;
  const out: ConfigField = { type, label: raw.label.slice(0, MAX_TEXT) };
  const fallback = formValue(raw.default);
  if (fallback !== undefined) out.default = fallback;
  if (type === "select") {
    // Static options only: `source` would reach a provider the frame has no grant for.
    if (!Array.isArray(raw.options)) return null;
    out.options = raw.options.slice(0, MAX_OPTIONS).map(option).filter((o): o is ConfigOption => o !== null);
    if (raw.multiple === true) out.multiple = true;
  }
  return out;
}

/**
 * Narrow what a frame sent. Unknown field types, provider-backed selects and
 * non-primitive values are dropped rather than trusted; nothing here grants
 * anything, it only decides which form the host draws.
 */
export function frameSettingsFrom(fields: unknown, values: unknown): FrameSettings | null {
  if (!isPlainObject(fields)) return null;
  const schema: Record<string, ConfigField> = {};
  for (const [key, raw] of Object.entries(fields).slice(0, MAX_FIELDS)) {
    const parsed = field(raw);
    if (parsed && key.length > 0 && key.length <= 64) schema[key] = parsed;
  }
  if (Object.keys(schema).length === 0) return null;
  const current: Record<string, unknown> = {};
  if (isPlainObject(values)) {
    for (const key of Object.keys(schema)) {
      const value = formValue(values[key]);
      if (value !== undefined) current[key] = value;
    }
  }
  return { schema, values: current };
}

/** What the form saved, limited to the declared keys before it goes back to the frame. */
export function frameSettingsValues(settings: FrameSettings, saved: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(settings.schema)) {
    const value = formValue(saved[key]);
    if (value !== undefined) out[key] = value;
  }
  return out;
}
