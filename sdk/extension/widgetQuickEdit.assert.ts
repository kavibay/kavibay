// SPDX-License-Identifier: MIT
// @ts-nocheck — node:assert; the app tsconfig is browser-only.
import assert from "node:assert/strict";
import { quickEditRequestProblem } from "./widgetQuickEdit";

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
console.log("widgetQuickEdit asserts passed");
