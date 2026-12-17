// Copy of the built-in Todo (extensions/todo). Same nestable list, keyboard
// shortcuts (Enter, Tab/Shift+Tab, Ctrl+Enter, Ctrl+↑/↓, Backspace) and drag
// reorder by the grip. "Clear completed" sits under the list instead of the
// card menu. The built-in's palette action ("Add to-do") is not in the copy.

const L = TodoLogic;
let state = L.normalizeState(null);
let hydrated = false;

const root = document.getElementById("root");
const list = document.getElementById("list");

// --- saving: debounced, one write after another ---
let saveTimer = null;
let saving = Promise.resolve();
function saveNow() {
  if (!hydrated) return saving;
  if (saveTimer !== null) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const snapshot = { state: JSON.parse(JSON.stringify(state)) };
  saving = saving.then(() => kavibay.storage.set(snapshot)).catch(() => {});
  return saving;
}
function scheduleSave() {
  if (!hydrated) return;
  if (saveTimer !== null) clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 300);
}
window.addEventListener("pagehide", saveNow);

function patch(updater, rerender = true) {
  state = L.normalizeState({ ...state, items: updater(state.items) });
  scheduleSave();
  if (rerender) render();
}

const itemById = () => new Map(state.items.map((i) => [i.id, i]));
const rows = () => L.visibleRows(state.items);

function focusRow(id, end = false) {
  const input = list.querySelector(`input[data-id="${CSS.escape(id)}"]`);
  if (!input) return;
  input.focus();
  if (end) input.setSelectionRange(input.value.length, input.value.length);
  else input.select();
}

const SVG = {
  chevron: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>',
  check: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 7.5 3 3 6-6" /></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M5 12h14" /><path d="M12 5v14" /></svg>',
};

function render() {
  const active = document.activeElement;
  const focusedId = active && active.dataset ? active.dataset.id : null;
  const caret = focusedId ? [active.selectionStart, active.selectionEnd] : null;
  const byId = itemById();
  const visible = rows();
  const hasNesting = visible.some((r) => r.hasChildren);
  list.textContent = "";

  for (const row of visible) {
    const item = byId.get(row.id);
    const li = document.createElement("li");
    li.className = `row${item.done ? " done" : ""}${dragging && dragging.id === row.id ? " is-dragging" : ""}`;
    li.style.setProperty("--depth", String(row.depth));
    li.dataset.row = row.id;

    if (row.hasChildren) {
      const chevron = document.createElement("button");
      chevron.type = "button";
      chevron.className = `chevron${row.collapsed ? " collapsed" : ""}`;
      chevron.setAttribute("aria-label", row.collapsed ? "Expand" : "Collapse");
      chevron.innerHTML = SVG.chevron;
      chevron.addEventListener("click", () => patch((items) => L.toggleCollapsed(items, row.id)));
      li.append(chevron);
    } else if (hasNesting) {
      const spacer = document.createElement("span");
      spacer.className = "spacer";
      li.append(spacer);
    }

    const check = document.createElement("button");
    check.type = "button";
    check.className = "check";
    check.setAttribute("aria-label", "Toggle completed");
    check.setAttribute("aria-pressed", String(item.done));
    check.innerHTML = `<span class="box${item.done ? " checked" : ""}">${SVG.check}</span>`;
    check.addEventListener("click", () => patch((items) => L.toggleDone(items, row.id)));

    const input = document.createElement("input");
    input.className = "input";
    input.type = "text";
    input.dataset.id = row.id;
    input.value = item.text;
    input.placeholder = "To-do";
    input.spellcheck = false;
    // Typing changes the text only; no re-render, so the caret stays put.
    input.addEventListener("input", () => patch((items) => L.setItemText(items, row.id, input.value), false));
    input.addEventListener("keydown", (event) => onKeydown(event, row.id));

    const del = document.createElement("button");
    del.type = "button";
    del.className = "delete";
    del.setAttribute("aria-label", "Delete");
    del.textContent = "×";
    del.addEventListener("click", () => patch((items) => L.removeItem(items, row.id)));

    const grip = document.createElement("span");
    grip.className = "grip";
    grip.setAttribute("aria-hidden", "true");
    grip.textContent = "⠿";
    grip.addEventListener("pointerdown", (event) => startDrag(event, row.id));

    li.append(check, input, del, grip);
    list.append(li);
  }

  const addRow = document.createElement("li");
  addRow.className = "row";
  const add = document.createElement("button");
  add.type = "button";
  add.className = "add";
  add.innerHTML = `${hasNesting ? '<span class="spacer" aria-hidden="true"></span>' : ""}<span class="add-icon" aria-hidden="true">${SVG.plus}</span><span>Add to-do</span>`;
  add.addEventListener("click", addAtEnd);
  addRow.append(add);
  if (state.items.some((i) => i.done)) {
    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "clear";
    clear.textContent = "Clear completed";
    clear.addEventListener("click", () => patch(L.clearCompleted));
    addRow.append(clear);
  }
  list.append(addRow);

  if (focusedId) {
    const input = list.querySelector(`input[data-id="${CSS.escape(focusedId)}"]`);
    if (input) {
      input.focus();
      if (caret) input.setSelectionRange(caret[0], caret[1]);
    }
  }
}

function addAtEnd() {
  const roots = rows().filter((r) => r.depth === 0);
  const last = roots[roots.length - 1];
  if (last && !itemById().get(last.id).text.trim()) {
    focusRow(last.id);
    return;
  }
  let id = "";
  patch((items) => {
    const result = L.addRootItem(items);
    id = result.newId;
    return result.items;
  });
  focusRow(id);
}

function onKeydown(event, id) {
  const item = itemById().get(id);
  if (!item) return;
  const input = event.target;
  const caret = input.selectionStart || 0;
  const end = input.selectionEnd ?? caret;
  const mod = event.metaKey || event.ctrlKey;
  const visible = rows();
  const index = visible.findIndex((r) => r.id === id);
  const row = visible[index];

  if (event.key === "Enter" && mod) {
    event.preventDefault();
    patch((items) => L.toggleDone(items, id));
    focusRow(id, true);
  } else if (event.key === "Enter") {
    event.preventDefault();
    let newId = "";
    patch((items) => {
      const result = L.addSiblingAfter(items, id);
      newId = result.newId;
      return result.items;
    });
    focusRow(newId);
  } else if (event.key === "Tab") {
    event.preventDefault();
    patch((items) => (event.shiftKey ? L.outdentItem(items, id) : L.indentItem(items, id)));
    focusRow(id, true);
  } else if (event.key === "Escape") {
    event.preventDefault();
    input.blur();
  } else if ((event.key === "ArrowUp" || event.key === "ArrowDown") && mod) {
    event.preventDefault();
    patch((items) => L.moveAmongSiblings(items, id, event.key === "ArrowUp" ? -1 : 1));
    focusRow(id, true);
  } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
    event.preventDefault();
    const next = visible[index + (event.key === "ArrowUp" ? -1 : 1)];
    if (next) focusRow(next.id, true);
  } else if (event.key === "ArrowLeft" && caret === 0 && caret === end && row && row.hasChildren && !row.collapsed) {
    event.preventDefault();
    patch((items) => L.toggleCollapsed(items, id));
    focusRow(id, true);
  } else if (event.key === "ArrowRight" && end === input.value.length && caret === end && row && row.hasChildren && row.collapsed) {
    event.preventDefault();
    patch((items) => L.toggleCollapsed(items, id));
    focusRow(id, true);
  } else if (event.key === "Backspace" && item.text === "") {
    event.preventDefault();
    const previous = visible[index - 1];
    patch((items) => L.removeItem(items, id));
    if (previous) focusRow(previous.id, true);
  }
}

// --- drag reorder by the grip ---
let dragging = null; // { id, pointerId, ghost, offsetX, offsetY, target, placement }

function startDrag(event, id) {
  if (event.button !== 0 || !event.isPrimary || dragging) return;
  const rowEl = event.currentTarget.closest("[data-row]");
  if (!rowEl) return;
  event.preventDefault();
  event.stopPropagation();
  const bounds = rowEl.getBoundingClientRect();
  const ghost = rowEl.cloneNode(true);
  ghost.removeAttribute("data-row");
  ghost.classList.add("ghost");
  ghost.style.width = `${bounds.width}px`;
  ghost.style.height = `${bounds.height}px`;
  document.body.append(ghost);
  dragging = { id, pointerId: event.pointerId, ghost, offsetX: event.clientX - bounds.left, offsetY: event.clientY - bounds.top, target: null, placement: null };
  moveGhost(event.clientX, event.clientY);
  root.classList.add("dragging");
  rowEl.classList.add("is-dragging");
  window.addEventListener("pointermove", onDragMove);
  window.addEventListener("pointerup", onDragUp);
  window.addEventListener("pointercancel", stopDrag);
  window.addEventListener("keydown", onDragKey, true);
}
function moveGhost(x, y) {
  dragging.ghost.style.transform = `translate(${x - dragging.offsetX}px, ${y - dragging.offsetY}px)`;
}
function updateTarget(x, y) {
  for (const el of list.querySelectorAll(".drop-target")) el.classList.remove("drop-target");
  const rowEl = document.elementFromPoint(x, y)?.closest("[data-row]");
  const id = rowEl && rowEl.dataset.row;
  if (!rowEl || !id || id === dragging.id) {
    dragging.target = null;
    dragging.placement = null;
    return;
  }
  const b = rowEl.getBoundingClientRect();
  dragging.target = id;
  dragging.placement = L.placementFromYRatio(b.height > 0 ? (y - b.top) / b.height : 0.5);
  rowEl.classList.add("drop-target");
}
function onDragMove(event) {
  if (!dragging || event.pointerId !== dragging.pointerId) return;
  event.preventDefault();
  moveGhost(event.clientX, event.clientY);
  updateTarget(event.clientX, event.clientY);
}
function onDragUp(event) {
  if (!dragging || event.pointerId !== dragging.pointerId) return;
  updateTarget(event.clientX, event.clientY);
  const { id, target, placement } = dragging;
  stopDrag();
  if (target && placement) patch((items) => L.moveItem(items, id, target, placement));
}
function onDragKey(event) {
  if (event.key !== "Escape") return;
  event.preventDefault();
  event.stopPropagation();
  stopDrag();
}
function stopDrag() {
  if (!dragging) return;
  dragging.ghost.remove();
  dragging = null;
  root.classList.remove("dragging");
  window.removeEventListener("pointermove", onDragMove);
  window.removeEventListener("pointerup", onDragUp);
  window.removeEventListener("pointercancel", stopDrag);
  window.removeEventListener("keydown", onDragKey, true);
  render();
}

render();

(async () => {
  let saved = null;
  try {
    saved = await kavibay.storage.get();
  } catch {
    return; // Not hydrated: nothing is saved over what could not be read.
  }
  if (saved && saved.fromBuiltin) state = L.normalizeState(saved.fromBuiltin.data && saved.fromBuiltin.data.state);
  else if (saved) state = L.normalizeState(saved.state);
  hydrated = true;
  render();
  if (saved && saved.fromBuiltin) saveNow();
})();
