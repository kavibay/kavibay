// Habits: the last seven days per habit; only today can be ticked.
const key = (date) => date.toLocaleDateString("en-CA");
const state = { habits: [
  { name: "Read", days: {} },
  { name: "Exercise", days: {} },
  { name: "Sleep by 11", days: {} },
] };

let saving = Promise.resolve();
/** One write after another, so an older one never lands last. */
function save() {
  const snapshot = JSON.parse(JSON.stringify(state));
  saving = saving.then(() => kavibay.storage.set(snapshot)).catch(() => {});
  return saving;
}

const el = (id) => document.getElementById(id);

function lastDays(n) {
  const days = [];
  for (let i = n - 1; i >= 0; i -= 1) days.push(new Date(Date.now() - i * 86400000));
  return days;
}

/** Days in a row up to today (or yesterday, while today is still open). */
function streak(habit) {
  let count = 0;
  let at = new Date();
  if (!habit.days[key(at)]) at = new Date(at.getTime() - 86400000);
  while (habit.days[key(at)]) {
    count += 1;
    at = new Date(at.getTime() - 86400000);
  }
  return count;
}

function render() {
  const list = el("habits");
  list.textContent = "";
  const todayKey = key(new Date());
  for (const habit of state.habits) {
    const row = document.createElement("div");
    row.className = "habit";
    const name = document.createElement("span");
    name.className = "habit-name";
    name.textContent = habit.name;
    const days = document.createElement("span");
    days.className = "days";
    for (const day of lastDays(7)) {
      const k = key(day);
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className = "day" + (habit.days[k] ? " on" : "") + (k === todayKey ? " today" : "");
      dot.disabled = k !== todayKey;
      dot.title = day.toLocaleDateString(undefined, { weekday: "long" });
      dot.setAttribute("aria-pressed", habit.days[k] ? "true" : "false");
      dot.setAttribute("aria-label", `${habit.name}, ${dot.title}`);
      if (k === todayKey) {
        dot.addEventListener("click", () => {
          if (habit.days[k]) delete habit.days[k];
          else habit.days[k] = true;
          render();
          void save();
        });
      }
      days.append(dot);
    }
    const count = document.createElement("span");
    count.className = "streak";
    count.textContent = `${streak(habit)}d`;
    count.title = "Streak";
    row.append(name, days, count);
    list.append(row);
  }
}

function renderEdit() {
  const list = el("editList");
  list.textContent = "";
  state.habits.forEach((habit, index) => {
    const row = document.createElement("div");
    row.className = "edit-item";
    const field = document.createElement("input");
    field.className = "field";
    field.value = habit.name;
    field.maxLength = 40;
    field.addEventListener("change", () => {
      habit.name = field.value.trim() || habit.name;
      void save();
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "btn";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Remove ${habit.name}`);
    remove.addEventListener("click", () => {
      state.habits.splice(index, 1);
      renderEdit();
      void save();
    });
    row.append(field, remove);
    list.append(row);
  });
}

el("gear").addEventListener("click", () => {
  renderEdit();
  el("edit").classList.add("open");
  el("w").classList.add("editing");
});
el("edit").addEventListener("submit", (event) => {
  event.preventDefault();
  const name = el("newHabit").value.trim();
  if (!name) return;
  state.habits.push({ name, days: {} });
  el("newHabit").value = "";
  renderEdit();
  void save();
});
el("done").addEventListener("click", () => {
  el("edit").classList.remove("open");
  el("w").classList.remove("editing");
  render();
});

render();
setInterval(render, 60000);
(async () => {
  try {
    const saved = await kavibay.storage.get();
    if (saved && Array.isArray(saved.habits)) state.habits = saved.habits;
    render();
  } catch {
    // Keep the defaults.
  }
})();
