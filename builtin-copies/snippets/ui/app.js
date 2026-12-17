// Copy of the built-in Snippets (extensions/snippets). The original copies
// from the palette ("Expand Snippet"); a copy has no palette action, so each
// snippet gets a Copy button here, with a field per {placeholder}.

const MAX_SNIPPETS = 50;
const PLACEHOLDER_RE = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
const ICONS = {
  chevron: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="M12 5v14"/></svg>',
};

function placeholdersIn(template) {
  const names = [];
  for (const match of template.matchAll(PLACEHOLDER_RE)) if (!names.includes(match[1])) names.push(match[1]);
  return names;
}
function fill(template, values) {
  return template.replace(PLACEHOLDER_RE, (token, name) => (Object.prototype.hasOwnProperty.call(values, name) ? values[name] : token));
}
function normalizeSnippets(raw) {
  const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.snippets) ? raw.snippets : [];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    if (out.length >= MAX_SNIPPETS) break;
    if (!item || typeof item.id !== "string" || !item.id.trim() || seen.has(item.id.trim())) continue;
    seen.add(item.id.trim());
    out.push({
      id: item.id.trim(),
      name: typeof item.name === "string" ? item.name : "",
      template: typeof item.template === "string" ? item.template : "",
    });
  }
  return out;
}
const newId = () => `snip-${typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36)}`;

let snippets = [];
let collapsed = [];
/** Placeholder values typed per snippet; not saved, like the palette's chips. */
const values = {};
const $list = document.getElementById("list");

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    kavibay.storage.set({ snippets, collapsed }).catch(() => {});
  }, 250);
}

async function copy(row, button) {
  const text = fill(row.template, values[row.id] || {});
  try {
    await kavibay.clipboard.write(text);
    button.textContent = "Copied";
    button.classList.add("done");
  } catch {
    button.textContent = "Could not copy";
  }
  setTimeout(() => {
    button.textContent = "Copy";
    button.classList.remove("done");
  }, 1400);
}

function el(tag, props = {}) {
  return Object.assign(document.createElement(tag), props);
}

function renderRow(row) {
  const isCollapsed = collapsed.includes(row.id);
  const li = el("li", { className: `row${isCollapsed ? " collapsed" : ""}` });

  const toggle = el("button", { type: "button", className: "icon toggle", title: isCollapsed ? "Expand snippet" : "Collapse snippet" });
  toggle.innerHTML = ICONS.chevron;
  toggle.addEventListener("click", () => {
    collapsed = isCollapsed ? collapsed.filter((id) => id !== row.id) : [...collapsed, row.id];
    save();
    render();
  });

  const name = el("input", { className: "name", type: "text", value: row.name, placeholder: "Snippet name", spellcheck: false, autocomplete: "off" });
  name.dataset.snippetName = row.id;
  name.addEventListener("input", () => {
    row.name = name.value;
    save();
  });

  const copyButton = el("button", { type: "button", className: "copy", textContent: "Copy", title: "Copy to clipboard" });
  copyButton.addEventListener("click", () => copy(row, copyButton));

  const remove = el("button", { type: "button", className: "icon delete", title: "Delete snippet" });
  remove.innerHTML = ICONS.trash;
  remove.addEventListener("click", () => {
    snippets = snippets.filter((item) => item.id !== row.id);
    collapsed = collapsed.filter((id) => id !== row.id);
    save();
    render();
  });

  li.append(toggle, name, copyButton, remove);

  if (isCollapsed) {
    const preview = el("button", { type: "button", className: "preview", textContent: row.template || "Empty template" });
    preview.addEventListener("click", () => toggle.click());
    li.append(preview);
  } else {
    const template = el("textarea", { className: "template", value: row.template, placeholder: "Hi {name}, thanks for reaching out!", spellcheck: false, rows: 2 });
    template.addEventListener("input", () => {
      row.template = template.value;
      save();
      // New or removed placeholders change the fields below; the textarea keeps focus.
      renderFills(li, row, copyButton);
    });
    li.append(template);
  }

  renderFills(li, row, copyButton);
  return li;
}

/** One field per {placeholder}, under the template; replaced only when the names change. */
function renderFills(li, row, copyButton) {
  const names = placeholdersIn(row.template);
  const old = li.querySelector(".fills");
  if (old && old.dataset.names === names.join(",")) return;
  if (old) old.remove();
  if (names.length === 0) return;
  const fills = el("div", { className: "fills" });
  fills.dataset.names = names.join(",");
  const own = (values[row.id] = values[row.id] || {});
  for (const placeholder of names) {
    const input = el("input", { className: "fill", type: "text", value: own[placeholder] || "", placeholder: `{${placeholder}}` });
    input.addEventListener("input", () => {
      own[placeholder] = input.value;
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") copy(row, copyButton);
    });
    fills.append(input);
  }
  li.append(fills);
}

function render() {
  const items = snippets.map(renderRow);
  const addItem = el("li");
  const add = el("button", { type: "button", className: "add" });
  add.innerHTML = `${ICONS.plus}<span>Add snippet</span>`;
  add.addEventListener("click", () => {
    if (snippets.length >= MAX_SNIPPETS) return;
    const row = { id: newId(), name: "Snippet", template: "" };
    snippets = [...snippets, row];
    save();
    render();
    const input = $list.querySelector(`input[data-snippet-name="${CSS.escape(row.id)}"]`);
    if (input) {
      input.focus();
      input.select();
    }
  });
  const hint = el("p", { className: "hint" });
  hint.innerHTML = "Write <code>{name}</code> where a value goes; fill it in and press Copy.";
  addItem.append(add, hint);
  $list.replaceChildren(...items, addItem);
}

render();

(async () => {
  let saved = null;
  try {
    saved = await kavibay.storage.get();
  } catch {
    return;
  }
  const from = saved && saved.fromBuiltin;
  if (from) {
    snippets = normalizeSnippets(from.shared && from.shared.snippets);
    const folded = from.data && from.data.collapsed;
    collapsed = Array.isArray(folded) ? folded.filter((id) => typeof id === "string") : [];
  } else if (saved) {
    snippets = normalizeSnippets(saved.snippets);
    collapsed = Array.isArray(saved.collapsed) ? saved.collapsed.filter((id) => typeof id === "string") : [];
  }
  render();
  if (from) kavibay.storage.set({ snippets, collapsed }).catch(() => {});
})();
