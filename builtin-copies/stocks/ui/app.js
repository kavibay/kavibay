// Copy of the built-in Stocks (extensions/stocks). Same watchlist, Yahoo
// quotes and detail panel. The watchlist is set in the card menu's Settings
// popover like the original's and kept with kavibay.storage; quotes come
// through the `chart` endpoint in api.json.

const MAX_SYMBOLS = 8;
const POLL_MS = 5 * 60000;
const DEFAULT_SYMBOLS = ["AAPL", "MSFT", "GOOGL", "BTC-USD"];

function normalizeSymbol(raw) {
  const s = String(raw).trim().toUpperCase().replace(/\s+/g, "");
  return s && /^[A-Z0-9.^=-]+$/.test(s) ? s : null;
}
function normalizeSymbols(list) {
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    const sym = typeof item === "string" ? normalizeSymbol(item) : null;
    if (sym && !out.includes(sym)) out.push(sym);
    if (out.length >= MAX_SYMBOLS) break;
  }
  return out.length ? out : [...DEFAULT_SYMBOLS];
}
const fromConfig = (config) =>
  normalizeSymbols(config && typeof config.symbols === "string" ? config.symbols.split(",") : []);

function formatPrice(price, currency) {
  const digits = price >= 1 ? 2 : 4;
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency", currency: currency || "USD", minimumFractionDigits: digits, maximumFractionDigits: digits,
    }).format(price);
  } catch {
    return `${price.toFixed(digits)} ${currency || ""}`.trim();
  }
}
const formatChange = (p) => `${p > 0 ? "+" : ""}${p.toFixed(2)}%`;
function formatVolume(v) {
  if (v == null || !Number.isFinite(v)) return "—";
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
  return String(Math.round(v));
}
function sparklinePoints(values, width = 120, height = 36, pad = 2) {
  const nums = values.filter(Number.isFinite);
  if (nums.length < 2) return "";
  let min = Math.min(...nums);
  let max = Math.max(...nums);
  if (min === max) { min -= 1; max += 1; }
  return nums.map((v, i) => {
    const x = pad + (i / (nums.length - 1)) * (width - pad * 2);
    const y = pad + (1 - (v - min) / (max - min)) * (height - pad * 2);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(" ");
}

// --- Yahoo chart parsing (as stocksLogic.ts) ---
const firstFinite = (...vals) => vals.find((v) => typeof v === "number" && Number.isFinite(v)) ?? null;
const finite = (series) => (series || []).filter((v) => typeof v === "number" && Number.isFinite(v));
function parseQuote(symbol, json) {
  const result = json && json.chart && json.chart.result && json.chart.result[0];
  if (!result || !result.meta || (json.chart.error && json.chart.error.description)) return null;
  const meta = result.meta;
  const closes = finite(result.indicators && result.indicators.quote && result.indicators.quote[0] && result.indicators.quote[0].close);
  const price = firstFinite(meta.regularMarketPrice, closes[closes.length - 1]);
  const previousClose = firstFinite(meta.previousClose, meta.chartPreviousClose);
  if (price == null || previousClose == null || previousClose === 0) return null;
  return {
    symbol: (meta.symbol || symbol).toUpperCase(),
    name: meta.shortName || meta.longName || symbol,
    price, previousClose,
    changePercent: ((price - previousClose) / previousClose) * 100,
    currency: meta.currency || "USD",
  };
}
function parseDetail(symbol, json) {
  const row = parseQuote(symbol, json);
  if (!row) return null;
  const result = json.chart.result[0];
  const quote = (result.indicators && result.indicators.quote && result.indicators.quote[0]) || {};
  const highs = finite(quote.high);
  const lows = finite(quote.low);
  const volumes = finite(quote.volume);
  return {
    ...row,
    dayHigh: firstFinite(result.meta.regularMarketDayHigh, highs.length ? Math.max(...highs) : null),
    dayLow: firstFinite(result.meta.regularMarketDayLow, lows.length ? Math.min(...lows) : null),
    volume: firstFinite(result.meta.regularMarketVolume, volumes[volumes.length - 1]),
    sparkline: finite(quote.close),
  };
}
async function chart(symbol, range, interval) {
  const res = await kavibay.http("chart", { symbol, range, interval });
  return res && res.ok ? res.data : null;
}

// --- state ---
let symbols = [...DEFAULT_SYMBOLS];
let rows = symbols.map((symbol) => ({ symbol, quote: null, error: null }));
let loading = false;
let listError = null;
let updatedAt = null;
let expanded = null;
let detail = null;
let detailLoading = false;
let detailError = null;
let loadSeq = 0;
let detailSeq = 0;

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

function render() {
  $("updated").textContent = updatedAt
    ? `Updated ${new Date(updatedAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`
    : loading ? "Loading…" : "";
  $("refresh").disabled = loading;
  $("refresh").classList.toggle("spin", loading);
  const noQuotes = !rows.some((r) => r.quote);
  $("listError").hidden = !(listError && noQuotes);
  $("listError").textContent = listError || "";
  $("layout").hidden = Boolean(listError && noQuotes);

  const list = $("list");
  list.textContent = "";
  for (const row of rows) {
    const li = el("li", `row${expanded === row.symbol ? " open" : ""}`);
    const btn = el("button", "row-btn");
    btn.type = "button";
    btn.append(el("span", "sym", row.symbol));
    if (row.quote) {
      btn.append(el("span", "price", formatPrice(row.quote.price, row.quote.currency)));
      btn.append(el("span", `chg ${row.quote.changePercent >= 0 ? "up" : "down"}`, formatChange(row.quote.changePercent)));
    } else {
      btn.append(el("span", "row-err", row.error || "…"));
    }
    btn.addEventListener("click", () => onRowClick(row.symbol));
    li.append(btn);
    list.append(li);
  }

  const panel = $("detail");
  panel.textContent = "";
  if (!expanded) {
    panel.append(el("p", "empty", "Select a ticker for its market detail."));
  } else if (detailLoading && !detail) {
    panel.append(el("p", "status", "Loading detail…"));
  } else if (detailError && !detail) {
    panel.append(el("p", "status error", detailError));
  } else if (detail) {
    panel.append(el("p", "name", detail.name));
    const metrics = el("div", "metrics");
    const metric = (label, value) => {
      const box = el("div");
      box.append(el("span", "metric-label", label), el("span", "", value));
      metrics.append(box);
    };
    metric("Prev close", formatPrice(detail.previousClose, detail.currency));
    metric("Day high", detail.dayHigh != null ? formatPrice(detail.dayHigh, detail.currency) : "—");
    metric("Day low", detail.dayLow != null ? formatPrice(detail.dayLow, detail.currency) : "—");
    metric("Volume", formatVolume(detail.volume));
    panel.append(metrics);
    const points = sparklinePoints(detail.sparkline);
    if (points) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", "spark");
      svg.setAttribute("viewBox", "0 0 120 36");
      svg.setAttribute("width", "100%");
      svg.setAttribute("height", "36");
      svg.setAttribute("preserveAspectRatio", "none");
      const line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
      line.setAttribute("fill", "none");
      line.setAttribute("stroke", detail.changePercent >= 0 ? "rgba(120, 220, 160, 0.9)" : "rgba(255, 120, 120, 0.9)");
      line.setAttribute("stroke-width", "1.5");
      line.setAttribute("stroke-linejoin", "round");
      line.setAttribute("stroke-linecap", "round");
      line.setAttribute("points", points);
      svg.append(line);
      panel.append(svg);
    }
    if (detailError) panel.append(el("p", "status error inline", detailError));
  }
}

async function loadDetail(symbol) {
  const seq = ++detailSeq;
  detailLoading = true;
  detailError = null;
  render();
  let data = null;
  try {
    data = parseDetail(symbol, await chart(symbol, "5d", "1h"));
  } catch {
    data = null;
  }
  if (seq !== detailSeq || expanded !== symbol) return;
  detailLoading = false;
  if (data) detail = data;
  else detailError = "Detail unavailable";
  render();
}

async function loadQuotes() {
  const seq = ++loadSeq;
  loading = true;
  listError = null;
  const previous = new Map(rows.map((row) => [row.symbol, row]));
  rows = symbols.map((symbol) => previous.get(symbol) || { symbol, quote: null, error: null });
  render();
  const results = [];
  for (const symbol of symbols) {
    try {
      const quote = parseQuote(symbol, await chart(symbol, "1d", "1d"));
      results.push(quote ? { symbol, quote, error: null } : { symbol, quote: null, error: "Quote unavailable" });
    } catch {
      results.push({ symbol, quote: null, error: "Failed to load" });
    }
    if (seq !== loadSeq) return;
  }
  rows = results.map((r) => (r.quote ? r : { ...r, quote: (previous.get(r.symbol) || {}).quote || null }));
  listError = results.length && results.every((r) => !r.quote) ? "Could not load quotes" : null;
  updatedAt = Date.now();
  loading = false;
  if (!expanded && symbols[0]) expanded = symbols[0];
  render();
  if (expanded) void loadDetail(expanded);
}

function onRowClick(symbol) {
  if (expanded === symbol) {
    expanded = null;
    detail = null;
    detailError = null;
    detailLoading = false;
    render();
    return;
  }
  expanded = symbol;
  detail = null;
  void loadDetail(symbol);
}

$("refresh").addEventListener("click", () => {
  if (!loading) void loadQuotes();
});

// --- watchlist settings ---
async function save() {
  try {
    await kavibay.storage.set({ symbols });
  } catch {
    // Not remembered, still shown.
  }
}
// The card menu's Settings popover, same field as the original.
const SETTINGS_FIELDS = {
  symbols: { type: "string", label: "Watchlist symbols", default: "AAPL, MSFT, GOOGL, BTC-USD" },
};
function offerSettings() {
  kavibay.settings.define(SETTINGS_FIELDS, { symbols: symbols.join(", ") });
}
kavibay.settings.onChange((values) => {
  const next = fromConfig(values);
  offerSettings();
  if (next.join() === symbols.join()) return;
  symbols = next;
  if (!symbols.includes(expanded)) {
    expanded = null;
    detail = null;
  }
  void save();
  void loadQuotes();
});
offerSettings();

setInterval(() => void loadQuotes(), POLL_MS);

(async () => {
  let saved = null;
  try {
    saved = await kavibay.storage.get();
  } catch {
    saved = null;
  }
  if (saved && saved.fromBuiltin) {
    symbols = fromConfig(saved.fromBuiltin.config);
    offerSettings();
    await save();
  } else if (saved && Array.isArray(saved.symbols)) {
    symbols = normalizeSymbols(saved.symbols);
    offerSettings();
  }
  void loadQuotes();
})();
