/**
 * The "Change" conversation of each card, kept while the side panel closes.
 *
 * The panel unmounts when it closes, but a model turn can outlive it, and the
 * Undo list must too. So the requests, the Wizard's answers and what can still
 * be undone live here, per card, and one status listener serves every card.
 */
import { reactive, ref } from "vue";
import type { QuickEditImage, QuickEditRequest, QuickEditStatus, QuickEditTextFile } from "@sdk";
import type { DraftChanged } from "@sdk/contract/sdk";
import { tauriWidgetCapabilityTransport } from "../extension-host/tauriWidgetCapabilityTransport";
import { resolveExtension } from "../runtime/useRuntimeExtensions";
import { newQuickEditId, onQuickEditStatus, sendQuickEdit, type QuickEditTarget } from "./quickEditBridge";

export interface ChangeLine {
  id: number;
  role: "user" | "assistant";
  text: string;
  /** What came with a request: thumbnails, and the names of text files. */
  images?: QuickEditImage[];
  files?: string[];
  /** The request this line answers (assistant) or started (user). */
  requestId?: string;
  bad?: boolean;
  /** Rights the change asks for; Allow / Not now while it still waits. */
  consent?: string[];
  openInWizard?: QuickEditTarget;
  needsModel?: boolean;
  /** A coding agent wrote a draft of this widget: Apply / Discard while it is there. */
  agentDraft?: boolean;
}

export interface ChangeChat {
  lines: ChangeLine[];
  /** Changes that can still be taken back, oldest first. */
  done: string[];
  /** The request in flight. */
  pending: {
    id: string;
    undo: boolean;
    startedAt: number;
    message?: string;
    /** Applying an agent's draft: its offer line gets the outcome, not a new line. */
    offerLine?: number;
  } | null;
  /** The change waiting for Allow / Not now. */
  awaitingConsent: string | null;
  /** The widget's package, once known: drafts an agent writes for it show up here. */
  packageId?: string;
  /** The line offering an agent's draft, while that draft waits. */
  agentDraftLine: number | null;
}

const chats = reactive(new Map<string, ChangeChat>());
const watchdogs = new Map<string, ReturnType<typeof setTimeout>>();
let nextLine = 1;
let listening: (() => void) | null = null;

export function changeChatFor(key: string): ChangeChat {
  let chat = chats.get(key);
  if (!chat) {
    chats.set(key, { lines: [], done: [], pending: null, awaitingConsent: null, agentDraftLine: null });
    chat = chats.get(key)!;
  }
  return chat;
}

function say(chat: ChangeChat, line: Omit<ChangeLine, "id">) {
  chat.lines.push({ id: nextLine++, ...line });
}

/** Turn one status from the Wizard into the conversation. */
export function applyChangeStatus(chat: ChangeChat, status: QuickEditStatus): void {
  if (!chat.pending || chat.pending.id !== status.requestId) return;
  if (status.state === "working") {
    chat.pending.message = status.message;
    return;
  }
  const offerLine = chat.pending.offerLine;
  chat.pending = null;
  chat.awaitingConsent = null;
  if (status.state === "done" && status.canUndo) chat.done.push(status.requestId);
  const offer = offerLine === undefined ? undefined : chat.lines.find((entry) => entry.id === offerLine);
  if (offer && status.state === "done") {
    if (status.canUndo) {
      // "Claude Code changed this widget: … Applied." with its Undo, one line.
      offer.text = `${offer.text} Applied.`;
      offer.requestId = status.requestId;
    } else if (!status.message) {
      // Nothing left to apply (the agent only checked the widget out): no line at all.
      chat.lines.splice(chat.lines.indexOf(offer), 1);
    }
    if (status.canUndo || !status.message) return;
  }
  if (status.state === "undone") chat.done.pop();
  if (status.state === "needs-consent") chat.awaitingConsent = status.requestId;
  say(chat, {
    role: "assistant",
    requestId: status.requestId,
    text: status.message ?? (status.state === "failed" ? "That did not work." : "Done."),
    bad: status.state === "failed",
    consent: status.state === "needs-consent" ? (status.consent?.lines ?? []) : undefined,
    openInWizard: status.openInWizard,
    needsModel: status.needsModel,
  });
}

function listen() {
  listening ??= onQuickEditStatus((status) => {
    for (const chat of chats.values()) {
      if (chat.pending?.id !== status.requestId) continue;
      if (status.state === "working") arm(chat, status.requestId, 5 * 60_000);
      else clearTimeout(watchdogs.get(status.requestId));
      applyChangeStatus(chat, status);
    }
  });
}

/** A model turn can take a while; only silence from the Wizard itself is a failure. */
function arm(chat: ChangeChat, id: string, ms: number, target?: QuickEditTarget) {
  clearTimeout(watchdogs.get(id));
  watchdogs.set(
    id,
    setTimeout(() => {
      watchdogs.delete(id);
      applyChangeStatus(chat, {
        requestId: id,
        state: "failed",
        message: "The Wizard did not answer. Try again, or open the widget in the Wizard.",
        openInWizard: target,
      });
    }, ms),
  );
}

export type ChangeFollowUp = Pick<QuickEditRequest, "undoOf" | "approveOf" | "declineOf" | "applyDraft" | "discardDraft">;

/** A new change, or an answer about an earlier one (undo, allow, not now). */
export async function sendChange(
  chat: ChangeChat,
  target: QuickEditTarget,
  text: string,
  model: string,
  follow: ChangeFollowUp = {},
  attachments: { images: QuickEditImage[]; files: QuickEditTextFile[] } = { images: [], files: [] },
): Promise<void> {
  if (chat.pending) return;
  const answering = Boolean(follow.undoOf || follow.approveOf || follow.declineOf || follow.applyDraft || follow.discardDraft);
  const request = text.trim();
  const attached = !answering && attachments.images.length + attachments.files.length > 0;
  if (!answering && !request && !attached) return;
  listen();
  const id = newQuickEditId();
  if (!answering) {
    say(chat, {
      role: "user",
      requestId: id,
      text: request,
      ...(attachments.images.length ? { images: attachments.images } : {}),
      ...(attachments.files.length ? { files: attachments.files.map((file) => file.name) } : {}),
    });
  }
  // A button press is no message of its own: the answer below says what happened.
  chat.awaitingConsent = null;
  let offerLine: number | undefined;
  if (follow.applyDraft || follow.discardDraft) {
    const offer = chat.lines.find((entry) => entry.id === chat.agentDraftLine);
    if (offer) offer.agentDraft = false;
    if (offer && follow.applyDraft) offerLine = offer.id;
    chat.agentDraftLine = null;
  }
  chat.pending = { id, undo: Boolean(follow.undoOf), startedAt: Date.now(), offerLine };
  // The Wizard's window may have to start first; it says "working" once it has.
  arm(chat, id, 30_000, target);
  try {
    await sendQuickEdit(
      {
        requestId: id,
        ...target,
        text: answering ? "" : request,
        ...(model && !answering ? { model } : {}),
        ...follow,
      },
      attached ? attachments : undefined,
    );
  } catch {
    clearTimeout(watchdogs.get(id));
    applyChangeStatus(chat, {
      requestId: id,
      state: "failed",
      message: "The Wizard could not be reached.",
      openInWizard: target,
    });
  }
}

/** A line of our own, such as "Copied a prompt for your AI agent." */
export function noteInChange(chat: ChangeChat, text: string, bad = false): void {
  say(chat, { role: "assistant", text, bad });
}

/**
 * Drafts a coding agent writes over Kavibay MCP, shown in the widget's own
 * chat with Apply, so its change lands like one made here instead of waiting
 * for the Wizard. One line per waiting draft, updated while the agent works.
 *
 * With auto-apply on, a draft of an installed widget is applied once the
 * agent has stopped writing for a moment, without opening any chat. It goes
 * through the same path as Apply: Undo works, and a change that asks for
 * more rights still waits for "Allow".
 */
const AUTO_APPLY_KEY = "kavibay.mcp.autoApply";
/** The agent writes in steps; applied after this long without another write. */
const AUTO_APPLY_QUIET_MS = 3_000;
export const agentAutoApply = ref(localStorage.getItem(AUTO_APPLY_KEY) === "1");
export function setAgentAutoApply(on: boolean): void {
  agentAutoApply.value = on;
  localStorage.setItem(AUTO_APPLY_KEY, on ? "1" : "0");
  // Drafts already waiting for Apply are taken too.
  if (on) {
    for (const chat of chats.values()) {
      if (chat.agentDraftLine !== null && chat.packageId && resolveExtension(chat.packageId)) scheduleAutoApply(chat.packageId);
    }
  }
}

let watchingDrafts: Promise<unknown> | null = null;
const autoTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Listen for agent drafts of every widget, whether or not its chat was opened. */
export function startAgentDraftWatch(): void {
  watchingDrafts ??= tauriWidgetCapabilityTransport
    .wizardOnDraftChanged((event: DraftChanged) => {
      const watching = [...chats.values()].filter((each) => each.packageId === event.id);
      if (event.kind === "written" && event.origin === "mcp") {
        for (const each of watching) void checkAgentDraft(each, event.id, event);
        if (agentAutoApply.value && resolveExtension(event.id)) scheduleAutoApply(event.id);
        return;
      }
      if (event.kind === "written") return;
      for (const each of watching) {
        if (each.agentDraftLine === null) continue;
        // Saved or thrown away elsewhere (the Wizard): nothing to apply here any more.
        const line = each.lines.find((entry) => entry.id === each.agentDraftLine);
        if (line) line.agentDraft = false;
        each.agentDraftLine = null;
        if (!each.pending) {
          say(each, { role: "assistant", text: event.kind === "promoted" ? "Saved in the Wizard." : "The draft was thrown away." });
        }
      }
    })
    .catch(() => undefined);
}

export function watchAgentDrafts(chat: ChangeChat, packageId: string): void {
  const first = chat.packageId !== packageId;
  chat.packageId = packageId;
  // A draft the agent wrote before this panel opened.
  if (first) void checkAgentDraft(chat, packageId, null);
  startAgentDraftWatch();
}

function scheduleAutoApply(packageId: string) {
  clearTimeout(autoTimers.get(packageId));
  autoTimers.set(
    packageId,
    setTimeout(() => {
      autoTimers.delete(packageId);
      void autoApply(packageId);
    }, AUTO_APPLY_QUIET_MS),
  );
}

async function autoApply(packageId: string) {
  if (!agentAutoApply.value) return;
  const row = await agentDraftRow(packageId);
  // Not the agent's any more, or not valid yet: it is probably still at it.
  if (!row || row.error) return;
  // The card's own chat when it was opened, so the ring and the history are its.
  const chat =
    [...chats.values()].find((each) => each.packageId === packageId) ?? changeChatFor(`package:${packageId}`);
  chat.packageId = packageId;
  if (chat.pending) {
    scheduleAutoApply(packageId);
    return;
  }
  offerAgentDraft(chat, agentName(row.lastClient ?? null, row.lastClientName ?? null), row.lastSummary ?? null, true);
  await sendChange(chat, { packageId }, "", "", { applyDraft: true });
}

interface DraftRow {
  id: string;
  error?: string | null;
  lastWriter?: "wizard" | "mcp" | null;
  lastClient?: "claude" | "codex" | null;
  lastClientName?: string | null;
  lastSummary?: string | null;
}

async function agentDraftRow(packageId: string): Promise<DraftRow | null> {
  const rows = (await tauriWidgetCapabilityTransport.wizardDrafts().catch(() => [])) as DraftRow[];
  const row = rows.find((each) => each.id === packageId);
  return row && row.lastWriter === "mcp" ? row : null;
}

/** Offer the widget's draft when an agent wrote it last; its own summary says what changed. */
async function checkAgentDraft(chat: ChangeChat, packageId: string, event: DraftChanged | null) {
  const row = await agentDraftRow(packageId);
  if (!row) return;
  const agent = agentName(row.lastClient ?? event?.client ?? null, row.lastClientName ?? event?.clientName ?? null);
  const automatic = agentAutoApply.value && Boolean(resolveExtension(packageId));
  offerAgentDraft(chat, agent, row.lastSummary ?? null, automatic);
  // Found on opening the chat, with no write left to trigger it.
  if (automatic && !event) scheduleAutoApply(packageId);
}

function agentName(client: "claude" | "codex" | null, name: string | null): string {
  if (client === "claude") return "Claude Code";
  if (client === "codex") return "Codex";
  return name?.trim() || "Your AI agent";
}

export function offerAgentDraft(chat: ChangeChat, agent: string, summary: string | null, automatic = false): void {
  const trimmed = summary?.trim();
  const said = trimmed && !/[.!?]$/.test(trimmed) ? `${trimmed}.` : trimmed;
  const text = `${agent} changed this widget${said ? `: ${said}` : "."}${
    automatic ? "" : " Apply it to see it on the card; Undo takes it back."
  }`;
  const waiting = chat.lines.find((entry) => entry.id === chat.agentDraftLine);
  // The agent writes in steps: the same offer, kept at the bottom.
  if (waiting && waiting === chat.lines[chat.lines.length - 1]) {
    waiting.text = text;
    waiting.agentDraft = !automatic;
    return;
  }
  if (waiting) waiting.agentDraft = false;
  say(chat, { role: "assistant", text, agentDraft: !automatic });
  chat.agentDraftLine = chat.lines[chat.lines.length - 1].id;
}

/** A change is being made for this card: the desk rings it, as the Wizard rings its preview. */
export function changeWorking(key: string, packageId?: string): boolean {
  if (chats.get(key)?.pending) return true;
  return Boolean(packageId && chats.get(`package:${packageId}`)?.pending);
}

/**
 * Stop the change in flight. The card lets go at once; the Wizard drops the
 * model's answer when it comes, so the widget stays as it was.
 */
export function cancelChange(chat: ChangeChat, target: QuickEditTarget): void {
  const pending = chat.pending;
  if (!pending || pending.undo) return;
  clearTimeout(watchdogs.get(pending.id));
  chat.pending = null;
  say(chat, { role: "assistant", text: "Stopped. Nothing was changed." });
  void sendQuickEdit({ requestId: newQuickEditId(), ...target, text: "", cancelOf: pending.id }).catch(() => undefined);
}

/** Start over: the card went back to its original, so the old copy's talk no longer applies. */
export function resetChangeChat(chat: ChangeChat): void {
  chat.lines.splice(0);
  chat.done.splice(0);
  chat.awaitingConsent = null;
  chat.agentDraftLine = null;
  chat.packageId = undefined;
}
