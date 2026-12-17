// Copy of the built-in Notes (extensions/notes): a rich-text note stored as
// Markdown. The built-in uses the Tiptap editor; this copy edits the same
// Markdown with a plain contenteditable (see markdown.js). The widget menu's
// "Show formatting" and "Copy as Markdown" are the Aa / Copy buttons that
// appear on hover. The palette action (New Note) is not part of the copy.

const DEBOUNCE_MS = 300;
const $ = (id) => document.getElementById(id);
const editor = $("editor");

let state = { markdown: "", width: 280, height: 200, toolbarVisible: false };
let hydrated = false;
let saveTimer = null;
let savedRange = null;

function normalizeState(raw) {
  const v = raw && typeof raw === "object" ? raw : {};
  const clamp = (n, lo, hi, d) => (Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d);
  return {
    markdown: typeof v.markdown === "string" ? v.markdown : "",
    width: clamp(v.width, 180, 900, 280),
    height: clamp(v.height, 120, 700, 200),
    toolbarVisible: v.toolbarVisible === true,
  };
}
const isValidUrl = (value) => {
  try {
    const u = new URL(value.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
};

function persist() {
  if (!hydrated) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  state.markdown = NotesMarkdown.toMarkdown(editor);
  kavibay.storage.set({ state }).catch(() => {});
}
function schedulePersist() {
  if (!hydrated) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persist, DEBOUNCE_MS);
}
window.addEventListener("pagehide", persist);

function markEmpty() {
  const empty = editor.textContent.trim() === "" && !editor.querySelector("li, h1, h2, input");
  editor.classList.toggle("empty", empty);
}

function toast(text) {
  const el = $("toast");
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (el.hidden = true), 1200);
}

// --- formatting ---------------------------------------------------------------

document.execCommand("defaultParagraphSeparator", false, "p");

function blockAtCaret() {
  const sel = getSelection();
  if (!sel.rangeCount) return null;
  let node = sel.getRangeAt(0).startContainer;
  while (node && node !== editor) {
    if (node.nodeType === 1 && /^(P|DIV|H1|H2|LI)$/.test(node.tagName)) return node;
    node = node.parentNode;
  }
  return null;
}
const closest = (selector) => {
  const block = blockAtCaret();
  return block && block.closest ? block.closest(selector) : null;
};

function ensureCheckboxes() {
  for (const li of editor.querySelectorAll("ul.task > li")) {
    let box = li.firstElementChild;
    if (!box || box.tagName !== "INPUT") {
      box = document.createElement("input");
      box.type = "checkbox";
      box.contentEditable = "false";
      li.prepend(box);
    }
    box.checked = li.dataset.checked === "true";
  }
  for (const box of editor.querySelectorAll("li > input[type=checkbox]")) {
    if (!box.parentElement.parentElement.classList.contains("task")) box.remove();
  }
}

function toggleTaskList() {
  const task = closest("ul.task");
  if (task) {
    for (const box of task.querySelectorAll(":scope > li > input")) box.remove();
    task.classList.remove("task");
    document.execCommand("insertUnorderedList");
  } else {
    if (!closest("ul")) document.execCommand("insertUnorderedList");
    const list = closest("ul");
    if (list) {
      list.classList.add("task");
      for (const li of list.children) li.dataset.checked = li.dataset.checked === "true" ? "true" : "false";
    }
  }
  ensureCheckboxes();
}
function toggleHeading(level) {
  const tag = `H${level}`;
  const block = blockAtCaret();
  document.execCommand("formatBlock", false, block && block.tagName === tag ? "p" : tag.toLowerCase());
}

const FORMAT = [
  { label: "B", tip: "Bold (Ctrl+B)", run: () => document.execCommand("bold"), active: () => document.queryCommandState("bold") },
  { label: "I", cls: "i", tip: "Italic (Ctrl+I)", run: () => document.execCommand("italic"), active: () => document.queryCommandState("italic") },
  { label: "U", cls: "u", tip: "Underline (Ctrl+U)", run: () => document.execCommand("underline"), active: () => document.queryCommandState("underline") },
  { label: "S", cls: "s", tip: "Strikethrough", run: () => document.execCommand("strikeThrough"), active: () => document.queryCommandState("strikeThrough") },
  { label: "H1", tip: "Heading 1", run: () => toggleHeading(1), active: () => Boolean(closest("h1")) },
  { label: "H2", tip: "Heading 2", run: () => toggleHeading(2), active: () => Boolean(closest("h2")) },
  { label: "•", tip: "Bullet list", run: () => document.execCommand("insertUnorderedList"), active: () => Boolean(closest("ul:not(.task)")) },
  { label: "1.", tip: "Numbered list", run: () => document.execCommand("insertOrderedList"), active: () => Boolean(closest("ol")) },
  { label: "☑", tip: "Checklist", run: toggleTaskList, active: () => Boolean(closest("ul.task")) },
  { label: "Link", tip: "Link", run: openLink, active: () => Boolean(closest("a") || linkAtCaret()) },
];

function linkAtCaret() {
  const sel = getSelection();
  if (!sel.rangeCount) return null;
  let node = sel.getRangeAt(0).startContainer;
  while (node && node !== editor) {
    if (node.nodeType === 1 && node.tagName === "A") return node;
    node = node.parentNode;
  }
  return null;
}

function renderToolbar() {
  const bar = $("toolbar");
  bar.hidden = !state.toolbarVisible;
  $("toggleToolbar").title = state.toolbarVisible ? "Hide formatting" : "Show formatting";
  if (!state.toolbarVisible) return;
  bar.replaceChildren(
    ...FORMAT.map((f) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn";
      b.title = f.tip;
      b.innerHTML = `<span class="${f.cls || ""}">${f.label}</span>`;
      b.addEventListener("mousedown", (e) => e.preventDefault()); // keep the selection
      b.addEventListener("click", () => {
        editor.focus();
        f.run();
        afterEdit();
      });
      try {
        if (editor.contains(document.activeElement) || document.activeElement === editor) b.classList.toggle("active", Boolean(f.active()));
      } catch {
        // queryCommandState can throw without a selection.
      }
      return b;
    }),
  );
}
document.addEventListener("selectionchange", () => {
  if (state.toolbarVisible && document.activeElement === editor) renderToolbar();
});

// --- links ------------------------------------------------------------------

function openLink() {
  const sel = getSelection();
  savedRange = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
  const existing = linkAtCaret();
  $("linkInput").value = existing ? existing.getAttribute("href") || "" : "";
  $("linkError").hidden = true;
  $("linkPop").hidden = false;
  $("linkInput").focus();
}
function restoreSelection() {
  editor.focus();
  if (!savedRange) return;
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(savedRange);
}
function closeLink() {
  $("linkPop").hidden = true;
}
function applyLink() {
  const url = $("linkInput").value.trim();
  if (!isValidUrl(url)) {
    $("linkError").hidden = false;
    return;
  }
  restoreSelection();
  const existing = linkAtCaret();
  if (existing) existing.setAttribute("href", url);
  else if (getSelection().isCollapsed) document.execCommand("insertHTML", false, `<a href="${url.replace(/"/g, "&quot;")}">${url.replace(/</g, "&lt;")}</a>`);
  else document.execCommand("createLink", false, url);
  closeLink();
  afterEdit();
}
function removeLink() {
  restoreSelection();
  const existing = linkAtCaret();
  if (existing) existing.replaceWith(...existing.childNodes);
  else document.execCommand("unlink");
  closeLink();
  afterEdit();
}
$("linkOk").addEventListener("click", applyLink);
$("linkRemove").addEventListener("click", removeLink);
$("linkCancel").addEventListener("click", closeLink);
$("linkInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    applyLink();
  }
  if (e.key === "Escape") closeLink();
});

// Links open in the browser on click: the SDK catches <a href> clicks and
// hands them to kavibay.openExternal (open.external, https only).

// --- typing -----------------------------------------------------------------

/** "- ", "1. ", "[ ] ", "# ", "## " at the start of a paragraph turn it into that block. */
function markdownShortcut() {
  const block = blockAtCaret();
  if (!block || block.tagName !== "P") return false;
  const text = block.textContent.replace(/\u00a0/g, " ");
  const rules = [
    [/^[-*] $/, () => document.execCommand("insertUnorderedList")],
    [/^1[.)] $/, () => document.execCommand("insertOrderedList")],
    [/^\[ ?\] $/, () => toggleTaskList()],
    [/^# $/, () => toggleHeading(1)],
    [/^## $/, () => toggleHeading(2)],
  ];
  for (const [re, run] of rules) {
    if (!re.test(text)) continue;
    block.textContent = "";
    block.appendChild(document.createElement("br"));
    const range = document.createRange();
    range.setStart(block, 0);
    range.collapse(true);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    run();
    return true;
  }
  return false;
}

function afterEdit() {
  ensureCheckboxes();
  markEmpty();
  schedulePersist();
  if (state.toolbarVisible) renderToolbar();
}

editor.addEventListener("input", (event) => {
  if (event.inputType === "insertText" && event.data === " ") markdownShortcut();
  afterEdit();
});
editor.addEventListener("click", (event) => {
  const box = event.target;
  if (box && box.tagName === "INPUT" && box.type === "checkbox") {
    const li = box.parentElement;
    li.dataset.checked = box.checked ? "true" : "false";
    schedulePersist();
  }
});
editor.addEventListener("keydown", (event) => {
  // Tab nests a list item, Shift+Tab lifts it, like the built-in.
  if (event.key === "Tab" && closest("li")) {
    event.preventDefault();
    document.execCommand(event.shiftKey ? "outdent" : "indent");
    afterEdit();
  }
});
editor.addEventListener("paste", (event) => {
  const text = event.clipboardData && event.clipboardData.getData("text/plain");
  if (text === null || text === undefined) return;
  event.preventDefault();
  const html = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"))
    .join("<br>");
  document.execCommand("insertHTML", false, html);
});
$("wrap").addEventListener("pointerdown", (event) => {
  if (event.target === $("wrap")) {
    editor.focus();
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }
});

// --- corner buttons -----------------------------------------------------------

$("toggleToolbar").addEventListener("click", () => {
  state.toolbarVisible = !state.toolbarVisible;
  if (!state.toolbarVisible) closeLink();
  renderToolbar();
  persist();
});
$("copyMd").addEventListener("click", async () => {
  const markdown = NotesMarkdown.toMarkdown(editor);
  if (!markdown) return;
  try {
    await kavibay.clipboard.write(markdown);
    toast("Copied as Markdown");
  } catch {
    toast("Could not copy");
  }
});

function load(next) {
  state = normalizeState(next);
  editor.innerHTML = NotesMarkdown.toHtml(state.markdown);
  ensureCheckboxes();
  markEmpty();
  renderToolbar();
}

load(null);

(async () => {
  let saved = null;
  try {
    saved = await kavibay.storage.get();
  } catch {
    return;
  }
  const from = saved && saved.fromBuiltin;
  load(from ? from.data && from.data.state : saved && saved.state);
  hydrated = true;
  // Store the original's Markdown as it was; it is re-written only once edited.
  if (from) kavibay.storage.set({ state }).catch(() => {});
})();
