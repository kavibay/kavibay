// The built-in's timeTrackerLogic.ts as plain JS.
/* exported TT */
// oxlint-disable-next-line no-unused-vars -- a global for app.js, loaded by the next <script>
const TT = (() => {
  const PROJECT_COLORS = ["#3b82f6", "#f59e0b", "#14b8a6", "#f43f5e", "#8b5cf6", "#84cc16"];
  const newId = (prefix) =>
    typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const byOrder = (a, b) => a.order - b.order || a.id.localeCompare(b.id);
  const pad2 = (n) => String(n).padStart(2, "0");
  const clampWeek = (v) => (Number.isFinite(v) ? Math.min(6, Math.max(0, Math.round(v))) : 1);
  const clampMonth = (v) => (Number.isFinite(v) ? Math.min(28, Math.max(1, Math.round(v))) : 1);

  function normalizeSettings(raw) {
    const o = raw && typeof raw === "object" ? raw : {};
    return {
      weekStartsOn: clampWeek(typeof o.weekStartsOn === "number" ? o.weekStartsOn : Number(o.weekStartsOn ?? 1)),
      monthStartsOn: clampMonth(typeof o.monthStartsOn === "number" ? o.monthStartsOn : Number(o.monthStartsOn ?? 1)),
    };
  }
  function reindex(list) {
    const orderById = new Map(list.slice().sort(byOrder).map((x, i) => [x.id, i]));
    return list.map((x) => ({ ...x, order: orderById.get(x.id) }));
  }
  function reindexTasks(tasks) {
    const groups = new Map();
    for (const t of tasks) groups.set(t.projectId, [...(groups.get(t.projectId) || []), t]);
    const orderById = new Map();
    for (const list of groups.values()) list.slice().sort(byOrder).forEach((t, i) => orderById.set(t.id, i));
    return tasks.map((t) => ({ ...t, order: orderById.get(t.id) }));
  }
  function normalizeState(raw) {
    const o = raw && typeof raw === "object" ? raw : {};
    const projects = [];
    const pIds = new Set();
    for (const e of Array.isArray(o.projects) ? o.projects : []) {
      if (!e || typeof e !== "object") continue;
      const id = typeof e.id === "string" && e.id ? e.id : newId("proj");
      if (pIds.has(id)) continue;
      pIds.add(id);
      projects.push({
        id,
        name: typeof e.name === "string" ? e.name : "",
        color: typeof e.color === "string" && e.color ? e.color : PROJECT_COLORS[projects.length % PROJECT_COLORS.length],
        order: Number.isFinite(e.order) ? e.order : projects.length,
      });
    }
    const tasks = [];
    const tIds = new Set();
    for (const e of Array.isArray(o.tasks) ? o.tasks : []) {
      if (!e || typeof e !== "object" || !pIds.has(e.projectId)) continue;
      const id = typeof e.id === "string" && e.id ? e.id : newId("task");
      if (tIds.has(id)) continue;
      tIds.add(id);
      tasks.push({ id, projectId: e.projectId, text: typeof e.text === "string" ? e.text : "", done: e.done === true, order: Number.isFinite(e.order) ? e.order : tasks.length });
    }
    let sessions = [];
    const sIds = new Set();
    for (const e of Array.isArray(o.sessions) ? o.sessions : []) {
      if (!e || typeof e !== "object" || !tIds.has(e.taskId) || !Number.isFinite(e.startedAt)) continue;
      let endedAt = null;
      if (e.endedAt !== null && e.endedAt !== undefined) {
        if (!Number.isFinite(e.endedAt) || e.endedAt < e.startedAt) continue;
        endedAt = e.endedAt;
      }
      const id = typeof e.id === "string" && e.id ? e.id : newId("sess");
      if (sIds.has(id)) continue;
      sIds.add(id);
      sessions.push({ id, taskId: e.taskId, startedAt: e.startedAt, endedAt });
    }
    // At most one open session: the newest stays open, the others close at its start.
    const open = sessions.filter((s) => s.endedAt == null).sort((a, b) => b.startedAt - a.startedAt || a.id.localeCompare(b.id));
    if (open.length > 1) {
      const closeAt = open[0].startedAt;
      const closed = new Set(open.slice(1).map((s) => s.id));
      sessions = sessions
        .map((s) => (closed.has(s.id) ? { ...s, endedAt: closeAt } : s))
        .filter((s) => !(closed.has(s.id) && s.endedAt <= s.startedAt));
    }
    let selectedProjectId = typeof o.selectedProjectId === "string" && pIds.has(o.selectedProjectId) ? o.selectedProjectId : null;
    const sortedProjects = reindex(projects);
    if (!selectedProjectId && sortedProjects.length) selectedProjectId = sortedProjects.slice().sort(byOrder)[0].id;
    return { projects: sortedProjects, tasks: reindexTasks(tasks), sessions, settings: normalizeSettings(o.settings), selectedProjectId };
  }

  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  function dayRange(now) {
    const start = startOfDay(now);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return { start: start.getTime(), end: end.getTime() };
  }
  function weekRange(now, weekStartsOn) {
    const start = startOfDay(now);
    start.setDate(start.getDate() - ((start.getDay() - clampWeek(weekStartsOn) + 7) % 7));
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    return { start: start.getTime(), end: end.getTime() };
  }
  function monthRange(now, monthStartsOn) {
    const day = clampMonth(monthStartsOn);
    let y = now.getFullYear();
    let m = now.getMonth();
    if (now.getDate() < day) {
      m -= 1;
      if (m < 0) { m = 11; y -= 1; }
    }
    return { start: new Date(y, m, day).getTime(), end: new Date(y, m + 1, day).getTime() };
  }
  function overlap(s, range, nowMs) {
    const end = s.endedAt == null ? nowMs : s.endedAt;
    if (end <= s.startedAt) return 0;
    return Math.max(0, Math.min(end, range.end) - Math.max(s.startedAt, range.start));
  }
  const sumOverlap = (sessions, range, nowMs, taskIds) =>
    sessions.reduce((t, s) => (taskIds && !taskIds.has(s.taskId) ? t : t + overlap(s, range, nowMs)), 0);
  function formatDuration(ms) {
    const sec = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(sec / 3600);
    return h >= 1 ? `${h}:${pad2(Math.floor((sec % 3600) / 60))}` : `${Math.floor(sec / 60)}:${pad2(sec % 60)}`;
  }
  function formatLive(ms) {
    const sec = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return h >= 1 ? `${h}:${pad2(m)}:${pad2(sec % 60)}` : `${m}:${pad2(sec % 60)}`;
  }
  const activeSession = (sessions) => sessions.find((s) => s.endedAt == null) || null;
  const runningTaskId = (sessions) => (activeSession(sessions) || {}).taskId || null;
  const tasksForProject = (tasks, projectId) => tasks.filter((t) => t.projectId === projectId).sort(byOrder);

  function startTask(state, taskId, nowMs) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task || task.done || runningTaskId(state.sessions) === taskId) return state;
    return {
      ...state,
      sessions: [...state.sessions.map((s) => (s.endedAt == null ? { ...s, endedAt: nowMs } : s)), { id: newId("sess"), taskId, startedAt: nowMs, endedAt: null }],
    };
  }
  const pauseActive = (state, nowMs) => ({ ...state, sessions: state.sessions.map((s) => (s.endedAt == null ? { ...s, endedAt: nowMs } : s)) });
  function finishTask(state, taskId, nowMs) {
    return {
      ...state,
      tasks: state.tasks.map((t) => (t.id === taskId ? { ...t, done: true } : t)),
      sessions: state.sessions.map((s) => (s.taskId === taskId && s.endedAt == null ? { ...s, endedAt: nowMs } : s)),
    };
  }
  function removeProject(state, projectId) {
    const drop = new Set(state.tasks.filter((t) => t.projectId === projectId).map((t) => t.id));
    const projects = reindex(state.projects.filter((p) => p.id !== projectId));
    return {
      ...state,
      projects,
      tasks: state.tasks.filter((t) => t.projectId !== projectId),
      sessions: state.sessions.filter((s) => !drop.has(s.taskId)),
      selectedProjectId: state.selectedProjectId === projectId ? ((projects.slice().sort(byOrder)[0] || {}).id || null) : state.selectedProjectId,
    };
  }
  const removeTask = (state, taskId) => ({ ...state, tasks: reindexTasks(state.tasks.filter((t) => t.id !== taskId)), sessions: state.sessions.filter((s) => s.taskId !== taskId) });
  function reorderTasks(tasks, projectId, orderedIds) {
    const pos = new Map(orderedIds.map((id, i) => [id, i]));
    return tasks.map((t) => (t.projectId === projectId && pos.has(t.id) ? { ...t, order: pos.get(t.id) } : t));
  }
  const reorderProjects = (projects, orderedIds) => {
    const pos = new Map(orderedIds.map((id, i) => [id, i]));
    return projects.map((p) => (pos.has(p.id) ? { ...p, order: pos.get(p.id) } : p));
  };
  const createProject = (order) => ({ id: newId("proj"), name: "", color: PROJECT_COLORS[order % PROJECT_COLORS.length], order });
  const createTask = (projectId, order) => ({ id: newId("task"), projectId, text: "", done: false, order });

  return {
    normalizeState, normalizeSettings, dayRange, weekRange, monthRange, overlap, sumOverlap, formatDuration, formatLive,
    activeSession, runningTaskId, tasksForProject, startTask, pauseActive, finishTask, removeProject, removeTask,
    reorderTasks, reorderProjects, createProject, createTask, byOrder,
  };
})();
