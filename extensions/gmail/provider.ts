// SPDX-License-Identifier: MIT
import { defineProvider, type ProviderHostContext } from "@sdk/contract/sdk";

/**
 * Gmail: unread counts, messages and reply drafts, reached only through this
 * provider.
 *
 * The Gmail API lists message ids first and their headers in a second call per
 * message. That fan-out, the header lookup and the RFC 2822 draft encoding stop
 * here, so a widget sees a flat list and never builds a MIME message.
 */

export const PROVIDER_ID = "kavibay.gmail/gmail";

export interface GmailCounts {
  unread: number;
  total: number;
  unreadThreads: number;
}

export interface GmailMessage {
  id: string;
  threadId: string;
  /** Display name, or the address when the sender has none. */
  fromName: string;
  fromAddress: string;
  subject: string;
  snippet: string;
  /** ISO time Gmail received it. */
  date: string;
  unread: boolean;
  starred: boolean;
  important: boolean;
  url: string;
}

export interface GmailDraft {
  id: string;
  messageId: string;
  url: string;
}

interface MessagesArgs {
  query?: string;
  limit?: number;
}

interface MessageIdArgs {
  id: string;
}

interface ReplyDraftArgs {
  id: string;
  body: string;
}

const API = "https://gmail.googleapis.com/gmail/v1/users/me";
const DEFAULT_QUERY = "is:unread in:inbox";
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 25;
const LIST_HEADERS = ["From", "Subject", "Date"];
const REPLY_HEADERS = ["From", "Reply-To", "Subject", "Message-ID", "References"];

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const asString = (value: unknown): string => (typeof value === "string" ? value : "");

const asCount = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

/** Gmail ids are hex; nothing else may reach a URL path. */
function requireId(raw: string | undefined): string {
  const id = (raw ?? "").trim();
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error("id must be a Gmail message id");
  return id;
}

export function header(raw: unknown, name: string): string {
  const headers = asRecord(asRecord(raw).payload).headers;
  if (!Array.isArray(headers)) return "";
  const wanted = name.toLowerCase();
  for (const entry of headers) {
    const row = asRecord(entry);
    if (asString(row.name).toLowerCase() === wanted) return asString(row.value);
  }
  return "";
}

/** `"Ada Lovelace" <ada@example.com>` → name and address. */
export function parseAddress(value: string): { name: string; address: string } {
  const angle = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(value);
  if (angle) {
    const address = (angle[2] ?? "").trim();
    return { name: (angle[1] ?? "").trim() || address, address };
  }
  const address = value.trim();
  return { name: address, address };
}

function decodeSnippet(text: string): string {
  return text
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

const threadUrl = (threadId: string) => `https://mail.google.com/mail/#all/${threadId}`;

export function mapMessage(raw: unknown): GmailMessage {
  const row = asRecord(raw);
  const id = asString(row.id);
  if (!id) throw new Error("message missing id");
  const threadId = asString(row.threadId) || id;
  const labels = Array.isArray(row.labelIds) ? row.labelIds.filter((label) => typeof label === "string") : [];
  const from = parseAddress(header(raw, "From"));
  const received = Number(asString(row.internalDate));
  return {
    id,
    threadId,
    fromName: from.name,
    fromAddress: from.address,
    subject: header(raw, "Subject"),
    snippet: decodeSnippet(asString(row.snippet)),
    date: Number.isFinite(received) && received > 0 ? new Date(received).toISOString() : "",
    unread: labels.includes("UNREAD"),
    starred: labels.includes("STARRED"),
    important: labels.includes("IMPORTANT"),
    url: threadUrl(threadId),
  };
}

async function connected(host: ProviderHostContext): Promise<void> {
  if (!(await host.credentials.isConnected())) {
    throw { kind: "disconnected", message: "Gmail is not connected" };
  }
}

/** `metadataHeaders` repeats, which a params object cannot say. */
function metadataUrl(id: string, headers: string[]): string {
  const query = headers.map((name) => `metadataHeaders=${encodeURIComponent(name)}`).join("&");
  return `${API}/messages/${id}?format=metadata&${query}`;
}

/** UTF-8 → base64url, the encoding Gmail wants for `raw`. */
export function base64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** RFC 2047 encoded word, only when the subject is not plain ASCII. */
function encodeSubject(subject: string): string {
  // eslint-disable-next-line no-control-regex
  if (/^[\x20-\x7e]*$/.test(subject)) return subject;
  const bytes = new TextEncoder().encode(subject);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

/** Header values must stay on one line, or a body could inject headers. */
const oneLine = (value: string) => value.replace(/[\r\n]+/g, " ").trim();

export function replyMime(original: unknown, body: string): string {
  const to = oneLine(header(original, "Reply-To") || header(original, "From"));
  const subject = oneLine(header(original, "Subject"));
  const messageId = oneLine(header(original, "Message-ID"));
  const references = oneLine(`${header(original, "References")} ${messageId}`);
  const lines = [
    `To: ${to}`,
    `Subject: ${encodeSubject(/^re:/i.test(subject) ? subject : `Re: ${subject}`)}`,
    ...(messageId ? [`In-Reply-To: ${messageId}`, `References: ${references}`] : []),
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: 8bit",
    "",
    body.replace(/\r?\n/g, "\r\n"),
  ];
  return lines.join("\r\n");
}

const messageSchema = {
  type: "object" as const,
  fields: {
    id: { type: "string" as const },
    threadId: { type: "string" as const },
    fromName: { type: "string" as const },
    fromAddress: { type: "string" as const },
    subject: { type: "string" as const },
    snippet: { type: "string" as const },
    date: { type: "string" as const },
    unread: { type: "boolean" as const },
    starred: { type: "boolean" as const },
    important: { type: "boolean" as const },
    url: { type: "string" as const },
  },
};

export const gmailProvider = defineProvider({
  name: "gmail",
  displayName: "Gmail",
  requiresCredential: true,
  credentialType: "gmailOAuth2",
  hosts: ["gmail.googleapis.com"],
  // Every message row carries a `url` on mail.google.com.
  linkHosts: ["mail.google.com"],
  queries: {
    counts: {
      description: "How many messages in the Gmail inbox are unread, how many there are, and how many unread conversations",
      args: {},
      result: {
        type: "object",
        fields: {
          unread: { type: "number" },
          total: { type: "number" },
          unreadThreads: { type: "number" },
        },
      },
      key: () => [],
      staleTime: 60_000,
      fetch: async (_args: Record<string, never>, host): Promise<GmailCounts> => {
        await connected(host);
        const raw = asRecord(await host.http.get<unknown>(`${API}/labels/INBOX`));
        return {
          unread: asCount(raw.messagesUnread),
          total: asCount(raw.messagesTotal),
          unreadThreads: asCount(raw.threadsUnread),
        };
      },
    },
    messages: {
      description:
        "Gmail messages, newest first, with sender, subject, snippet and a link. query is a Gmail search (default: is:unread in:inbox; e.g. in:inbox, is:starred, from:boss@example.com). limit defaults to 10, at most 25.",
      args: {
        query: { type: "string", label: "Gmail search", required: false },
        limit: { type: "number", label: "How many", required: false },
      },
      result: { type: "list", of: messageSchema },
      key: (args: MessagesArgs) => [(args.query ?? "").trim() || DEFAULT_QUERY, Number(args.limit) || DEFAULT_LIMIT],
      staleTime: 60_000,
      fetch: async (args: MessagesArgs, host): Promise<GmailMessage[]> => {
        await connected(host);
        const query = (args.query ?? "").trim() || DEFAULT_QUERY;
        const limit = Math.min(Math.max(Math.floor(Number(args.limit) || DEFAULT_LIMIT), 1), MAX_LIMIT);
        const list = asRecord(await host.http.get<unknown>(`${API}/messages`, { q: query, maxResults: limit }));
        const ids = (Array.isArray(list.messages) ? list.messages : [])
          .map((row) => asString(asRecord(row).id))
          .filter((id) => /^[A-Za-z0-9_-]+$/.test(id));
        const rows = await Promise.all(ids.map((id) => host.http.get<unknown>(metadataUrl(id, LIST_HEADERS))));
        return rows.map(mapMessage);
      },
    },
  },
  actions: {
    markRead: {
      effect: "write",
      description: "Mark one Gmail message as read. id comes from messages.",
      args: { id: { type: "string", label: "Message", required: true } },
      execute: async (args: MessageIdArgs, host): Promise<void> => {
        const id = requireId(args.id);
        await connected(host);
        await host.http.post(`${API}/messages/${id}/modify`, { removeLabelIds: ["UNREAD"] });
      },
      invalidates: () => [{ query: "messages" }, { query: "counts" }],
    },
    createReplyDraft: {
      effect: "write",
      description:
        "Save a reply to one Gmail message as a draft in the same conversation (not sent). id comes from messages; body is plain text. Returns the draft and a link to open it in Gmail.",
      args: {
        id: { type: "string", label: "Message", required: true },
        body: { type: "string", label: "Reply", required: true },
      },
      execute: async (args: ReplyDraftArgs, host): Promise<GmailDraft> => {
        const id = requireId(args.id);
        const body = args.body ?? "";
        if (!body.trim()) throw new Error("the reply is empty");
        await connected(host);
        const original = await host.http.get<unknown>(metadataUrl(id, REPLY_HEADERS));
        const threadId = asString(asRecord(original).threadId);
        const draft = asRecord(
          await host.http.post<unknown>(`${API}/drafts`, {
            message: { raw: base64Url(replyMime(original, body)), ...(threadId ? { threadId } : {}) },
          }),
        );
        const message = asRecord(draft.message);
        return {
          id: asString(draft.id),
          messageId: asString(message.id),
          url: threadUrl(threadId || id),
        };
      },
    },
  },
});

export default gmailProvider;
