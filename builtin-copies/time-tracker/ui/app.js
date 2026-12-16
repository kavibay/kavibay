// Copy of the built-in Time Tracker (extensions/time-tracker). Same projects,
// tasks, sessions and Today/Week/Month totals. Week and month start sit behind
// the gear. Deleting a project asks for a second click instead of a dialog
// (the sandbox has no dialogs).

let state = TT.normalizeState(null);
let hydrated = false;
const root = document.getElementById("root");

// --- saving ---
let saveTimer = null;
let saving = Promise.resolve();
function saveNow() {
  if (!hydrated) return;
  if (saveTimer !== null) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const { settings, ...data } = state;
  const snapshot = { state: JSON.parse(JSON.stringify(data)), settings: { ...settings } };
  saving = saving.then(() => kavibay.storage.set(snapshot)).catch(() => {});
}
function saveLater() {
  if (!hydrated) return;
  if (saveTimer !== null) clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 300);
}
window.addEventListener("pagehide", saveNow);

/** Apply a change. `quiet`: text edits, saved later and not re-rendered (keeps the caret). */
function apply(next, quiet = false) {
  state = TT.normalizeState(next);
  if (quiet) {
    saveLater();
    renderTimes();
    return;
  }
  saveNow();
  render();
}

// --- small DOM helpers ---
const h = (tag, attrs = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "class") node.className = value;
    else if (key === "style") Object.assign(node.style, value);
    else if (key in node && key !== "list") node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
};
function focusInput(selector, mode = "select") {
  const input = root.querySelector(selector);
  if (!input) return;
  input.focus();
  if (mode === "end") input.setSelectionRange(input.value.length, input.value.length);
  else input.select();
}
const GRIP = '<svg viewBox="0 0 12 16" width="10" height="14" aria-hidden="true"><circle cx="3.5" cy="3" r="1.35" fill="currentColor"/><circle cx="8.5" cy="3" r="1.35" fill="currentColor"/><circle cx="3.5" cy="8" r="1.35" fill="currentColor"/><circle cx="8.5" cy="8" r="1.35" fill="currentColor"/><circle cx="3.5" cy="13" r="1.35" fill="currentColor"/><circle cx="8.5" cy="13" r="1.35" fill="currentColor"/></svg>';

const projects = () => state.projects.slice().sort(TT.byOrder);
const selectedProject = () => projects().find((p) => p.id === state.selectedProjectId) || null;
const projectTasks = () => (state.selectedProjectId ? TT.tasksForProject(state.tasks, state.selectedProjectId) : []);

let settingsOpen = false;
let confirmDelete = null; // project id awaiting a second click
let drag = null; // { id, x, y, pointerId, active, target, placement }

function render() {
  const active = document.activeElement;
  const focusKey = active && (active.dataset.project || active.dataset.task) ? `${active.dataset.project ? "project" : "task"}:${active.dataset.project || active.dataset.task}` : null;
  const caret = focusKey ? [active.selectionStart, active.selectionEnd] : null;
  root.textContent = "";

  // Sidebar
  const sidebar = h("aside", { class: "sidebar", "aria-label": "Projects" });
  if (!projects().length) {
    sidebar.append(h("div", { class: "empty" }, h("p", { class: "empty-text" }, "No projects yet"), h("button", { type: "button", class: "cta", onclick: addProject }, "Add project")));
  } else {
    const list = h("ul", { class: "projects" });
    for (const project of projects()) {
      const confirming = confirmDelete === project.id;
      list.append(h("li", { class: `project${project.id === state.selectedProjectId ? " selected" : ""}`, onclick: () => selectProject(project.id) },
        h("span", { class: "swatch", style: { background: project.color }, "aria-hidden": "true" }),
        h("input", {
          class: "project-name", type: "text", value: project.name, placeholder: "Project", spellcheck: false, "data-project": project.id, title: "Alt+↑/↓ to reorder",
          onclick: (e) => e.stopPropagation(),
          onfocus: () => { if (state.selectedProjectId !== project.id) selectProject(project.id, true); },
          oninput: (e) => apply({ ...state, projects: state.projects.map((p) => (p.id === project.id ? { ...p, name: e.target.value } : p)) }, true),
          onblur: (e) => onProjectBlur(project.id, e.target.value),
          onkeydown: (e) => onProjectKeydown(e, project.id),
        }),
        h("button", {
          type: "button", class: `x${confirming ? " confirm" : ""}`, "aria-label": "Delete project",
          title: confirming ? "Click again to delete the project, its tasks and tracked time" : "Delete project",
          onclick: (e) => { e.stopPropagation(); onDeleteProject(project.id); },
        }, confirming ? "Delete?" : "×"),
      ));
    }
    sidebar.append(list, h("button", { type: "button", class: "add", onclick: addProject }, "+ Project"));
  }

  // Pane
  const pane = h("section", { class: "pane", "aria-label": "Tasks" });
  const totals = h("header", { class: "totals", "aria-label": "Period totals" });
  for (const [key, label] of [["today", "Today"], ["week", "Week"], ["month", "Month"]]) {
    totals.append(h("div", { class: "total" }, h("span", { class: "total-label" }, label), h("span", { class: "total-value", "data-total": key })));
  }
  totals.append(h("button", { type: "button", class: "gear", "aria-label": "Settings", title: "Settings", onclick: () => { settingsOpen = true; render(); } }, "⚙"));
  pane.append(totals);

  const runningId = TT.runningTaskId(state.sessions);
  const runningTask = runningId ? state.tasks.find((t) => t.id === runningId) : null;
  if (runningTask) {
    const color = (state.projects.find((p) => p.id === runningTask.projectId) || {}).color || "rgba(var(--fg), 0.35)";
    pane.append(h("div", { class: "active" },
      h("span", { class: "active-dot", style: { background: color }, "aria-hidden": "true" }),
      h("span", { class: "active-name" }, runningTask.text.trim() || "Untitled task"),
      h("span", { class: "active-time", "data-active": "1" }),
      h("button", { type: "button", class: "timer-btn", "aria-label": "Pause", title: "Pause", onclick: () => apply(TT.pauseActive(state, Date.now())) }, "❚❚"),
    ));
  }

  const project = selectedProject();
  if (!project) {
    pane.append(h("div", { class: "empty" }, h("p", { class: "empty-text" }, "Select or add a project to track time")));
  } else {
    pane.append(h("div", { class: "sub" }, h("span", { class: "sub-name" }, project.name.trim() || "Project"), h("span", { class: "sub-time", "data-project-today": "1" })));
    const tasks = projectTasks();
    if (tasks.length) {
      const list = h("ul", { class: "tasks" });
      for (const task of tasks) {
        const running = runningId === task.id;
        const dropClass = drag && drag.active && drag.target === task.id ? ` drop-${drag.placement}` : "";
        const grip = h("button", { type: "button", class: "grip", title: "Drag to reorder", "aria-label": "Drag to reorder" });
        grip.innerHTML = GRIP;
        grip.addEventListener("pointerdown", (e) => onGripDown(e, task.id));
        list.append(h("li", { class: `task${task.done ? " done" : ""}${running ? " running" : ""}${drag && drag.active && drag.id === task.id ? " dragging" : ""}${dropClass}`, "data-task-row": task.id },
          grip,
          h("button", {
            type: "button", class: "timer-btn", disabled: task.done, "aria-label": running ? "Pause" : "Start", title: running ? "Pause" : "Start",
            onclick: () => apply(running ? TT.pauseActive(state, Date.now()) : TT.startTask(state, task.id, Date.now())),
          }, running ? "❚❚" : "▶"),
          h("input", {
            class: "task-input", type: "text", value: task.text, placeholder: "Task", spellcheck: false, "data-task": task.id,
            oninput: (e) => apply({ ...state, tasks: state.tasks.map((t) => (t.id === task.id ? { ...t, text: e.target.value } : t)) }, true),
            onkeydown: (e) => onTaskKeydown(e, task.id),
          }),
          h("span", { class: "task-time", "data-task-time": task.id }),
          h("button", {
            type: "button", class: "done-btn", "aria-pressed": String(task.done), "aria-label": task.done ? "Mark incomplete" : "Done", title: task.done ? "Mark incomplete" : "Done",
            onclick: () => apply(task.done ? { ...state, tasks: state.tasks.map((t) => (t.id === task.id ? { ...t, done: false } : t)) } : TT.finishTask(state, task.id, Date.now())),
          }, h("span", { class: `done-box${task.done ? " checked" : ""}` })),
          h("button", { type: "button", class: "x", "aria-label": "Delete task", title: "Delete", onclick: () => apply(TT.removeTask(state, task.id)) }, "×"),
        ));
      }
      pane.append(list);
    } else {
      pane.append(h("div", { class: "empty" }, h("p", { class: "empty-text" }, "No tasks yet")));
    }
    pane.append(h("button", { type: "button", class: "add", onclick: () => addTask() }, "+ Add task"));
  }

  root.append(h("div", { class: "body" }, sidebar, pane));
  if (settingsOpen) root.append(renderSettings());
  renderTimes();

  if (focusKey) {
    const [kind, id] = focusKey.split(":");
    const input = root.querySelector(`input[data-${kind}="${CSS.escape(id)}"]`);
    if (input) {
      input.focus();
      if (caret) input.setSelectionRange(caret[0], caret[1]);
    }
  }
}

function renderSettings() {
  const week = h("select", { id: "weekStartsOn" });
  ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].forEach((label, value) =>
    week.append(h("option", { value: String(value), selected: value === state.settings.weekStartsOn }, label)));
  const month = h("input", { type: "number", min: "1", max: "28", value: String(state.settings.monthStartsOn) });
  const commit = () => apply({ ...state, settings: TT.normalizeSettings({ weekStartsOn: Number(week.value), monthStartsOn: Number(month.value) }) });
  week.addEventListener("change", commit);
  month.addEventListener("change", commit);
  return h("div", { class: "settings open", role: "dialog", "aria-label": "Time Tracker settings" },
    h("label", {}, "Week starts on", week),
    h("label", {}, "Month starts on", month),
    h("button", { type: "button", class: "done", onclick: () => { settingsOpen = false; render(); } }, "Done"));
}

/** Only the numbers that move with the clock. */
function renderTimes() {
  const nowMs = Date.now();
  const at = new Date(nowMs);
  const set = (selector, text) => {
    const node = root.querySelector(selector);
    if (node) node.textContent = text;
  };
  set('[data-total="today"]', TT.formatDuration(TT.sumOverlap(state.sessions, TT.dayRange(at), nowMs)));
  set('[data-total="week"]', TT.formatDuration(TT.sumOverlap(state.sessions, TT.weekRange(at, state.settings.weekStartsOn), nowMs)));
  set('[data-total="month"]', TT.formatDuration(TT.sumOverlap(state.sessions, TT.monthRange(at, state.settings.monthStartsOn), nowMs)));
  const open = TT.activeSession(state.sessions);
  set("[data-active]", open ? TT.formatLive(nowMs - open.startedAt) : "0:00");
  const tasks = projectTasks();
  const day = TT.dayRange(at);
  set("[data-project-today]", `${TT.formatDuration(TT.sumOverlap(state.sessions, day, nowMs, new Set(tasks.map((t) => t.id))))} today`);
  for (const task of tasks) {
    set(`[data-task-time="${CSS.escape(task.id)}"]`, TT.formatDuration(TT.sumOverlap(state.sessions, day, nowMs, new Set([task.id]))));
  }
}
setInterval(() => {
  if (TT.activeSession(state.sessions)) renderTimes();
}, 1000);

// --- actions ---
function selectProject(id, keepFocus = false) {
  confirmDelete = null;
  state = { ...state, selectedProjectId: id };
  saveNow();
  if (!keepFocus) render();
  else {
    render();
    focusInput(`input[data-project="${CSS.escape(id)}"]`, "end");
  }
}
function addProject() {
  const project = TT.createProject(state.projects.length);
  apply({ ...state, projects: [...state.projects, project], selectedProjectId: project.id });
  focusInput(`input[data-project="${CSS.escape(project.id)}"]`);
}
function addTask(afterId) {
  const projectId = state.selectedProjectId;
  if (!projectId) return;
  const task = TT.createTask(projectId, projectTasks().length);
  let next = { ...state, tasks: [...state.tasks, task] };
  if (afterId) {
    const ids = projectTasks().map((t) => t.id);
    ids.splice(ids.indexOf(afterId) + 1, 0, task.id);
    next = { ...next, tasks: TT.reorderTasks(next.tasks, projectId, ids) };
  }
  apply(next);
  focusInput(`input[data-task="${CSS.escape(task.id)}"]`);
}
function onProjectBlur(id, name) {
  if (name.trim()) return;
  const hasTasks = state.tasks.some((t) => t.projectId === id);
  if (!hasTasks && state.projects.length > 1) apply(TT.removeProject(state, id));
}
function onDeleteProject(id) {
  if (confirmDelete === id) {
    confirmDelete = null;
    apply(TT.removeProject(state, id));
    return;
  }
  confirmDelete = id;
  render();
  setTimeout(() => {
    if (confirmDelete === id) {
      confirmDelete = null;
      render();
    }
  }, 3000);
}
function onProjectKeydown(e, id) {
  const list = projects();
  const idx = list.findIndex((p) => p.id === id);
  if (e.key === "Enter" || e.key === "Escape") {
    e.preventDefault();
    e.target.blur();
  } else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
    e.preventDefault();
    const to = idx + (e.key === "ArrowUp" ? -1 : 1);
    if (to < 0 || to >= list.length) return;
    const ids = list.map((p) => p.id);
    ids.splice(idx, 1);
    ids.splice(to, 0, id);
    apply({ ...state, projects: TT.reorderProjects(state.projects, ids) });
    focusInput(`input[data-project="${CSS.escape(id)}"]`, "end");
  } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
    e.preventDefault();
    const target = list[idx + (e.key === "ArrowUp" ? -1 : 1)];
    if (target) selectProject(target.id, true);
  }
}
function onTaskKeydown(e, id) {
  const tasks = projectTasks();
  const idx = tasks.findIndex((t) => t.id === id);
  const task = tasks[idx];
  if (!task) return;
  if (e.key === "Enter") {
    e.preventDefault();
    addTask(id);
  } else if (e.key === "Escape") {
    e.preventDefault();
    e.target.blur();
  } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
    e.preventDefault();
    const target = tasks[idx + (e.key === "ArrowUp" ? -1 : 1)];
    if (target) focusInput(`input[data-task="${CSS.escape(target.id)}"]`, "end");
  } else if (e.key === "Backspace" && task.text === "") {
    e.preventDefault();
    const prev = idx > 0 ? tasks[idx - 1].id : null;
    apply(TT.removeTask(state, id));
    const focus = prev || (projectTasks()[0] || {}).id;
    if (focus) focusInput(`input[data-task="${CSS.escape(focus)}"]`, "end");
  }
}

// --- task reorder by the grip ---
function onGripDown(e, id) {
  if (e.button !== 0) return;
  e.preventDefault();
  drag = { id, x: e.clientX, y: e.clientY, pointerId: e.pointerId, active: false, target: null, placement: null };
  window.addEventListener("pointermove", onGripMove);
  window.addEventListener("pointerup", onGripUp);
  window.addEventListener("pointercancel", onGripUp);
}
function onGripMove(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  if (!drag.active) {
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (dx * dx + dy * dy < 16) return;
    drag.active = true;
  }
  const row = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-task-row]");
  const overId = row && row.dataset.taskRow;
  if (!overId || overId === drag.id) {
    drag.target = null;
    drag.placement = null;
  } else {
    const r = row.getBoundingClientRect();
    drag.target = overId;
    drag.placement = (e.clientY - r.top) / r.height < 0.5 ? "before" : "after";
  }
  for (const node of root.querySelectorAll("[data-task-row]")) {
    node.classList.toggle("dragging", node.dataset.taskRow === drag.id);
    node.classList.toggle("drop-before", node.dataset.taskRow === drag.target && drag.placement === "before");
    node.classList.toggle("drop-after", node.dataset.taskRow === drag.target && drag.placement === "after");
  }
}
function onGripUp(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  window.removeEventListener("pointermove", onGripMove);
  window.removeEventListener("pointerup", onGripUp);
  window.removeEventListener("pointercancel", onGripUp);
  const { id, active, target, placement } = drag;
  drag = null;
  const projectId = state.selectedProjectId;
  if (active && target && placement && projectId) {
    const ids = projectTasks().map((t) => t.id);
    ids.splice(ids.indexOf(id), 1);
    ids.splice(ids.indexOf(target) + (placement === "after" ? 1 : 0), 0, id);
    apply({ ...state, tasks: TT.reorderTasks(state.tasks, projectId, ids) });
  } else {
    render();
  }
}

render();

(async () => {
  let saved = null;
  try {
    saved = await kavibay.storage.get();
  } catch {
    return;
  }
  if (saved && saved.fromBuiltin) {
    const data = (saved.fromBuiltin.data && saved.fromBuiltin.data.state) || {};
    state = TT.normalizeState({ ...data, settings: saved.fromBuiltin.config });
  } else if (saved) {
    state = TT.normalizeState({ ...(saved.state || {}), settings: saved.settings });
  }
  hydrated = true;
  render();
  if (saved && saved.fromBuiltin) saveNow();
})();
