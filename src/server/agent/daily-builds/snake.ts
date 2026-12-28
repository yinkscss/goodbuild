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
import { advance, drawBanner, drawPower, duePower, endless, has, pickUp, twist, type Power, type Stage } from "./endless";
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

export const STAGES: Stage[] = [
  { name: "Planting time", note: "Hedges sprout as you eat", twist: "hedges" },
  { name: "Rainy season", note: "Mushrooms pop up, then fade", twist: "mushrooms" },
  { name: "Harmattan", note: "Dust hides the plot, fruit drifts", twist: "haze" },
  { name: "Harvest", note: "Steer round the beetles", twist: "beetles" },
  { name: "Goat season", note: "Fences up, the edges are closed", twist: "fence" },
];
export const POWERS: Power[] = [
  { id: "shears", name: "Shears", seconds: 8, color: "#b42318", icon: "M5 2l7 9 7-9 1.500 3-6.300 8.400a4 4 0 1 1-2.200 1.600 4 4 0 1 1-2.200-1.600L3.500 5zM7.500 15.500a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400zm9 0a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400z" },
  { id: "ghost", name: "Ghost body", seconds: 8, color: "#6d28d9", icon: "M12 2a8 8 0 0 0-8 8v12l2.700-2.500L9.300 22l2.700-2.500 2.700 2.500 2.600-2.500L20 22V10a8 8 0 0 0-8-8zM8.500 8.500a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400zm7 0a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400z" },
  { id: "double", name: "Double fruit", seconds: 12, color: "#b45309", icon: "M8 9a6 6 0 1 0 0 12A6 6 0 0 0 8 9zm9-6a5 5 0 1 0 0 10 5 5 0 0 0 0-10z" },
];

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

const MOST_HEDGES = 16;
/** A mushroom is harmless while it sprouts, then blocks the way, then is gone. */
const SPROUT = 1.6;
const MUSHROOM = 9;
type Mushroom = P & { at: number };
type Beetle = P & { dir: number; from: P; at: number };
type Plot = { t: number; twists: string[]; dir: number; body: P[]; hedges: P[]; mushrooms: Mushroom[]; beetles: Beetle[]; berry: P; treat: null | (P & { power: Power; until: number }) };

const same = (a: P, b: P) => a.x === b.x && a.y === b.y;
/** Steps between two cells, counting the edges that wrap round. */
const apart = (a: P, b: P) => {
  const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y);
  return Math.min(dx, COLS - dx) + Math.min(dy, ROWS - dy);
};
const solid = (g: Plot, p: P) => g.hedges.some((h) => same(h, p)) || g.mushrooms.some((m) => same(m, p) && g.t - m.at > SPROUT);

function taken(g: Plot, p: P) {
  return g.body.some((b) => same(b, p)) || g.hedges.some((h) => same(h, p)) || g.mushrooms.some((m) => same(m, p)) || g.beetles.some((b) => same(b, p))
    || same(g.berry, p) || (g.treat !== null && same(g.treat, p));
}

/** A free cell that passes the test, or undefined when the plot has none. */
function freeCell(g: Plot, random: () => number, good: (p: P) => boolean = () => true): P | undefined {
  const start = Math.floor(random() * COLS * ROWS);
  for (let i = 0; i < COLS * ROWS; i++) {
    // 181 shares no factor with the 405 cells, so this visits each one once, in a scattered order.
    const at = (start + i * 181) % (COLS * ROWS);
    const p = { x: at % COLS, y: Math.floor(at / COLS) };
    if (!taken(g, p) && good(p)) return p;
  }
  return undefined;
}

/** A fair place for something that blocks: away from the head and the fruit, and never on a corner of another, so no dead ends form. */
function plant(g: Plot, random: () => number) {
  const others = [...g.hedges, ...g.mushrooms];
  return freeCell(g, random, (p) => apart(p, g.body[0]) > 5 && apart(p, g.berry) > 1
    && (!g.twists.includes("fence") || (p.x > 1 && p.y > 1 && p.x < COLS - 2 && p.y < ROWS - 2))
    && !others.some((o) => apart(o, p) === 2 && o.x !== p.x && o.y !== p.y));
}

export function fresh() {
  turns.length = 0;
  const body = [{ x: 5, y: 13 }, { x: 4, y: 13 }, { x: 3, y: 13 }];
  const hedges = [{ x: 10, y: 6 }, { x: 11, y: 6 }, { x: 3, y: 21 }, { x: 4, y: 21 }];
  return { ...run(px(5), py(13), "Swipe or use the arrows to steer"), ...endless(), body, prev: body.map((p) => ({ ...p })), hedges, dir: 1, acc: 0,
    interval: 0.16, berry: { x: 8, y: 13 } as P, golden: false, eaten: 0, combo: 0, lastBite: -9, swipe: null as null | P, random: randomSource(),
    travelled: 0, announced: false, dead: 0, mushrooms: [] as Mushroom[], beetles: [] as Beetle[], treat: null as Plot["treat"], drift: 0 };
}
type G = ReturnType<typeof fresh>;

export function hud(g: G) {
  return "Length " + g.body.length + (g.combo > 1 ? "  ×" + g.combo : "");
}

function turn(g: G, dir: number) {
  if ((dir + 2) % 4 === g.dir && g.body.length > 1) return;
  g.dir = dir;
}

/** Does this step cross the edge of the plot? */
const crosses = (a: P, b: P) => Math.abs(a.x - b.x) > 1 || Math.abs(a.y - b.y) > 1;
const ahead = (p: P, dir: number): P => ({ x: (p.x + DIRS[dir].x + COLS) % COLS, y: (p.y + DIRS[dir].y + ROWS) % ROWS });

/** What a bite brings: another hedge now and then, and mushrooms in the rain. The oldest hedge goes when there are enough. */
function grow(g: G, spawn: (kind: string) => void) {
  if (g.eaten % (twist(g, "hedges") ? 3 : 6) === 0) {
    const p = plant(g, g.random);
    if (p) g.hedges.push(p);
    if (g.hedges.length > MOST_HEDGES) g.hedges.shift();
    spawn("plot wall");
  }
  if (twist(g, "mushrooms")) for (let i = 0; i < 3; i++) {
    const p = plant(g, g.random);
    if (p) g.mushrooms.push({ ...p, at: g.t });
    if (i === 0) spawn("mushroom");
  }
}

/** Everything in the plot that moves or fades by itself. */
function tend(g: G, fx: Fx, spawn: (kind: string) => void) {
  g.mushrooms = g.mushrooms.filter((m) => g.t - m.at < MUSHROOM);
  if (twist(g, "haze") && g.t - g.drift > 1.5) {
    g.drift = g.t;
    const next = [0, 1, 2, 3].map((d) => ahead(g.berry, d)).filter((p) => !taken(g, p) && p.x > 0 && p.y > 0 && p.x < COLS - 1 && p.y < ROWS - 1);
    if (next.length && apart(g.berry, g.body[0]) > 2) g.berry = next[Math.floor(g.random() * next.length)];
  }
  if (!twist(g, "beetles")) g.beetles = [];
  else {
    if (g.beetles.length < 3 + Math.round(g.heat * 2)) {
      const p = plant(g, g.random);
      if (p) { g.beetles.push({ ...p, dir: Math.floor(g.random() * 4), from: p, at: g.t }); spawn("beetle"); }
    }
    for (const b of g.beetles) {
      if (g.t - b.at < 0.55) continue;
      const next = ahead(b, b.dir);
      b.at = g.t;
      b.from = { x: b.x, y: b.y };
      // Beetles wait for the snake: one never steps up to its head, so only the snake can cause a crash.
      if (taken(g, next) || (twist(g, "fence") && crosses(b, next)) || apart(next, g.body[0]) < 4) { b.dir = (b.dir + 1 + Math.floor(g.random() * 3)) % 4; continue; }
      b.x = next.x;
      b.y = next.y;
    }
  }
  const power = duePower(g, POWERS, g.random);
  if (power) {
    const p = freeCell(g, g.random, (c) => apart(c, g.body[0]) > 3);
    if (p) { g.treat = { ...p, power, until: g.t + 11 }; spawn(power.name.toLowerCase()); }
  }
  if (g.treat && g.t > g.treat.until) {
    fx.ring(px(g.treat.x), py(g.treat.y), "#ffffff", 26, 0.4);
    g.treat = null;
  }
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

  if (advance(g, STAGES, dt) && g.body.length > 6) {
    // The season's harvest: part of the tail comes off and pays.
    const cut = g.body.splice(Math.max(6, Math.ceil(g.body.length * 0.6)));
    g.prev = g.prev.slice(0, g.body.length);
    g.score += cut.length * 3;
    for (const c of cut) fx.burst(px(c.x), py(c.y), { count: 4, colors: ["#5fae4e", "#ffcf33"], speed: 120, size: 3 });
    fx.pop("Harvest +" + cut.length * 3, WIDTH / 2, 260, "#ffe066", 24);
  }
  g.interval = 0.158 - g.heat * 0.074;
  tend(g, fx, spawn);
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
    const head = ahead(g.body[0], g.dir);
    const fence = twist(g, "fence") && !has(g, "shears") && crosses(g.body[0], head);
    if (has(g, "shears") && (solid(g, head) || g.beetles.some((b) => same(b, head)))) {
      g.hedges = g.hedges.filter((h) => !same(h, head));
      g.mushrooms = g.mushrooms.filter((m) => !same(m, head));
      g.beetles = g.beetles.filter((b) => !same(b, head));
      g.score += 5;
      fx.burst(px(head.x), py(head.y), { count: 16, colors: ["#3f8f45", "#7cbf5c", "#ffffff"], speed: 200, shape: "square", size: 3 });
      fx.pop("Snip +5", px(head.x), py(head.y) - 18, "#ffffff", 20);
      sound.pop(4);
    }
    const beetle = g.beetles.some((b) => same(b, head));
    const wall = solid(g, head);
    const self = !has(g, "ghost") && g.body.slice(0, -1).some((b) => same(b, head));
    if (wall || self || beetle || fence) {
      g.dead = g.t;
      fx.burst(px(g.body[0].x), py(g.body[0].y), { count: 30, colors: ["#5fae4e", "#2f7d3b", "#ffffff"], speed: 220, shape: "square", size: 4 });
      fx.shake(12, 0.45);
      fx.flash("#ffffff", 0.35);
      sound.hit();
      buzz([60, 40, 60]);
      g.over = (fence ? "Into the fence" : self ? "Tangled up" : beetle ? "Into a beetle" : g.hedges.some((h) => same(h, head)) ? "Into the hedge" : "Into a mushroom") + " at length " + g.body.length + " with " + g.eaten + " " + SUBJECT.toLowerCase() + ".";
      return;
    }
    g.body.unshift(head);
    g.travelled++;
    if (g.travelled % 10 === 0) g.score += 1;
    // A ghost never turns solid while it is still inside itself.
    const ghost = g.powers.find((p) => p.id === "ghost");
    if (ghost && ghost.left < 0.5 && g.body.slice(1).some((b) => apart(b, head) <= 1 && !same(b, g.body[1]))) ghost.left = 0.5;
    if (g.treat && same(g.treat, head)) {
      pickUp(g, g.treat.power, fx, px(head.x), py(head.y));
      g.treat = null;
    }
    if (head.x === g.berry.x && head.y === g.berry.y) {
      g.eaten++;
      g.combo = g.t - g.lastBite < 3.5 ? Math.min(g.combo + 1, 6) : 1;
      g.lastBite = g.t;
      const points = (g.golden ? 50 : 10) * g.combo * (has(g, "double") ? 2 : 1);
      g.score += points;
      fx.burst(px(head.x), py(head.y), { count: g.golden ? 26 : 14, colors: g.golden ? ["#ffe066", "#fff6c9", "#ffffff"] : ["#e8433a", "#ffb3a8", "#5fae4e"], speed: 170, size: 3, shape: g.golden ? "spark" : "dot" });
      fx.ring(px(head.x), py(head.y), g.golden ? "#ffe066" : "#ffffff", 34, 0.35);
      fx.pop("+" + points + (g.combo > 1 ? " ×" + g.combo : ""), px(head.x), py(head.y) - 18, g.golden ? "#ffe066" : "#ffffff", 22);
      sound.pop(g.eaten % 12);
      buzz(g.golden ? [10, 20, 10] : 10);
      g.golden = g.eaten % 5 === 4;
      g.berry = freeCell(g, g.random, (p) => p.x > 0 && p.y > 0 && p.x < COLS - 1 && p.y < ROWS - 1) ?? freeCell(g, g.random) ?? g.berry;
      grow(g, spawn);
      spawn(g.golden ? "golden berry" : "berry");
    } else g.body.pop();
  }
  const k = g.acc / g.interval;
  const from = Math.abs(g.prev[0].x - g.body[0].x) > 1 || Math.abs(g.prev[0].y - g.body[0].y) > 1 ? g.body[0] : g.prev[0];
  g.x = px(from.x + (g.body[0].x - from.x) * k);
  g.y = py(from.y + (g.body[0].y - from.y) * k);
  if (g.combo > 1 && g.t - g.lastBite > 3.5) g.combo = 1;
  g.detail = STAGES[g.stage % STAGES.length].name + " · length " + g.body.length + " · " + g.eaten + " " + SUBJECT.toLowerCase();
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

function mushroom(ctx: CanvasRenderingContext2D, m: Mushroom, t: number) {
  const age = t - m.at;
  const k = age < SPROUT ? 0.35 + (age / SPROUT) * 0.3 : Math.min(1, 0.65 + (age - SPROUT) * 3, Math.max(0.3, (MUSHROOM - age) * 1.5));
  const x = px(m.x), y = py(m.y);
  ctx.save();
  if (age < SPROUT) ctx.globalAlpha *= 0.7;
  shadow(ctx, x + 2, y + 10 * k, 10 * k, 4 * k, 0.3);
  ctx.translate(x, y);
  ctx.scale(k, k);
  ctx.strokeStyle = "#4a2f63";
  ctx.lineWidth = 2.5;
  ctx.fillStyle = "#fff6e6";
  ctx.beginPath(); ctx.roundRect(-5, -2, 10, 13, 4); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#8e5bb5";
  ctx.beginPath(); ctx.arc(0, 0, 12, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#fff";
  for (const [dx, dy] of [[-5, -4], [4, -6], [6, -2]]) { ctx.beginPath(); ctx.arc(dx, dy, 1.8, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}

function beetle(ctx: CanvasRenderingContext2D, b: Beetle, t: number) {
  const k = Math.min(1, (t - b.at) / 0.3);
  const jump = Math.abs(b.from.x - b.x) > 1 || Math.abs(b.from.y - b.y) > 1;
  const x = px(jump ? b.x : b.from.x + (b.x - b.from.x) * k), y = py(jump ? b.y : b.from.y + (b.y - b.from.y) * k);
  shadow(ctx, x + 2, y + 5, 10, 8, 0.3);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(b.dir * Math.PI / 2);
  ctx.strokeStyle = "#1c1330";
  ctx.lineWidth = 2;
  for (const s of [-1, 1]) for (const dy of [-5, 0, 5]) { ctx.beginPath(); ctx.moveTo(s * 6, dy); ctx.lineTo(s * 12, dy + Math.sin(t * 14 + dy) * 2); ctx.stroke(); }
  ctx.fillStyle = "#1c1330";
  ctx.beginPath(); ctx.arc(0, -8, 5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#b42318";
  ctx.beginPath(); ctx.ellipse(0, 1, 8, 10, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(0, 11); ctx.stroke();
  ctx.restore();
}

function blockers(ctx: CanvasRenderingContext2D, g: G) {
  for (const h of g.hedges) hedge(ctx, h);
  for (const m of g.mushrooms) mushroom(ctx, m, g.t);
  for (const b of g.beetles) beetle(ctx, b, g.t);
}

/** The fence round the plot. It blinks faintly for a moment before it closes the edges. */
function fenceLine(ctx: CanvasRenderingContext2D, alpha: number) {
  const right = COLS * CELL, bottom = TOP + ROWS * CELL;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = "#5b2f12";
  ctx.lineWidth = 6;
  ctx.strokeRect(3, TOP + 3, right - 6, bottom - TOP - 6);
  ctx.strokeStyle = "#d99a5b";
  ctx.lineWidth = 2.5;
  ctx.strokeRect(3, TOP + 3, right - 6, bottom - TOP - 6);
  ctx.fillStyle = "#8a4f24";
  ctx.strokeStyle = "#3c1d0e";
  ctx.lineWidth = 1.5;
  const post = (x: number, y: number) => { ctx.beginPath(); ctx.roundRect(x - 4, y - 6, 8, 12, 2); ctx.fill(); ctx.stroke(); };
  for (let x = 4; x <= right; x += 44) { post(x, TOP + 4); post(x, bottom - 4); }
  for (let y = TOP + 47; y < bottom - 20; y += 43) { post(4, y); post(right - 4, y); }
  ctx.restore();
}

const TINT: Record<string, string> = { mushrooms: "rgba(40,90,140,.20)", haze: "rgba(214,160,90,.26)", beetles: "rgba(240,180,40,.20)" };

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
  if (TINT[g.look]) {
    ctx.globalAlpha = Math.min(1, g.stageAge);
    ctx.fillStyle = TINT[g.look];
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.globalAlpha = 1;
  }
  blockers(ctx, g);
  if (g.twists.includes("fence")) fenceLine(ctx, twist(g, "fence") ? 1 : 0.35 + 0.25 * Math.sin(clock * 9));
  if (g.twists.includes("haze")) {
    // Blowing dust: clear near the head. The fruit, power-ups and things that block still show through.
    // Thinner when the head is at an edge, so the other side of the plot can be seen before crossing.
    const edge = Math.min(g.x, WIDTH - g.x, g.y - TOP, TOP + ROWS * CELL - g.y);
    const thick = Math.min(1, g.stageAge / 3) * (0.3 + 0.7 * Math.max(0, Math.min(1, (edge - 12) / 84)));
    const dust = ctx.createRadialGradient(g.x, g.y, 90, g.x, g.y, 250);
    dust.addColorStop(0, "rgba(226,190,134,0)");
    dust.addColorStop(1, "rgba(226,190,134," + 0.8 * thick + ")");
    ctx.fillStyle = dust;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.globalAlpha = 0.5;
    blockers(ctx, g);
    ctx.globalAlpha = 1;
  }
  berry(ctx, g.berry, g.golden, clock);
  if (g.treat && (g.treat.until - g.t > 3 || Math.sin(clock * 16) > -0.3)) drawPower(ctx, g.treat.power, px(g.treat.x), py(g.treat.y), clock);
  ctx.lineWidth = 3;
  if (has(g, "shears")) { ctx.strokeStyle = "#b42318"; ctx.beginPath(); ctx.arc(g.x, g.y, 20 + 2 * Math.sin(clock * 12), 0, Math.PI * 2); ctx.stroke(); }
  if (has(g, "double")) { ctx.strokeStyle = "#b45309"; ctx.beginPath(); ctx.arc(px(g.berry.x), py(g.berry.y), 16 + 2 * Math.sin(clock * 8), 0, Math.PI * 2); ctx.stroke(); }
  ctx.globalAlpha = has(g, "ghost") ? 0.55 : 1;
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
  ctx.globalAlpha = 1;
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
  if (g.look === "mushrooms") {
    ctx.strokeStyle = "rgba(255,255,255,.45)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < 30; i++) {
      const x = (i * 83 + clock * 40) % WIDTH, y = (i * 137 + clock * 620) % HEIGHT;
      ctx.moveTo(x, y); ctx.lineTo(x - 3, y + 13);
    }
    ctx.stroke();
  }
  drawBanner(ctx, g, WIDTH);
}
`;

export const snake = createGame({
  id: "snake", day: 14, mode: "arcade",
  name: "Grow the Garden Snake", tagline: "Follow the fruit trail through the botany plot.",
  place: "Botany garden · Plot 7", subject: {
    label: "Fruit to collect", value: "Garden berries",
    prompt: "Edit only SUBJECT to name the fruit. Keep the plot size, the hedges, the seasons, the power-ups and the pace.",
  },
  how: ["Swipe, tap beside the head, or use the arrow keys to steer.",
    "Eat the fruit to grow. Bites within a few seconds of each other build a combo. Golden fruit is worth five.",
    "The plot edges wrap around, except in goat season, and the seasons keep changing. Each new season trims your tail for points. Running into yourself or anything in the plot ends the round."],
  endless: true,
  powerUps: [
    { name: "Shears", text: "cut through anything in the plot for 8 seconds." },
    { name: "Ghost body", text: "lets you cross your own tail for 8 seconds." },
    { name: "Double fruit", text: "doubles every bite for 12 seconds." },
  ],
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
