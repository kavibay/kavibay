// Copy of the built-in Snake (extensions/snake): 12×12 Nokia-style board,
// walls kill, space starts, arrows / WASD steer, a perfect clear opens the
// classic reward in the browser. Click the board to give it the keyboard.

const GRID_SIZE = 12;
const STEP_MS = 100;
const MIN_STEP_GAP_MS = 16;
const RICKROLL_URL = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const LCD = "#a4b086";
const INK = "#1a2212";
const GRID = "#8f9a74";
const OPPOSITE = { up: "down", down: "up", left: "right", right: "left" };
const DELTA = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const KEYS = { ArrowUp: "up", w: "up", W: "up", ArrowDown: "down", s: "down", S: "down",
  ArrowLeft: "left", a: "left", A: "left", ArrowRight: "right", d: "right", D: "right" };

const same = (a, b) => a.x === b.x && a.y === b.y;
const occupies = (snake, cell) => snake.some((p) => same(p, cell));

function pickFood(snake) {
  const free = [];
  for (let y = 0; y < GRID_SIZE; y++) for (let x = 0; x < GRID_SIZE; x++) if (!occupies(snake, { x, y })) free.push({ x, y });
  return free.length ? free[Math.floor(Math.random() * free.length)] : null;
}
function createGame() {
  const mid = Math.floor(GRID_SIZE / 2);
  const snake = [{ x: mid, y: mid }, { x: mid - 1, y: mid }, { x: mid - 2, y: mid }];
  return { snake, food: pickFood(snake) || { x: mid + 2, y: mid }, direction: "right", pending: "right", score: 0, phase: "ready" };
}
function step(game) {
  if (game.phase !== "playing") return game;
  const direction = game.pending;
  const [dx, dy] = DELTA[direction];
  const head = { x: game.snake[0].x + dx, y: game.snake[0].y + dy };
  if (head.x < 0 || head.y < 0 || head.x >= GRID_SIZE || head.y >= GRID_SIZE) return { ...game, direction, phase: "dead" };
  const eating = same(head, game.food);
  if (occupies(eating ? game.snake : game.snake.slice(0, -1), head)) return { ...game, direction, phase: "dead" };
  const snake = [head, ...game.snake];
  if (!eating) {
    snake.pop();
    return { ...game, snake, direction };
  }
  const food = pickFood(snake);
  if (!food) return { ...game, snake, direction, score: game.score + 1, phase: "won" };
  return { ...game, snake, food, direction, score: game.score + 1 };
}

let game = createGame();
let highScore = 0;
let rafId = 0;
let acc = 0;
let lastFrame = 0;
let lastStepAt = 0;

const $ = (id) => document.getElementById(id);
const canvas = $("canvas");
const ctx = canvas.getContext("2d");
const pad = (n) => String(n).padStart(4, "0");

function draw() {
  const stage = $("stage");
  const w = Math.max(1, Math.floor(stage.clientWidth));
  const h = Math.max(1, Math.floor(stage.clientHeight));
  const dpr = Math.max(1, Math.round(window.devicePixelRatio || 1));
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  drawHud(Math.min(w, h));
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = LCD;
  ctx.fillRect(0, 0, w, h);
  const cw = w / GRID_SIZE;
  const ch = h / GRID_SIZE;
  ctx.strokeStyle = GRID;
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  for (let i = 0; i <= GRID_SIZE; i++) {
    ctx.moveTo(i * cw + 0.25, 0);
    ctx.lineTo(i * cw + 0.25, h);
    ctx.moveTo(0, i * ch + 0.25);
    ctx.lineTo(w, i * ch + 0.25);
  }
  ctx.stroke();
  ctx.fillStyle = INK;
  for (const seg of game.snake) ctx.fillRect(seg.x * cw, seg.y * ch, cw, ch);
  ctx.fillRect(game.food.x * cw, game.food.y * ch, cw, ch);
  const hole = Math.max(2, Math.floor(Math.min(cw, ch) * 0.28));
  ctx.fillStyle = LCD;
  ctx.fillRect(game.food.x * cw + (cw - hole) / 2, game.food.y * ch + (ch - hole) / 2, hole, hole);
}

function drawHud(edge) {
  $("hud").style.fontSize = `${Math.max(11, Math.min(28, Math.round(edge / 14)))}px`;
  $("score").textContent = pad(game.score);
  $("hi").textContent = `HI ${pad(highScore)}`;
  const overlay = $("overlay");
  const text = game.phase === "won" ? "YOU WIN" : game.phase === "dead" ? "GAME OVER" : game.phase === "ready" ? "Press space to start" : "";
  overlay.hidden = !text;
  overlay.textContent = text;
  overlay.style.fontSize = `${Math.max(11, Math.min(36, Math.round(edge / 12)))}px`;
}

function stopTick() {
  if (rafId) cancelAnimationFrame(rafId);
  rafId = 0;
  acc = 0;
  lastFrame = 0;
}
function applyStep() {
  game = step(game);
  lastStepAt = performance.now();
  if (game.phase === "dead" || game.phase === "won") {
    stopTick();
    if (game.score > highScore) {
      highScore = game.score;
      kavibay.storage.set({ highScore }).catch(() => {});
    }
    if (game.phase === "won") kavibay.openExternal(RICKROLL_URL).catch(() => {});
  }
}
function onFrame(ts) {
  rafId = 0;
  if (game.phase !== "playing") return;
  if (!lastFrame) lastFrame = ts;
  acc += Math.min(100, ts - lastFrame);
  lastFrame = ts;
  while (acc >= STEP_MS) {
    acc -= STEP_MS;
    applyStep();
    if (game.phase !== "playing") break;
  }
  draw();
  if (game.phase === "playing") rafId = requestAnimationFrame(onFrame);
}
function start() {
  if (game.phase === "playing") return;
  if (game.phase === "dead" || game.phase === "won") game = createGame();
  game = { ...game, phase: "playing" };
  stopTick();
  lastStepAt = performance.now();
  rafId = requestAnimationFrame(onFrame);
  draw();
}
function turn(direction) {
  if (game.phase === "dead" || game.phase === "won") return;
  if (direction === OPPOSITE[game.pending] || direction === game.pending) return;
  game.pending = direction;
  if (game.phase !== "playing" || performance.now() - lastStepAt < MIN_STEP_GAP_MS) return;
  acc = 0;
  lastFrame = 0;
  applyStep();
  draw();
  if (game.phase === "playing" && !rafId) rafId = requestAnimationFrame(onFrame);
}

window.addEventListener("keydown", (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
  const space = event.code === "Space" || event.key === " ";
  if (game.phase !== "playing") {
    if (!space) return;
    event.preventDefault();
    start();
    return;
  }
  const direction = KEYS[event.key];
  if (!direction) return;
  event.preventDefault();
  turn(direction);
});
$("root").addEventListener("pointerdown", () => $("root").focus({ preventScroll: true }));
$("overlay").addEventListener("click", () => start());
new ResizeObserver(() => draw()).observe($("stage"));

$("root").focus({ preventScroll: true });
draw();

(async () => {
  let saved = null;
  try {
    saved = await kavibay.storage.get();
  } catch {
    return;
  }
  const from = saved && saved.fromBuiltin;
  const raw = from ? from.shared && from.shared.highScore : saved && saved.highScore;
  const value = raw && typeof raw === "object" ? raw.highScore : raw;
  const n = Math.floor(Number(value));
  highScore = Number.isFinite(n) && n > 0 ? n : 0;
  draw();
  if (from) kavibay.storage.set({ highScore }).catch(() => {});
})();
