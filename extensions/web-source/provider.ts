// SPDX-License-Identifier: MIT
import { defineProvider, type ProviderHostContext } from "@sdk/contract/sdk";

/**
 * Web source: any JSON URL or RSS/Atom feed, for data that has no connector of
 * its own.
 *
 * The person types the address once, as a connection (`webSource`). Each
 * connection is one host: this file writes `{{origin}}` plus a path, and the
 * host fills the origin from the credential and refuses any other host. So a
 * widget can read `/status.json` and `/feed.xml` on that site, never another
 * site, and an optional Authorization header goes to that site only.
 *
 * Arbitrary JSON has no fixed shape, and the contract's result schema is
 * deliberately not a JSON type. So the selected value travels as JSON text
 * (`json`) plus the obvious scalar readings and a flat list of its leaves;
 * a widget that needs more parses `json` itself.
 */

export const PROVIDER_ID = "kavibay.web-source/web-source";

export interface JsonEntry {
  /** Dot path below the selected value, e.g. `main.temp` or `items.0.name`. */
  path: string;
  /** Leaf as text; null stays null. */
  value: string | null;
  /** Leaf as a number when it is one. */
  number: number | null;
}

export interface JsonValue {
  /** The selected value as JSON text. */
  json: string;
  /** string, number, boolean, null, object or list. */
  kind: string;
  /** The value itself when it is a string, number or boolean, as text. */
  text: string | null;
  number: number | null;
  /** Scalar leaves below the value, depth first, at most 200. */
  entries: JsonEntry[];
}

export interface JsonItem {
  index: number;
  /** A best-guess label: title, name, label, id, or the value itself. */
  label: string;
  json: string;
}

export interface FeedItem {
  id: string;
  title: string;
  link: string;
  summary: string;
  published: string;
  author: string;
}

interface JsonArgs {
  path?: string;
  pointer?: string;
}

interface FeedArgs {
  path?: string;
  limit?: number;
}

const MAX_ENTRIES = 200;
const MAX_ITEMS = 200;
const DEFAULT_FEED_LIMIT = 20;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The part after the connection's address. It may only extend the URL, never
 * move it to another host: `@evil.example` would turn the origin into
 * userinfo, and `{{…}}` would be a metadata placeholder.
 */
export function urlFor(path: string | undefined): string {
  const tail = (path ?? "").trim();
  if (tail === "") return "{{origin}}";
  if (!tail.startsWith("/") && !tail.startsWith("?")) {
    throw new Error("path must start with / or ?");
  }
  if (tail.startsWith("//") || /[\\@\s]|\{\{|\}\}/.test(tail)) {
    throw new Error("path may not contain //, @, \\, spaces or {{ }}");
  }
  return `{{origin}}${tail}`;
}

/** RFC 6901 pointer (`/a/0/b`) or a dot path (`a.0.b`); empty selects all. */
export function select(root: unknown, pointer: string | undefined): unknown {
  const raw = (pointer ?? "").trim();
  if (raw === "" || raw === "/") return root;
  const parts = raw.startsWith("/")
    ? raw.slice(1).split("/").map((part) => part.replace(/~1/g, "/").replace(/~0/g, "~"))
    : raw.split(".");
  let current: unknown = root;
  for (const part of parts) {
    if (Array.isArray(current)) {
      const index = Number(part);
      if (!Number.isInteger(index)) throw new Error(`"${part}" is not a list index`);
      current = current[index < 0 ? current.length + index : index];
    } else if (isRecord(current)) {
      current = current[part];
    } else {
      current = undefined;
    }
    if (current === undefined) throw new Error(`nothing at ${raw}`);
  }
  return current;
}

function kindOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "list";
  return typeof value === "object" ? "object" : typeof value;
}

function numberOf(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function textOf(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return null;
}

export function flatten(value: unknown, prefix = "", out: JsonEntry[] = []): JsonEntry[] {
  if (out.length >= MAX_ENTRIES) return out;
  if (Array.isArray(value) || isRecord(value)) {
    const pairs: Array<[string, unknown]> = Array.isArray(value)
      ? value.map((item, index) => [String(index), item])
      : Object.entries(value);
    for (const [key, child] of pairs) {
      flatten(child, prefix ? `${prefix}.${key}` : key, out);
      if (out.length >= MAX_ENTRIES) break;
    }
    return out;
  }
  out.push({ path: prefix, value: textOf(value), number: numberOf(value) });
  return out;
}

export function describeValue(value: unknown): JsonValue {
  return {
    json: JSON.stringify(value) ?? "null",
    kind: kindOf(value),
    text: textOf(value),
    number: numberOf(value),
    entries: flatten(value),
  };
}

const LABEL_KEYS = ["title", "name", "label", "summary", "text", "id", "key"];

export function labelOf(item: unknown): string {
  if (isRecord(item)) {
    for (const key of LABEL_KEYS) {
      const text = textOf(item[key]);
      if (text) return text;
    }
    return JSON.stringify(item).slice(0, 80);
  }
  return textOf(item) ?? JSON.stringify(item) ?? "";
}

async function fetchBody(host: ProviderHostContext, path: string | undefined): Promise<unknown> {
  const url = urlFor(path);
  if (!(await host.credentials.isConnected())) {
    throw { kind: "disconnected", message: "This web source is not connected" };
  }
  return host.http.get<unknown>(url);
}

/** The host parses JSON bodies; anything else arrives as text. */
function asJson(body: unknown): unknown {
  if (typeof body !== "string") return body;
  try {
    return JSON.parse(body);
  } catch {
    throw new Error("the address did not answer with JSON");
  }
}

// --- RSS / Atom ---------------------------------------------------------

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const point = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(point) && point > 0 && point < 0x110000 ? String.fromCodePoint(point) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** Text content of an element body: CDATA unwrapped, tags dropped, entities decoded. */
function plain(inner: string): string {
  const cdata = inner.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_m, body: string) => body);
  // Decoding first turns escaped HTML (`&lt;p&gt;`) into tags the next step drops.
  const decoded = decodeEntities(cdata);
  return decodeEntities(decoded.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim());
}

const escapeName = (name: string) => name.replace(/[.*+?^${}()|[\]\\:]/g, "\\$&");

function element(block: string, names: string[]): string {
  for (const name of names) {
    const match = new RegExp(`<${escapeName(name)}(?:\\s[^>]*)?>([\\s\\S]*?)</${escapeName(name)}>`, "i").exec(block);
    if (match) {
      const value = plain(match[1] ?? "");
      if (value) return value;
    }
  }
  return "";
}

function attribute(tag: string, name: string): string {
  const match = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag);
  return decodeEntities(match?.[2] ?? match?.[3] ?? "");
}

/** Atom: `<link rel="alternate" href>` (or a link without rel); RSS: `<link>text</link>`. */
function linkOf(block: string): string {
  const tags = block.match(/<link\b[^>]*>/gi) ?? [];
  let fallback = "";
  for (const tag of tags) {
    const href = attribute(tag, "href");
    if (!href) continue;
    const rel = attribute(tag, "rel");
    if (rel === "" || rel === "alternate") return href;
    fallback ||= href;
  }
  return element(block, ["link"]) || fallback;
}

export function parseFeed(xml: string, limit = DEFAULT_FEED_LIMIT): FeedItem[] {
  const blocks = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) ?? [];
  if (blocks.length === 0 && !/<(rss|feed|rdf:RDF)\b/i.test(xml)) {
    throw new Error("the address did not answer with an RSS or Atom feed");
  }
  return blocks.slice(0, limit).map((block, index) => {
    const link = linkOf(block);
    const title = element(block, ["title"]);
    return {
      id: element(block, ["guid", "id"]) || link || `${index}:${title}`,
      title,
      link,
      summary: element(block, ["description", "summary", "content", "content:encoded"]).slice(0, 1000),
      published: element(block, ["pubDate", "published", "updated", "dc:date"]),
      author: element(block, ["dc:creator", "author", "name"]),
    };
  });
}

// --- schema -------------------------------------------------------------

const entrySchema = {
  type: "object" as const,
  fields: {
    path: { type: "string" as const },
    value: { type: "string" as const, nullable: true },
    number: { type: "number" as const, nullable: true },
  },
};

const pathArg = {
  type: "string" as const,
  label: "Path after the address (/data.json, ?q=…)",
  required: false,
};

const pointerArg = {
  type: "string" as const,
  label: "Value inside the JSON (main.temp or /items/0)",
  required: false,
};

export const webSourceProvider = defineProvider({
  name: "web-source",
  displayName: "Web source (JSON / RSS)",
  requiresCredential: true,
  credentialType: "webSource",
  hosts: { fromCredential: "origin" },
  queries: {
    json: {
      description:
        "Reads JSON from the connected address. path is appended to the address (empty = the address itself, may carry ?query). pointer picks a value inside, as a dot path (main.temp, items.0.name) or a JSON pointer (/main/temp). Returns the value as JSON text, as text/number when it is a scalar, and every scalar leaf below it as path/value pairs.",
      args: { path: pathArg, pointer: pointerArg },
      result: {
        type: "object",
        fields: {
          json: { type: "string" },
          kind: { type: "string" },
          text: { type: "string", nullable: true },
          number: { type: "number", nullable: true },
          entries: { type: "list", of: entrySchema },
        },
      },
      key: (args: JsonArgs) => [(args.path ?? "").trim(), (args.pointer ?? "").trim()],
      staleTime: 60_000,
      fetch: async (args: JsonArgs, host): Promise<JsonValue> =>
        describeValue(select(asJson(await fetchBody(host, args.path)), args.pointer)),
    },
    jsonList: {
      description:
        "Reads a JSON list from the connected address (path and pointer as in json; pointer must select a list). Each item comes back with its index, a best-guess label (title, name, label, id) and the item as JSON text, at most 200.",
      args: { path: pathArg, pointer: pointerArg },
      result: {
        type: "list",
        of: {
          type: "object",
          fields: {
            index: { type: "number" },
            label: { type: "string" },
            json: { type: "string" },
          },
        },
      },
      key: (args: JsonArgs) => [(args.path ?? "").trim(), (args.pointer ?? "").trim()],
      staleTime: 60_000,
      fetch: async (args: JsonArgs, host): Promise<JsonItem[]> => {
        const value = select(asJson(await fetchBody(host, args.path)), args.pointer);
        if (!Array.isArray(value)) throw new Error("the selected value is not a list");
        return value.slice(0, MAX_ITEMS).map((item, index) => ({
          index,
          label: labelOf(item),
          json: JSON.stringify(item) ?? "null",
        }));
      },
    },
    feed: {
      description:
        "Reads an RSS or Atom feed from the connected address (path appended, empty = the address itself). Newest first as the feed orders them; limit defaults to 20. summary is plain text, at most 1000 characters. link is the item's web page.",
      args: {
        path: pathArg,
        limit: { type: "number", label: "Items", required: false },
      },
      result: {
        type: "list",
        of: {
          type: "object",
          fields: {
            id: { type: "string" },
            title: { type: "string" },
            link: { type: "string" },
            summary: { type: "string" },
            published: { type: "string" },
            author: { type: "string" },
          },
        },
      },
      key: (args: FeedArgs) => [(args.path ?? "").trim(), Number(args.limit) || DEFAULT_FEED_LIMIT],
      staleTime: 5 * 60_000,
      fetch: async (args: FeedArgs, host): Promise<FeedItem[]> => {
        const body = await fetchBody(host, args.path);
        if (typeof body !== "string") throw new Error("the address answered with JSON, not a feed — use json");
        const limit = Math.min(Math.max(Math.floor(Number(args.limit) || DEFAULT_FEED_LIMIT), 1), MAX_ITEMS);
        return parseFeed(body, limit);
      },
    },
  },
  actions: {},
});

export default webSourceProvider;
