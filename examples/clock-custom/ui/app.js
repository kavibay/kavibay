// SPDX-License-Identifier: MIT
// Copy of the built-in Clock (de-DE, 24 h, long date), with one change to
// show it is the copy: a click toggles the seconds, and that choice is kept.
const state = { showSeconds: true };

function render() {
  const now = new Date();
  const two = (n) => String(n).padStart(2, "0");
  document.getElementById("hm").textContent = `${two(now.getHours())}:${two(now.getMinutes())}`;
  document.getElementById("sec").textContent = state.showSeconds ? `:${two(now.getSeconds())}` : "";
  document.getElementById("date").textContent = now.toLocaleDateString("de-DE", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

async function save() {
  try {
    await kavibay.storage.set(state);
  } catch {
    // Storage being unavailable must not freeze the clock.
  }
}

document.getElementById("toggle").addEventListener("click", () => {
  state.showSeconds = !state.showSeconds;
  render();
  void save();
});

render();
setInterval(render, 1000);
(async () => {
  try {
    const saved = await kavibay.storage.get();
    if (saved && typeof saved.showSeconds === "boolean") state.showSeconds = saved.showSeconds;
    render();
  } catch {
    // Keep the defaults.
  }
})();
