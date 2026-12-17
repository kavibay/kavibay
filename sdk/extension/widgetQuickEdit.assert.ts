// SPDX-License-Identifier: MIT
// @ts-nocheck — node:assert; the app tsconfig is browser-only.
import assert from "node:assert/strict";
import { isQuickEditTextFile, quickEditFilesBlock, quickEditRequestProblem } from "./widgetQuickEdit";

assert.equal(quickEditRequestProblem({ requestId: "a", packageId: "w", text: "bigger" }), null);
assert.equal(quickEditRequestProblem({ requestId: "a", builtin: "clock", text: "red" }), null);
assert.equal(quickEditRequestProblem({ requestId: "a", packageId: "w", text: "  " }), "empty");
assert.equal(quickEditRequestProblem({ requestId: "a", text: "x" }), "missing_target");
assert.equal(
  quickEditRequestProblem({ requestId: "a", packageId: "w", builtin: "clock", text: "x" }),
  "missing_target",
);
assert.equal(quickEditRequestProblem({ requestId: "a", packageId: "w", text: "", undoOf: "b" }), null);
assert.equal(quickEditRequestProblem({ requestId: "", packageId: "w", text: "x" }), "missing_request_id");
assert.equal(quickEditRequestProblem({ requestId: "a", packageId: "w", text: "x".repeat(2001) }), "too_long");
assert.equal(quickEditRequestProblem({ requestId: "a", builtin: "notes", text: "", approveOf: "b" }), null);
assert.equal(quickEditRequestProblem({ requestId: "a", builtin: "notes", text: "", declineOf: "b" }), null);
// Attachments alone are a request: "make it look like this" is the picture.
assert.equal(quickEditRequestProblem({ requestId: "a", packageId: "w", text: "", attachments: 1 }), null);
assert.equal(quickEditRequestProblem({ requestId: "a", packageId: "w", text: "x", attachments: 13 }), "too_many_attachments");
assert.equal(isQuickEditTextFile({ name: "data.CSV", type: "" }), true);
assert.equal(isQuickEditTextFile({ name: "notes", type: "text/plain" }), true);
assert.equal(isQuickEditTextFile({ name: "photo.png", type: "image/png" }), false);
assert.equal(isQuickEditTextFile({ name: "report.pdf", type: "application/pdf" }), false);
const block = quickEditFilesBlock([{ name: "a.csv", text: "x,y" }]);
assert.equal(block, 'Attached file "a.csv":\n```\nx,y\n```');
assert.ok(quickEditFilesBlock([{ name: "b.md", text: "```js```" }]).includes("~~~~"));
assert.ok(quickEditFilesBlock([{ name: "big.txt", text: "z".repeat(70_000) }]).includes("cut to its first part"));
assert.equal(quickEditRequestProblem({ requestId: "a", packageId: "w", text: "", applyDraft: true }), null);
assert.equal(quickEditRequestProblem({ requestId: "a", builtin: "notes", text: "", applyDraft: true }), "missing_target");
assert.equal(quickEditRequestProblem({ requestId: "a", packageId: "w", text: "", cancelOf: "b" }), null);
console.log("widgetQuickEdit asserts passed");
