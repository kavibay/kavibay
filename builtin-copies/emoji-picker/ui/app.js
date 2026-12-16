// Copy of the built-in Emoji Picker (extensions/emoji-picker). Same search,
// categories, recent row and skin tones (hold an emoji). Copies through
// kavibay.clipboard.write. The built-in's palette action (Search Emoji) is
// not part of the copy.

const MAX_RECENT = 24;
const MAX_SEARCH_RESULTS = 96;
const CATEGORIES = [
  ["smileys", "Smileys", "😀"], ["people", "People", "👋"], ["animals", "Animals", "🐱"],
  ["food", "Food", "🍔"], ["travel", "Travel", "✈️"], ["activities", "Activity", "⚽"],
  ["objects", "Objects", "💡"], ["symbols", "Symbols", "❤️"], ["flags", "Flags", "🚩"],
];
const SKIN_TONES = ["", "\u{1F3FB}", "\u{1F3FC}", "\u{1F3FD}", "\u{1F3FE}", "\u{1F3FF}"];

const ENTRIES = EMOJI_ROWS.map(([glyph, name, keywords, category, skinnable]) => ({
  glyph, name, category, skinnable: skinnable === 1, haystack: `${name} ${keywords}`.toLowerCase(),
}));
const BY_CATEGORY = new Map();
const BY_GLYPH = new Map();
for (const entry of ENTRIES) {
  if (!BY_CATEGORY.has(entry.category)) BY_CATEGORY.set(entry.category, []);
  BY_CATEGORY.get(entry.category).push(entry);
  BY_GLYPH.set(entry.glyph, entry);
  const stripped = entry.glyph.replace(/\uFE0F/g, "");
  if (!BY_GLYPH.has(stripped)) BY_GLYPH.set(stripped, entry);
}

const applySkinTone = (glyph, modifier) => (modifier ? `${glyph.replace(/\uFE0F/g, "")}${modifier}` : glyph);
function findByGlyph(glyph) {
  const stripped = glyph.replace(/[\u{1F3FB}-\u{1F3FF}]/gu, "").replace(/\uFE0F/g, "");
  return BY_GLYPH.get(glyph) || BY_GLYPH.get(stripped) || BY_GLYPH.get(`${stripped}\uFE0F`);
}
function normalizeRecent(raw) {
  const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.recent) ? raw.recent : [];
  const out = [];
  for (const item of list) {
    if (typeof item !== "string" || !item.trim() || out.includes(item.trim())) continue;
    out.push(item.trim());
    if (out.length >= MAX_RECENT) break;
  }
  return out;
}

let recent = [];
let category = "smileys";
let query = "";
let copiedGlyph = null;
let toneTarget = null;
let copiedTimer = null;

const $ = (id) => document.getElementById(id);

function save() {
  kavibay.storage.set({ recent }).catch(() => {});
}

async function copyGlyph(glyph) {
  try {
    await kavibay.clipboard.write(glyph);
  } catch {
    $("status").textContent = "Could not copy";
    return;
  }
  copiedGlyph = glyph;
  recent = normalizeRecent([glyph, ...recent.filter((g) => g !== glyph)]);
  save();
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => {
    copiedGlyph = null;
    render();
  }, 900);
  render();
}

function visible() {
  const q = query.trim().toLowerCase();
  if (q) {
    const out = [];
    for (const entry of ENTRIES) {
      if (entry.haystack.includes(q)) out.push(entry);
      if (out.length >= MAX_SEARCH_RESULTS) break;
    }
    return out;
  }
  if (category === "recent") {
    return recent.map((glyph) => {
      const found = findByGlyph(glyph);
      return found ? { ...found, glyph } : { glyph, name: glyph, skinnable: false };
    });
  }
  return BY_CATEGORY.get(category) || [];
}

function cell(entry, recentRow) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `cell${copiedGlyph === entry.glyph ? " copied" : ""}`;
  button.title = entry.name || entry.glyph;
  button.textContent = entry.glyph;
  if (recentRow || !entry.skinnable) {
    button.addEventListener("click", () => {
      if (!toneTarget) copyGlyph(entry.glyph);
    });
    return button;
  }
  let timer = null;
  let longPress = false;
  button.addEventListener("pointerdown", () => {
    longPress = false;
    timer = setTimeout(() => {
      longPress = true;
      toneTarget = entry;
      renderTones();
    }, 420);
  });
  const cancel = () => clearTimeout(timer);
  button.addEventListener("pointerleave", cancel);
  button.addEventListener("pointercancel", cancel);
  button.addEventListener("pointerup", () => {
    cancel();
    if (longPress || toneTarget) return;
    copyGlyph(entry.glyph);
  });
  return button;
}

function renderCats() {
  const searching = query.trim() !== "";
  const cats = [["recent", "Recent", "🕒"], ...CATEGORIES].map(([id, label, icon]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `cat${!searching && category === id ? " active" : ""}`;
    button.title = label;
    button.textContent = icon;
    button.disabled = id === "recent" && recent.length === 0;
    button.addEventListener("click", () => {
      category = id;
      toneTarget = null;
      renderTones();
      render();
    });
    return button;
  });
  $("cats").replaceChildren(...cats);
}

function renderTones() {
  const box = $("tones");
  box.hidden = !toneTarget;
  if (!toneTarget) return;
  const entry = toneTarget;
  const buttons = SKIN_TONES.map((modifier) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tone";
    button.title = modifier ? "Skin tone" : "Default";
    button.textContent = applySkinTone(entry.glyph, modifier);
    button.addEventListener("click", () => {
      toneTarget = null;
      renderTones();
      copyGlyph(applySkinTone(entry.glyph, modifier));
    });
    return button;
  });
  const close = document.createElement("button");
  close.type = "button";
  close.className = "close";
  close.title = "Close skin tones";
  close.textContent = "×";
  close.addEventListener("click", () => {
    toneTarget = null;
    renderTones();
  });
  box.replaceChildren(...buttons, close);
}

function render() {
  renderCats();
  const showRecent = !query.trim() && category !== "recent" && recent.length > 0;
  $("recentSection").hidden = !showRecent;
  if (showRecent) $("recentGrid").replaceChildren(...recent.slice(0, 8).map((glyph) => cell({ glyph, name: glyph }, true)));
  const list = visible();
  const grid = $("grid");
  if (list.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "No matches";
    grid.replaceChildren(empty);
  } else {
    grid.replaceChildren(...list.map((entry) => cell(entry, false)));
  }
  const status = $("status");
  status.className = `status${copiedGlyph ? " copied" : ""}`;
  status.textContent = copiedGlyph ? `Copied ${copiedGlyph}` : "Tap to copy · hold for skin tone";
}

let searchTimer = null;
$("search").addEventListener("input", (event) => {
  const value = event.target.value;
  clearTimeout(searchTimer);
  if (!value.trim()) {
    query = "";
    render();
    return;
  }
  searchTimer = setTimeout(() => {
    query = value;
    render();
  }, 120);
});

render();

(async () => {
  let saved = null;
  try {
    saved = await kavibay.storage.get();
  } catch {
    return;
  }
  const from = saved && saved.fromBuiltin;
  if (from) {
    // The built-in keeps one recent list for all its cards (shared), older ones per card.
    recent = normalizeRecent((from.shared && from.shared.state) || (from.data && from.data.state));
  } else if (saved) {
    recent = normalizeRecent(saved.recent);
  }
  render();
  if (from) save();
})();
