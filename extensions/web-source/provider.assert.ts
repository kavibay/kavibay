// SPDX-License-Identifier: MIT
/**
 * Web source provider: path safety, value selection, flattening, feeds.
 * Run: npx tsx extensions/web-source/provider.assert.ts
 */
import type { ProviderHostContext } from "@sdk/contract/sdk";
import { parseFeed, select, urlFor, webSourceProvider, type FeedItem, type JsonItem, type JsonValue } from "./provider";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function throws(run: () => unknown, message: string) {
  let threw = false;
  try {
    run();
  } catch {
    threw = true;
  }
  assert(threw, message);
}

assert(urlFor(undefined) === "{{origin}}", "empty path is the address itself");
assert(urlFor("/data.json?x=1") === "{{origin}}/data.json?x=1", "path is appended");
assert(urlFor("?q=a") === "{{origin}}?q=a", "a bare query is appended");
throws(() => urlFor("@evil.example/x"), "userinfo trick is refused");
throws(() => urlFor("//evil.example"), "protocol-relative is refused");
throws(() => urlFor("/{{token}}"), "placeholders are refused");
throws(() => urlFor("x"), "a path must start with / or ?");

const doc = { main: { temp: 3.5, name: "Berlin" }, items: [{ title: "A" }, { name: "B" }, 7] };
assert(select(doc, "main.temp") === 3.5, "dot path");
assert(select(doc, "/items/0/title") === "A", "JSON pointer");
assert(select(doc, "items.-1") === 7, "negative index counts from the end");
throws(() => select(doc, "main.nope"), "a missing value is an error, not undefined");

let body: unknown = doc;
const host: ProviderHostContext = {
  credentials: { isConnected: async () => true },
  http: {
    get: async <T>(): Promise<T> => body as T,
    post: async () => undefined as never,
    put: async () => undefined as never,
    patch: async () => undefined as never,
  },
};

const value = (await webSourceProvider.queries.json.fetch({ pointer: "main" }, host)) as JsonValue;
assert(value.kind === "object" && value.text === null, "an object has no scalar text");
assert(value.entries.some((e) => e.path === "temp" && e.number === 3.5), "leaves are flattened");
const temp = (await webSourceProvider.queries.json.fetch({ pointer: "main.temp" }, host)) as JsonValue;
assert(temp.number === 3.5 && temp.text === "3.5" && temp.kind === "number", "scalar readings");

const list = (await webSourceProvider.queries.jsonList.fetch({ pointer: "items" }, host)) as JsonItem[];
assert(list.map((item) => item.label).join(",") === "A,B,7", "labels are guessed");

const rss = `<?xml version="1.0"?><rss><channel><title>Feed</title>
<item><title><![CDATA[Hello & welcome]]></title><link>https://example.com/1</link><guid>g1</guid>
<description>&lt;p&gt;First &amp;amp; best&lt;/p&gt;</description><pubDate>Tue, 15 Dec 2026 10:00:00 GMT</pubDate></item>
<item><title>Second</title><link>https://example.com/2</link></item></channel></rss>`;
const items = parseFeed(rss);
assert(items.length === 2 && items[0]?.title === "Hello & welcome" && items[0]?.id === "g1", "RSS items");
assert(items[0]?.summary === "First & best", "summary is plain text");
assert(items[1]?.id === "https://example.com/2", "id falls back to the link");

const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Atom one</title>
<link rel="self" href="https://example.com/self"/><link href="https://example.com/a1"/>
<id>urn:1</id><updated>2026-12-16T10:00:00Z</updated><author><name>Ada</name></author>
<summary>Short</summary></entry></feed>`;
const entry = parseFeed(atom)[0];
assert(entry?.link === "https://example.com/a1" && entry.author === "Ada" && entry.published.startsWith("2026"), "Atom");

body = rss;
const fed = (await webSourceProvider.queries.feed.fetch({ limit: 1 }, host)) as FeedItem[];
assert(fed.length === 1, "limit applies");
throws(() => parseFeed("<html>nope</html>"), "HTML is not a feed");

console.log("web-source provider.assert.ts: ok");
