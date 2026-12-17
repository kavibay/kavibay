/** Host-served in every package document; widgets do not implement host gestures. */
(function forwardWidgetGestures() {
  // Pointer events never bubble out of the iframe into the host's card.
  window.addEventListener("pointerdown", function () {
    parent.postMessage({ type: "kavibay.ext.pointerdown" }, "*");
  }, { capture: true });

  // A right-click opens the card menu, as it does on a built-in card, instead of
  // the browser's own menu. Bubble phase on window, so a widget with its own
  // right-click menu (one that calls preventDefault) keeps it.
  window.addEventListener("contextmenu", function (event) {
    if (event.defaultPrevented) return;
    event.preventDefault();
    parent.postMessage({ type: "kavibay.ext.contextmenu", x: event.clientX, y: event.clientY }, "*");
  });

  var gestureScale = null;
  function send(change) {
    parent.postMessage(Object.assign({ type: "kavibay.ext.zoom" }, change), "*");
  }
  window.addEventListener("wheel", function (event) {
    if (!(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    // WebKit may emit both streams for a pinch; its gesture scale wins.
    if (gestureScale !== null) return;
    send({ kind: "wheel", deltaY: event.deltaY, deltaMode: event.deltaMode });
  }, { capture: true, passive: false });

  window.addEventListener("gesturestart", function (event) {
    event.preventDefault();
    event.stopImmediatePropagation();
    gestureScale = 1;
  }, { capture: true, passive: false });
  window.addEventListener("gesturechange", function (event) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (gestureScale === null || !Number.isFinite(event.scale) || event.scale <= 0) return;
    send({ kind: "pinch", factor: event.scale / gestureScale });
    gestureScale = event.scale;
  }, { capture: true, passive: false });
  window.addEventListener("gestureend", function (event) {
    event.preventDefault();
    event.stopImmediatePropagation();
    gestureScale = null;
  }, { capture: true, passive: false });
})();

/**
 * The host's design tokens, read where this frame's card draws it (a card with
 * its own colour has its own ink). A package that writes
 * `rgba(var(--fg-rgb, 232, 232, 234), 0.92)` follows them; the fallback is what
 * it shows before the first message and outside the app. Only these names are
 * written, and only from the parent: the list is `SANDBOX_THEME_TOKENS` in
 * sdk/extension/contract/sandbox-guest.ts, which contract frames apply the same
 * way through their own guest.
 */
(function applyHostTheme() {
  var TOKENS = [
    "--fg-rgb", "--inset-rgb", "--surface-bg-rgb", "--font-family",
    "--text", "--text-muted", "--text-faint",
    "--border", "--border-strong", "--fill", "--fill-hover", "--inset-bg",
    "--surface-radius", "--native-color-scheme",
  ];
  window.addEventListener("message", function (event) {
    if (event.source !== parent) return;
    var data = event.data;
    if (!data || data.type !== "kavibay.ext.theme" || typeof data.theme !== "object" || data.theme === null) return;
    var root = document.documentElement;
    for (var i = 0; i < TOKENS.length; i++) {
      var value = data.theme[TOKENS[i]];
      if (typeof value === "string" && value) root.style.setProperty(TOKENS[i], value);
    }
  });
})();
