/**
 * Customized copies of built-in widgets ("overrides").
 *
 * A built-in is never edited. "Customize" makes a sandboxed package that names
 * the built-in in its manifest (`basedOn`), and once the person turns it on the
 * built-in's cards show that package instead. "Reset to original" turns it off
 * again; the built-in's own data was never touched, and the package stays as an
 * ordinary custom widget.
 *
 * Two halves live here, both free of the registry so that `loadExtensions.ts`
 * can import this without a cycle:
 *
 * - `activeOverrides`: the pure rule for which package stands in for which
 *   built-in, given the scan, the install records and what the registry knows.
 * - `overriddenBuiltins`: the current answer, set by `useRuntimeExtensions`
 *   after every scan or install change and read by the host.
 *
 * Standing in grants nothing. The package runs in the same sandbox, with the
 * same permissions it was enabled with, as any other custom widget — the
 * built-in's host capabilities never carry over.
 */

import { ref, type Ref } from "vue";
import {
  CALCULATOR_WIDGET_ID,
  GALLERY_WIDGET_ID,
  WIDGET_WIZARD_ID,
} from "../host/builtinWidgetIds";
import type { RuntimeInstallRecord } from "./runtimeInstallLogic";
import { loadRuntimeInstanceJson, saveRuntimeInstanceJson } from "./runtimeStorage";
import type { ScannedRuntimeExtension } from "./runtimeTypes";

/**
 * Built-ins core drives by id (see `builtinWidgetIds.ts`). Swapping one for a
 * package would break the palette, the tour or the Wizard's own entry point,
 * so they cannot be replaced.
 */
const NOT_REPLACEABLE: ReadonlySet<string> = new Set([
  GALLERY_WIDGET_ID,
  WIDGET_WIZARD_ID,
  CALCULATOR_WIDGET_ID,
]);

/** Whether a built-in may have a stand-in at all. */
export function isReplaceableBuiltin(builtinId: string): boolean {
  return !NOT_REPLACEABLE.has(builtinId);
}

/** What `activeOverrides` needs to know about the world besides the records. */
export interface OverrideContext {
  /** True when `id` is a bundled widget (not an action-only extension). */
  isBuiltinWidget: (id: string) => boolean;
  /** True when this scanned package may be shown at all (developer flag, origin). */
  isVisible: (row: ScannedRuntimeExtension) => boolean;
}

/**
 * Which package stands in for which built-in: `builtinId → packageId`.
 *
 * A claim counts only when every one of these holds — anything less and the
 * card falls back to the built-in, which is always a working widget:
 *
 * - the install record says so (`replacesBuiltin`) and the package is enabled,
 * - the package scanned `ready`, is visible, and its manifest still names the
 *   same built-in in `basedOn` (an edit that changed it ends the stand-in),
 * - the built-in exists and is replaceable.
 */
export function activeOverrides(
  scanned: readonly ScannedRuntimeExtension[],
  installs: readonly RuntimeInstallRecord[],
  context: OverrideContext,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const install of installs) {
    const builtin = install.replacesBuiltin;
    if (!builtin || !install.enabled) continue;
    if (out.has(builtin)) continue;
    if (!isReplaceableBuiltin(builtin) || !context.isBuiltinWidget(builtin)) continue;
    const row = scanned.find((candidate) => candidate.id === install.id);
    if (!row || row.status !== "ready" || !context.isVisible(row)) continue;
    if (row.basedOn?.builtin !== builtin) continue;
    out.set(builtin, row.id);
  }
  return out;
}

/** Packages that could stand in for `builtinId` (enabled, ready, based on it). */
export function overrideCandidates(
  builtinId: string,
  scanned: readonly ScannedRuntimeExtension[],
  installs: readonly RuntimeInstallRecord[],
): ScannedRuntimeExtension[] {
  return scanned.filter(
    (row) =>
      row.status === "ready" &&
      row.basedOn?.builtin === builtinId &&
      installs.some((install) => install.id === row.id && install.enabled),
  );
}

/** Why a copy cannot stand in yet, or null when it can (see `activeOverrides`). */
export function overrideBlocker(_row: ScannedRuntimeExtension): string | null {
  return null;
}

/**
 * The instance id a package's per-card state is kept under.
 *
 * A contract package's `ctx.data`, settings and account choice are keyed by
 * the card's instance id alone — and a copy standing in for a built-in sits on
 * that built-in's cards. Under the plain id it would read and overwrite the
 * built-in's own cells, and "Reset to original" would come back to data the
 * copy had changed. So a contract copy of a built-in (`basedOn`) keeps its
 * state under `<package>~<instance>`, always, whether it stands in or sits on
 * a card of its own; Rust's `connections_prune` knows the shape.
 *
 * A runtime package needs none of this: its storage is keyed by package id.
 */
export function copyStateInstanceId(
  def: { id: string; packageFormat?: string; basedOn?: unknown },
  instanceId: string,
): string {
  if (def.packageFormat !== "contract" || !def.basedOn) return instanceId;
  return `${def.id}~${instanceId}`;
}

// --- carrying the built-in's data over ---------------------------------------

/** `ctx.data` cells: `kavibay:widget-data:<instance>\0<key>` (data-store.ts). */
const BUILTIN_DATA_PREFIX = "kavibay:widget-data:";
/** Per-instance settings of a bundled widget (cockpit.ts `CONFIG_PREFIX`). */
const BUILTIN_CONFIG_PREFIX = "kavibay:widget-config:";

/**
 * What a copy finds in its storage the first time it runs on a built-in's card.
 *
 * An envelope rather than the built-in's keys spread at the top level: the
 * copy owns its storage shape, and a key of the built-in's that happened to
 * match one of the copy's would otherwise be read as the copy's own. A copy
 * reads `fromBuiltin` once, turns it into its own state and saves that.
 */
export interface BuiltinSnapshot {
  fromBuiltin: {
    builtin: string;
    /** The built-in's version the data was written by. */
    version: string;
    /** Every `ctx.data` cell of this card, by key. */
    data: Record<string, unknown>;
    /** The card's settings (`ctx.config`), when it has any. */
    config: Record<string, unknown>;
    /**
     * The built-in's `ctx.sharedData` cells, by key, when it keeps one list for
     * all its cards (Snippets' library, Snake's high score, Emoji's recents).
     * A copy keeps them per card. Absent when there are none.
     */
    shared?: Record<string, unknown>;
  };
}

/** Where `ctx.sharedData` lives; mirrors `SHARED_STORAGE_PREFIX` in data-store.ts. */
const BUILTIN_SHARED_PREFIX = "kavibay:extension-data:";

/** Read an extension's shared cells (`ctx.sharedData`). Unparseable cells are skipped. */
export function readBuiltinSharedCells(scope: string, storage: Storage): Record<string, unknown> {
  const shared: Record<string, unknown> = {};
  const prefix = `${BUILTIN_SHARED_PREFIX}${scope}\0`;
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key == null || !key.startsWith(prefix)) continue;
    const raw = storage.getItem(key);
    if (raw == null) continue;
    try {
      shared[key.slice(prefix.length)] = JSON.parse(raw) as unknown;
    } catch {
      // Same as a corrupt data cell.
    }
  }
  return shared;
}

/** The envelope for one card, with the shared cells when the built-in has a scope. */
function snapshotFor(
  builtin: { id: string; version: string; sharedScope?: string },
  instanceId: string,
  storage: Storage,
): BuiltinSnapshot["fromBuiltin"] | null {
  const { data, config } = readBuiltinCells(instanceId, storage);
  const shared = builtin.sharedScope ? readBuiltinSharedCells(builtin.sharedScope, storage) : {};
  const empty = (cells: Record<string, unknown>) => Object.keys(cells).length === 0;
  if (empty(data) && empty(config) && empty(shared)) return null;
  return {
    builtin: builtin.id,
    version: builtin.version,
    data,
    config,
    ...(empty(shared) ? {} : { shared }),
  };
}

/** Read one card's built-in data. Unparseable cells are skipped, not fatal. */
export function readBuiltinCells(
  instanceId: string,
  storage: Storage,
): { data: Record<string, unknown>; config: Record<string, unknown> } {
  const data: Record<string, unknown> = {};
  const prefix = `${BUILTIN_DATA_PREFIX}${instanceId}\0`;
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key == null || !key.startsWith(prefix)) continue;
    const raw = storage.getItem(key);
    if (raw == null) continue;
    try {
      data[key.slice(prefix.length)] = JSON.parse(raw) as unknown;
    } catch {
      // A corrupt cell stays where it is; the copy simply does not get it.
    }
  }
  let config: Record<string, unknown> = {};
  const rawConfig = storage.getItem(`${BUILTIN_CONFIG_PREFIX}${instanceId}`);
  if (rawConfig) {
    try {
      const parsed: unknown = JSON.parse(rawConfig);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        config = parsed as Record<string, unknown>;
      }
    } catch {
      // Same as a corrupt data cell.
    }
  }
  return { data, config };
}

/**
 * Give a copy the built-in's data for one card, once.
 *
 * Only when the copy has nothing stored for that card yet: after the first run
 * the card's storage is the copy's, and switching back and forth between
 * original and copy must not throw away what was done in the copy. The
 * built-in's cells are read, never moved or changed — they are what "Reset to
 * original" returns to. Returns whether anything was written.
 */
export function seedCopyFromBuiltin(
  packageId: string,
  builtin: { id: string; version: string; sharedScope?: string },
  instanceId: string,
  storage: Storage = globalThis.localStorage,
  format: "runtime" | "contract" = "runtime",
): boolean {
  if (format === "contract") return seedContractCopy(packageId, builtin, instanceId, storage);
  if (loadRuntimeInstanceJson(packageId, instanceId, storage) !== null) return false;
  const fromBuiltin = snapshotFor(builtin, instanceId, storage);
  if (!fromBuiltin) return false;
  const snapshot: BuiltinSnapshot = { fromBuiltin };
  saveRuntimeInstanceJson(packageId, instanceId, snapshot, storage);
  return true;
}

/**
 * The contract-format seed: under the copy's own state id
 * (`copyStateInstanceId`), one `ctx.data` cell `fromBuiltin` holding the same
 * envelope's inner object, and the built-in's settings as the copy's settings
 * (a copy rebuilt from the original's source uses the same setting names).
 * Again only when the copy has nothing for this card yet.
 */
function seedContractCopy(
  packageId: string,
  builtin: { id: string; version: string; sharedScope?: string },
  instanceId: string,
  storage: Storage,
): boolean {
  const stateId = `${packageId}~${instanceId}`;
  const ownPrefix = `${BUILTIN_DATA_PREFIX}${stateId}\0`;
  for (let i = 0; i < storage.length; i++) {
    if (storage.key(i)?.startsWith(ownPrefix)) return false;
  }
  if (storage.getItem(`${BUILTIN_CONFIG_PREFIX}${stateId}`) !== null) return false;
  const envelope = snapshotFor(builtin, instanceId, storage);
  if (!envelope) return false;
  storage.setItem(`${ownPrefix}fromBuiltin`, JSON.stringify(envelope));
  if (Object.keys(envelope.config).length > 0) {
    storage.setItem(`${BUILTIN_CONFIG_PREFIX}${stateId}`, JSON.stringify(envelope.config));
  }
  return true;
}

// --- "the original was updated" ----------------------------------------------

/** Where "Keep mine" remembers the built-in version it was shown for. */
const ACK_PREFIX = "kavibay:override-ack:";

/**
 * Whether a stand-in should say that its original has changed.
 *
 * Any difference counts, not only a higher number: a version that went down is
 * just as much "not the code this copy was made from". Once the person picked
 * "Keep mine" for this exact version it stays quiet until the next one.
 */
export function originalUpdated(
  basedOnVersion: string,
  currentVersion: string | undefined,
  acknowledgedVersion: string | null,
): boolean {
  if (!currentVersion || basedOnVersion === currentVersion) return false;
  return acknowledgedVersion !== currentVersion;
}

/** Bumped on every "Keep mine", so cards re-read the acknowledgement. */
export const overrideAckRevision = ref(0);

/** The built-in version "Keep mine" was last chosen for on this copy. */
export function acknowledgedOriginalVersion(
  packageId: string,
  storage: Storage = globalThis.localStorage,
): string | null {
  return storage.getItem(`${ACK_PREFIX}${packageId}`);
}

/** "Keep mine": stop telling about this version of the original. */
export function acknowledgeOriginalVersion(
  packageId: string,
  version: string,
  storage: Storage = globalThis.localStorage,
): void {
  storage.setItem(`${ACK_PREFIX}${packageId}`, version);
  overrideAckRevision.value += 1;
}

/**
 * The current stand-ins, `builtinId → packageId`. Written only by
 * `useRuntimeExtensions`; everything else reads.
 */
export const overriddenBuiltins: Ref<ReadonlyMap<string, string>> = ref(new Map());

/** The package standing in for `builtinId`, if any. */
export function overrideFor(builtinId: string): string | undefined {
  return overriddenBuiltins.value.get(builtinId);
}
