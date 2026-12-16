// Water: glasses today against a goal. Starts again at zero every day.
const today = () => new Date().toLocaleDateString("en-CA");
const state = { day: today(), glasses: 0, goal: 8 };

let saving = Promise.resolve();
/** One write after another, so an older one never lands last. */
function save() {
  const snapshot = JSON.parse(JSON.stringify(state));
  saving = saving.then(() => kavibay.storage.set(snapshot)).catch(() => {});
  return saving;
}

const el = (id) => document.getElementById(id);

function rollOver() {
  if (state.day !== today()) {
    state.day = today();
    state.glasses = 0;
  }
}

function render() {
  rollOver();
  el("count").textContent = String(state.glasses);
  el("goal").textContent = ` / ${state.goal}`;
  const dots = el("dots");
  dots.textContent = "";
  for (let i = 0; i < state.goal; i += 1) {
    const dot = document.createElement("span");
    dot.className = i < state.glasses ? "dot on" : "dot";
    dots.append(dot);
  }
}

function change(by) {
  rollOver();
  state.glasses = Math.max(0, Math.min(99, state.glasses + by));
  render();
  void save();
}
el("plus").addEventListener("click", () => change(1));
el("minus").addEventListener("click", () => change(-1));
el("gear").addEventListener("click", () => {
  el("goalField").value = String(state.goal);
  el("edit").classList.add("open");
  el("w").classList.add("editing");
  el("goalField").focus();
});
el("edit").addEventListener("submit", (event) => {
  event.preventDefault();
  const goal = Math.round(Number(el("goalField").value));
  if (goal >= 1 && goal <= 30) state.goal = goal;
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
      state.goal = Number(saved.goal) || state.goal;
      // Yesterday's glasses do not count today.
      if (saved.day === today()) state.glasses = Number(saved.glasses) || 0;
    }
    render();
  } catch {
    // Keep the defaults.
  }
})();
