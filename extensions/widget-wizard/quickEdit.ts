// SPDX-License-Identifier: MIT
/**
 * "What should be different?" typed on a widget's own card.
 *
 * The same model turn the Wizard runs for a follow-up, without the Wizard's
 * conversation: one request, the widget's current files, one repair round,
 * then straight onto the desk. It runs in the Wizard's document (its window
 * may be hidden) because that is where the model capability lives, and it
 * never touches the project the Wizard has open.
 *
 * What it refuses to do on its own, and hands to the Wizard instead:
 * - a change that asks for a new permission, endpoint or account (that is a
 *   consent question, and the card is no place to ask it);
 * - a widget with unsaved work in the Wizard (writing over it would lose it).
 *
 * Undo keeps the files a change replaced, in memory, per request. A restart
 * forgets them; the Wizard's version history is the longer-lived record.
 */
import { emit } from "@tauri-apps/api/event";
import {
  QUICK_EDIT_REQUEST_EVENT,
  QUICK_EDIT_STATUS_EVENT,
  quickEditRequestProblem,
  type QuickEditRequest,
  type QuickEditStatus,
} from "@sdk";
import type { WizardCapability } from "@sdk/contract/sdk";
import { storageReadProblems } from "./storageReadProblems";
import {
  applyReplyEdits,
  defaultWizardModel,
  describeDraftError,
  describeWizardError,
  isContractPackageFiles,
  mergeGeneratedFiles,
  needsReviewBeforeEnable,
  parseGeneratedFiles,
  replyProblem,
  repairTurnFor,
  sortWizardModels,
  turnForPackage,
  withoutOtherFormat,
  withPackageId,
  type GeneratedFile,
  type WizardModelOption,
} from "./widgetWizardLogic";

// --- pure helpers (asserted in quickEdit.assert.ts) ----------------------------

function manifestOf(files: readonly GeneratedFile[]): Record<string, unknown> | null {
  const file = files.find((each) => each.path === "manifest.json");
  if (!file) return null;
  try {
    const parsed = JSON.parse(file.contents) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** The manifest's `permissions`, as strings. */
export function manifestPermissions(files: readonly GeneratedFile[]): string[] {
  const declared = manifestOf(files)?.permissions;
  return Array.isArray(declared) ? declared.filter((each): each is string => typeof each === "string") : [];
}

/** `widget.requires.providers` of a contract package, as bare ids. */
export function contractProviderIds(files: readonly GeneratedFile[]): string[] {
  const widget = manifestOf(files)?.widget as { requires?: { providers?: unknown } } | undefined;
  const providers = widget?.requires?.providers;
  if (!Array.isArray(providers)) return [];
  const ids: string[] = [];
  for (const entry of providers) {
    const id = typeof entry === "string" ? entry : (entry as { id?: unknown } | null)?.id;
    if (typeof id === "string" && id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/**
 * Everything a grant was given for: permissions, declared endpoints, provider
 * requests. Two packages with the same signature ask for the same things, so
 * swapping one for the other needs no new consent.
 */
export function grantSignature(files: readonly GeneratedFile[]): string {
  const manifest = manifestOf(files);
  const widget = manifest?.widget as { requires?: unknown } | undefined;
  const api = files.find((file) => file.path === "api.json")?.contents.trim() ?? "";
  return JSON.stringify({
    permissions: [...manifestPermissions(files)].sort(),
    requires: widget?.requires ?? null,
    api,
  });
}

/** Same paths with the same contents, in any order. */
export function sameFiles(a: readonly GeneratedFile[], b: readonly GeneratedFile[]): boolean {
  if (a.length !== b.length) return false;
  const byPath = new Map(b.map((file) => [file.path, file.contents]));
  return a.every((file) => byPath.get(file.path) === file.contents);
}

/** The model's own words, cut to something that fits under a card. */
export function shortSummary(prose: string): string {
  const line = prose.replace(/\s+/g, " ").trim();
  if (!line) return "Changed.";
  const sentence = line.match(/^.*?[.!?](\s|$)/)?.[0]?.trim() ?? line;
  return sentence.length > 140 ? `${sentence.slice(0, 137)}…` : sentence;
}

// --- the engine -------------------------------------------------------------------

interface DraftSnapshot {
  files: GeneratedFile[];
  revision: string;
  error?: string | null;
}
interface DraftOpen {
  snapshot: DraftSnapshot;
  existing: boolean;
}
interface DraftSummary {
  revision: string;
  error: string | null;
}
interface InstallRecord {
  id: string;
  enabled: boolean;
}
interface BuiltinStarter {
  context: string;
  title: string;
  readyCopy?: { packageId: string; files: GeneratedFile[] };
}

/** What one change replaced, so the card can take it back. */
interface UndoEntry {
  packageId: string;
  /** The files before the change; null when the change created the copy. */
  before: GeneratedFile[] | null;
  /** Set when the change switched a built-in's cards over to its copy. */
  builtin?: string;
}

/** Thrown inside a job to end it with this status; anything else is a bug or a model error. */
class Stop extends Error {
  constructor(readonly status: Omit<QuickEditStatus, "requestId">) {
    super(status.message ?? "stopped");
  }
}

const undoByRequest = new Map<string, UndoEntry>();
let capability: WizardCapability | null = null;
let queue: Promise<void> = Promise.resolve();
let installed = false;

function report(status: QuickEditStatus): void {
  void emit(QUICK_EDIT_STATUS_EVENT, status).catch(() => undefined);
}

/**
 * Listen for card requests in this document. Called from every Wizard setup;
 * the newest capability wins, and the listener is added once.
 */
export function installQuickEdit(wizard: WizardCapability): void {
  capability = wizard;
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener(QUICK_EDIT_REQUEST_EVENT, (event) => {
    const request = (event as CustomEvent<QuickEditRequest>).detail;
    if (!request || quickEditRequestProblem(request)) return;
    // One at a time: two cards changing the same widget would race on its draft.
    queue = queue.then(() => runQuickEdit(request)).catch(() => undefined);
  });
}

async function runQuickEdit(request: QuickEditRequest): Promise<void> {
  const wizard = capability;
  if (!wizard) return;
  report({ requestId: request.requestId, state: "working", message: request.undoOf ? "Undoing…" : "Changing…" });
  try {
    const status = request.undoOf ? await undo(wizard, request.undoOf) : await change(wizard, request);
    report({ requestId: request.requestId, ...status });
  } catch (error) {
    if (error instanceof Stop) {
      report({ requestId: request.requestId, ...error.status });
      return;
    }
    const code = String(error).replace(/^Error: /, "");
    report({
      requestId: request.requestId,
      state: "failed",
      message: describeWizardError(code),
      ...(code === "not_configured" || code === "needs_reauth" || code === "invalid_api_key"
        ? { needsModel: true }
        : {}),
    });
  }
}

async function readSaved(wizard: WizardCapability, id: string): Promise<GeneratedFile[] | null> {
  try {
    return await wizard.runtimeReadPackage<GeneratedFile[]>(id);
  } catch {
    return null;
  }
}

/**
 * The draft revision to write against, refusing when the Wizard holds unsaved
 * work for this widget. A draft identical to the saved files is a leftover
 * checkout from opening it once, and is fine to write over.
 */
async function draftRevisionFor(
  wizard: WizardCapability,
  id: string,
  saved: readonly GeneratedFile[] | null,
): Promise<string | null> {
  let opened: DraftOpen;
  try {
    opened = await wizard.draftOpen<DraftOpen>(id);
  } catch {
    // Not installed yet (a built-in's copy before its first change): there is
    // nothing to check out, and a write without a revision creates the draft.
    return null;
  }
  const unsaved = opened.existing && (!saved || !sameFiles(opened.snapshot.files, saved));
  if (unsaved) {
    throw new Stop({
      state: "failed",
      message: "This widget has unsaved changes in the Wizard. Finish them there first.",
      openInWizard: { packageId: id },
    });
  }
  return opened.snapshot.revision;
}

async function chooseModel(wizard: WizardCapability): Promise<string> {
  const models = sortWizardModels(await wizard.models<WizardModelOption[]>());
  const id = defaultWizardModel(models);
  if (!models.find((model) => model.id === id)?.configured) {
    throw new Stop({
      state: "failed",
      message: "Connect an AI model first, then try again.",
      needsModel: true,
    });
  }
  return id;
}

/** Ask the model for the change; one repair round, like the Wizard's own turns. */
async function askModel(
  wizard: WizardCapability,
  id: string,
  files: GeneratedFile[],
  text: string,
  rules: string,
): Promise<{ files: GeneratedFile[]; summary: string }> {
  const model = await chooseModel(wizard);
  const format = isContractPackageFiles(files) ? "contract-package" : "runtime-package";
  const providers = format === "contract-package" ? contractProviderIds(files) : [];
  const first = turnForPackage(text, id, { currentFiles: files });
  const turns: { role: "user" | "assistant"; content: string }[] = [
    { role: "user", content: rules ? `${first}\n\n${rules}` : first },
  ];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const reply = await wizard.complete<{ text: string }>({ model, messages: turns, format, providers });
    turns.push({ role: "assistant", content: reply.text });
    const parsed = parseGeneratedFiles(reply.text);
    const edited = applyReplyEdits(withoutOtherFormat(files, mergeGeneratedFiles(files, parsed)), parsed.edits ?? []);
    // The id is the card's, not the model's to change: a rename here would
    // leave the card pointing at a widget that no longer exists.
    const next = withPackageId(edited.files, id);
    const problem =
      edited.problems[0] ?? replyProblem(parsed, next, id, format) ?? storageReadProblems(next)[0] ?? null;
    if (!problem) return { files: next, summary: shortSummary(parsed.prose) };
    if (attempt === 1) {
      throw new Stop({
        state: "failed",
        message: `That change did not work out (${problem}). Try saying it differently, or open the widget in the Wizard.`,
        openInWizard: { packageId: id },
      });
    }
    turns.push({ role: "user", content: repairTurnFor([problem]) });
  }
  throw new Stop({ state: "failed", message: "That change did not work out." });
}

async function writeAndInstall(
  wizard: WizardCapability,
  id: string,
  files: GeneratedFile[],
  revision: string | null,
): Promise<void> {
  const summary = await wizard.draftWrite<DraftSummary>(id, files, revision);
  if (summary.error) {
    throw new Stop({ state: "failed", message: describeDraftError(summary.error), openInWizard: { packageId: id } });
  }
  await wizard.draftPromote(id, null);
}

async function change(
  wizard: WizardCapability,
  request: QuickEditRequest,
): Promise<Omit<QuickEditStatus, "requestId">> {
  const text = request.text.trim();
  let id: string;
  let files: GeneratedFile[];
  let saved: GeneratedFile[] | null;
  let rules = "";

  if (request.builtin) {
    const starter = await wizard.builtinStarter?.<BuiltinStarter>(request.builtin);
    if (!starter?.readyCopy) {
      throw new Stop({
        state: "failed",
        message: "This widget can only be changed in the Wizard for now.",
        openInWizard: { builtin: request.builtin },
      });
    }
    id = starter.readyCopy.packageId;
    rules = starter.context;
    saved = await readSaved(wizard, id);
    // A copy that exists already (from an earlier change, then "Reset to
    // original") is changed as it is, never replaced by the shipped one.
    files = saved ?? starter.readyCopy.files;
  } else {
    id = request.packageId!;
    saved = await readSaved(wizard, id);
    if (!saved) throw new Stop({ state: "failed", message: "This widget's files could not be read." });
    files = saved;
  }

  const revision = await draftRevisionFor(wizard, id, saved);
  const next = await askModel(wizard, id, files, text, rules);

  if (grantSignature(next.files) !== grantSignature(files)) {
    // Keep the work as a draft, so the Wizard can show it with the question.
    await wizard.draftWrite(id, next.files, revision).catch(() => undefined);
    throw new Stop({
      state: "failed",
      message: "This change needs a new permission. Open it in the Wizard to review and save it.",
      openInWizard: { packageId: id },
    });
  }

  if (request.builtin) {
    // The copy has to be switched on before the built-in's cards can show it.
    const enabled = (await wizard.runtimeInstalls<InstallRecord[]>()).some(
      (record) => record.id === id && record.enabled,
    );
    const contract = isContractPackageFiles(next.files);
    const asks = contract
      ? contractProviderIds(next.files).length > 0
      : needsReviewBeforeEnable({ permissions: manifestPermissions(next.files) });
    if (!enabled && asks) {
      await wizard.draftWrite(id, next.files, revision).catch(() => undefined);
      throw new Stop({
        state: "failed",
        message: "Your copy of this widget needs your OK first. Open it in the Wizard to approve it.",
        openInWizard: { packageId: id, builtin: request.builtin },
      });
    }
    await writeAndInstall(wizard, id, next.files, revision);
    if (!enabled) {
      await wizard.runtimeSetEnabled(
        id,
        true,
        manifestPermissions(next.files),
        contract ? { approved: [], actions: {} } : undefined,
      );
    }
    if (!wizard.useCopyForBuiltin) throw new Stop({ state: "failed", message: "This version of Kavibay cannot swap built-in widgets." });
    await wizard.useCopyForBuiltin(request.builtin, id);
    undoByRequest.set(request.requestId, { packageId: id, before: saved, builtin: request.builtin });
  } else {
    await writeAndInstall(wizard, id, next.files, revision);
    undoByRequest.set(request.requestId, { packageId: id, before: files });
  }
  // Tells the desk (and the palette) that the package changed.
  await wizard.runtimeScan();
  return { state: "done", message: next.summary, canUndo: true };
}

async function undo(wizard: WizardCapability, undoOf: string): Promise<Omit<QuickEditStatus, "requestId">> {
  const entry = undoByRequest.get(undoOf);
  if (!entry) {
    return {
      state: "failed",
      message: "This change can no longer be undone here. Older versions are in the Wizard.",
    };
  }
  if (entry.before) {
    const saved = await readSaved(wizard, entry.packageId);
    const revision = await draftRevisionFor(wizard, entry.packageId, saved);
    await writeAndInstall(wizard, entry.packageId, entry.before, revision);
  }
  if (entry.builtin && wizard.useCopyForBuiltin) await wizard.useCopyForBuiltin(entry.builtin, null);
  undoByRequest.delete(undoOf);
  await wizard.runtimeScan();
  return { state: "undone", message: "Back to how it was." };
}
