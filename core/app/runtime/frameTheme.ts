/**
 * The theme a package frame should render in, read where the frame sits.
 *
 * A frame is a separate document and inherits nothing, so the host hands it the
 * tokens. They are read from the iframe element rather than from the document
 * root: a card with its own solid colour gives its body a different ink
 * (styles.css, `--widget-ink-rgb`), and only the element inside that body sees
 * it. On a plain glass card the two readings are the same.
 */
import { readTheme, type SandboxTheme } from "../extension-host/sandboxTheme";

export function frameTheme(frame: Element | null | undefined): SandboxTheme {
  const computed = getComputedStyle(frame ?? document.documentElement);
  return readTheme((token) => computed.getPropertyValue(token));
}

/**
 * Calls `push` when the theme around `frame` may have changed: the app's mode
 * or tokens (attributes on the root), the system scheme under "auto", or the
 * card's own look (its inline style). The card's style also changes on every
 * resize step, so calls are coalesced to one per frame and only a theme that
 * differs from the last one is pushed. Returns the cleanup.
 */
export function watchFrameTheme(
  frame: () => Element | null | undefined,
  push: (theme: SandboxTheme) => void,
): () => void {
  let last = "";
  let scheduled = 0;
  const run = () => {
    scheduled = 0;
    const theme = frameTheme(frame());
    const key = JSON.stringify(theme);
    if (key === last) return;
    last = key;
    push(theme);
  };
  const schedule = () => {
    if (!scheduled) scheduled = requestAnimationFrame(run);
  };

  const observer = new MutationObserver(schedule);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["style", "class", "data-color-mode"],
  });
  const card = frame()?.closest(".widget-card");
  if (card) observer.observe(card, { attributes: true, attributeFilter: ["style"] });
  const systemScheme = typeof matchMedia === "function"
    ? matchMedia("(prefers-color-scheme: dark)")
    : undefined;
  systemScheme?.addEventListener("change", schedule);

  return () => {
    observer.disconnect();
    if (scheduled) cancelAnimationFrame(scheduled);
    systemScheme?.removeEventListener("change", schedule);
  };
}
