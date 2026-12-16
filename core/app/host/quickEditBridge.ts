/**
 * The card's side of "What should be different?".
 *
 * The model work happens in the Widget Wizard (extensions/widget-wizard/
 * quickEdit.ts), which core may not import. So the request goes to the
 * Wizard's window as a background request — Rust leaves that window hidden
 * or behind — and the answers come back as a Tauri event any card can hear.
 * The shapes both sides use are in `@sdk` (widgetQuickEdit.ts).
 */
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { QUICK_EDIT_STATUS_EVENT, type QuickEditRequest, type QuickEditStatus } from "@sdk";
import { getExtension } from "../extensions/registry";
import { WIDGET_WIZARD_ID } from "./builtinWidgetIds";
import { openWidgetWindow, widgetWindowsSupported } from "./widgetWindow";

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

export async function sendQuickEdit(request: QuickEditRequest): Promise<void> {
  const wizard = getExtension(WIDGET_WIZARD_ID);
  if (!wizard) throw new Error("wizard_missing");
  await openWidgetWindow(wizard, { quickEdit: request, background: true });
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
