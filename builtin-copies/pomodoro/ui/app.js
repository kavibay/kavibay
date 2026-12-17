// Copy of the built-in Pomodoro (extensions/pomodoro). Same ring, phases and
// four-session cycle. Settings sit in the card menu like the original's;
// the built-in's palette action ("Pomodoro: start/stop/restart") is not part
// of the copy.

const RING_C = 2 * Math.PI * 54;
const DEFAULT_CONFIG = { focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15 };
const ACCENT = { focus: "#e07a5f", shortBreak: "#5fad8c", longBreak: "#6b8cae" };
const LABEL = { focus: "Focus", shortBreak: "Break", longBreak: "Long Break" };

const clampMinutes = (value) => {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? Math.max(1, Math.round(n)) : 1;
};
function normalizeConfig(raw) {
  const v = raw && typeof raw === "object" ? raw : {};
  return {
    focusMinutes: clampMinutes(v.focusMinutes ?? DEFAULT_CONFIG.focusMinutes),
    shortBreakMinutes: clampMinutes(v.shortBreakMinutes ?? DEFAULT_CONFIG.shortBreakMinutes),
    longBreakMinutes: clampMinutes(v.longBreakMinutes ?? DEFAULT_CONFIG.longBreakMinutes),
  };
}

let config = normalizeConfig(null);
const durationMs = (phase) =>
  (phase === "focus" ? config.focusMinutes : phase === "shortBreak" ? config.shortBreakMinutes : config.longBreakMinutes) * 60000;

function normalizeState(raw) {
  const v = raw && typeof raw === "object" ? raw : {};
  const phase = v.phase === "shortBreak" || v.phase === "longBreak" ? v.phase : "focus";
  const remaining = typeof v.remainingMs === "number" && Number.isFinite(v.remainingMs) ? Math.max(0, v.remainingMs) : durationMs(phase);
  const running = v.running === true && typeof v.deadlineAt === "number";
  return {
    phase,
    completedFocusSessions: Math.min(3, Math.max(0, Math.round(Number(v.completedFocusSessions) || 0))),
    remainingMs: Math.min(durationMs(phase), remaining),
    running,
    deadlineAt: running ? v.deadlineAt : null,
  };
}

function advance(phase, done) {
  if (phase === "focus") {
    const next = done + 1;
    return next >= 4 ? { phase: "longBreak", completedFocusSessions: 0 } : { phase: "shortBreak", completedFocusSessions: next };
  }
  return { phase: "focus", completedFocusSessions: done };
}

const formatMmSs = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

let state = normalizeState(null);

const $ = (id) => document.getElementById(id);
const progress = $("progress");
progress.setAttribute("stroke-dasharray", String(RING_C));
for (let i = 1; i <= 60; i += 1) {
  const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
  line.setAttribute("x1", "60");
  line.setAttribute("x2", "60");
  line.setAttribute("y1", i % 5 === 0 ? "12" : "14");
  line.setAttribute("y2", i % 5 === 0 ? "18" : "16");
  line.setAttribute("transform", `rotate(${(i - 1) * 6} 60 60)`);
  $("ticks").append(line);
}
for (let i = 1; i <= 4; i += 1) {
  const dot = document.createElement("span");
  dot.className = "dot";
  $("dots").append(dot);
}

function remaining() {
  return state.running && state.deadlineAt !== null ? Math.max(0, state.deadlineAt - Date.now()) : state.remainingMs;
}

function render() {
  const left = remaining();
  const total = durationMs(state.phase);
  $("root").style.setProperty("--accent", ACCENT[state.phase]);
  $("phase").textContent = LABEL[state.phase];
  $("time").textContent = formatMmSs(left);
  $("status").textContent = state.running ? "Running…" : left < total ? "Paused" : "Ready";
  progress.setAttribute("stroke-dashoffset", String(RING_C * (1 - Math.min(1, Math.max(0, left / total)))));
  $("count").textContent = String(state.completedFocusSessions);
  [...$("dots").children].forEach((dot, i) => dot.classList.toggle("on", i + 1 <= state.completedFocusSessions));
  $("run").textContent = state.running ? "Stop" : "Start";
}

let saving = Promise.resolve();
function save() {
  const snapshot = { state: { ...state, remainingMs: remaining() }, config: { ...config } };
  saving = saving.then(() => kavibay.storage.set(snapshot)).catch(() => {});
}

let ticker = null;
function syncTicker() {
  if (state.running && ticker === null) ticker = setInterval(tick, 250);
  if (!state.running && ticker !== null) {
    clearInterval(ticker);
    ticker = null;
  }
}

function finishPhase() {
  const next = advance(state.phase, state.completedFocusSessions);
  state = { ...next, remainingMs: durationMs(next.phase), running: false, deadlineAt: null };
  syncTicker();
  save();
}

function tick() {
  if (state.running && remaining() <= 0) finishPhase();
  render();
}

function start() {
  if (state.running) return;
  if (state.remainingMs <= 0) state.remainingMs = durationMs(state.phase);
  state.deadlineAt = Date.now() + state.remainingMs;
  state.running = true;
  syncTicker();
  save();
}
function stop() {
  if (!state.running) return;
  state.remainingMs = remaining();
  state.running = false;
  state.deadlineAt = null;
  syncTicker();
  save();
}

$("run").addEventListener("click", () => {
  if (state.running) stop();
  else start();
  render();
});
$("reset").addEventListener("click", () => {
  stop();
  state.phase = "focus";
  state.remainingMs = durationMs("focus");
  save();
  render();
});

// --- settings: the card menu's Settings popover, same fields as the original ---
const SETTINGS_FIELDS = {
  focusMinutes: { type: "number", label: "Focus minutes", default: 25 },
  shortBreakMinutes: { type: "number", label: "Short break minutes", default: 5 },
  longBreakMinutes: { type: "number", label: "Long break minutes", default: 15 },
};
const offerSettings = () => kavibay.settings.define(SETTINGS_FIELDS, { ...config });
kavibay.settings.onChange((values) => {
  const wasFull = !state.running && state.remainingMs >= durationMs(state.phase);
  config = normalizeConfig({ ...config, ...values });
  // A phase that has not started yet takes the new length; a running one keeps its deadline.
  if (wasFull || state.remainingMs > durationMs(state.phase)) state.remainingMs = durationMs(state.phase);
  offerSettings();
  save();
  render();
});
offerSettings();

render();

(async () => {
  let saved = null;
  try {
    saved = await kavibay.storage.get();
  } catch {
    return;
  }
  if (saved && saved.fromBuiltin) {
    // First load after "Customize…": the original card's timer and settings.
    config = normalizeConfig(saved.fromBuiltin.config);
    state = normalizeState(saved.fromBuiltin.data && saved.fromBuiltin.data.state);
  } else if (saved) {
    config = normalizeConfig(saved.config);
    state = normalizeState(saved.state);
  }
  if (state.running && state.deadlineAt !== null && state.deadlineAt <= Date.now()) finishPhase();
  syncTicker();
  render();
  offerSettings();
  if (saved && saved.fromBuiltin) save();
})();
