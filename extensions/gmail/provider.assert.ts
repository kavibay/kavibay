// SPDX-License-Identifier: MIT
/**
 * Gmail provider: counts, message mapping, reply MIME.
 * Run: npx tsx extensions/gmail/provider.assert.ts
 */
import type { ProviderHostContext } from "@sdk/contract/sdk";
import { gmailProvider, parseAddress, replyMime, type GmailCounts, type GmailMessage } from "./provider";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const META = {
  id: "m1",
  threadId: "t1",
  labelIds: ["UNREAD", "INBOX", "IMPORTANT"],
  snippet: "Can we meet &amp; talk? It&#39;s urgent",
  internalDate: "1797458400000",
  payload: {
    headers: [
      { name: "From", value: '"Ada Lovelace" <ada@example.com>' },
      { name: "Subject", value: "Plan" },
      { name: "Message-ID", value: "<abc@mail>" },
    ],
  },
};

const gets: string[] = [];
const posts: Array<{ url: string; body: unknown }> = [];
const host: ProviderHostContext = {
  credentials: { isConnected: async () => true },
  http: {
    get: async <T>(url: string, params?: Record<string, string | number | boolean>): Promise<T> => {
      gets.push(url + (params ? `#${JSON.stringify(params)}` : ""));
      if (url.endsWith("/labels/INBOX")) return { messagesUnread: 8, messagesTotal: 120, threadsUnread: 6 } as T;
      if (url.endsWith("/messages")) return { messages: [{ id: "m1", threadId: "t1" }] } as T;
      return META as T;
    },
    post: async <T>(url: string, body?: unknown): Promise<T> => {
      posts.push({ url, body });
      return { id: "d1", message: { id: "m9" } } as T;
    },
    put: async () => undefined as never,
    patch: async () => undefined as never,
  },
};

const counts = (await gmailProvider.queries.counts.fetch({}, host)) as GmailCounts;
assert(counts.unread === 8 && counts.total === 120 && counts.unreadThreads === 6, "inbox counts");

const messages = (await gmailProvider.queries.messages.fetch({}, host)) as GmailMessage[];
assert(gets.some((url) => url.includes('"q":"is:unread in:inbox"')), "default query is unread inbox");
assert(gets.some((url) => url.includes("metadataHeaders=From&metadataHeaders=Subject")), "headers repeat");
const first = messages[0];
assert(first?.fromName === "Ada Lovelace" && first.fromAddress === "ada@example.com", "sender parsed");
assert(first?.snippet === "Can we meet & talk? It's urgent", "snippet entities decoded");
assert(first?.unread && first.important && !first.starred, "labels become flags");
assert(first?.url === "https://mail.google.com/mail/#all/t1" && first.date.startsWith("2026-"), "link and date");

assert(parseAddress("bob@example.com").name === "bob@example.com", "bare address");

const mime = replyMime(META, "Gern.\nBis dann");
assert(mime.includes("To: \"Ada Lovelace\" <ada@example.com>"), "reply goes to the sender");
assert(mime.includes("Subject: Re: Plan") && mime.includes("In-Reply-To: <abc@mail>"), "threading headers");
assert(mime.endsWith("Gern.\r\nBis dann"), "CRLF body");
const evil = replyMime({ payload: { headers: [{ name: "From", value: "a@b\r\nBcc: x@y" }] } }, "x");
assert(!/\r\nBcc:/.test(evil), "header injection is flattened");
assert(replyMime({ payload: { headers: [{ name: "Subject", value: "Grüße" }] } }, "x").includes("=?UTF-8?B?"), "UTF-8 subject");

await gmailProvider.actions.createReplyDraft.execute({ id: "m1", body: "Hallo" }, host);
const draft = posts[posts.length - 1]?.body as { message: { raw: string; threadId: string } };
assert(draft.message.threadId === "t1" && !/[+/=]/.test(draft.message.raw), "base64url draft in the thread");

await gmailProvider.actions.markRead.execute({ id: "m1" }, host);
assert(posts[posts.length - 1]?.url.endsWith("/messages/m1/modify"), "markRead modifies labels");

console.log("gmail provider.assert.ts: ok");
