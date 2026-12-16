// Copy of the built-in Stopwatch (extensions/stopwatch). Same look and
// behaviour; the running time and laps are kept with kavibay.storage, and a
// running stopwatch keeps its start moment, so a reload does not lose time.

const state = { accumulatedMs: 0, startedAt: null, laps: [], lapCounter: 0 };

const pad2 = (n) => String(n).padStart(2, "0");

/** MM:SS.cs below one hour, otherwise H:MM:SS.cs. */
function formatElapsed(ms) {
  const safe = Math.max(0, Math.floor(ms));
  const cs = Math.floor((safe % 1000) / 10);
  const totalSeconds = Math.floor(safe / 1000);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);
  const fraction = `.${pad2(cs)}`;
  return hours > 0
    ? `${hours}:${pad2(minutes)}:${pad2(seconds)}${fraction}`
    : `${pad2(minutes)}:${pad2(seconds)}${fraction}`;
}

const running = () => state.startedAt !== null;
const elapsed = () => state.accumulatedMs + (running() ? Math.max(0, Date.now() - state.startedAt) : 0);

const els = {
  time: document.getElementById("time"),
  status: document.getElementById("status"),
  run: document.getElementById("run"),
  lap: document.getElementById("lap"),
  reset: document.getElementById("reset"),
  empty: document.getElementById("empty"),
  laps: document.getElementById("laps"),
};

function renderTime() {
  els.time.textContent = formatElapsed(elapsed());
}

function render() {
  renderTime();
  els.status.textContent = running()
    ? "Running…"
    : state.accumulatedMs > 0 || state.laps.length > 0 ? "Paused" : "Ready";
  els.run.textContent = running() ? "Pause" : "Start";
  els.lap.disabled = !running();
  els.empty.hidden = state.laps.length > 0;
  els.laps.hidden = state.laps.length === 0;
  els.laps.textContent = "";
  [...state.laps].reverse().forEach((entry, index) => {
    const li = document.createElement("li");
    li.className = "lap";
    const label = document.createElement("span");
    label.className = "lap-label";
    label.textContent = `Lap ${state.laps.length - index}`;
    const split = document.createElement("span");
    split.className = "lap-split";
    split.textContent = formatElapsed(entry.splitMs);
    const total = document.createElement("span");
    total.className = "lap-total";
    total.textContent = formatElapsed(entry.atMs);
    li.append(label, split, total);
    els.laps.append(li);
  });
}

let saving = Promise.resolve();
function save() {
  const snapshot = JSON.parse(JSON.stringify(state));
  saving = saving.then(() => kavibay.storage.set(snapshot)).catch(() => {});
}

let ticker = null;
function syncTicker() {
  if (running() && ticker === null) ticker = setInterval(renderTime, 75);
  if (!running() && ticker !== null) {
    clearInterval(ticker);
    ticker = null;
  }
}

els.run.addEventListener("click", () => {
  if (running()) {
    state.accumulatedMs = elapsed();
    state.startedAt = null;
  } else {
    state.startedAt = Date.now();
  }
  syncTicker();
  render();
  save();
});

els.lap.addEventListener("click", () => {
  if (!running()) return;
  const atMs = elapsed();
  const previous = state.laps.length ? state.laps[state.laps.length - 1].atMs : 0;
  state.lapCounter += 1;
  state.laps.push({ id: `lap-${state.lapCounter}`, atMs, splitMs: Math.max(0, atMs - previous) });
  render();
  save();
});

els.reset.addEventListener("click", () => {
  state.accumulatedMs = 0;
  state.startedAt = null;
  state.laps = [];
  state.lapCounter = 0;
  syncTicker();
  render();
  save();
});

render();

(async () => {
  let saved = null;
  try {
    saved = await kavibay.storage.get();
  } catch {
    return;
  }
  // The built-in keeps nothing across app restarts, so `fromBuiltin` has no
  // stopwatch state worth carrying over; it is simply replaced on first save.
  if (saved && !saved.fromBuiltin) {
    state.accumulatedMs = Math.max(0, Number(saved.accumulatedMs) || 0);
    state.startedAt = typeof saved.startedAt === "number" ? saved.startedAt : null;
    state.laps = Array.isArray(saved.laps) ? saved.laps : [];
    state.lapCounter = Number.isInteger(saved.lapCounter) ? saved.lapCounter : state.laps.length;
  }
  syncTicker();
  render();
})();
