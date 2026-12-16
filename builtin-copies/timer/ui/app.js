// Copy of the built-in Timer (extensions/timer). Same presets, custom
// duration, beep at the end. The built-in's palette row actions (Pause, Set…)
// are not part of the copy.

const PRESETS = [1, 5, 10, 15, 25];
const MIN_MS = 1000;
const DEFAULT_MS = 5 * 60000;
const LOCKED_HINT = "Pause or reset the timer to change the duration";

const clampMs = (ms) => {
  const n = typeof ms === "number" ? ms : Number(ms);
  return Number.isFinite(n) ? Math.max(MIN_MS, Math.round(n)) : MIN_MS;
};

function formatRemaining(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h >= 1
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** Whole minutes ("5"), mm:ss ("1:30") or units ("90s", "1h30"). Null when unreadable. */
function parseDuration(input) {
  const text = String(input).trim().toLowerCase();
  if (!text) return null;
  const colon = /^(\d+):(\d{1,2})$/.exec(text);
  if (colon) {
    const seconds = Number(colon[2]);
    return seconds >= 60 ? null : clampMs((Number(colon[1]) * 60 + seconds) * 1000);
  }
  const parts = text.match(/\d+(?:\.\d+)?\s*[hms]?/g);
  if (parts && parts.join("").replace(/\s+/g, "") === text.replace(/\s+/g, "")) {
    const unitMs = { h: 3600000, m: 60000, s: 1000 };
    let total = 0;
    let last = null;
    let sawUnit = false;
    let ok = true;
    for (const part of parts) {
      const match = /^(\d+(?:\.\d+)?)\s*([hms]?)$/.exec(part.trim());
      let unit = match && match[2];
      if (!match) ok = false;
      else if (!unit) unit = last === "h" ? "m" : last === "m" ? "s" : null;
      else sawUnit = true;
      if (!unit) ok = false;
      if (!ok) break;
      total += Number(match[1]) * unitMs[unit];
      last = unit;
    }
    if (ok && sawUnit) return clampMs(total);
  }
  const minutes = Number(text);
  return Number.isFinite(minutes) ? clampMs(minutes * 60000) : null;
}

function normalizeState(raw) {
  const v = raw && typeof raw === "object" ? raw : {};
  const durationMs = clampMs(v.durationMs ?? DEFAULT_MS);
  const remaining = typeof v.remainingMs === "number" && Number.isFinite(v.remainingMs) ? v.remainingMs : durationMs;
  const running = v.running === true && typeof v.deadlineAt === "number";
  return {
    durationMs,
    remainingMs: Math.min(durationMs, Math.max(0, remaining)),
    running,
    ringing: v.ringing === true,
    deadlineAt: running ? v.deadlineAt : null,
  };
}

let state = normalizeState(null);
const $ = (id) => document.getElementById(id);

for (const minutes of PRESETS) {
  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = "chip";
  chip.textContent = `${minutes}m`;
  chip.dataset.ms = String(minutes * 60000);
  chip.addEventListener("click", () => applyDuration(minutes * 60000));
  $("presets").append(chip);
}

const remaining = () =>
  state.running && state.deadlineAt !== null ? Math.max(0, state.deadlineAt - Date.now()) : state.remainingMs;
const canEdit = () => !state.running && !state.ringing;

function render() {
  const left = remaining();
  $("root").classList.toggle("ringing", state.ringing);
  $("time").textContent = formatRemaining(left);
  $("status").textContent = state.ringing
    ? "Done"
    : state.running ? "Running…" : left < state.durationMs ? "Paused" : "Ready";
  const editable = canEdit();
  $("presets").classList.toggle("locked", !editable);
  $("custom").classList.toggle("locked", !editable);
  for (const chip of $("presets").children) {
    chip.disabled = !editable;
    chip.title = editable ? "" : LOCKED_HINT;
    chip.classList.toggle("active", Number(chip.dataset.ms) === state.durationMs);
  }
  $("customInput").disabled = !editable;
  $("customInput").title = editable ? "" : LOCKED_HINT;
  $("set").disabled = !editable;
  $("run").textContent = state.ringing ? "Dismiss" : state.running ? "Pause" : "Start";
  $("reset").hidden = state.ringing;
}

let saving = Promise.resolve();
function save() {
  const snapshot = { state: { ...state, remainingMs: remaining() } };
  saving = saving.then(() => kavibay.storage.set(snapshot)).catch(() => {});
}

function beep() {
  try {
    const context = new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = 880;
    oscillator.connect(gain);
    gain.connect(context.destination);
    const now = context.currentTime;
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    oscillator.start(now);
    oscillator.stop(now + 0.35);
    oscillator.onended = () => void context.close();
  } catch {
    // No audio before a user gesture, or in a preview.
  }
}

let ticker = null;
function syncTicker() {
  if (state.running && ticker === null) ticker = setInterval(tick, 250);
  if (!state.running && ticker !== null) {
    clearInterval(ticker);
    ticker = null;
  }
}
function finish() {
  state = { ...state, running: false, deadlineAt: null, remainingMs: 0, ringing: true };
  syncTicker();
  beep();
  save();
}
function tick() {
  if (state.running && remaining() <= 0) finish();
  render();
}

function applyDuration(ms) {
  if (!canEdit()) return;
  state.durationMs = clampMs(ms);
  state.remainingMs = state.durationMs;
  save();
  render();
}
function start() {
  if (state.running || state.ringing) return;
  if (state.remainingMs <= 0) state.remainingMs = state.durationMs;
  state.deadlineAt = Date.now() + state.remainingMs;
  state.running = true;
  syncTicker();
  save();
}
function pause() {
  if (!state.running) return;
  state.remainingMs = remaining();
  state.running = false;
  state.deadlineAt = null;
  syncTicker();
  save();
}

$("run").addEventListener("click", () => {
  if (state.ringing) {
    state.ringing = false;
    state.remainingMs = state.durationMs;
    save();
  } else if (state.running) pause();
  else start();
  render();
});
$("reset").addEventListener("click", () => {
  pause();
  state.ringing = false;
  state.remainingMs = state.durationMs;
  save();
  render();
});
function applyCustom() {
  const parsed = parseDuration($("customInput").value);
  if (parsed === null) return;
  applyDuration(parsed);
  $("customInput").value = "";
}
$("set").addEventListener("click", applyCustom);
$("customInput").addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    applyCustom();
  }
});

render();

(async () => {
  let saved = null;
  try {
    saved = await kavibay.storage.get();
  } catch {
    return;
  }
  if (saved && saved.fromBuiltin) state = normalizeState(saved.fromBuiltin.data && saved.fromBuiltin.data.state);
  else if (saved) state = normalizeState(saved.state);
  if (state.running && state.deadlineAt !== null && state.deadlineAt <= Date.now()) finish();
  syncTicker();
  render();
  if (saved && saved.fromBuiltin) save();
})();
