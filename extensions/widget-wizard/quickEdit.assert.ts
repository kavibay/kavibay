// @ts-nocheck — node:assert/node:fs; the app tsconfig is browser-only.
import assert from "node:assert/strict";
import {
  contractProviderIds,
  grantSignature,
  manifestPermissions,
  sameFiles,
  shortSummary,
} from "./quickEdit";

const file = (path: string, contents: string) => ({ path, contents });
const manifest = (value: unknown) => file("manifest.json", JSON.stringify(value));

// Permissions are read leniently.
assert.deepEqual(manifestPermissions([manifest({ permissions: ["storage.instance", 3] })]), ["storage.instance"]);
assert.deepEqual(manifestPermissions([file("manifest.json", "{")]), []);

// Provider ids from both spellings, without duplicates.
assert.deepEqual(
  contractProviderIds([manifest({ widget: { requires: { providers: ["tado", { id: "waqi" }, "tado"] } } })]),
  ["tado", "waqi"],
);

// A change to code or look keeps the grant; a new permission or endpoint does not.
const before = [manifest({ id: "w", permissions: ["storage.instance"] }), file("ui/app.js", "a")];
const restyled = [manifest({ id: "w", name: "New", permissions: ["storage.instance"] }), file("ui/app.js", "b")];
assert.equal(grantSignature(before), grantSignature(restyled));
const morePermissions = [manifest({ id: "w", permissions: ["storage.instance", "network.declared"] })];
assert.notEqual(grantSignature(before), grantSignature(morePermissions));
const withApi = [...before, file("api.json", '{"endpoints":[]}')];
assert.notEqual(grantSignature(before), grantSignature(withApi));
// Order of permissions does not matter.
assert.equal(
  grantSignature([manifest({ permissions: ["a", "b"] })]),
  grantSignature([manifest({ permissions: ["b", "a"] })]),
);

// A leftover checkout equals the saved files in any order.
assert.ok(sameFiles(before, [...before].reverse()));
assert.ok(!sameFiles(before, restyled));

// The card shows one short sentence.
assert.equal(shortSummary(""), "Changed.");
assert.equal(shortSummary("Made the numbers bigger. Also tidied the CSS."), "Made the numbers bigger.");
assert.ok(shortSummary("x".repeat(300)).length <= 140);

console.log("quickEdit asserts passed");
