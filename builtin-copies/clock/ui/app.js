// Copy of the built-in Clock (extensions/clock). Same look, same settings; the
// settings live behind the gear in the corner instead of the card menu.

const DEFAULTS = {
  locale: "de-DE",
  hour12: false,
  showSeconds: true,
  dateStyle: "long",
  timeZone: "system",
};

const TIME_ZONES = new Set([
  "system", "Europe/Berlin", "Europe/London", "Europe/Paris", "UTC",
  "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles",
  "America/Sao_Paulo", "Asia/Tokyo", "Asia/Shanghai", "Asia/Kolkata",
  "Australia/Sydney", "Pacific/Auckland",
]);

/** Same rules as the built-in's normalizeClockConfig. */
function normalize(raw) {
  const value = raw && typeof raw === "object" ? raw : {};
  return {
    locale: value.locale === "en-US" ? "en-US" : "de-DE",
    hour12: Boolean(value.hour12),
    showSeconds: value.showSeconds !== false,
    dateStyle: value.dateStyle === "short" || value.dateStyle === "none" ? value.dateStyle : "long",
    timeZone: typeof value.timeZone === "string" && TIME_ZONES.has(value.timeZone) ? value.timeZone : "system",
  };
}

let settings = { ...DEFAULTS };

function format(now) {
  const timeOptions = { hour: "2-digit", minute: "2-digit", hour12: settings.hour12 };
  if (settings.showSeconds) timeOptions.second = "2-digit";
  if (settings.timeZone !== "system") timeOptions.timeZone = settings.timeZone;
  const parts = new Intl.DateTimeFormat(settings.locale, timeOptions).formatToParts(now);

  let date = null;
  if (settings.dateStyle !== "none") {
    const dateOptions =
      settings.dateStyle === "short"
        ? { day: "2-digit", month: "2-digit", year: "numeric" }
        : { weekday: "long", day: "2-digit", month: "long", year: "numeric" };
    if (settings.timeZone !== "system") dateOptions.timeZone = settings.timeZone;
    date = new Intl.DateTimeFormat(settings.locale, dateOptions).format(now);
  }
  return { parts, date };
}

const timeEl = document.getElementById("time");
const dateEl = document.getElementById("date");

function render() {
  const { parts, date } = format(new Date());
  timeEl.textContent = "";
  timeEl.setAttribute("aria-label", parts.map((part) => part.value).join(""));
  // The seconds and the separator before them are quieter, as in the original.
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    const next = parts[i + 1];
    if (part.type === "second" || (part.type === "literal" && next && next.type === "second")) {
      const span = document.createElement("span");
      span.className = "clock-seconds";
      span.textContent = part.value;
      timeEl.append(span);
    } else {
      timeEl.append(part.value);
    }
  }
  dateEl.textContent = date ?? "";
  dateEl.hidden = date === null;
}

// --- settings behind the gear ---

const panel = document.getElementById("settings");
const fields = {
  locale: document.getElementById("locale"),
  hour12: document.getElementById("hour12"),
  showSeconds: document.getElementById("showSeconds"),
  dateStyle: document.getElementById("dateStyle"),
  timeZone: document.getElementById("timeZone"),
};

function fillFields() {
  fields.locale.value = settings.locale;
  fields.hour12.checked = settings.hour12;
  fields.showSeconds.checked = settings.showSeconds;
  fields.dateStyle.value = settings.dateStyle;
  fields.timeZone.value = settings.timeZone;
}

let saving = Promise.resolve();
function save() {
  // One write after another, so an older one never lands last.
  const snapshot = { settings: { ...settings } };
  saving = saving.then(() => kavibay.storage.set(snapshot)).catch(() => {});
  return saving;
}

for (const [key, el] of Object.entries(fields)) {
  el.addEventListener("change", () => {
    settings = normalize({ ...settings, [key]: el.type === "checkbox" ? el.checked : el.value });
    render();
    void save();
  });
}

document.getElementById("gear").addEventListener("click", () => {
  fillFields();
  panel.classList.add("open");
});
document.getElementById("done").addEventListener("click", () => panel.classList.remove("open"));

render();
setInterval(render, 1000);

(async () => {
  let saved = null;
  try {
    saved = await kavibay.storage.get();
  } catch {
    return; // Keep the defaults, and do not overwrite what could not be read.
  }
  if (saved && saved.fromBuiltin) {
    // First load after "Customize…": the original card's settings.
    settings = normalize(saved.fromBuiltin.config);
    render();
    await save();
  } else if (saved && saved.settings) {
    settings = normalize(saved.settings);
    render();
  }
})();
