// Copy of the built-in tado° tile (extensions/tado): one heating zone with its
// temperature, humidity and target, and − / + to move the target. Clicks are
// collected and sent once you stop clicking (tado° allows ~100 calls a day).

const PROVIDER = "kavibay.tado/tado";
const TARGET_MIN = 5;
const TARGET_MAX = 25;
const STEP = 0.5;
const SEND_DELAY_MS = 1200;

kavibayWidget.define({
  async setup(ctx) {
    const tado = ctx.providers[PROVIDER];
    const zoneId = String(ctx.config.zone || "");
    if ((await ctx.data.get("fromBuiltin")) !== undefined) await ctx.data.delete("fromBuiltin");

    let states = await tado.query("zoneStates", {});
    const rooms = await tado.query("zones", {});
    if (!zoneId || !states.some((s) => s.id === zoneId)) {
      throw {
        kind: "not-found",
        message: `zone "${zoneId}" not in zoneStates (has: ${states.map((s) => s.id).join(", ") || "none"} / zones: ${rooms.map((r) => r.id).join(", ") || "none"})`,
      };
    }

    const listeners = new Set();
    const changed = () => listeners.forEach((fn) => fn());
    await tado.subscribe("zoneStates", {}, (s) => {
      if (s.status === "success") {
        states = s.data;
        changed();
      }
    });

    let pending = null;
    let timer = null;
    const mine = () => states.find((s) => s.id === zoneId);
    const target = () => (pending != null ? pending : (mine() && mine().target) ?? null);

    async function send() {
      const celsius = pending;
      if (celsius == null) return;
      try {
        await tado.action("setTemperature", { zoneId, celsius });
      } finally {
        if (pending === celsius) pending = null;
        changed();
      }
    }

    return {
      zoneName: (rooms.find((r) => r.id === zoneId) || {}).name || "Room",
      temperature: () => (mine() && mine().temperature) ?? null,
      humidity: () => (mine() && mine().humidity) ?? null,
      target,
      onChange: (fn) => listeners.add(fn),
      adjust(direction) {
        // Heating off has no setpoint; the first + starts from the room's warmth.
        const base = target() ?? Math.round(((mine() && mine().temperature) ?? 20) / STEP) * STEP;
        pending = Math.min(TARGET_MAX, Math.max(TARGET_MIN, base + Math.sign(direction) * STEP));
        clearTimeout(timer);
        timer = setTimeout(() => send().catch((e) => console.warn("[tado] setTemperature failed", e)), SEND_DELAY_MS);
        changed();
      },
    };
  },

  render(model, root) {
    root.innerHTML = `
      <div class="tile">
        <div class="top">
          <div class="target" title="Target temperature"></div>
          <div class="humidity" aria-hidden="true">
            <svg width="10" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C12 2 5 10.5 5 15a7 7 0 0 0 14 0c0-4.5-7-13-7-13z"/></svg>
            <span class="hum"></span>
          </div>
        </div>
        <div class="temp"><span class="whole"></span><span class="deg">°</span><span class="frac"></span></div>
        <div class="bottom">
          <button type="button" class="step" data-dir="-1" aria-label="Lower target temperature">−</button>
          <p class="zone"></p>
          <button type="button" class="step" data-dir="1" aria-label="Raise target temperature">+</button>
        </div>
      </div>`;
    const $ = (selector) => root.querySelector(selector);
    $(".zone").textContent = model.zoneName;
    for (const button of root.querySelectorAll(".step")) {
      button.addEventListener("click", () => model.adjust(Number(button.dataset.dir)));
    }

    function draw() {
      const target = model.target();
      $(".target").textContent = target == null ? "Off" : `${target.toFixed(1)}°`;
      const humidity = model.humidity();
      $(".hum").textContent = humidity == null ? "—%" : `${Math.round(humidity)}%`;
      const temperature = model.temperature();
      const [whole, fraction = ""] = temperature == null ? ["—", ""] : temperature.toFixed(1).split(".");
      $(".whole").textContent = whole;
      $(".frac").textContent = fraction;
    }
    model.onChange(draw);
    draw();
  },
});
