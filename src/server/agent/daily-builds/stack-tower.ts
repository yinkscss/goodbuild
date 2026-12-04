import { createGame } from "./game-runtime";

const TITLE = String.raw`export function TitleArt() {
  const crate = (x: number, y: number, w: number, tone: string) => <g key={x + ":" + y}>
    <path d={"M" + x + " " + y + "h" + w + "l12-12h-" + w + "z"} fill="#f2c98a" stroke="#4a2a12" strokeWidth="3" strokeLinejoin="round" />
    <path d={"M" + (x + w) + " " + y + "l12-12v34l-12 12z"} fill="#a8682e" stroke="#4a2a12" strokeWidth="3" strokeLinejoin="round" />
    <rect x={x} y={y} width={w} height="34" fill={tone} stroke="#4a2a12" strokeWidth="3" />
    <path d={"M" + (x + 6) + " " + (y + 11) + "h" + (w - 12) + "M" + (x + 6) + " " + (y + 23) + "h" + (w - 12)} stroke="#4a2a12" strokeOpacity=".35" strokeWidth="2" />
  </g>;
  return <svg viewBox="0 0 320 260" role="img" aria-label="">
    <path d="M30 120h260l-20-40H50z" fill="var(--signal)" />
    {Array.from({ length: 7 }, (_, i) => <path key={i} d={"M" + (50 + i * 32) + " 80h16l-4 40h-24z"} fill="#fff5e6" opacity=".9" />)}
    <path d="M40 120v130M280 120v130" stroke="#4a2a12" strokeWidth="6" />
    {crate(100, 214, 120, "#d9a05b")}
    {crate(104, 180, 112, "#e3b06b")}
    {crate(110, 146, 102, "#d9a05b")}
    <path d="M200 0v70" stroke="#2b2b3a" strokeWidth="3" />
    <path d="M192 70h16l-8 10z" fill="#2b2b3a" />
    {crate(150, 84, 100, "#e3b06b")}
  </svg>;
}
`;

const ENGINE = String.raw`import { run, type Fx, type GameCatalogue, type GameInput, type Song } from "./arcade";
import { buzz, glow, layer, sound } from "./fx";
import { SUBJECT } from "./identity";
import { randomSource } from "./random";

export const WIDTH = 360;
export const HEIGHT = 740;
export const catalogue: GameCatalogue = { controls: ["tap", "keys"], obstacles: ["hoist"] };
export const song: Song = {
  bpm: 100, root: 57, scale: [0, 2, 4, 5, 7, 9, 11],
  bass: [0, null, null, 4, null, null, 3, null, 0, null, null, 4, null, 5, 4, null],
  lead: [null, 7, null, 9, null, 11, null, 9, 7, null, null, null, 4, null, 5, null, null, 7, null, 9, null, 12, null, 11, 9, null, 7, null, null, null, null, null],
  drums: "k---s--hk-k-s---", bassWave: "triangle", leadWave: "square", volume: 0.7,
};

const H = 34;
const DEPTH = 10;
const GROUND = 640;
const HOOK_Y = 210;
const START_W = 170;
type Crate = { x: number; w: number; tone: string };
type Offcut = { x: number; y: number; w: number; vy: number; vx: number; a: number; tone: string };
const TONES = ["#d9a05b", "#e3b06b", "#cf9550", "#e8b977"];

export function fresh() {
  return { ...run(180, HOOK_Y, "Tap to drop the crate"), stack: [{ x: 95, w: START_W, tone: TONES[0] }] as Crate[], w: START_W, phase: 0, dir: 1,
    falling: null as null | { x: number; w: number; y: number; vy: number }, offcuts: [] as Offcut[], camera: 0, perfect: 0, best: 0,
    random: randomSource(), announced: false, dropped: 0, miss: 0, glowAt: -9 };
}
type G = ReturnType<typeof fresh>;

export function hud(g: G) {
  return (g.stack.length - 1) + " crates" + (g.perfect > 1 ? "  perfect ×" + g.perfect : "");
}

const topY = (g: G) => GROUND - g.stack.length * H;

export function step(g: G, input: GameInput, dt: number, fx: Fx, spawn: (kind: string) => void) {
  if (!g.announced) { g.announced = true; spawn("hoist"); }
  if (g.miss) {
    for (const o of g.offcuts) { o.vy += 1400 * dt; o.y += o.vy * dt; o.x += o.vx * dt; o.a += o.vx * dt * 0.02; }
    return;
  }
  g.speed = Math.min(420, 150 + (g.stack.length - 1) * 11);
  // The hoist swings the crate across the stall and back.
  if (!g.falling) {
    g.x += g.dir * g.speed * dt;
    if (g.x + g.w / 2 > WIDTH - 12) { g.x = WIDTH - 12 - g.w / 2; g.dir = -1; }
    if (g.x - g.w / 2 < 12) { g.x = 12 + g.w / 2; g.dir = 1; }
    if (input.actionPressed && g.t > 0.15) {
      g.falling = { x: g.x - g.w / 2, w: g.w, y: HOOK_Y + g.camera, vy: 0 };
      sound.whoosh();
    }
  } else {
    const f = g.falling;
    f.vy += 2600 * dt;
    f.y += f.vy * dt;
    const land = topY(g) - H;
    if (f.y >= land) {
      g.falling = null;
      g.dropped++;
      const below = g.stack[g.stack.length - 1];
      const left = Math.max(f.x, below.x), right = Math.min(f.x + f.w, below.x + below.w);
      const overlap = right - left;
      const tone = TONES[g.stack.length % TONES.length];
      if (overlap <= 0) {
        g.miss = g.t;
        g.offcuts.push({ x: f.x, y: land - g.camera, w: f.w, vy: 0, vx: f.x < below.x ? -80 : 80, a: 0, tone });
        fx.shake(14, 0.5);
        sound.hit();
        buzz([60, 40, 90]);
        g.over = "The " + SUBJECT.toLowerCase() + " slipped off at " + (g.stack.length - 1) + " crates.";
        return;
      }
      const centre = left + overlap / 2;
      if (Math.abs(f.x - below.x) < 6) {
        // Perfect: snap into line, and every third in a row grows the crate back a little.
        g.perfect++;
        g.best = Math.max(g.best, g.perfect);
        const nx = below.x, nw = below.w;
        const grow = g.perfect % 3 === 0 ? Math.min(START_W, nw + 14) : nw;
        g.stack.push({ x: nx - (grow - nw) / 2, w: grow, tone });
        g.w = grow;
        const points = 10 + g.perfect * 5;
        g.score += points;
        g.glowAt = g.t;
        fx.ring(nx + nw / 2, land - g.camera + H / 2, "#fff3b0", nw * 0.7, 0.45);
        fx.burst(nx + nw / 2, land - g.camera + H, { count: 18, colors: ["#fff3b0", "#ffffff", "#ffd36b"], speed: 200, shape: "spark", size: 3, gravity: 0 });
        fx.pop((grow > nw ? "Perfect! Wider " : "Perfect ") + "+" + points, WIDTH / 2, land - g.camera - 40, "#fff3b0", 26);
        sound.coin(g.perfect);
        buzz([12, 20, 12]);
      } else {
        g.perfect = 0;
        g.stack.push({ x: left, w: overlap, tone });
        const cutLeft = f.x < below.x;
        const cutW = f.w - overlap;
        g.offcuts.push({ x: cutLeft ? f.x : right, y: land - g.camera, w: cutW, vy: -120, vx: cutLeft ? -140 : 140, a: 0, tone });
        g.w = overlap;
        const points = Math.max(1, Math.round((overlap / f.w) * 10));
        g.score += points;
        fx.burst(centre, land - g.camera + H, { count: 10, colors: ["#f2c98a", "#a8682e"], speed: 140, shape: "square", size: 3 });
        fx.pop("+" + points, centre, land - g.camera - 30, "#ffffff", 20);
        fx.shake(4, 0.15);
        sound.thud();
        buzz(12);
      }
      g.x = g.dir > 0 ? 12 + g.w / 2 : WIDTH - 12 - g.w / 2;
      spawn("hoist");
    }
  }
  for (const o of g.offcuts) { o.vy += 1400 * dt; o.y += o.vy * dt; o.x += o.vx * dt; o.a += o.vx * dt * 0.02; }
  g.offcuts = g.offcuts.filter((o) => o.y < HEIGHT + 200);
  // Keep the top of the tower in the middle of the screen.
  const want = Math.min(0, topY(g) - 470);
  g.camera += (want - g.camera) * Math.min(1, dt * 5);
  g.y = HOOK_Y;
  g.detail = (g.stack.length - 1) + " crates · best perfect run " + g.best;
}

function crate(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, tone: string, label = "") {
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#4a2a12";
  ctx.lineWidth = 2;
  ctx.fillStyle = "#f2c98a";
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w + DEPTH, y - DEPTH); ctx.lineTo(x + DEPTH, y - DEPTH); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#a8682e";
  ctx.beginPath(); ctx.moveTo(x + w, y); ctx.lineTo(x + w + DEPTH, y - DEPTH); ctx.lineTo(x + w + DEPTH, y + H - DEPTH); ctx.lineTo(x + w, y + H); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = tone;
  ctx.fillRect(x, y, w, H);
  ctx.strokeRect(x, y, w, H);
  ctx.strokeStyle = "rgba(74,42,18,.3)";
  ctx.beginPath(); ctx.moveTo(x + 4, y + 11); ctx.lineTo(x + w - 4, y + 11); ctx.moveTo(x + 4, y + 23); ctx.lineTo(x + w - 4, y + 23); ctx.stroke();
  if (w > 60 && label) {
    ctx.fillStyle = "rgba(74,42,18,.55)";
    ctx.font = "800 11px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.fillText(label, x + w / 2, y + 21);
    ctx.textAlign = "start";
  }
}

let stall: HTMLCanvasElement | null = null;
function paintStall(ctx: CanvasRenderingContext2D) {
  // Stall posts, the striped awning and the trestle the tower stands on.
  ctx.fillStyle = "#4a2a12";
  ctx.fillRect(14, 380, 10, 300);
  ctx.fillRect(WIDTH - 24, 380, 10, 300);
  for (let i = 0; i < 9; i++) {
    ctx.fillStyle = i % 2 ? "#fff5e6" : "#e8573f";
    ctx.beginPath(); ctx.moveTo(i * 42 - 10, 360); ctx.lineTo(i * 42 + 32, 360); ctx.lineTo(i * 42 + 28, 400); ctx.lineTo(i * 42 - 6, 400); ctx.fill();
    ctx.beginPath(); ctx.arc(i * 42 + 11, 400, 17, 0, Math.PI); ctx.fill();
  }
  const ground = ctx.createLinearGradient(0, GROUND, 0, HEIGHT);
  ground.addColorStop(0, "#8a5a33");
  ground.addColorStop(1, "#3d2412");
  ctx.fillStyle = ground;
  ctx.fillRect(0, GROUND, WIDTH, HEIGHT - GROUND);
  ctx.fillStyle = "#6b4325";
  ctx.fillRect(60, GROUND, WIDTH - 120, 10);
  // Produce baskets on the trestle.
  for (const [x, c] of [[30, "#e8573f"], [300, "#ffb547"], [60, "#7cbf5c"], [270, "#e8573f"]] as const) {
    ctx.fillStyle = "#b07a3e";
    ctx.beginPath(); ctx.roundRect(x - 18, GROUND + 14, 36, 24, 6); ctx.fill();
    ctx.fillStyle = c;
    for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(x - 12 + i * 8, GROUND + 14, 6, 0, Math.PI * 2); ctx.fill(); }
  }
}

export function draw(ctx: CanvasRenderingContext2D, g: G, accent: string, clock: number) {
  const height = -g.camera;
  const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  const t = Math.min(1, height / 1500);
  sky.addColorStop(0, t > 0.5 ? "#2f7fc4" : "#5fb0e8");
  sky.addColorStop(1, t > 0.5 ? "#a8dcff" : "#ffe1b0");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = "rgba(255,255,255,.75)";
  for (let i = 0; i < 6; i++) {
    const x = ((i * 130 + clock * (8 + i * 2)) % (WIDTH + 160)) - 80;
    const y = ((i * 170 + height * 0.3) % (HEIGHT + 100)) - 50;
    ctx.beginPath(); ctx.ellipse(x, y, 46, 16, 0, 0, Math.PI * 2); ctx.ellipse(x + 26, y - 8, 30, 14, 0, 0, Math.PI * 2); ctx.fill();
  }
  stall ??= layer(WIDTH, HEIGHT, paintStall);
  ctx.drawImage(stall, 0, -g.camera, WIDTH, HEIGHT);
  const label = SUBJECT.toUpperCase().slice(0, 12);
  g.stack.forEach((c, i) => {
    const y = GROUND - (i + 1) * H - g.camera;
    if (y > -60 && y < HEIGHT + 40) crate(ctx, c.x, y, c.w, c.tone, i % 2 ? label : "");
  });
  if (g.t - g.glowAt < 0.5) {
    const top = g.stack[g.stack.length - 1];
    glow(ctx, top.x + top.w / 2, topY(g) - g.camera + H / 2, top.w, "#fff3b0", 0.6 * (1 - (g.t - g.glowAt) / 0.5));
  }
  for (const o of g.offcuts) {
    ctx.save();
    ctx.translate(o.x + o.w / 2, o.y + H / 2);
    ctx.rotate(o.a);
    crate(ctx, -o.w / 2, -H / 2, o.w, o.tone);
    ctx.restore();
  }
  // The hoist: a rail at the top, a trolley, the rope and the hanging crate.
  ctx.fillStyle = "#2b2b3a";
  ctx.fillRect(0, 96, WIDTH, 8);
  if (!g.miss) {
    const hx = g.falling ? g.falling.x + g.falling.w / 2 : g.x;
    ctx.fillRect(hx - 16, 92, 32, 14);
    ctx.strokeStyle = "#2b2b3a";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(hx, 106); ctx.lineTo(hx, g.falling ? 150 : HOOK_Y - DEPTH - 4); ctx.stroke();
    ctx.fillStyle = accent;
    ctx.beginPath(); ctx.moveTo(hx - 8, g.falling ? 150 : HOOK_Y - DEPTH - 6); ctx.lineTo(hx + 8, g.falling ? 150 : HOOK_Y - DEPTH - 6); ctx.lineTo(hx, (g.falling ? 150 : HOOK_Y - DEPTH - 6) + 8); ctx.fill();
    if (g.falling) crate(ctx, g.falling.x, g.falling.y - g.camera, g.falling.w, TONES[g.stack.length % TONES.length]);
    else {
      crate(ctx, g.x - g.w / 2, HOOK_Y, g.w, TONES[g.stack.length % TONES.length]);
      // A faint guide shows where the crate would land.
      ctx.fillStyle = "rgba(255,255,255,.18)";
      ctx.fillRect(g.x - g.w / 2, HOOK_Y + H, g.w, topY(g) - g.camera - H - HOOK_Y - H);
    }
  }
  if (g.t === 0) {
    ctx.fillStyle = "rgba(43,43,58," + (0.6 + 0.3 * Math.sin(clock * 3)) + ")";
    ctx.font = "800 15px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("TAP TO DROP", WIDTH / 2, 300);
    ctx.textAlign = "start";
  }
}
`;

export const stackTower = createGame({
  id: "stack-tower", day: 18, mode: "arcade",
  name: "Crate Stack", tagline: "Build a straight tower before the market stall opens.",
  place: "Faculty market day · Produce stall", subject: {
    label: "Stack material", value: "Produce crates",
    prompt: "Set SUBJECT to a short material name for the crate stencil. Preserve the overlap widths and the drop timing.",
  },
  how: ["Tap the screen or press Space to drop the swinging crate.",
    "Only the part over the crate below stays. Land it in line for a perfect drop; three perfects in a row widen the crate.",
    "The hoist speeds up as you stack. Missing the tower completely ends the round."],
  art: {
    colors: ["#1f4f78", "#fff7ec", "#2b1a0c", "#6b4a2e", "#ffb547"],
    font: '"Rockwell", "Courier New", serif',
    title: TITLE,
    css: `.backdrop { background: linear-gradient(#5fb0e8, #ffe1b0); }
.logo { color: #fff7ec; text-transform: uppercase; letter-spacing: .04em; text-shadow: 0 4px 0 #a8682e, 0 8px 0 #4a2a12, 0 16px 26px rgba(0,0,0,.35); }
.kicker, .tagline { color: #fff7ec; text-shadow: 0 1px 3px rgba(0,0,0,.45); }`,
  },
  engine: ENGINE,
});
