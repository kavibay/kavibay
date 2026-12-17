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
  /** Model to use (a Wizard model id); the Wizard's default when absent or not set up. */
  model?: string;
  /** The person's sentence. Empty with `undoOf`. */
  text: string;
  /** Take back the change made by this earlier request, instead of changing anything. */
  undoOf?: string;
  /** The person allowed what this earlier request's change asked for (`needs-consent`). */
  approveOf?: string;
  /** The person said no to it: the widget stays as it was. */
  declineOf?: string;
  /**
   * Apply the draft a coding agent wrote over MCP (`packageId` only): saved,
   * enabled and undoable like a change made here, with the same question
   * when it asks for more.
   */
  applyDraft?: boolean;
  /** Throw that draft away instead. */
  discardDraft?: boolean;
  /**
   * Stop this earlier request. Its answer, if the model still sends one, is
   * thrown away and the widget stays as it was.
   */
  cancelOf?: string;
  /**
   * How many images and files came with the sentence. Only the count travels
   * with the request (a new window reads it from its URL); the Wizard fetches
   * the content itself with `QUICK_EDIT_ATTACHMENTS_REQUEST_EVENT`.
   */
  attachments?: number;
}

/** The Wizard asks the card's window for a request's attachments: `{ requestId }`. */
export const QUICK_EDIT_ATTACHMENTS_REQUEST_EVENT = "widget-quick-edit:attachments-request";

/** The answer: a `QuickEditAttachments`. */
export const QUICK_EDIT_ATTACHMENTS_EVENT = "widget-quick-edit:attachments";

/** A screenshot or mockup: base64 without the `data:` prefix. */
export interface QuickEditImage {
  name?: string;
  mediaType: string;
  data: string;
}

/** A text file (CSV, JSON, Markdown, code…), read as text. */
export interface QuickEditTextFile {
  name: string;
  text: string;
}

export interface QuickEditAttachments {
  requestId: string;
  images: QuickEditImage[];
  files: QuickEditTextFile[];
}

/** Images the models take, as the Wizard's own limits (llm/provider.rs). */
export const QUICK_EDIT_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
export const MAX_QUICK_EDIT_IMAGES = 6;
export const MAX_QUICK_EDIT_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAX_QUICK_EDIT_FILES = 6;
/** Per text file; a model reads it whole, so a big export is cut, not refused. */
export const MAX_QUICK_EDIT_FILE_CHARS = 60_000;

const TEXT_EXTENSIONS = new Set([
  "txt", "md", "markdown", "csv", "tsv", "json", "jsonl", "yaml", "yml", "xml", "html", "htm", "css",
  "js", "mjs", "ts", "vue", "svg", "log", "ini", "toml", "env", "sql", "py", "rs", "sh", "ics",
]);

/** A file the model can read as text, by its type or, failing that, its extension. */
export function isQuickEditTextFile(file: { name: string; type: string }): boolean {
  if (file.type.startsWith("text/") || file.type === "application/json" || file.type === "image/svg+xml") return true;
  const dot = file.name.lastIndexOf(".");
  return dot >= 0 && TEXT_EXTENSIONS.has(file.name.slice(dot + 1).toLowerCase());
}

/** The files, as text to put under the person's sentence. */
export function quickEditFilesBlock(files: QuickEditTextFile[]): string {
  return files
    .map((file) => {
      const cut = file.text.length > MAX_QUICK_EDIT_FILE_CHARS;
      const text = cut ? file.text.slice(0, MAX_QUICK_EDIT_FILE_CHARS) : file.text;
      const fence = text.includes("```") ? "~~~~" : "```";
      return `Attached file ${JSON.stringify(file.name)}${cut ? " (cut to its first part)" : ""}:\n${fence}\n${text}\n${fence}`;
    })
    .join("\n\n");
}

export type QuickEditState = "working" | "done" | "undone" | "failed" | "needs-consent";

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
  /**
   * With `needs-consent`: what the widget would be allowed to do, in the same
   * words Settings and the Wizard use. The card shows them with Allow / Not now
   * and answers with `approveOf` or `declineOf` this request's id.
   */
  consent?: { lines: string[] };
}

const MAX_TEXT = 2000;

/** A request worth sending: something to change, or an undo. */
export function quickEditRequestProblem(request: QuickEditRequest): string | null {
  if (!request.requestId) return "missing_request_id";
  if (Boolean(request.packageId) === Boolean(request.builtin)) return "missing_target";
  if (request.undoOf || request.approveOf || request.declineOf || request.cancelOf) return null;
  if (request.applyDraft || request.discardDraft) return request.packageId ? null : "missing_target";
  const text = request.text.trim();
  if (!text && !request.attachments) return "empty";
  if ((request.attachments ?? 0) > MAX_QUICK_EDIT_IMAGES + MAX_QUICK_EDIT_FILES) return "too_many_attachments";
  if (text.length > MAX_TEXT) return "too_long";
  return null;
}
