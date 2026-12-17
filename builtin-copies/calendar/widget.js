// Copy of the built-in Google Calendar (extensions/calendar): month grid with
// a dot per calendar, the selected day's events, a join button for meetings,
// and a quick-add row. Same settings (which calendars), same queries. The
// widget menu's "Refresh" is the ↻ button in the header.

const PROVIDER = "kavibay.calendar/calendar";
const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const FALLBACK_COLORS = ["#60a5fa", "#f87171", "#fbbf24", "#34d399", "#c084fc", "#fb7185", "#22d3ee", "#a3e635", "#f97316", "#818cf8", "#2dd4bf", "#e879f9"];
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const pad = (n) => String(n).padStart(2, "0");
const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const midnight = (key) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (key, n) => {
  const d = midnight(key);
  d.setDate(d.getDate() + n);
  return dateKey(d);
};
const startKey = (start) => (DATE_ONLY.test(start) ? start : dateKey(new Date(start)));
const allDay = (event) => Boolean(event.allDay) || DATE_ONLY.test(event.start);

function monthGrid(year, month, todayKey) {
  const first = new Date(year, month, 1);
  const leading = (first.getDay() - 1 + 7) % 7;
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(year, month, 1 - leading + i);
    const key = dateKey(d);
    cells.push({ key, day: d.getDate(), inMonth: d.getMonth() === month, isToday: key === todayKey });
  }
  return cells;
}
function monthRange(year, month) {
  const cells = monthGrid(year, month, "");
  const last = midnight(cells[41].key);
  return {
    rangeStart: midnight(cells[0].key).toISOString(),
    rangeEnd: new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1).toISOString(),
  };
}
function eventDays(event) {
  const first = startKey(event.start);
  if (allDay(event)) {
    if (!event.end || !DATE_ONLY.test(event.end)) return [first];
    const keys = [];
    for (let k = first; k < event.end; k = addDays(k, 1)) keys.push(k);
    return keys.length ? keys : [first];
  }
  const end = new Date(event.end);
  if (!event.end || Number.isNaN(end.getTime())) return [first];
  let last = dateKey(end);
  if (end.getHours() === 0 && end.getMinutes() === 0 && end.getSeconds() === 0) last = addDays(last, -1);
  if (last < first) return [first];
  const keys = [];
  for (let k = first; k <= last; k = addDays(k, 1)) keys.push(k);
  return keys;
}
function quickStart(selectedKey, now) {
  if (selectedKey === dateKey(now)) {
    const start = new Date(now);
    start.setMinutes(0, 0, 0);
    if (start < now) start.setHours(start.getHours() + 1);
    return start;
  }
  const d = midnight(selectedKey);
  d.setHours(9);
  return d;
}
const toLocalInput = (d) => `${dateKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
function fromLocalInput(value) {
  const [datePart, timePart = "00:00"] = value.split("T");
  const [y, m, d] = datePart.split("-").map(Number);
  const [h, min] = timePart.split(":").map(Number);
  return new Date(y, m - 1, d, h, min || 0);
}
function eventTime(event) {
  if (allDay(event)) return "All day";
  const o = { hour: "2-digit", minute: "2-digit" };
  return `${new Date(event.start).toLocaleTimeString(undefined, o)} – ${new Date(event.end).toLocaleTimeString(undefined, o)}`;
}
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

kavibayWidget.define({
  async setup(ctx) {
    const provider = ctx.providers[PROVIDER];
    if ((await ctx.data.get("fromBuiltin")) !== undefined) await ctx.data.delete("fromBuiltin");

    const wanted = Array.isArray(ctx.config.calendars) ? [...new Set(ctx.config.calendars.map(String).filter(Boolean))] : [];
    const all = await provider.query("calendars", {});
    const calendars = all.filter((c) => wanted.includes(c.id));
    if (wanted.length === 0 || calendars.length !== wanted.length) {
      const missing = wanted.filter((id) => !calendars.some((c) => c.id === id));
      throw { kind: "not-found", message: missing.length ? `calendar(s) "${missing.join(", ")}" are not available` : "select at least one calendar in Settings" };
    }
    const colors = new Map();
    const used = new Set();
    calendars.forEach((calendar, i) => {
      const preferred = calendar.color && calendar.color.trim();
      const color = preferred && !used.has(preferred.toLowerCase())
        ? preferred
        : FALLBACK_COLORS.find((c) => !used.has(c.toLowerCase())) || `hsl(${(i * 137.5) % 360} 72% 64%)`;
      colors.set(calendar.id, color);
      used.add(color.toLowerCase());
    });

    const listeners = new Set();
    const changed = () => listeners.forEach((fn) => fn());
    const now = new Date();
    const view = { year: now.getFullYear(), month: now.getMonth(), selected: dateKey(now), loading: false };
    let events = {};
    let subscriptions = [];
    let generation = 0;

    async function load() {
      const mine = ++generation;
      view.loading = true;
      changed();
      const range = monthRange(view.year, view.month);
      for (const s of subscriptions) s.unsubscribe();
      subscriptions = [];
      try {
        const lists = await Promise.all(calendars.map((c) => provider.query("events", { calendarId: c.id, ...range })));
        if (mine !== generation) return;
        events = Object.fromEntries(calendars.map((c, i) => [c.id, lists[i]]));
        subscriptions = await Promise.all(
          calendars.map((c) =>
            provider.subscribe("events", { calendarId: c.id, ...range }, (state) => {
              if (mine === generation && state.status === "success") {
                events = { ...events, [c.id]: state.data };
                changed();
              }
            }),
          ),
        );
      } finally {
        if (mine === generation) {
          view.loading = false;
          changed();
        }
      }
    }
    await load();
    window.addEventListener("pagehide", () => subscriptions.forEach((s) => s.unsubscribe()));

    return {
      calendars,
      color: (id) => colors.get(id) || null,
      view,
      onChange: (fn) => listeners.add(fn),
      allEvents: () => Object.values(events).flat().sort((a, b) => Date.parse(a.start) - Date.parse(b.start)),
      moveMonth(delta) {
        const next = new Date(view.year, view.month + delta, 1);
        view.year = next.getFullYear();
        view.month = next.getMonth();
        view.selected = dateKey(next);
        load().catch(() => {});
      },
      refresh: () => load().catch(() => {}),
      select(key) {
        view.selected = key;
        changed();
      },
      async add(calendarId, title, start) {
        await provider.action("createEvent", {
          calendarId,
          title,
          start: start.toISOString(),
          end: new Date(start.getTime() + 30 * 60000).toISOString(),
        });
        await load();
      },
      join: (url) => ctx.openExternal.open(url).catch(() => {}),
    };
  },

  render(model, root) {
    const wrap = el("div", "cal");
    const header = el("div", "header");
    const legend = el("div", "legend");
    for (const calendar of model.calendars) {
      const chip = el("span", "chip");
      chip.title = calendar.name;
      const dot = el("span", "dot");
      dot.style.background = model.color(calendar.id) || "rgba(var(--fg-rgb), 0.5)";
      chip.append(dot, el("span", "ellipsis", calendar.name));
      legend.append(chip);
    }
    const loading = el("span", "loading", "…");
    const refresh = el("button", "nav-btn refresh", "↻");
    refresh.type = "button";
    refresh.title = "Refresh";
    refresh.setAttribute("aria-label", "Refresh");
    refresh.addEventListener("click", () => model.refresh());
    const tools = el("div", "tools");
    tools.append(loading, refresh);
    header.append(legend, tools);

    const nav = el("div", "nav");
    const prev = el("button", "nav-btn", "‹");
    const next = el("button", "nav-btn", "›");
    prev.type = next.type = "button";
    prev.setAttribute("aria-label", "Previous month");
    next.setAttribute("aria-label", "Next month");
    const monthLabel = el("p", "month");
    prev.addEventListener("click", () => model.moveMonth(-1));
    next.addEventListener("click", () => model.moveMonth(1));
    nav.append(prev, monthLabel, next);
    const weekdays = el("div", "weekdays");
    for (const w of WEEKDAYS) weekdays.append(el("span", "weekday", w));
    const grid = el("div", "grid");

    const agenda = el("section", "agenda");
    const dayHeading = el("p", "heading");
    const dayList = el("div");
    const quick = el("div", "quick");
    let calendarPick = null;
    if (model.calendars.length > 1) {
      calendarPick = el("select", "field");
      for (const c of model.calendars) {
        const option = el("option", "", c.name);
        option.value = c.id;
        calendarPick.append(option);
      }
    }
    const title = el("input", "field");
    title.placeholder = "Add event…";
    title.spellcheck = false;
    const row = el("div", "row");
    const start = el("input", "field");
    start.type = "datetime-local";
    start.setAttribute("aria-label", "Start time");
    const addButton = el("button", "add", "Add");
    addButton.type = "button";
    row.append(start, addButton);
    const message = el("p", "hint warn");
    message.hidden = true;
    if (calendarPick) quick.append(calendarPick);
    quick.append(title, row, message);
    agenda.append(dayHeading, dayList, quick);

    const body = el("div", "body");
    const month = el("section");
    month.append(nav, weekdays, grid);
    body.append(month, agenda);
    wrap.append(header, body);
    root.append(wrap);

    let lastSelected = null;
    function draw() {
      const { view } = model;
      loading.hidden = !view.loading;
      monthLabel.textContent = new Date(view.year, view.month, 1).toLocaleString(undefined, { month: "long", year: "numeric" });
      const events = model.allEvents();
      const dots = new Map();
      for (const event of events) {
        const color = model.color(event.calendarId);
        if (!color) continue;
        for (const key of eventDays(event)) {
          const list = dots.get(key) || [];
          if (!list.includes(color)) list.push(color);
          dots.set(key, list);
        }
      }
      grid.replaceChildren(
        ...monthGrid(view.year, view.month, dateKey(new Date())).map((cell) => {
          const b = el("button", `day${cell.inMonth ? "" : " outside"}${cell.isToday ? " today" : ""}${cell.key === view.selected ? " selected" : ""}`);
          b.type = "button";
          b.append(el("span", "num", String(cell.day)));
          const colors = dots.get(cell.key);
          if (colors) {
            const d = el("span", "dots");
            for (const color of colors) {
              const s = el("span");
              s.style.background = color;
              d.append(s);
            }
            b.append(d);
          }
          b.addEventListener("click", () => model.select(cell.key));
          return b;
        }),
      );
      dayHeading.textContent = midnight(view.selected).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
      const today = events
        .filter((e) => eventDays(e).includes(view.selected))
        .sort((a, b) => (allDay(a) !== allDay(b) ? (allDay(a) ? -1 : 1) : Date.parse(a.start) - Date.parse(b.start)));
      if (today.length === 0) {
        dayList.replaceChildren(el("p", "hint", view.loading ? "Loading…" : "No events"));
      } else {
        const list = el("ul", "events");
        for (const event of today) {
          const li = el("li", "event");
          const swatch = el("span", "swatch");
          swatch.style.background = model.color(event.calendarId) || event.color || "rgba(var(--fg-rgb), 0.35)";
          const text = el("div", "event-body");
          const name = el("p", "event-title ellipsis", event.title);
          name.title = event.title;
          text.append(el("p", "event-time", eventTime(event)), name);
          li.append(swatch, text);
          if (event.meetingUrl) {
            const join = el("button", "join", "↗");
            join.type = "button";
            join.title = "Join meeting";
            join.addEventListener("click", () => model.join(event.meetingUrl));
            li.append(join);
          }
          list.append(li);
        }
        dayList.replaceChildren(list);
      }
      if (view.selected !== lastSelected) {
        lastSelected = view.selected;
        start.value = toLocalInput(quickStart(view.selected, new Date()));
        message.hidden = true;
      }
    }

    async function quickAdd() {
      if (addButton.disabled) return;
      const text = title.value.trim();
      if (!text) {
        title.setAttribute("aria-invalid", "true");
        message.textContent = "Title is required";
        message.hidden = false;
        return;
      }
      const when = fromLocalInput(start.value);
      if (Number.isNaN(when.getTime())) {
        message.textContent = "Choose a valid start time.";
        message.hidden = false;
        return;
      }
      message.hidden = true;
      addButton.disabled = true;
      addButton.textContent = "…";
      try {
        await model.add(calendarPick ? calendarPick.value : model.calendars[0].id, text, when);
        title.value = "";
      } catch (error) {
        message.textContent = error && error.message ? error.message : String(error);
        message.hidden = false;
      } finally {
        addButton.disabled = false;
        addButton.textContent = "Add";
      }
    }
    addButton.addEventListener("click", quickAdd);
    quick.addEventListener("keyup", (e) => {
      if (e.key === "Enter") quickAdd();
    });
    title.addEventListener("input", () => title.removeAttribute("aria-invalid"));

    model.onChange(draw);
    draw();
  },
});
