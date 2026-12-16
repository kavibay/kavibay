// Weekly goal: a count that starts again every Monday.
function weekStart(date = new Date()) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.toLocaleDateString("en-CA");
}
const state = { week: weekStart(), done: 0, goal: 100, unit: "pages", title: "Reading" };

let saving = Promise.resolve();
/** One write after another, so an older one never lands last. */
function save() {
  const snapshot = JSON.parse(JSON.stringify(state));
  saving = saving.then(() => kavibay.storage.set(snapshot)).catch(() => {});
  return saving;
}

const el = (id) => document.getElementById(id);

function rollOver() {
  if (state.week !== weekStart()) {
    state.week = weekStart();
    state.done = 0;
  }
}

function render() {
  rollOver();
  el("title").textContent = `${state.title || "Goal"} · this week`;
  el("done").textContent = String(state.done);
  const remaining = Math.max(0, state.goal - state.done);
  el("of").textContent = remaining ? `of ${state.goal} ${state.unit} · ${remaining} to go` : `of ${state.goal} ${state.unit} · done!`;
  el("fill").style.width = `${Math.min(100, Math.round((state.done / state.goal) * 100))}%`;
}

for (const button of document.querySelectorAll("[data-add]")) {
  button.addEventListener("click", () => {
    rollOver();
    state.done = Math.max(0, state.done + Number(button.dataset.add));
    render();
    void save();
  });
}
el("gear").addEventListener("click", () => {
  el("titleField").value = state.title;
  el("goalField").value = String(state.goal);
  el("unitField").value = state.unit;
  el("edit").classList.add("open");
  el("w").classList.add("editing");
});
el("edit").addEventListener("submit", (event) => {
  event.preventDefault();
  const goal = Math.round(Number(el("goalField").value));
  if (goal >= 1) state.goal = goal;
  state.title = el("titleField").value.trim();
  state.unit = el("unitField").value.trim() || state.unit;
  el("edit").classList.remove("open");
  el("w").classList.remove("editing");
  render();
  void save();
});

render();
setInterval(render, 60000);
(async () => {
  try {
    const saved = await kavibay.storage.get();
    if (saved) {
      Object.assign(state, saved);
      render();
    }
  } catch {
    // Keep the defaults.
  }
})();
