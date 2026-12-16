// Copy of the built-in Alarm (extensions/alarm). Same rows: time, label,
// notification menu, on/off switch, delete, Dismiss while ringing. The
// built-in's palette action (Set Alarm) is not part of the copy.

const NOTIFY_OPTIONS = [
  { mode: "sound_and_pop", label: "Sound and pop" },
  { mode: "pop", label: "Just pop" },
  { mode: "sound", label: "Just sound" },
  { mode: "none", label: "No notification" },
];
const MODES = NOTIFY_OPTIONS.map((o) => o.mode);
const ICONS = {
  bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
  bellOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5"/><path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="m2 2 20 20"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
};

const pad = (n) => String(n).padStart(2, "0");
const newId = () =>
  typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

/** "07:30", "7:30" or "0730" → {hours, minutes}; null when unreadable. */
function parseTime(text) {
  const t = String(text).trim();
  const m = /^(\d{1,2}):?(\d{2})$/.exec(t);
  if (!m) return null;
  const hours = Number(m[1]);
  const minutes = Number(m[2]);
  return hours < 24 && minutes < 60 ? { hours, minutes } : null;
}

function normalizeAlarm(raw) {
  const v = raw && typeof raw === "object" ? raw : {};
  const hours = Number.isInteger(v.hours) && v.hours >= 0 && v.hours < 24 ? v.hours : 8;
  const minutes = Number.isInteger(v.minutes) && v.minutes >= 0 && v.minutes < 60 ? v.minutes : 0;
  return {
    id: typeof v.id === "string" && v.id ? v.id : newId(),
    hours,
    minutes,
    enabled: v.enabled !== false,
    label: typeof v.label === "string" ? v.label : "",
    notifyMode: MODES.includes(v.notifyMode) ? v.notifyMode : "sound_and_pop",
  };
}
function normalizeAlarms(raw) {
  const list = raw && Array.isArray(raw.alarms) ? raw.alarms : Array.isArray(raw) ? raw : [];
  return list.map(normalizeAlarm);
}

function defaultAlarm() {
  const t = new Date(Date.now() + 60000);
  return normalizeAlarm({ hours: t.getHours(), minutes: t.getMinutes(), enabled: true });
}

/** Next wall-clock time (ms) the alarm fires after `now`. */
function nextFireAt(alarm, now = Date.now()) {
  const d = new Date(now);
  d.setHours(alarm.hours, alarm.minutes, 0, 0);
  if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}

let alarms = [];
const fireAt = new Map();
const ringing = new Set();
let menuFor = null;

const $list = document.getElementById("list");

let saving = Promise.resolve();
function save() {
  const snapshot = { alarms: { alarms } };
  saving = saving.then(() => kavibay.storage.set(snapshot)).catch(() => {});
}

function schedule(alarm) {
  if (alarm.enabled) fireAt.set(alarm.id, nextFireAt(alarm));
  else fireAt.delete(alarm.id);
}

function beep() {
  try {
    const context = new (window.AudioContext || window.webkitAudioContext)();
    const gain = context.createGain();
    gain.connect(context.destination);
    const now = context.currentTime;
    for (let i = 0; i < 3; i++) {
      const osc = context.createOscillator();
      osc.type = "sine";
      osc.frequency.value = 880;
      osc.connect(gain);
      osc.start(now + i * 0.4);
      osc.stop(now + i * 0.4 + 0.25);
      if (i === 2) osc.onended = () => void context.close();
    }
    gain.gain.setValueAtTime(0.08, now);
  } catch {
    // No audio before a user gesture, or in a preview.
  }
}

function fire(alarm) {
  ringing.add(alarm.id);
  const mode = alarm.notifyMode;
  if (mode === "sound_and_pop") kavibay.pop({ sound: true }).catch(() => beep());
  else if (mode === "pop") kavibay.pop().catch(() => {});
  else if (mode === "sound") beep();
  schedule(alarm);
  render();
}

function tick() {
  const now = Date.now();
  for (const alarm of alarms) {
    const at = fireAt.get(alarm.id);
    if (alarm.enabled && at !== undefined && at <= now) fire(alarm);
  }
}

function update(id, patch) {
  alarms = alarms.map((a) => (a.id === id ? { ...a, ...patch } : a));
  const alarm = alarms.find((a) => a.id === id);
  if (alarm && ("hours" in patch || "minutes" in patch || "enabled" in patch)) schedule(alarm);
  save();
}

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  for (const child of children) node.append(child);
  return node;
}

function renderRow(alarm) {
  const row = el("div", { className: `row${alarm.enabled ? "" : " off"}${ringing.has(alarm.id) ? " ringing" : ""}` });

  const time = el("input", { className: "time", value: `${pad(alarm.hours)}:${pad(alarm.minutes)}`, title: "Time (HH:MM)" });
  const commitTime = () => {
    const parsed = parseTime(time.value);
    if (parsed) update(alarm.id, parsed);
    render();
  };
  time.addEventListener("blur", commitTime);
  time.addEventListener("keydown", (e) => {
    if (e.key === "Enter") time.blur();
  });

  const label = el("input", { className: "label", value: alarm.label, placeholder: "Label" });
  label.addEventListener("change", () => update(alarm.id, { label: label.value }));

  const bell = el("button", { type: "button", className: "icon", title: "Notification" });
  bell.innerHTML = alarm.notifyMode === "none" ? ICONS.bellOff : ICONS.bell;
  bell.addEventListener("click", (e) => {
    e.stopPropagation();
    menuFor = menuFor === alarm.id ? null : alarm.id;
    render();
  });

  const toggle = el("button", { type: "button", className: `switch${alarm.enabled ? " on" : ""}`, title: alarm.enabled ? "Turn off" : "Turn on" });
  toggle.addEventListener("click", () => {
    update(alarm.id, { enabled: !alarm.enabled });
    if (alarm.enabled) ringing.delete(alarm.id);
    render();
  });

  const remove = el("button", { type: "button", className: "icon", title: "Delete" });
  remove.innerHTML = ICONS.trash;
  remove.addEventListener("click", () => {
    alarms = alarms.filter((a) => a.id !== alarm.id);
    fireAt.delete(alarm.id);
    ringing.delete(alarm.id);
    save();
    render();
  });

  row.append(time, label);
  if (ringing.has(alarm.id)) {
    const dismiss = el("button", { type: "button", className: "dismiss", textContent: "Dismiss" });
    dismiss.addEventListener("click", () => {
      ringing.delete(alarm.id);
      render();
    });
    row.append(dismiss);
  }
  row.append(bell, toggle, remove);

  if (menuFor === alarm.id) {
    const menu = el("div", { className: "menu" });
    for (const option of NOTIFY_OPTIONS) {
      const item = el("button", { type: "button", textContent: option.label, className: option.mode === alarm.notifyMode ? "active" : "" });
      item.addEventListener("click", (e) => {
        e.stopPropagation();
        update(alarm.id, { notifyMode: option.mode });
        menuFor = null;
        render();
      });
      menu.append(item);
    }
    row.append(menu);
  }
  return row;
}

function render() {
  const active = document.activeElement;
  if (active && active.tagName === "INPUT" && $list.contains(active)) return;
  $list.replaceChildren(...alarms.map(renderRow));
  const add = el("button", { type: "button", className: "add", textContent: "+ Add alarm" });
  add.addEventListener("click", () => {
    const alarm = defaultAlarm();
    alarms = [...alarms, alarm];
    schedule(alarm);
    save();
    render();
  });
  $list.append(add);
}

document.addEventListener("click", () => {
  if (menuFor !== null) {
    menuFor = null;
    render();
  }
});

render();
setInterval(tick, 1000);

(async () => {
  let saved = null;
  try {
    saved = await kavibay.storage.get();
  } catch {
    return;
  }
  if (saved && saved.fromBuiltin) alarms = normalizeAlarms(saved.fromBuiltin.data && saved.fromBuiltin.data.alarms);
  else if (saved) alarms = normalizeAlarms(saved.alarms);
  for (const alarm of alarms) schedule(alarm);
  render();
  if (saved && saved.fromBuiltin) save();
})();
