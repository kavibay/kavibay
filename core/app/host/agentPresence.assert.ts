// @ts-nocheck — node:assert; the app tsconfig is browser-only.
import assert from "node:assert/strict";
import { presenceAtWork } from "./agentPresence";

const base = { id: "w", client: "claude", clientName: null, tool: "edit_draft", lastSeen: 0, expiresAt: 100_000 };
assert.equal(presenceAtWork({ ...base, active: true }, 0, 50_000), true, "a running call");
assert.equal(presenceAtWork({ ...base, active: false, editing: true }, 0, 50_000), true, "between begin and end_editing");
assert.equal(presenceAtWork({ ...base, active: false }, 10_000, 12_000), true, "just after a call");
assert.equal(presenceAtWork({ ...base, active: false }, 10_000, 20_000), false, "idle after the grace");
assert.equal(presenceAtWork({ ...base, active: false }, 99_000, 101_000), false, "expired");
console.log("agentPresence asserts passed");
