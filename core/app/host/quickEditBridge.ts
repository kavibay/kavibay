/**
 * The card's side of "What should be different?".
 *
 * The model work happens in the Widget Wizard (extensions/widget-wizard/
 * quickEdit.ts), which core may not import. So the request goes to the
 * Wizard's window as a background request — Rust leaves that window hidden
 * or behind — and the answers come back as a Tauri event any card can hear.
 * The shapes both sides use are in `@sdk` (widgetQuickEdit.ts).
 */
import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import {
  QUICK_EDIT_ATTACHMENTS_EVENT,
  QUICK_EDIT_ATTACHMENTS_REQUEST_EVENT,
  QUICK_EDIT_STATUS_EVENT,
  type QuickEditAttachments,
  type QuickEditRequest,
  type QuickEditStatus,
} from "@sdk";
import { getExtension } from "../extensions/registry";
import { WIDGET_WIZARD_ID } from "./builtinWidgetIds";
import { openWidgetWindow, widgetWindowsSupported } from "./widgetWindow";
import { canEditInWizard } from "./wizardEditable";
import { builtinCustomizeBlocker } from "../runtime/customizeBuiltinSource";
import type { HostExtensionRef } from "../runtime/runtimeTypes";

export type QuickEditTarget = { packageId?: string; builtin?: string };

/**
 * What "Change" works on for one card: a widget built in the Wizard (a
 * built-in's copy in use is one too), or a built-in the sandbox can rebuild,
 * whose ready-made copy is changed and then shown instead. Null otherwise.
 */
export function quickEditTargetFor(def: HostExtensionRef, typeId: string): QuickEditTarget | null {
  if (canEditInWizard(def)) return { packageId: def.id };
  if (def.origin === "builtin" && builtinCustomizeBlocker(typeId) === null) return { builtin: typeId };
  return null;
}

/** Hand a change the card cannot make over to the Wizard, opened on that widget. */
export function openQuickEditInWizard(target: QuickEditTarget): void {
  const detail = target.packageId
    ? { typeId: WIDGET_WIZARD_ID, openPackageId: target.packageId }
    : { typeId: WIDGET_WIZARD_ID, customizeBuiltin: target.builtin };
  window.dispatchEvent(new CustomEvent("kavibay:run-runtime-widget", { detail }));
}

/**
 * Only where the Wizard has a window of its own: the landing's web build keeps
 * it as a card on the desk, and there the card falls back to opening it.
 */
export async function quickEditAvailable(): Promise<boolean> {
  const wizard = getExtension(WIDGET_WIZARD_ID);
  return Boolean(wizard?.ownWindow) && (await widgetWindowsSupported());
}

export function newQuickEditId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `qe-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Images and files wait here until the Wizard asks for them: the request
 * itself may travel in a new window's URL, which cannot carry megabytes.
 */
const heldAttachments = new Map<string, Omit<QuickEditAttachments, "requestId">>();
let attachmentsListener: Promise<UnlistenFn> | null = null;

function holdAttachments(requestId: string, attachments: Omit<QuickEditAttachments, "requestId">) {
  heldAttachments.set(requestId, attachments);
  // Given up after a while either way: a Wizard that never asks is not coming.
  setTimeout(() => heldAttachments.delete(requestId), 10 * 60_000);
  attachmentsListener ??= listen<{ requestId?: string }>(QUICK_EDIT_ATTACHMENTS_REQUEST_EVENT, ({ payload }) => {
    const requestId = payload?.requestId;
    const held = requestId ? heldAttachments.get(requestId) : undefined;
    if (!requestId || !held) return;
    heldAttachments.delete(requestId);
    void emit(QUICK_EDIT_ATTACHMENTS_EVENT, { requestId, ...held } satisfies QuickEditAttachments);
  });
  return attachmentsListener;
}

export async function sendQuickEdit(
  request: QuickEditRequest,
  attachments?: Omit<QuickEditAttachments, "requestId">,
): Promise<void> {
  const wizard = getExtension(WIDGET_WIZARD_ID);
  if (!wizard) throw new Error("wizard_missing");
  const count = (attachments?.images.length ?? 0) + (attachments?.files.length ?? 0);
  if (attachments && count) await holdAttachments(request.requestId, attachments);
  await openWidgetWindow(wizard, { quickEdit: count ? { ...request, attachments: count } : request, background: true });
}

const listeners = new Set<(status: QuickEditStatus) => void>();
let unlisten: Promise<UnlistenFn> | null = null;

/** One Tauri listener for every card; each card filters by its request ids. */
export function onQuickEditStatus(listener: (status: QuickEditStatus) => void): () => void {
  listeners.add(listener);
  unlisten ??= listen<QuickEditStatus>(QUICK_EDIT_STATUS_EVENT, ({ payload }) => {
    for (const each of listeners) each(payload);
  });
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && unlisten) {
      const pending = unlisten;
      unlisten = null;
      void pending.then((stop) => stop()).catch(() => undefined);
    }
  };
}
