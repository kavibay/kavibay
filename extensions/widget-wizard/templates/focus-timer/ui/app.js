// Focus timer: keeps the end time, not a ticking counter, so a reload or a
// hidden card loses nothing.
const state = { mode: "focus", focusMin: 25, breakMin: 5, endsAt: null, leftMs: 25 * 60000 };

let saving = Promise.resolve();
/** One write after another, so an older one never lands last. */
function save() {
  const snapshot = JSON.parse(JSON.stringify(state));
  saving = saving.then(() => kavibay.storage.set(snapshot)).catch(() => {});
  return saving;
}

const el = (id) => document.getElementById(id);
const length = () => (state.mode === "focus" ? state.focusMin : state.breakMin) * 60000;

function left() {
  return state.endsAt ? Math.max(0, state.endsAt - Date.now()) : state.leftMs;
}

function switchMode() {
  state.mode = state.mode === "focus" ? "break" : "focus";
  state.endsAt = null;
  state.leftMs = length();
}

function render() {
  if (state.endsAt && left() === 0) {
    switchMode();
    void save();
  }
  const ms = left();
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  el("clock").textContent = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  el("mode").textContent = state.mode === "focus" ? "Focus" : "Break";
  el("toggle").textContent = state.endsAt ? "Pause" : ms === length() ? "Start" : "Resume";
  el("fill").style.width = `${Math.round((1 - ms / length()) * 100)}%`;
}

el("toggle").addEventListener("click", () => {
  if (state.endsAt) {
    state.leftMs = left();
    state.endsAt = null;
  } else {
    state.endsAt = Date.now() + state.leftMs;
  }
  render();
  void save();
});
el("reset").addEventListener("click", () => {
  state.endsAt = null;
  state.leftMs = length();
  render();
  void save();
});
el("skip").addEventListener("click", () => {
  switchMode();
  render();
  void save();
});
el("gear").addEventListener("click", () => {
  el("focusField").value = String(state.focusMin);
  el("breakField").value = String(state.breakMin);
  el("edit").classList.add("open");
  el("w").classList.add("editing");
});
el("edit").addEventListener("submit", (event) => {
  event.preventDefault();
  const focus = Math.round(Number(el("focusField").value));
  const rest = Math.round(Number(el("breakField").value));
  if (focus >= 1 && focus <= 180) state.focusMin = focus;
  if (rest >= 1 && rest <= 60) state.breakMin = rest;
  state.endsAt = null;
  state.leftMs = length();
  el("edit").classList.remove("open");
  el("w").classList.remove("editing");
  render();
  void save();
});

render();
setInterval(render, 250);
(async () => {
  try {
    const saved = await kavibay.storage.get();
    if (saved && (saved.mode === "focus" || saved.mode === "break")) Object.assign(state, saved);
    render();
  } catch {
    // Keep the defaults.
  }
})();
