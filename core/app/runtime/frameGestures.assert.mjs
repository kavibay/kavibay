import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

function dispatch(target, type, fields = {}) {
  const event = new Event(type, { cancelable: true });
  Object.assign(event, fields);
  target.dispatchEvent(event);
  return event;
}

// Execute the exact classic script injected by Rust, with a real EventTarget.
const guest = new EventTarget();
const sent = [];
runInNewContext(readFileSync(new URL("./frameGestures.js", import.meta.url), "utf8"), {
  window: guest, parent: { postMessage: (data) => sent.push(data) },
});
assert.equal(dispatch(guest, "wheel", { deltaY: 5, deltaMode: 0 }).defaultPrevented, false);
assert.equal(sent.length, 0);
assert.equal(dispatch(guest, "wheel", { ctrlKey: true, deltaY: -100, deltaMode: 0 }).defaultPrevented, true);
assert.equal(JSON.stringify(sent.pop()), JSON.stringify({ type: "kavibay.ext.zoom", kind: "wheel", deltaY: -100, deltaMode: 0 }));
dispatch(guest, "gesturestart");
dispatch(guest, "gesturechange", { scale: 1.5 });
dispatch(guest, "gesturechange", { scale: 2 });
dispatch(guest, "wheel", { ctrlKey: true, deltaY: -100, deltaMode: 0 });
assert.equal(sent.length, 2);
assert.equal(sent[0].factor, 1.5);
assert.equal(sent[1].factor, 2 / 1.5);
dispatch(guest, "gestureend");
dispatch(guest, "wheel", { metaKey: true, deltaY: 10, deltaMode: 1 });
assert.equal(sent.length, 3);

sent.length = 0;
assert.equal(dispatch(guest, "contextmenu", { clientX: 12, clientY: 34 }).defaultPrevented, true,
  "the browser's own menu never shows on a widget");
assert.equal(JSON.stringify(sent.pop()), JSON.stringify({ type: "kavibay.ext.contextmenu", x: 12, y: 34 }),
  "a right-click asks the host for the card menu");
const own = new Event("contextmenu", { cancelable: true });
own.preventDefault();
guest.dispatchEvent(own);
assert.equal(sent.length, 0, "a widget with its own right-click menu keeps it");

guest.addEventListener("pointerdown", (event) => event.stopImmediatePropagation());
for (const button of [0, 1, 2]) {
  assert.equal(dispatch(guest, "pointerdown", { button }).defaultPrevented, false,
    "keeping a widget never swallows its own pointer interaction");
  assert.equal(JSON.stringify(sent.pop()), JSON.stringify({ type: "kavibay.ext.pointerdown" }),
    "every mouse button is forwarded before the widget can stop propagation");
}
console.log("frameGestures.assert.mjs: ok");
