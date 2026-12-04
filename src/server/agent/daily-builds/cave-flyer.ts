import { createGame } from "./game-runtime";

const TITLE = String.raw`export function TitleArt() {
  return <svg viewBox="0 0 320 260" role="img" aria-label="">
    <defs>
      <radialGradient id="cone" cx="0" cy=".5" r="1"><stop offset="0" stopColor="#d8fff6" stopOpacity=".7" /><stop offset="1" stopColor="#d8fff6" stopOpacity="0" /></radialGradient>
      <linearGradient id="crys" x1="0" x2="1"><stop offset="0" stopColor="#ff9ff3" /><stop offset="1" stopColor="#7b5cff" /></linearGradient>
    </defs>
    <path d="M0 0h320v60c-30 10-50-14-80 8s-50 30-80 6-60-4-90 12S20 70 0 64z" fill="#0d2a33" />
    <path d="M0 260h320v-56c-24-14-56 10-80-6s-46-20-74 0-54 14-84 2-58 8-82 0z" fill="#0d2a33" />
    <path d="M0 64c20 6 40 22 70 2s60-26 90-12 56 4 80-14 50 2 80-8" stroke="#3fffd0" strokeWidth="3" fill="none" opacity=".8" />
    <path d="M0 204c24 8 58-12 82-2s56-2 84-2 52 16 74 6 56-8 80 6" stroke="#3fffd0" strokeWidth="3" fill="none" opacity=".8" />
    <path d="M150 130 L320 70 L320 190 Z" fill="url(#cone)" />
    <g transform="translate(120 130) rotate(-8)">
      <ellipse cx="0" cy="-20" rx="34" ry="5" fill="#d8fff6" opacity=".5" />
      <rect x="-30" y="-14" width="60" height="26" rx="13" fill="var(--signal)" stroke="#06161b" strokeWidth="4" />
      <circle cx="16" cy="-1" r="7" fill="#d8fff6" stroke="#06161b" strokeWidth="3" />
      <path d="M-20 12l-8 12M20 12l8 12" stroke="#06161b" strokeWidth="4" strokeLinecap="round" />
    </g>
    <g transform="translate(250 200)"><path d="M0-22l12 22-12 22-12-22z" fill="url(#crys)" /></g>
    <g transform="translate(60 40) scale(.7)"><path d="M0-22l12 22-12 22-12-22z" fill="url(#crys)" /></g>
  </svg>;
}
`;

const ENGINE = String.raw`import { run, type Fx, type GameCatalogue, type GameInput, type Song } from "./arcade";
import { buzz, glow, layer, sound } from "./fx";
import { SUBJECT } from "./identity";
import { randomSource } from "./random";

export const WIDTH = 360;
export const HEIGHT = 740;
export const catalogue: GameCatalogue = { controls: ["hold", "keys"], obstacles: ["rock gate"], powerups: ["crystal"] };
export const song: Song = {
  bpm: 124, root: 50, scale: [0, 2, 3, 7, 8],
  bass: [0, null, 0, null, 0, null, 0, 1, 3, null, 3, null, 2, null, 1, null],
  lead: [7, null, null, 9, null, null, 10, null, 9, null, 7, null, null, null, 5, null, 7, null, null, 9, null, null, 12, null, 10, null, 9, null, 7, null, null, null],
  drums: "k-h-s-h-k-hhs-hk", bassWave: "sawtooth", leadWave: "triangle", volume: 0.8,
};

const DRONE_X = 96;
const STEP = 24;
type Column = { x: number; top: number; bottom: number };
type Gate = { x: number; gapTop: number; gapBottom: number; passed: boolean; close: number };
type Gem = { x: number; y: number; got: boolean };

export function fresh() {
  const random = randomSource();
  const columns: Column[] = [];
  for (let x = -STEP; x <= WIDTH + STEP * 2; x += STEP) columns.push({ x, top: 120, bottom: HEIGHT - 120 });
  return { ...run(DRONE_X, HEIGHT / 2, "Hold to climb, let go to sink"), random, vy: 0, columns, center: HEIGHT / 2, aim: HEIGHT / 2,
    gates: [] as Gate[], gems: [] as Gem[], nextGate: 260, nextGem: 140, distance: 0, crystals: 0, streak: 0, crashed: 0, trail: 0, hull: 3, hurt: 0, touched: false };
}
type G = ReturnType<typeof fresh>;

export function hud(g: G) {
  return "■".repeat(g.hull) + "□".repeat(Math.max(0, 3 - g.hull)) + "  ◆ " + g.crystals + "  " + Math.floor(g.distance / 10) + " m";
}

function wallAt(g: G, x: number) {
  const cols = g.columns;
  for (let i = 0; i < cols.length - 1; i++) {
    const a = cols[i], b = cols[i + 1];
    if (x >= a.x && x <= b.x) {
      const t = (x - a.x) / (b.x - a.x);
      return { top: a.top + (b.top - a.top) * t, bottom: a.bottom + (b.bottom - a.bottom) * t };
    }
  }
  return { top: 0, bottom: HEIGHT };
}

export function step(g: G, input: GameInput, dt: number, fx: Fx, spawn: (kind: string) => void) {
  if (g.crashed) return;
  g.speed = Math.min(330, 150 + g.t * 5.5);
  const lift = input.action || input.up || input.pointer.down;
  if (lift) g.touched = true;
  g.hurt = Math.max(0, g.hurt - dt);
  // Until the first touch (or three seconds) the drone hovers, so nobody crashes while reading the screen.
  if (!g.touched && g.t < 3) g.vy += (-g.vy * 4 + (HEIGHT / 2 - g.y) * 6) * dt;
  else g.vy += (lift ? -900 : 760) * dt;
  g.vy = Math.max(-330, Math.min(380, g.vy));
  g.y += g.vy * dt;
  const dx = g.speed * dt;
  g.distance += dx;
  g.score += dx / 18;

  // Scroll the tunnel and grow it on the right. It narrows as the run goes on.
  for (const c of g.columns) c.x -= dx;
  while (g.columns[1].x < -STEP) g.columns.shift();
  const gap = Math.max(300, 470 - g.t * 5);
  while (g.columns[g.columns.length - 1].x < WIDTH + STEP * 2) {
    const last = g.columns[g.columns.length - 1];
    if (g.random() < 0.08) g.aim = 160 + gap / 2 + g.random() * (HEIGHT - 320 - gap);
    g.center += (g.aim - g.center) * 0.18;
    const wobble = (g.random() - 0.5) * 30;
    g.columns.push({ x: last.x + STEP, top: g.center - gap / 2 + wobble, bottom: g.center + gap / 2 + wobble * 0.6 });
  }

  for (const gate of g.gates) gate.x -= dx;
  for (const gem of g.gems) gem.x -= dx;
  g.gates = g.gates.filter((gate) => gate.x > -60);
  g.gems = g.gems.filter((gem) => gem.x > -30 && !gem.got);
  g.nextGate -= dx;
  g.nextGem -= dx;
  if (g.nextGate <= 0) {
    const wall = wallAt(g, WIDTH + 20);
    const opening = Math.max(150, 220 - g.t * 2);
    const room = wall.bottom - wall.top - opening - 40;
    const gapTop = wall.top + 20 + g.random() * Math.max(0, room);
    g.gates.push({ x: WIDTH + 40, gapTop, gapBottom: gapTop + opening, passed: false, close: 999 });
    g.nextGate = Math.max(230, 360 - g.t * 4);
    spawn("rock gate");
  }
  if (g.nextGem <= 0) {
    const wall = wallAt(g, WIDTH + 10);
    g.gems.push({ x: WIDTH + 10, y: wall.top + 60 + g.random() * Math.max(10, wall.bottom - wall.top - 120), got: false });
    g.nextGem = 180 + g.random() * 140;
    spawn("crystal");
  }

  g.trail += dt;
  if (g.trail > 0.03) { g.trail = 0; fx.burst(g.x - 26, g.y + 4, { count: 1, color: "#3fffd0", speed: 30, life: 0.5, size: 2, gravity: 0, angle: Math.PI, spread: 0.6 }); }

  for (const gem of g.gems) {
    if (!gem.got && Math.abs(gem.x - g.x) < 26 && Math.abs(gem.y - g.y) < 26) {
      gem.got = true;
      g.crystals++;
      g.streak++;
      const points = 15 + Math.min(g.streak, 6) * 5;
      g.score += points;
      fx.burst(gem.x, gem.y, { count: 16, colors: ["#ff9ff3", "#b8a2ff", "#ffffff"], speed: 180, shape: "spark", size: 3, gravity: 0 });
      fx.ring(gem.x, gem.y, "#ff9ff3", 46, 0.4);
      fx.pop("+" + points, gem.x, gem.y - 20, "#ffd6fb", 22);
      sound.coin(g.streak);
      buzz(8);
    }
  }

  const r = 13;
  const wall = wallAt(g, g.x);
  let hit = g.y - r < wall.top || g.y + r > wall.bottom;
  for (const gate of g.gates) {
    if (Math.abs(gate.x - g.x) < 17 + r) {
      gate.close = Math.min(gate.close, g.y - r - gate.gapTop, gate.gapBottom - g.y - r);
      if (g.y - r < gate.gapTop || g.y + r > gate.gapBottom) hit = true;
    }
    if (!gate.passed && gate.x < g.x - 20) {
      gate.passed = true;
      g.score += 10;
      if (gate.close < 16) {
        g.score += 10;
        fx.pop("Close shave +20", g.x + 40, g.y - 30, "#3fffd0", 20);
        fx.burst(g.x, g.y, { count: 8, color: "#ffffff", speed: 120, shape: "spark", gravity: 0 });
        sound.whoosh();
      } else sound.tap();
    }
  }
  if (g.gems.some((gem) => gem.x < g.x - 30 && !gem.got)) g.streak = 0;
  if (hit && g.hurt <= 0 && g.hull > 1) {
    // A scrape costs hull and bounces the drone back toward the middle of the tunnel.
    g.hull--;
    g.hurt = 1.1;
    g.streak = 0;
    g.vy = g.y < (wall.top + wall.bottom) / 2 ? 260 : -300;
    fx.burst(g.x, g.y, { count: 18, colors: ["#ffffff", "#3fffd0", "#ffb36b"], speed: 220, shape: "spark", gravity: 0 });
    fx.shake(9, 0.3);
    fx.flash("#ff5d5d", 0.3);
    fx.pop("Hull -1", g.x + 30, g.y - 26, "#ffb4a2", 22);
    sound.hit();
    buzz([40, 30, 40]);
  } else if (hit && g.hurt <= 0) {
    g.crashed = g.t;
    fx.burst(g.x, g.y, { count: 40, colors: ["#ffffff", "#3fffd0", "#ffb36b", "#ff5d5d"], speed: 300, size: 4, shape: "square", gravity: 500 });
    fx.shake(14, 0.5);
    fx.flash("#ffffff", 0.5);
    sound.hit();
    buzz([60, 40, 90]);
    g.over = SUBJECT + " hit the rock after " + Math.floor(g.distance / 10) + " m with " + g.crystals + " crystals.";
  }
  // While recovering from a scrape the drone is kept inside the tunnel.
  if (!g.crashed && g.hurt > 0) g.y = Math.max(wall.top + r + 1, Math.min(wall.bottom - r - 1, g.y));
  if (g.crashed) g.hull = 0;
  g.detail = Math.floor(g.distance / 10) + " m · " + g.crystals + " crystals";
}

let far: HTMLCanvasElement | null = null;
function paintFar(ctx: CanvasRenderingContext2D) {
  const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  sky.addColorStop(0, "#010608");
  sky.addColorStop(0.5, "#062027");
  sky.addColorStop(1, "#010608");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WIDTH * 2, HEIGHT);
  // Distant stalactites and stalagmites, drawn twice as wide so they can loop.
  ctx.fillStyle = "#0a2c33";
  for (let i = 0; i < 26; i++) {
    const x = i * 28 + ((i * 37) % 13);
    const h = 70 + ((i * 53) % 110);
    ctx.beginPath(); ctx.moveTo(x - 16, 0); ctx.lineTo(x, h); ctx.lineTo(x + 16, 0); ctx.fill();
    const h2 = 60 + ((i * 71) % 120);
    ctx.beginPath(); ctx.moveTo(x - 18, HEIGHT); ctx.lineTo(x + 6, HEIGHT - h2); ctx.lineTo(x + 22, HEIGHT); ctx.fill();
  }
  for (let i = 0; i < 70; i++) {
    const x = (i * 97) % (WIDTH * 2), y = (i * 211) % HEIGHT;
    ctx.fillStyle = i % 3 ? "rgba(63,255,208,.35)" : "rgba(255,159,243,.35)";
    ctx.beginPath(); ctx.arc(x, y, 1 + (i % 3) * 0.6, 0, Math.PI * 2); ctx.fill();
  }
}

function rockPath(ctx: CanvasRenderingContext2D, g: G, top: boolean) {
  ctx.beginPath();
  ctx.moveTo(g.columns[0].x, top ? 0 : HEIGHT);
  for (const c of g.columns) ctx.lineTo(c.x, top ? c.top : c.bottom);
  ctx.lineTo(g.columns[g.columns.length - 1].x, top ? 0 : HEIGHT);
  ctx.closePath();
}

function crystal(ctx: CanvasRenderingContext2D, x: number, y: number, clock: number, size = 14) {
  glow(ctx, x, y, size * 3, "#ff7ff0", 0.45);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(Math.cos(clock * 3) * 0.35 + 0.75, 1);
  ctx.fillStyle = "#c7a6ff";
  ctx.beginPath(); ctx.moveTo(0, -size); ctx.lineTo(size * 0.7, 0); ctx.lineTo(0, size); ctx.lineTo(-size * 0.7, 0); ctx.fill();
  ctx.fillStyle = "#ffd6fb";
  ctx.beginPath(); ctx.moveTo(0, -size); ctx.lineTo(size * 0.7, 0); ctx.lineTo(0, 0); ctx.fill();
  ctx.restore();
}

function drone(ctx: CanvasRenderingContext2D, g: G, accent: string, clock: number) {
  const tilt = Math.max(-0.35, Math.min(0.35, g.vy / 900));
  ctx.save();
  ctx.translate(g.x, g.y);
  ctx.rotate(tilt);
  // Headlight cone.
  ctx.globalCompositeOperation = "lighter";
  const cone = ctx.createLinearGradient(14, 0, 220, 0);
  cone.addColorStop(0, "rgba(216,255,246,.35)");
  cone.addColorStop(1, "rgba(216,255,246,0)");
  ctx.fillStyle = cone;
  ctx.beginPath(); ctx.moveTo(16, -3); ctx.lineTo(230, -70); ctx.lineTo(230, 70); ctx.lineTo(16, 3); ctx.fill();
  ctx.globalCompositeOperation = "source-over";
  const blur = 0.5 + 0.5 * Math.sin(clock * 60);
  ctx.fillStyle = "rgba(216,255,246," + (0.25 + blur * 0.2) + ")";
  ctx.beginPath(); ctx.ellipse(-12, -19, 16, 3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(14, -19, 16, 3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#06161b";
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-12, -16); ctx.lineTo(-12, -10); ctx.moveTo(14, -16); ctx.lineTo(14, -10); ctx.stroke();
  ctx.fillStyle = accent;
  ctx.beginPath(); ctx.roundRect(-24, -11, 48, 22, 11); ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,.35)";
  ctx.beginPath(); ctx.roundRect(-18, -8, 26, 5, 3); ctx.fill();
  ctx.fillStyle = "#d8fff6";
  ctx.beginPath(); ctx.arc(14, 0, 5.5, 0, Math.PI * 2); ctx.fill();
  ctx.stroke();
  ctx.fillStyle = Math.sin(clock * 8) > 0 ? "#ff5d5d" : "#5d1010";
  ctx.beginPath(); ctx.arc(-20, 0, 2.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

export function draw(ctx: CanvasRenderingContext2D, g: G, accent: string, clock: number) {
  far ??= layer(WIDTH * 2, HEIGHT, paintFar);
  const offset = (g.distance * 0.25 + clock * 6) % WIDTH;
  ctx.drawImage(far, -offset, 0, WIDTH * 2, HEIGHT);
  if (-offset + WIDTH * 2 < WIDTH) ctx.drawImage(far, -offset + WIDTH * 2, 0, WIDTH * 2, HEIGHT);
  // The tunnel rock with a glowing moss edge.
  for (const top of [true, false]) {
    rockPath(ctx, g, top);
    const rock = ctx.createLinearGradient(0, top ? 0 : HEIGHT, 0, top ? 300 : HEIGHT - 300);
    rock.addColorStop(0, "#14343b");
    rock.addColorStop(1, "#2c6670");
    ctx.fillStyle = rock;
    ctx.fill();
    // Rock strata follow the tunnel edge.
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = "rgba(0,0,0,.22)";
    ctx.lineWidth = 2;
    for (let k = 1; k <= 4; k++) {
      ctx.beginPath();
      g.columns.forEach((c, i) => { const y = top ? c.top - k * 26 : c.bottom + k * 26; if (i) ctx.lineTo(c.x, y); else ctx.moveTo(c.x, y); });
      ctx.stroke();
    }
    ctx.restore();
    ctx.beginPath();
    g.columns.forEach((c, i) => (i ? ctx.lineTo(c.x, top ? c.top : c.bottom) : ctx.moveTo(c.x, top ? c.top : c.bottom)));
    ctx.strokeStyle = "rgba(63,255,208,.25)";
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.strokeStyle = "#3fffd0";
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
  for (const gate of g.gates) {
    for (const top of [true, false]) {
      const edge = top ? gate.gapTop : gate.gapBottom;
      const base = top ? 0 : HEIGHT;
      ctx.fillStyle = "#0b2f37";
      ctx.beginPath();
      ctx.moveTo(gate.x - 22, base);
      ctx.lineTo(gate.x - 16, edge + (top ? -30 : 30));
      ctx.lineTo(gate.x - 4, edge);
      ctx.lineTo(gate.x + 6, edge + (top ? -14 : 14));
      ctx.lineTo(gate.x + 16, edge + (top ? -36 : 36));
      ctx.lineTo(gate.x + 22, base);
      ctx.fill();
      ctx.strokeStyle = "#3fffd0";
      ctx.lineWidth = 2;
      ctx.stroke();
      crystal(ctx, gate.x - 4, edge + (top ? -6 : 6), clock + gate.x, 7);
    }
  }
  for (const gem of g.gems) if (!gem.got) crystal(ctx, gem.x, gem.y + Math.sin(clock * 4 + gem.x) * 4, clock);
  if (!g.crashed && !(g.hurt > 0 && Math.floor(g.hurt * 14) % 2)) drone(ctx, g, accent, clock);
  else if (g.t - g.crashed < 0.4) glow(ctx, g.x, g.y, 120, "#ffb36b", 0.8 * (1 - (g.t - g.crashed) / 0.4));
  if (g.t === 0) {
    ctx.globalAlpha = 0.6 + 0.4 * Math.sin(clock * 3);
    ctx.fillStyle = "#d8fff6";
    ctx.font = "800 15px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("HOLD TO CLIMB", WIDTH / 2, HEIGHT - 150);
    ctx.textAlign = "start";
    ctx.globalAlpha = 1;
  }
}
`;

export const caveFlyer = createGame({
  id: "cave-flyer", day: 6, mode: "arcade",
  name: "Grotto Glide", tagline: "Pilot the fieldwork drone through the glowing survey tunnel.",
  place: "Geology fieldwork · Survey cave", subject: {
    label: "Survey craft", value: "Fieldwork drone",
    prompt: "Edit only SUBJECT to name the flying survey craft. Keep the tunnel, gates and crystals.",
  },
  how: ["Hold Space, Up, or a finger on the screen to climb. Let go to sink.",
    "Slip through the rock gates. Passing close to the rock earns a close-shave bonus.",
    "Collect crystals in a row for bigger points. Each scrape costs one of three hull points."],
  art: {
    colors: ["#03161c", "#e9fffa", "#06232a", "#2f5e66", "#ffd166"],
    font: '"Avenir Next", "Futura", "Trebuchet MS", sans-serif',
    title: TITLE,
    css: `.backdrop { background: radial-gradient(ellipse at 50% 50%, #0d3a44, #03161c 70%); }
.logo { color: #d8fff6; text-shadow: 0 0 18px rgba(63,255,208,.8), 0 0 40px rgba(63,255,208,.4), 0 4px 0 #0b4a4f; letter-spacing: .03em; }
.kicker { color: #3fffd0; }`,
  },
  engine: ENGINE,
});
