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
 * A change that asks for more (a permission, an endpoint, or a built-in's
 * copy that is not switched on yet) is installed and then waits: the card
 * shows the same consent lines as the Wizard, and nothing new is granted
 * until the person presses Allow there (`needs-consent`, `approveOf`).
 *
 * What it hands to the Wizard instead:
 * - access to an account (a contract package's provider queries), whose
 *   dialog has a tick per query;
 * - a widget with unsaved work in the Wizard (writing over it would lose it).
 *
 * Undo keeps the files a change replaced, in memory, per request. A restart
 * forgets them; the Wizard's version history is the longer-lived record.
 */
import { emit, listen } from "@tauri-apps/api/event";
import {
  QUICK_EDIT_ATTACHMENTS_EVENT,
  QUICK_EDIT_ATTACHMENTS_REQUEST_EVENT,
  QUICK_EDIT_REQUEST_EVENT,
  QUICK_EDIT_STATUS_EVENT,
  quickEditFilesBlock,
  quickEditRequestProblem,
  type QuickEditAttachments,
  type QuickEditImage,
  type QuickEditRequest,
  type QuickEditStatus,
} from "@sdk";
import type { WizardCapability } from "@sdk/contract/sdk";
import { storageReadProblems } from "./storageReadProblems";
import {
  applyReplyEdits,
  consentLinesFor,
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

function report(status: QuickEditStatus): void {
  void emit(QUICK_EDIT_STATUS_EVENT, status).catch(() => undefined);
}

/**
 * Listen for card requests in this document. Called from every Wizard setup;
 * the newest capability wins, and the listener is added once.
 */
export function installQuickEdit(wizard: WizardCapability): void {
  capability = wizard;
  if (typeof window === "undefined") return;
  // One listener per window, always this module's: after a hot reload the old
  // module's listener would otherwise answer too, with the old code.
  const slot = window as unknown as Record<string, EventListener | undefined>;
  const previous = slot[LISTENER_SLOT];
  if (previous) window.removeEventListener(QUICK_EDIT_REQUEST_EVENT, previous);
  const listener: EventListener = (event) => {
    const request = (event as CustomEvent<QuickEditRequest>).detail;
    if (!request || quickEditRequestProblem(request)) return;
    // Not queued: it is about the request the queue is busy with.
    if (request.cancelOf) {
      cancelled.add(request.cancelOf);
      return;
    }
    // One at a time: two cards changing the same widget would race on its draft.
    queue = queue.then(() => runQuickEdit(request)).catch(() => undefined);
  };
  slot[LISTENER_SLOT] = listener;
  window.addEventListener(QUICK_EDIT_REQUEST_EVENT, listener);
}

const LISTENER_SLOT = "__kavibayQuickEditListener";

/** Requests the person stopped; their model answer is dropped instead of applied. */
const cancelled = new Set<string>();

function stopIfCancelled(requestId: string) {
  if (cancelled.delete(requestId)) throw new Stop({ state: "failed", message: "Stopped. Nothing was changed." });
}

/**
 * Images and files come separately from the request: a request may reach a
 * new window in its URL, which is no place for megabytes. The card's window
 * keeps them until the Wizard asks.
 */
async function fetchAttachments(requestId: string): Promise<QuickEditAttachments> {
  let stop: (() => void) | undefined;
  try {
    return await new Promise<QuickEditAttachments>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Stop({ state: "failed", message: "The attached files did not arrive. Try again." })), 15_000);
      void listen<QuickEditAttachments>(QUICK_EDIT_ATTACHMENTS_EVENT, ({ payload }) => {
        if (payload?.requestId !== requestId) return;
        clearTimeout(timer);
        resolve({ requestId, images: payload.images ?? [], files: payload.files ?? [] });
      }).then((unlisten) => {
        stop = unlisten;
        void emit(QUICK_EDIT_ATTACHMENTS_REQUEST_EVENT, { requestId }).catch(reject);
      }, reject);
    });
  } finally {
    stop?.();
  }
}

async function runQuickEdit(request: QuickEditRequest): Promise<void> {
  const wizard = capability;
  if (!wizard) return;
  // Stopped while it still waited its turn.
  if (cancelled.delete(request.requestId)) return;
  report({ requestId: request.requestId, state: "working", message: request.undoOf ? "Undoing…" : request.approveOf ? "Applying…" : request.declineOf ? "Putting it back…" : "Changing…" });
  try {
    const status = request.undoOf
      ? await undo(wizard, request.undoOf)
      : request.approveOf
        ? await approve(wizard, request.requestId, request.approveOf)
        : request.declineOf
          ? await decline(wizard, request.declineOf)
          : request.applyDraft
            ? await applyAgentDraft(wizard, request)
            : request.discardDraft
              ? await discardAgentDraft(wizard, request)
              : await change(wizard, request);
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
      message:
        code === "images_not_supported"
          ? "This model cannot look at images. Pick another one with the icon left of the field, or send the files without images."
          : describeWizardError(code),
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

async function chooseModel(wizard: WizardCapability, preferred?: string): Promise<string> {
  const models = sortWizardModels(await wizard.models<WizardModelOption[]>());
  // The card's choice when it is still set up; otherwise the Wizard's default.
  const id = defaultWizardModel(models, preferred);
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
  preferred?: string,
  images: QuickEditImage[] = [],
): Promise<{ files: GeneratedFile[]; summary: string }> {
  const model = await chooseModel(wizard, preferred);
  const format = isContractPackageFiles(files) ? "contract-package" : "runtime-package";
  const providers = format === "contract-package" ? contractProviderIds(files) : [];
  const first = turnForPackage(text, id, { currentFiles: files });
  const turns: { role: "user" | "assistant"; content: string; images?: { mediaType: string; data: string }[] }[] = [
    {
      role: "user",
      content: rules ? `${first}\n\n${rules}` : first,
      ...(images.length ? { images: images.map(({ mediaType, data }) => ({ mediaType, data })) } : {}),
    },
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
  const attached = request.attachments ? await fetchAttachments(request.requestId) : null;
  const typed = request.text.trim() || "Change the widget as shown in the attached files.";
  const text = attached?.files.length ? `${typed}\n\n${quickEditFilesBlock(attached.files)}` : typed;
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
    // The card shows the original, so a change starts from the original:
    // a copy left from before "Reset to original" is replaced (Undo puts it back).
    files = starter.readyCopy.files;
  } else {
    id = request.packageId!;
    saved = await readSaved(wizard, id);
    if (!saved) throw new Stop({ state: "failed", message: "This widget's files could not be read." });
    files = saved;
  }

  const revision = await draftRevisionFor(wizard, id, saved);
  stopIfCancelled(request.requestId);
  const next = await askModel(wizard, id, files, text, rules, request.model, attached?.images ?? []);
  stopIfCancelled(request.requestId);
  return install(wizard, request, {
    id,
    files,
    saved,
    next,
    write: () => writeAndInstall(wizard, id, next.files, revision),
    // Kept as a draft for the Wizard when the card cannot ask about it.
    stash: async () => {
      await wizard.draftWrite(id, next.files, revision).catch(() => undefined);
    },
  });
}

/**
 * The rest of a change once its files are known: refused when it needs an
 * account, else saved, then asked about or switched on. Shared by changes
 * made here and drafts a coding agent wrote.
 */
async function install(
  wizard: WizardCapability,
  request: QuickEditRequest,
  {
    id,
    files,
    saved,
    next,
    write,
    stash,
  }: {
    id: string;
    files: GeneratedFile[];
    saved: GeneratedFile[] | null;
    next: { files: GeneratedFile[]; summary: string };
    write: () => Promise<void>;
    stash?: () => Promise<void>;
  },
): Promise<Omit<QuickEditStatus, "requestId">> {
  const contract = isContractPackageFiles(next.files);
  const asksMore = grantSignature(next.files) !== grantSignature(files);
  const enabled = (await wizard.runtimeInstalls<InstallRecord[]>()).some(
    (record) => record.id === id && record.enabled,
  );
  // An account to read from is a question with a tick per query: that dialog
  // lives in the Wizard. Everything else is a list, and the card can ask it.
  if (contract && (asksMore || (!enabled && contractProviderIds(next.files).length > 0))) {
    await stash?.();
    throw new Stop({
      state: "failed",
      message: "This change needs access to an account. Open it in the Wizard to choose what it may read.",
      openInWizard: { packageId: id, ...(request.builtin ? { builtin: request.builtin } : {}) },
    });
  }

  // Installed before the question, like the Wizard's own Save: a package's
  // grant lives on its install record, so new files ask for more without
  // getting it, and nothing new runs until "Allow".
  await write();
  const row = (await wizard.runtimeScan<ScanRow[]>()).find((each) => each.id === id);
  const pending: PendingChange = {
    packageId: id,
    before: request.builtin ? saved : files,
    ...(request.builtin ? { builtin: request.builtin } : {}),
    contract,
    summary: next.summary,
  };
  if (row && needsReviewBeforeEnable(row) && (!enabled || asksMore)) {
    const lines = consentLinesFor(row);
    pendingByRequest.set(request.requestId, { ...pending, lines });
    return {
      state: "needs-consent",
      message: request.builtin ? "Your own copy of this widget may also:" : "With this change the widget may also:",
      consent: { lines },
    };
  }
  return finish(wizard, request.requestId, pending, row, enabled);
}

/** A coding agent's draft (Kavibay MCP), applied from the card. */
async function applyAgentDraft(
  wizard: WizardCapability,
  request: QuickEditRequest,
): Promise<Omit<QuickEditStatus, "requestId">> {
  const id = request.packageId!;
  const saved = await readSaved(wizard, id);
  const opened = await wizard.draftOpen<DraftOpen>(id);
  if (!opened.existing || (saved && sameFiles(opened.snapshot.files, saved))) {
    // Already applied, or only checked out: nothing to say.
    return { state: "done" };
  }
  return install(wizard, request, {
    id,
    files: saved ?? opened.snapshot.files,
    saved,
    next: { files: opened.snapshot.files, summary: "Applied the change from your AI agent." },
    write: async () => {
      await wizard.draftPromote(id, null);
    },
  });
}

async function discardAgentDraft(
  wizard: WizardCapability,
  request: QuickEditRequest,
): Promise<Omit<QuickEditStatus, "requestId">> {
  await wizard.draftDiscard(request.packageId!);
  return { state: "done", message: "Thrown away. The widget stays as it was." };
}

/** What a change still needs once it is on disk: a grant, the built-in's cards, undo. */
interface PendingChange {
  packageId: string;
  before: GeneratedFile[] | null;
  builtin?: string;
  contract: boolean;
  summary: string;
  /** The list shown with "Allow"; granted only while it still reads the same. */
  lines?: string[];
}
interface ScanRow {
  id: string;
  permissions?: string[];
  apiEndpoints?: Parameters<typeof consentLinesFor>[0]["apiEndpoints"];
}

const pendingByRequest = new Map<string, PendingChange>();

async function finish(
  wizard: WizardCapability,
  undoKey: string,
  change: PendingChange,
  row: ScanRow | undefined,
  enabled: boolean,
  grant = false,
): Promise<Omit<QuickEditStatus, "requestId">> {
  if (!enabled || grant) {
    await wizard.runtimeSetEnabled(
      change.packageId,
      true,
      row?.permissions ?? [],
      change.contract ? { approved: [], actions: {} } : undefined,
    );
  }
  if (change.builtin) {
    if (!wizard.useCopyForBuiltin) {
      throw new Stop({ state: "failed", message: "This version of Kavibay cannot swap built-in widgets." });
    }
    await wizard.useCopyForBuiltin(change.builtin, change.packageId);
  }
  undoByRequest.set(undoKey, {
    packageId: change.packageId,
    before: change.before,
    ...(change.builtin ? { builtin: change.builtin } : {}),
  });
  // Tells the desk (and the palette) that the package changed.
  await wizard.runtimeScan();
  return { state: "done", message: change.summary, canUndo: true };
}

/** "Allow" on the card: grant what was listed, then show the change. */
async function approve(
  wizard: WizardCapability,
  requestId: string,
  approveOf: string,
): Promise<Omit<QuickEditStatus, "requestId">> {
  const change = pendingByRequest.get(approveOf);
  if (!change) return { state: "failed", message: "This question has expired. Try the change again." };
  const row = (await wizard.runtimeScan<ScanRow[]>()).find((each) => each.id === change.packageId);
  if (!row) return { state: "failed", message: "This widget is not there any more." };
  // The package could have changed since the list was shown (the Wizard, an
  // MCP client): never grant a list nobody read.
  const lines = consentLinesFor(row);
  if (JSON.stringify(lines) !== JSON.stringify(change.lines)) {
    pendingByRequest.delete(approveOf);
    pendingByRequest.set(requestId, { ...change, lines });
    return { state: "needs-consent", message: "What it asks for changed. Please read it again:", consent: { lines } };
  }
  pendingByRequest.delete(approveOf);
  return finish(wizard, requestId, change, row, false, true);
}

/** "Not now": put back what the change replaced; a new copy just stays switched off. */
async function decline(wizard: WizardCapability, declineOf: string): Promise<Omit<QuickEditStatus, "requestId">> {
  const change = pendingByRequest.get(declineOf);
  pendingByRequest.delete(declineOf);
  if (change?.before) {
    const saved = await readSaved(wizard, change.packageId);
    const revision = await draftRevisionFor(wizard, change.packageId, saved);
    await writeAndInstall(wizard, change.packageId, change.before, revision);
    await wizard.runtimeScan();
  }
  return { state: "done", message: "Nothing was changed." };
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
