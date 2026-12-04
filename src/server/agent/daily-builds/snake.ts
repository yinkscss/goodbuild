import { createGame } from "./game-runtime";

const TITLE = String.raw`export function TitleArt() {
  const body = [[60, 190], [88, 200], [116, 196], [142, 184], [164, 166], [186, 150], [212, 144], [238, 150]];
  return <svg viewBox="0 0 320 260" role="img" aria-label="">
    <g fill="#1f4d2b" opacity=".35" transform="translate(6 8)">
      <path d="M20 250c10-60 40-90 90-110-30 30-50 70-50 110z" /><path d="M300 250c-10-70-50-100-110-110 40 30 60 70 60 110z" />
    </g>
    <path d="M20 250c10-60 40-90 90-110-30 30-50 70-50 110z" fill="#5fae4e" />
    <path d="M300 250c-10-70-50-100-110-110 40 30 60 70 60 110z" fill="#3f8f45" />
    <g transform="translate(5 7)" fill="#173d22" opacity=".4">{body.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="17" />)}</g>
    {body.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="17" fill={i % 2 ? "#2f7d3b" : "var(--signal)"} stroke="#173d22" strokeWidth="3" />)}
    <circle cx="262" cy="148" r="22" fill="var(--signal)" stroke="#173d22" strokeWidth="3" />
    <circle cx="268" cy="140" r="7" fill="#fff" /><circle cx="270" cy="140" r="3.5" fill="#173d22" />
    <path d="M284 152l14 2m-14-2l12 8" stroke="#e8433a" strokeWidth="3" strokeLinecap="round" />
    <g transform="translate(250 70)"><circle r="16" fill="#e8433a" stroke="#7a1a16" strokeWidth="3" /><path d="M0-16c4-10 14-12 20-10-4 6-12 10-20 10z" fill="#5fae4e" /><circle cx="-5" cy="-5" r="4" fill="#fff" opacity=".6" /></g>
    <g transform="translate(70 80) scale(.7)"><circle r="16" fill="#e8433a" stroke="#7a1a16" strokeWidth="3" /><path d="M0-16c4-10 14-12 20-10-4 6-12 10-20 10z" fill="#5fae4e" /></g>
  </svg>;
}
`;

const ENGINE = String.raw`import { run, type Fx, type GameCatalogue, type GameInput, type Song } from "./arcade";
import { buzz, layer, shadow, sound } from "./fx";
import { SUBJECT } from "./identity";
import { randomSource } from "./random";

export const WIDTH = 360;
export const HEIGHT = 740;
export const catalogue: GameCatalogue = { controls: ["swipe", "keys"], obstacles: ["plot wall"], powerups: ["berry"] };
export const song: Song = {
  bpm: 108, root: 60, scale: [0, 2, 4, 5, 7, 9, 11],
  bass: [0, null, 4, null, 2, null, 4, null, 3, null, 5, null, 4, null, 2, null],
  lead: [7, 9, 11, null, 9, null, 7, null, 8, null, 7, 5, 4, null, null, null, 4, 5, 7, null, 9, null, 11, null, 12, null, 11, null, 9, null, null, null],
  drums: "k--hs--hk-khs--h", bassWave: "triangle", leadWave: "sine", volume: 0.8,
};

const CELL = 24;
const COLS = 15;
const ROWS = 27;
const TOP = 80;
type P = { x: number; y: number };
const DIRS: P[] = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }];
const KEYMAP: Record<string, number> = { ArrowUp: 0, w: 0, ArrowRight: 1, d: 1, ArrowDown: 2, s: 2, ArrowLeft: 3, a: 3 };
const turns: number[] = [];
if (typeof window !== "undefined") window.addEventListener("keydown", (event) => {
  const dir = KEYMAP[event.key];
  if (dir !== undefined && !event.repeat && turns.length < 3) turns.push(dir);
});

const px = (c: number) => c * CELL + CELL / 2;
const py = (r: number) => TOP + r * CELL + CELL / 2;

function freeCell(g: { body: P[]; hedges: P[]; berry?: P }, random: () => number): P {
  for (let i = 0; i < 200; i++) {
    const p = { x: 1 + Math.floor(random() * (COLS - 2)), y: 1 + Math.floor(random() * (ROWS - 2)) };
    if (!g.body.some((b) => b.x === p.x && b.y === p.y) && !g.hedges.some((h) => h.x === p.x && h.y === p.y)) return p;
  }
  return { x: 1, y: 1 };
}

export function fresh() {
  turns.length = 0;
  const body = [{ x: 5, y: 13 }, { x: 4, y: 13 }, { x: 3, y: 13 }];
  const hedges = [{ x: 10, y: 6 }, { x: 11, y: 6 }, { x: 3, y: 21 }, { x: 4, y: 21 }];
  return { ...run(px(5), py(13), "Swipe or use the arrows to steer"), body, prev: body.map((p) => ({ ...p })), hedges, dir: 1, acc: 0,
    interval: 0.16, berry: { x: 8, y: 13 } as P, golden: false, eaten: 0, combo: 0, lastBite: -9, swipe: null as null | P, random: randomSource(),
    travelled: 0, announced: false, dead: 0, wave: 0 };
}
type G = ReturnType<typeof fresh>;

export function hud(g: G) {
  return "Length " + g.body.length + (g.combo > 1 ? "  ×" + g.combo : "");
}

function turn(g: G, dir: number) {
  if ((dir + 2) % 4 === g.dir && g.body.length > 1) return;
  g.dir = dir;
}

export function step(g: G, input: GameInput, dt: number, fx: Fx, spawn: (kind: string) => void) {
  if (g.dead) return;
  if (!g.announced) {
    g.announced = true;
    spawn("plot wall");
    spawn("berry");
  }
  // Swipe: a drag of 18 px picks the direction. A tap turns toward where it landed, relative to the head.
  if (input.pointer.down) {
    if (!g.swipe) {
      g.swipe = { x: input.pointer.x, y: input.pointer.y };
      if (input.actionPressed) {
        const dx = input.pointer.x - g.x, dy = input.pointer.y - g.y;
        const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0);
        if (dir % 2 !== g.dir % 2) turns.push(dir);
      }
    } else {
      const dx = input.pointer.x - g.swipe.x, dy = input.pointer.y - g.swipe.y;
      if (Math.hypot(dx, dy) > 18) {
        turns.push(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0));
        g.swipe = { x: input.pointer.x, y: input.pointer.y };
      }
    }
  } else g.swipe = null;

  g.interval = Math.max(0.075, 0.16 - g.eaten * 0.004);
  g.speed = CELL / g.interval;
  g.acc += dt;
  while (g.acc >= g.interval) {
    g.acc -= g.interval;
    while (turns.length) {
      const next = turns.shift()!;
      if (next !== g.dir && (next + 2) % 4 !== g.dir) { turn(g, next); break; }
    }
    g.prev = g.body.map((p) => ({ ...p }));
    // The plot wraps: leave one edge and come back in at the other.
    const head = { x: (g.body[0].x + DIRS[g.dir].x + COLS) % COLS, y: (g.body[0].y + DIRS[g.dir].y + ROWS) % ROWS };
    const wall = g.hedges.some((h) => h.x === head.x && h.y === head.y);
    const self = g.body.slice(0, -1).some((b) => b.x === head.x && b.y === head.y);
    if (wall || self) {
      g.dead = g.t;
      fx.burst(px(g.body[0].x), py(g.body[0].y), { count: 30, colors: ["#5fae4e", "#2f7d3b", "#ffffff"], speed: 220, shape: "square", size: 4 });
      fx.shake(12, 0.45);
      fx.flash("#ffffff", 0.35);
      sound.hit();
      buzz([60, 40, 60]);
      g.over = (self ? "Tangled up" : "Into the hedge") + " at length " + g.body.length + " with " + g.eaten + " " + SUBJECT.toLowerCase() + ".";
      return;
    }
    g.body.unshift(head);
    g.travelled++;
    if (g.travelled % 10 === 0) g.score += 1;
    if (head.x === g.berry.x && head.y === g.berry.y) {
      g.eaten++;
      g.combo = g.t - g.lastBite < 3.5 ? Math.min(g.combo + 1, 6) : 1;
      g.lastBite = g.t;
      const points = (g.golden ? 50 : 10) * g.combo;
      g.score += points;
      fx.burst(px(head.x), py(head.y), { count: g.golden ? 26 : 14, colors: g.golden ? ["#ffe066", "#fff6c9", "#ffffff"] : ["#e8433a", "#ffb3a8", "#5fae4e"], speed: 170, size: 3, shape: g.golden ? "spark" : "dot" });
      fx.ring(px(head.x), py(head.y), g.golden ? "#ffe066" : "#ffffff", 34, 0.35);
      fx.pop("+" + points + (g.combo > 1 ? " ×" + g.combo : ""), px(head.x), py(head.y) - 18, g.golden ? "#ffe066" : "#ffffff", 22);
      sound.pop(g.eaten % 12);
      buzz(g.golden ? [10, 20, 10] : 10);
      if (g.eaten % 6 === 0) {
        g.hedges.push(freeCell(g, g.random));
        spawn("plot wall");
      }
      g.golden = g.eaten % 5 === 4;
      g.berry = freeCell(g, g.random);
      spawn(g.golden ? "golden berry" : "berry");
    } else g.body.pop();
  }
  const k = g.acc / g.interval;
  const from = Math.abs(g.prev[0].x - g.body[0].x) > 1 || Math.abs(g.prev[0].y - g.body[0].y) > 1 ? g.body[0] : g.prev[0];
  g.x = px(from.x + (g.body[0].x - from.x) * k);
  g.y = py(from.y + (g.body[0].y - from.y) * k);
  if (g.combo > 1 && g.t - g.lastBite > 3.5) g.combo = 1;
  g.detail = "Length " + g.body.length + " · " + g.eaten + " " + SUBJECT.toLowerCase();
}

let paper: HTMLCanvasElement | null = null;
function paintPaper(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = "#cfe3b0";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  // Cut-paper leaves around the plot, each with a soft shadow.
  const leaves = [[20, 40, 0.4, "#7cbf5c"], [330, 30, 2.6, "#5fae4e"], [-10, 700, -0.6, "#3f8f45"], [350, 720, 3.6, "#7cbf5c"], [180, 20, 1.6, "#9fd17a"]];
  for (const [x, y, a, c] of leaves) {
    for (const pass of [0, 1]) {
      ctx.save();
      ctx.translate((x as number) + (pass ? 0 : 4), (y as number) + (pass ? 0 : 6));
      ctx.rotate(a as number);
      ctx.fillStyle = pass ? (c as string) : "rgba(31,77,43,.3)";
      ctx.beginPath(); ctx.ellipse(0, 0, 60, 22, 0, 0, Math.PI * 2); ctx.fill();
      if (pass) { ctx.strokeStyle = "rgba(255,255,255,.4)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-50, 0); ctx.lineTo(50, 0); ctx.stroke(); }
      ctx.restore();
    }
  }
  // The plot: soil-coloured paper, slightly lifted.
  ctx.fillStyle = "rgba(31,77,43,.35)";
  ctx.beginPath(); ctx.roundRect(5, TOP + 6, COLS * CELL, ROWS * CELL, 14); ctx.fill();
  ctx.fillStyle = "#a8d48a";
  ctx.beginPath(); ctx.roundRect(0, TOP, COLS * CELL, ROWS * CELL, 14); ctx.fill();
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    if ((r + c) % 2) { ctx.fillStyle = "rgba(255,255,255,.12)"; ctx.fillRect(c * CELL, TOP + r * CELL, CELL, CELL); }
  }
  ctx.fillStyle = "rgba(31,77,43,.12)";
  for (let i = 0; i < 160; i++) ctx.fillRect((i * 97) % WIDTH, TOP + ((i * 53) % (ROWS * CELL)), 2, 2);
}

function hedge(ctx: CanvasRenderingContext2D, p: P) {
  const x = p.x * CELL, y = TOP + p.y * CELL;
  ctx.fillStyle = "rgba(23,61,34,.4)";
  ctx.beginPath(); ctx.roundRect(x + 3, y + 5, CELL, CELL, 6); ctx.fill();
  ctx.fillStyle = "#2f6b33";
  ctx.beginPath(); ctx.roundRect(x, y, CELL, CELL, 6); ctx.fill();
  ctx.fillStyle = "#3f8f45";
  for (const [dx, dy] of [[6, 7], [16, 6], [11, 15], [18, 17], [5, 18]]) { ctx.beginPath(); ctx.arc(x + dx, y + dy, 5, 0, Math.PI * 2); ctx.fill(); }
}

function berry(ctx: CanvasRenderingContext2D, p: P, golden: boolean, clock: number) {
  const x = px(p.x), y = py(p.y) + Math.sin(clock * 5) * 2;
  shadow(ctx, x + 2, py(p.y) + 9, 8, 3, 0.3);
  ctx.fillStyle = golden ? "#ffcf33" : "#e8433a";
  ctx.strokeStyle = golden ? "#8a6400" : "#7a1a16";
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#5fae4e";
  ctx.beginPath(); ctx.ellipse(x + 4, y - 10, 6, 3, -0.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.65)";
  ctx.beginPath(); ctx.arc(x - 3, y - 3, 2.6, 0, Math.PI * 2); ctx.fill();
  if (golden) {
    ctx.strokeStyle = "rgba(255,230,120," + (0.5 + 0.5 * Math.sin(clock * 8)) + ")";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, 15, 0, Math.PI * 2); ctx.stroke();
  }
}

export function draw(ctx: CanvasRenderingContext2D, g: G, accent: string, clock: number) {
  paper ??= layer(WIDTH, HEIGHT, paintPaper);
  ctx.drawImage(paper, 0, 0, WIDTH, HEIGHT);
  for (const h of g.hedges) hedge(ctx, h);
  berry(ctx, g.berry, g.golden, clock);
  const k = g.dead ? 1 : g.acc / g.interval;
  const pts = g.body.map((b, i) => {
    let from = g.prev[i] ?? g.prev[g.prev.length - 1] ?? b;
    if (Math.abs(from.x - b.x) > 1 || Math.abs(from.y - b.y) > 1) from = b;
    return { x: px(from.x + (b.x - from.x) * k), y: py(from.y + (b.y - from.y) * k) };
  });
  // Shadow pass, then the striped paper body from tail to head.
  ctx.fillStyle = "rgba(23,61,34,.35)";
  for (const p of pts) { ctx.beginPath(); ctx.arc(p.x + 3, p.y + 5, 11, 0, Math.PI * 2); ctx.fill(); }
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    const r = i === 0 ? 12.5 : 11 - Math.min(4, (i / pts.length) * 4);
    ctx.fillStyle = i % 3 === 0 ? "#2f7d3b" : accent;
    ctx.strokeStyle = "#173d22";
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  const head = pts[0];
  const d = DIRS[g.dir];
  const side = { x: -d.y, y: d.x };
  for (const s of [-1, 1]) {
    const ex = head.x + d.x * 4 + side.x * 5 * s, ey = head.y + d.y * 4 + side.y * 5 * s;
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(ex, ey, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#173d22";
    ctx.beginPath(); ctx.arc(ex + d.x * 1.5, ey + d.y * 1.5, g.dead ? 1 : 2, 0, Math.PI * 2); ctx.fill();
  }
  if (Math.sin(clock * 7) > 0.6 && !g.dead) {
    ctx.strokeStyle = "#e8433a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(head.x + d.x * 12, head.y + d.y * 12);
    ctx.lineTo(head.x + d.x * 19, head.y + d.y * 19);
    ctx.stroke();
  }
  if (g.t === 0) {
    ctx.fillStyle = "rgba(23,61,34," + (0.55 + 0.35 * Math.sin(clock * 3)) + ")";
    ctx.font = "800 14px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("SWIPE TO STEER", WIDTH / 2, TOP + ROWS * CELL - 40);
    ctx.textAlign = "start";
  }
}
`;

export const snake = createGame({
  id: "snake", day: 14, mode: "arcade",
  name: "Grow the Garden Snake", tagline: "Follow the fruit trail through the botany plot.",
  place: "Botany garden · Plot 7", subject: {
    label: "Fruit to collect", value: "Garden berries",
    prompt: "Edit only SUBJECT to name the fruit. Keep the plot size, hedges and speed curve.",
  },
  how: ["Swipe, tap beside the head, or use the arrow keys to steer.",
    "Eat the fruit to grow. Bites within a few seconds of each other build a combo. Golden fruit is worth five.",
    "The plot edges wrap around. Hedges sprout as you grow; running into one or into yourself ends the round."],
  art: {
    colors: ["#cfe3b0", "#fffbef", "#173d22", "#3f6b45", "#ffb347"],
    font: '"Chalkboard SE", "Comic Sans MS", "Trebuchet MS", sans-serif',
    title: TITLE,
    css: `.backdrop { background: radial-gradient(circle at 20% 10%, #e6f2cf, transparent 40%), #cfe3b0; }
.title-screen { background: linear-gradient(180deg, rgba(207,227,176,.1) 0%, rgba(207,227,176,.5) 38%, rgba(207,227,176,.96) 70%); }
.logo, .kicker, .tagline { color: #173d22; }
.logo { text-shadow: 3px 4px 0 #a8d48a, 6px 8px 0 rgba(23,61,34,.25); }
.subject { background: #173d22; color: #fffbef; }`,
  },
  engine: ENGINE,
});
