// SPDX-License-Identifier: MIT
/**
 * "What should be different?" on a widget's own card.
 *
 * The card belongs to the host and the model work belongs to the Widget
 * Wizard, and neither may import the other. This file is the contract they
 * share: the request the card sends, the status the Wizard reports back, and
 * the names of the events that carry them.
 *
 * The Wizard does the work in its own window (hidden when it was not open), so
 * requests travel as a widget-window request and statuses as a Tauri event.
 */

/** Tauri event the Wizard emits for every step of a quick edit. */
export const QUICK_EDIT_STATUS_EVENT = "widget-quick-edit:status";

/** `window` event inside the Wizard's document that hands it a request. */
export const QUICK_EDIT_REQUEST_EVENT = "kavibay:widget-quick-edit";

/** What a card asks for. Exactly one of `packageId` and `builtin` is set. */
export interface QuickEditRequest {
  /** Chosen by the card, so it can recognise the statuses meant for it. */
  requestId: string;
  /** A widget made in the Wizard (or a built-in's copy already in use). */
  packageId?: string;
  /** A built-in that is still the original: its ready-made copy is changed and used instead. */
  builtin?: string;
  /** The person's sentence. Empty with `undoOf`. */
  text: string;
  /** Take back the change made by this earlier request, instead of changing anything. */
  undoOf?: string;
}

export type QuickEditState = "working" | "done" | "undone" | "failed";

/** What the card needs to say next. */
export interface QuickEditStatus {
  requestId: string;
  state: QuickEditState;
  /** One sentence for the person, in plain words. */
  message?: string;
  /** The change was applied and can be taken back from the card. */
  canUndo?: boolean;
  /**
   * The change needs the Wizard (a new permission, unsaved work there, no ready
   * copy). The card offers to open it; `packageId` is what to open, if any.
   */
  openInWizard?: { packageId?: string; builtin?: string };
  /** No model is set up: the card offers Settings → AI. */
  needsModel?: boolean;
}

const MAX_TEXT = 2000;

/** A request worth sending: something to change, or an undo. */
export function quickEditRequestProblem(request: QuickEditRequest): string | null {
  if (!request.requestId) return "missing_request_id";
  if (Boolean(request.packageId) === Boolean(request.builtin)) return "missing_target";
  if (request.undoOf) return null;
  const text = request.text.trim();
  if (!text) return "empty";
  if (text.length > MAX_TEXT) return "too_long";
  return null;
}
