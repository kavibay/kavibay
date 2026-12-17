// Countdown: days until one date, both editable behind the pencil.
const DAY = 86400000;
function inDays(n) {
  const d = new Date(Date.now() + n * DAY);
  return d.toISOString().slice(0, 10);
}
const state = { title: "Holiday", date: inDays(30) };

let saving = Promise.resolve();
/** One write after another, so an older one never lands last. */
function save() {
  const snapshot = JSON.parse(JSON.stringify(state));
  saving = saving.then(() => kavibay.storage.set(snapshot)).catch(() => {});
  return saving;
}

const el = (id) => document.getElementById(id);

function daysLeft() {
  const [y, m, d] = state.date.split("-").map(Number);
  const target = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target - today) / DAY);
}

function render() {
  const left = daysLeft();
  el("title").textContent = state.title || "Countdown";
  el("days").textContent = left === 0 ? "Today" : String(Math.abs(left));
  const date = new Date(state.date + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
  el("when").textContent =
    left === 0 ? date : left > 0 ? `${left === 1 ? "day" : "days"} until ${date}` : `${left === -1 ? "day" : "days"} since ${date}`;
}

el("gear").addEventListener("click", () => {
  el("titleField").value = state.title;
  el("dateField").value = state.date;
  el("edit").classList.add("open");
  el("w").classList.add("editing");
  el("titleField").focus();
});
el("edit").addEventListener("submit", (event) => {
  event.preventDefault();
  state.title = el("titleField").value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(el("dateField").value)) state.date = el("dateField").value;
  el("edit").classList.remove("open");
  el("w").classList.remove("editing");
  render();
  void save();
});

render();
// The day changes at midnight without the widget being reloaded.
setInterval(render, 60000);
(async () => {
  try {
    const saved = await kavibay.storage.get();
    if (saved && typeof saved.date === "string") Object.assign(state, saved);
    render();
  } catch {
    // Keep the defaults; it still counts, it just does not remember.
  }
})();
