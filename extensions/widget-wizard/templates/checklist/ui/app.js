// List: add, tick, remove. Ticked items stay until removed.
const state = { items: [
  { id: 1, text: "Water the plants", done: false },
  { id: 2, text: "Call the dentist", done: false },
  { id: 3, text: "Buy oat milk", done: true },
] };

let saving = Promise.resolve();
/** One write after another, so an older one never lands last. */
function save() {
  const snapshot = JSON.parse(JSON.stringify(state));
  saving = saving.then(() => kavibay.storage.set(snapshot)).catch(() => {});
  return saving;
}

const el = (id) => document.getElementById(id);

function render() {
  const list = el("items");
  list.textContent = "";
  for (const item of state.items) {
    const row = document.createElement("div");
    row.className = item.done ? "item done" : "item";
    const check = document.createElement("button");
    check.type = "button";
    check.className = "check";
    check.setAttribute("aria-pressed", item.done ? "true" : "false");
    check.setAttribute("aria-label", item.text);
    check.addEventListener("click", () => {
      item.done = !item.done;
      render();
      void save();
    });
    const text = document.createElement("span");
    text.className = "text";
    text.textContent = item.text;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Remove ${item.text}`);
    remove.addEventListener("click", () => {
      state.items = state.items.filter((each) => each !== item);
      render();
      void save();
    });
    row.append(check, text, remove);
    list.append(row);
  }
  const done = state.items.filter((item) => item.done).length;
  el("progress").textContent = state.items.length ? `${done} of ${state.items.length}` : "";
}

el("add").addEventListener("submit", (event) => {
  event.preventDefault();
  const text = el("newItem").value.trim();
  if (!text) return;
  const id = state.items.reduce((max, item) => Math.max(max, item.id), 0) + 1;
  state.items.push({ id, text, done: false });
  el("newItem").value = "";
  render();
  void save();
});

render();
(async () => {
  try {
    const saved = await kavibay.storage.get();
    if (saved && Array.isArray(saved.items)) state.items = saved.items;
    render();
  } catch {
    // Keep the defaults.
  }
})();
