// Copy of the built-in Weather (extensions/weather): four views (now, details,
// next hours, 5 days) you switch with the dots or the arrow keys. Same
// setting (location), same forecast query.

const PROVIDER = "kavibay.weather/weather";
const VIEWS = 4;

const SUN = '<defs><radialGradient id="sun" cx="0.36" cy="0.32" r="0.75"><stop offset="0" stop-color="#FFE17A"/><stop offset="0.55" stop-color="#FFC62E"/><stop offset="1" stop-color="#F5A300"/></radialGradient></defs>';
const ICONS = {
  clear: '<circle cx="32" cy="32" r="24" fill="url(#sun)"/>',
  "partly-cloudy": '<circle cx="22" cy="22" r="9" fill="url(#sun)"/><path d="M20 44h26a10 10 0 0 0 0-20 12 12 0 0 0-23-3A9 9 0 0 0 20 44z" fill="#E8EEF7"/>',
  cloudy: '<path d="M18 46h30a11 11 0 0 0 0-22 13 13 0 0 0-25-4A10 10 0 0 0 18 46z" fill="#C5D0E0"/>',
  fog: '<path d="M18 30h30a10 10 0 0 0 0-20 12 12 0 0 0-23-3A9 9 0 0 0 18 30z" fill="#B8C4D4" opacity="0.85"/><g stroke="#D0D8E4" stroke-width="3" stroke-linecap="round"><line x1="14" y1="40" x2="50" y2="40"/><line x1="18" y1="48" x2="46" y2="48"/><line x1="16" y1="56" x2="48" y2="56"/></g>',
  drizzle: '<path d="M18 34h28a10 10 0 0 0 0-20 12 12 0 0 0-23-3A9 9 0 0 0 18 34z" fill="#C5D0E0"/><g stroke="#6EB6E0" stroke-width="2.5" stroke-linecap="round"><line x1="24" y1="42" x2="22" y2="52"/><line x1="34" y1="42" x2="32" y2="52"/><line x1="44" y1="42" x2="42" y2="52"/></g>',
  rain: '<path d="M18 32h28a10 10 0 0 0 0-20 12 12 0 0 0-23-3A9 9 0 0 0 18 32z" fill="#9AA8BC"/><g stroke="#4A9FE0" stroke-width="3" stroke-linecap="round"><line x1="22" y1="40" x2="18" y2="54"/><line x1="32" y1="40" x2="28" y2="54"/><line x1="42" y1="40" x2="38" y2="54"/></g>',
  snow: '<path d="M18 32h28a10 10 0 0 0 0-20 12 12 0 0 0-23-3A9 9 0 0 0 18 32z" fill="#D8E2F0"/><g fill="#A8D4F0"><circle cx="24" cy="46" r="2.5"/><circle cx="34" cy="50" r="2.5"/><circle cx="44" cy="46" r="2.5"/><circle cx="28" cy="56" r="2"/><circle cx="40" cy="56" r="2"/></g>',
  thunderstorm: '<path d="M16 30h28a10 10 0 0 0 0-20 12 12 0 0 0-23-3A9 9 0 0 0 16 30z" fill="#6B7A90"/><polygon points="30,34 22,48 29,48 26,58 40,42 32,42 36,34" fill="#F5C542"/>',
};
const icon = (key, className = "") =>
  `<svg class="${className}" viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">${SUN}${ICONS[key] || ICONS.thunderstorm}</svg>`;

const wrap = (i) => ((Math.trunc(i) % VIEWS) + VIEWS) % VIEWS;
const viewOf = (raw) => {
  const n = raw && typeof raw === "object" ? Number(raw.viewIndex) : NaN;
  return Number.isFinite(n) ? wrap(n) : 0;
};
const hourLabel = (iso) => {
  const m = /T(\d{2})/.exec(iso);
  return m ? `${m[1]}h` : iso;
};
const dayLabel = (date) => new Intl.DateTimeFormat("en-US", { weekday: "short" }).format(new Date(`${date}T12:00:00`));
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

kavibayWidget.define({
  async setup(ctx) {
    const location = typeof ctx.config.location === "string" && ctx.config.location.trim() ? ctx.config.location.trim() : "Berlin";

    // The original's carousel position for this card, once.
    const handed = await ctx.data.get("fromBuiltin");
    let view = viewOf(await ctx.data.get("state"));
    if (handed !== undefined) {
      view = viewOf(handed && handed.data && handed.data.state);
      await ctx.data.set("state", { viewIndex: view });
      await ctx.data.delete("fromBuiltin");
    }

    const listeners = new Set();
    const changed = () => listeners.forEach((fn) => fn());
    const forecast = { data: null, loading: true, error: null };
    const subscription = await ctx.providers[PROVIDER].subscribe("forecast", { location }, (state) => {
      forecast.loading = state.status === "loading";
      if (state.status === "success") {
        forecast.data = state.data;
        forecast.error = null;
      } else if (state.status === "error") {
        forecast.error = (state.error && state.error.message) || "Could not load the weather";
      }
      changed();
    });
    window.addEventListener("pagehide", () => subscription.unsubscribe());

    let saving = Promise.resolve();
    return {
      location,
      forecast,
      view: () => view,
      onChange: (fn) => listeners.add(fn),
      setView(index) {
        view = wrap(index);
        saving = saving.then(() => ctx.data.set("state", { viewIndex: view })).catch(() => {});
        changed();
      },
    };
  },

  render(model, root) {
    const box = document.createElement("div");
    box.className = "weather";
    root.append(box);

    function slide(data) {
      const view = model.view();
      if (view === 0) {
        const days = (data.daily || []).slice(1, 5)
          .map((d) => `<div class="day"><span class="day-name">${dayLabel(d.date)}</span><span class="day-temp">${Math.round(d.temperature_max_c)}°</span></div>`)
          .join("");
        return `<div class="now"><div class="head"><p class="temp">${Math.round(data.temperature_c)}°</p>${icon(data.icon, "big-icon")}</div>
          <p class="place" title="${esc(model.location)}"><span class="city">${esc(data.location)}</span> · ${esc(data.condition)}</p>
          ${days ? `<div class="days">${days}</div>` : ""}</div>`;
      }
      if (view === 1) {
        const cell = (label, value) => `<div><div class="label">${label}</div><div>${value}</div></div>`;
        return `<div><p class="title">Details</p><div class="grid">${cell("Feels like", `${Math.round(data.apparent_c)}°C`)}${cell("Humidity", `${Math.round(data.humidity_pct)}%`)}${cell("Wind", `${Math.round(data.wind_kmh)} km/h`)}${cell("Condition", esc(data.condition))}</div></div>`;
      }
      if (view === 2) {
        const hours = data.hourly || [];
        return `<div><p class="title">Next hours</p>${hours.length === 0 ? '<p class="empty">No hourly data</p>'
          : `<div class="hours">${hours.map((h) => `<div class="hour"><div class="hour-time">${hourLabel(h.time)}</div>${icon(h.icon)}<div>${Math.round(h.temperature_c)}°</div></div>`).join("")}</div>`}</div>`;
      }
      const daily = data.daily || [];
      return `<div class="daily"><p class="title">5 days</p>${daily.length === 0 ? '<p class="empty">No daily data</p>'
        : daily.map((d) => `<div class="row"><span class="row-name">${dayLabel(d.date)}</span>${icon(d.icon)}<span class="row-temps">${Math.round(d.temperature_min_c)}° / ${Math.round(d.temperature_max_c)}°</span></div>`).join("")}</div>`;
    }

    function draw() {
      const { data, loading, error } = model.forecast;
      if (!data) {
        box.innerHTML = loading ? '<p class="status">Loading…</p>' : `<p class="status error">${esc(error || "No weather yet")}</p>`;
        return;
      }
      const dots = Array.from({ length: VIEWS }, (_, i) =>
        `<button type="button" class="dot${model.view() === i ? " active" : ""}" data-view="${i}" aria-label="View ${i + 1}" role="tab"></button>`).join("");
      box.innerHTML = `<div class="carousel" tabindex="0">${slide(data)}</div><div class="controls" role="tablist" aria-label="Views">${dots}</div>${error ? `<p class="status error">${esc(error)}</p>` : ""}`;
    }

    box.addEventListener("click", (event) => {
      const dot = event.target.closest && event.target.closest("[data-view]");
      if (dot) model.setView(Number(dot.dataset.view));
      else {
        const carousel = box.querySelector(".carousel");
        if (carousel) carousel.focus();
      }
    });
    box.addEventListener("keydown", (event) => {
      if (event.key === "ArrowLeft") model.setView(model.view() - 1);
      else if (event.key === "ArrowRight") model.setView(model.view() + 1);
      else return;
      event.preventDefault();
      const carousel = box.querySelector(".carousel");
      if (carousel) carousel.focus();
    });

    model.onChange(draw);
    draw();
  },
});
