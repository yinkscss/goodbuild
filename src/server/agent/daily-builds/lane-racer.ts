import { createGame } from "./game-runtime";

const TITLE = String.raw`export function TitleArt() {
  return <svg viewBox="0 0 320 260" role="img" aria-label="">
    <defs>
      <linearGradient id="road" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#1b1438" /><stop offset="1" stopColor="#2c2350" /></linearGradient>
      <radialGradient id="beam" cx=".5" cy="1" r="1"><stop offset="0" stopColor="#fff6c9" stopOpacity=".6" /><stop offset="1" stopColor="#fff6c9" stopOpacity="0" /></radialGradient>
    </defs>
    <path d="M110 0h100l60 260H50z" fill="url(#road)" />
    <path d="M158 0h4v30h-4zM156 60h8v40h-8zM153 140h14v50h-14z" fill="#ffe27a" opacity=".8" />
    <path d="M120 120l-40-120h60z" fill="url(#beam)" transform="translate(70 70) rotate(180 90 60)" />
    <g transform="translate(160 170)">
      <rect x="-30" y="-58" width="60" height="112" rx="16" fill="var(--signal)" stroke="#120c26" strokeWidth="5" />
      <rect x="-22" y="-48" width="44" height="22" rx="6" fill="#bfe9ff" />
      <rect x="-18" y="-10" width="36" height="34" rx="5" fill="#120c26" opacity=".25" />
      <circle cx="-20" cy="50" r="5" fill="#ff4f6d" /><circle cx="20" cy="50" r="5" fill="#ff4f6d" />
    </g>
    <g transform="translate(250 70) rotate(8)"><rect x="-22" y="-14" width="44" height="28" rx="6" fill="#fff2d6" stroke="#120c26" strokeWidth="4" /><path d="M-10 0h20" stroke="#120c26" strokeWidth="4" /></g>
    <circle cx="40" cy="40" r="26" fill="#ff4fd8" opacity=".25" /><circle cx="290" cy="200" r="30" fill="#4fd8ff" opacity=".2" />
  </svg>;
}
`;

const ENGINE = String.raw`import { run, type Fx, type GameCatalogue, type GameInput, type Song } from "./arcade";
import { buzz, glow, layer, shadow, sound } from "./fx";
import { SUBJECT } from "./identity";
import { randomSource } from "./random";

export const WIDTH = 360;
export const HEIGHT = 740;
export const catalogue: GameCatalogue = { controls: ["sides", "keys"], obstacles: ["traffic"], powerups: ["fare ticket"] };
export const song: Song = {
  bpm: 132, root: 52, scale: [0, 3, 5, 7, 10],
  bass: [0, null, 0, 0, null, 0, null, 3, 0, null, 0, 0, null, 4, 3, null],
  lead: [null, null, 5, null, 7, null, null, 9, null, 7, null, null, 5, null, 4, null, null, null, 5, null, 7, null, 9, null, 10, null, 9, null, 7, null, null, null],
  drums: "k-hsk-hsk-hsk-ss", bassWave: "square", leadWave: "sawtooth", volume: 0.75,
};

const LANES = [92, 180, 268];
const BUS_Y = 600;
type Car = { lane: number; y: number; kind: number; speed: number; passed: boolean; hue: string };
type Ticket = { lane: number; y: number; got: boolean };
const HUES = ["#ff4f6d", "#4fd8ff", "#9b7bff", "#7dffb0", "#ff9a4f"];

const turns: number[] = [];
if (typeof window !== "undefined") window.addEventListener("keydown", (event) => {
  if (event.repeat) return;
  if (event.key === "ArrowLeft" || event.key === "a") turns.push(-1);
  if (event.key === "ArrowRight" || event.key === "d") turns.push(1);
});

export function fresh() {
  turns.length = 0;
  return { ...run(LANES[1], BUS_Y, "Tap a side to change lane"), lane: 1, cars: [] as Car[], tickets: [] as Ticket[], random: randomSource(),
    nextCar: 0.9, nextTicket: 2.2, lives: 3, hurt: 0, road: 0, fares: 0, streak: 0, lean: 0, count: 0 };
}
type G = ReturnType<typeof fresh>;

export function hud(g: G) {
  return "♥".repeat(g.lives) + "♡".repeat(Math.max(0, 3 - g.lives)) + "  Fares " + g.fares;
}

export function step(g: G, input: GameInput, dt: number, fx: Fx, spawn: (kind: string) => void) {
  g.speed = Math.min(620, 260 + g.t * 9);
  // A tap counts on the frame it lands (actionPressed holds it until a frame reads it); keys come from a queue.
  const moves = turns.splice(0);
  if (input.actionPressed && input.pointer.down) moves.push(input.pointer.x > WIDTH / 2 ? 1 : -1);
  for (const press of moves) {
    const lane = Math.max(0, Math.min(2, g.lane + press));
    if (lane !== g.lane) { g.lane = lane; sound.whoosh(); buzz(6); }
  }
  const target = LANES[g.lane];
  const before = g.x;
  g.x += (target - g.x) * Math.min(1, dt * 14);
  g.lean += ((g.x - before) / Math.max(dt, 0.0001) / 2400 - g.lean) * Math.min(1, dt * 10);
  g.hurt = Math.max(0, g.hurt - dt);
  g.road = (g.road + g.speed * dt) % 80;
  g.score += g.speed * dt / 30;

  g.nextCar -= dt;
  if (g.nextCar <= 0) {
    const lane = g.count === 0 ? g.lane : Math.floor(g.random() * 3);
    const kind = Math.floor(g.random() * 3);
    g.cars.push({ lane, y: -120, kind, speed: 0.35 + g.random() * 0.25, passed: false, hue: HUES[Math.floor(g.random() * HUES.length)] });
    // Sometimes a second car blocks another lane, never all three.
    if (g.t > 8 && g.random() < 0.35) {
      const other = (lane + 1 + Math.floor(g.random() * 2)) % 3;
      g.cars.push({ lane: other, y: -260, kind: (kind + 1) % 3, speed: 0.4, passed: false, hue: HUES[Math.floor(g.random() * HUES.length)] });
    }
    g.count++;
    g.nextCar = Math.max(0.42, 1.05 - g.t * 0.014);
    spawn("traffic");
  }
  g.nextTicket -= dt;
  if (g.nextTicket <= 0) {
    g.tickets.push({ lane: Math.floor(g.random() * 3), y: -60, got: false });
    g.nextTicket = 2.4 + g.random() * 2;
    spawn("fare ticket");
  }
  for (const car of g.cars) {
    car.y += g.speed * (1 - car.speed) * dt;
    const dxLane = Math.abs(LANES[car.lane] - g.x);
    if (dxLane < 48 && Math.abs(car.y - g.y) < 92 && g.hurt <= 0) {
      g.lives--;
      g.hurt = 1.2;
      g.streak = 0;
      car.passed = true;
      fx.burst(g.x, g.y - 50, { count: 26, colors: ["#ffffff", "#ffd36b", car.hue], speed: 260, shape: "square", size: 3 });
      fx.shake(12, 0.4);
      fx.flash("#ff4f6d", 0.35);
      fx.pop("Bump!", g.x, g.y - 110, "#ff8fa3", 26);
      sound.hit();
      buzz([50, 30, 50]);
    } else if (!car.passed && car.y > g.y + 40) {
      car.passed = true;
      if (dxLane < 100 && dxLane > 48) {
        g.score += 5;
        fx.pop("Close +5", LANES[car.lane], g.y, "#7dffb0", 18);
      }
    }
  }
  g.cars = g.cars.filter((car) => car.y < HEIGHT + 140);
  for (const t of g.tickets) {
    t.y += g.speed * dt;
    if (!t.got && Math.abs(LANES[t.lane] - g.x) < 44 && Math.abs(t.y - (g.y - 30)) < 70) {
      t.got = true;
      g.fares++;
      g.streak++;
      const points = 20 * Math.min(g.streak, 5);
      g.score += points;
      fx.burst(LANES[t.lane], t.y, { count: 16, colors: ["#fff2d6", "#ffe27a", "#ffffff"], speed: 180, shape: "confetti", size: 3 });
      fx.pop("+" + points, LANES[t.lane], t.y - 20, "#ffe27a", 24);
      sound.coin(g.streak);
      buzz(10);
    }
  }
  if (g.tickets.some((t) => !t.got && t.y > HEIGHT)) g.streak = 0;
  g.tickets = g.tickets.filter((t) => !t.got && t.y < HEIGHT + 40);
  g.detail = g.lives + " lives · " + g.fares + " fares · lane " + (g.lane + 1);
  if (g.lives <= 0) {
    g.over = SUBJECT + " pulled over after " + Math.floor(g.score) + " points and " + g.fares + " fares.";
    fx.burst(g.x, g.y, { count: 30, colors: ["#ffd36b", "#ffffff"], speed: 300, size: 4 });
  }
}

let side: HTMLCanvasElement | null = null;
function paintSide(ctx: CanvasRenderingContext2D) {
  // One 160 px tall tile of roadside, repeated down the screen as it scrolls.
  ctx.fillStyle = "#130d2a";
  ctx.fillRect(0, 0, WIDTH, 160);
  ctx.fillStyle = "#231a46";
  ctx.fillRect(0, 0, 44, 160);
  ctx.fillRect(WIDTH - 44, 0, 44, 160);
  ctx.fillStyle = "#3a2f66";
  ctx.fillRect(44, 0, 4, 160);
  ctx.fillRect(WIDTH - 48, 0, 4, 160);
  ctx.fillStyle = "rgba(255,255,255,.04)";
  for (let y = 0; y < 160; y += 20) { ctx.fillRect(0, y, 44, 1); ctx.fillRect(WIDTH - 44, y, 44, 1); }
}

function vehicle(ctx: CanvasRenderingContext2D, x: number, y: number, kind: number, hue: string, lean = 0, bus = false) {
  const w = bus ? 58 : kind === 1 ? 34 : 50;
  const h = bus ? 132 : kind === 1 ? 62 : kind === 2 ? 110 : 88;
  shadow(ctx, x + 6, y + 8, w * 0.6, h * 0.5, 0.35);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(lean);
  // Headlight beams point up the road.
  ctx.globalCompositeOperation = "lighter";
  const beam = ctx.createLinearGradient(0, -h / 2, 0, -h / 2 - 140);
  beam.addColorStop(0, "rgba(255,246,201,.32)");
  beam.addColorStop(1, "rgba(255,246,201,0)");
  ctx.fillStyle = beam;
  ctx.beginPath(); ctx.moveTo(-w / 2 + 4, -h / 2); ctx.lineTo(-w / 2 - 22, -h / 2 - 140); ctx.lineTo(w / 2 + 22, -h / 2 - 140); ctx.lineTo(w / 2 - 4, -h / 2); ctx.fill();
  ctx.globalCompositeOperation = "source-over";
  const body = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
  body.addColorStop(0, hue);
  body.addColorStop(0.5, "#ffffff");
  body.addColorStop(0.55, hue);
  body.addColorStop(1, hue);
  ctx.fillStyle = body;
  ctx.strokeStyle = "#0b0718";
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, kind === 1 && !bus ? 14 : 12); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#bfe9ff";
  ctx.beginPath(); ctx.roundRect(-w / 2 + 6, -h / 2 + 8, w - 12, bus ? 22 : 16, 5); ctx.fill();
  ctx.fillStyle = "rgba(11,7,24,.35)";
  if (bus) for (let i = 0; i < 4; i++) ctx.fillRect(-w / 2 + 8, -h / 2 + 40 + i * 20, w - 16, 12);
  else ctx.fillRect(-w / 2 + 7, h / 2 - 22, w - 14, 10);
  ctx.fillStyle = "#fff6c9";
  ctx.fillRect(-w / 2 + 4, -h / 2 + 1, 9, 4);
  ctx.fillRect(w / 2 - 13, -h / 2 + 1, 9, 4);
  ctx.fillStyle = "#ff4f6d";
  ctx.fillRect(-w / 2 + 4, h / 2 - 5, 9, 4);
  ctx.fillRect(w / 2 - 13, h / 2 - 5, 9, 4);
  ctx.restore();
  glow(ctx, x - w / 2 + 8, y + h / 2, 22, "#ff4f6d", 0.5);
  glow(ctx, x + w / 2 - 8, y + h / 2, 22, "#ff4f6d", 0.5);
}

export function draw(ctx: CanvasRenderingContext2D, g: G, accent: string, clock: number) {
  side ??= layer(WIDTH, 160, paintSide);
  const drift = g.t === 0 ? (clock * 120) % 160 : (g.road * 2) % 160;
  for (let y = -160 + drift; y < HEIGHT; y += 160) ctx.drawImage(side, 0, y, WIDTH, 160);
  const asphalt = ctx.createLinearGradient(48, 0, WIDTH - 48, 0);
  asphalt.addColorStop(0, "#1d1640");
  asphalt.addColorStop(0.5, "#2a2152");
  asphalt.addColorStop(1, "#1d1640");
  ctx.fillStyle = asphalt;
  ctx.fillRect(48, 0, WIDTH - 96, HEIGHT);
  // Wet-road reflections of the neon signs.
  for (let i = 0; i < 6; i++) {
    const y = ((i * 140 + drift * 1.4) % (HEIGHT + 140)) - 70;
    const x = i % 2 ? WIDTH - 80 : 80;
    const smear = ctx.createLinearGradient(0, y - 60, 0, y + 60);
    smear.addColorStop(0, "rgba(0,0,0,0)");
    smear.addColorStop(0.5, i % 2 ? "rgba(255,79,216,.16)" : "rgba(79,216,255,.16)");
    smear.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = smear;
    ctx.fillRect(x - 24, y - 60, 48, 120);
  }
  ctx.fillStyle = "#ffe27a";
  const dash = g.t === 0 ? (clock * 200) % 80 : g.road;
  for (const x of [136, 224]) for (let y = -80 + dash; y < HEIGHT; y += 80) ctx.fillRect(x - 3, y, 6, 40);
  // Street lamps and neon signs on both kerbs.
  for (let i = 0; i < 6; i++) {
    const y = ((i * 160 + drift) % (HEIGHT + 160)) - 80;
    for (const left of [true, false]) {
      const x = left ? 22 : WIDTH - 22;
      glow(ctx, left ? 70 : WIDTH - 70, y, 90, "#ffcf7a", 0.22);
      ctx.fillStyle = "#4b3f80";
      ctx.fillRect(x - 3, y - 4, 6, 8);
      ctx.fillStyle = "#fff1c2";
      ctx.beginPath(); ctx.arc(x + (left ? 12 : -12), y, 5, 0, Math.PI * 2); ctx.fill();
    }
    const neon = i % 2 ? "#ff4fd8" : "#4fd8ff";
    ctx.strokeStyle = neon;
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.6 + 0.4 * Math.sin(clock * 6 + i);
    ctx.strokeRect(i % 2 ? WIDTH - 40 : 6, y + 50, 32, 18);
    ctx.globalAlpha = 1;
  }
  for (const t of g.tickets) {
    if (t.got) continue;
    const x = LANES[t.lane];
    glow(ctx, x, t.y, 50, "#ffe27a", 0.5);
    ctx.save();
    ctx.translate(x, t.y);
    ctx.rotate(Math.sin(clock * 4 + t.y) * 0.2);
    ctx.fillStyle = "#fff2d6";
    ctx.strokeStyle = "#120c26";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(-20, -13, 40, 26, 5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#ff4f6d";
    ctx.fillRect(-14, -6, 28, 4);
    ctx.fillStyle = "#120c26";
    ctx.fillRect(-14, 2, 18, 3);
    ctx.restore();
  }
  for (const car of g.cars) vehicle(ctx, LANES[car.lane], car.y, car.kind, car.hue);
  if (!(g.hurt > 0 && Math.floor(g.hurt * 12) % 2)) vehicle(ctx, g.x, g.y, 0, accent, g.lean, true);
  // Rain.
  ctx.strokeStyle = "rgba(191,233,255,.22)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < 40; i++) {
    const x = (i * 83 + clock * 60) % WIDTH;
    const y = (i * 137 + clock * 900) % HEIGHT;
    ctx.moveTo(x, y); ctx.lineTo(x - 4, y + 16);
  }
  ctx.stroke();
}
`;

export const laneRacer = createGame({
  id: "lane-racer", day: 12, mode: "arcade",
  name: "Shuttle Weave", tagline: "Keep your campus shuttle moving through the rainy gate traffic.",
  place: "Main gate road · Evening rush", subject: {
    label: "Shuttle fleet", value: "Gate shuttle",
    prompt: "Edit only SUBJECT to name the shuttle. Keep three lanes, the traffic and the fare tickets.",
  },
  how: ["Tap the left or right side, or press Left and Right, to change lane.",
    "Grab fare tickets in a row for bigger points. Passing traffic closely earns a bonus.",
    "Three bumps and the shuttle is pulled over. The road gets faster as you go."],
  art: {
    colors: ["#130d2a", "#f4f0ff", "#160f30", "#5a4f86", "#ffcf4d"],
    font: '"Avenir Next Condensed", "Arial Narrow", "Trebuchet MS", sans-serif',
    title: TITLE,
    css: `.backdrop { background: linear-gradient(90deg, rgba(255,79,216,.18), transparent 30%, transparent 70%, rgba(79,216,255,.18)), linear-gradient(#0b0718, #231a46); }
.logo { color: #fff; font-style: italic; text-transform: uppercase; text-shadow: 3px 3px 0 #ff4fd8, -3px -3px 0 #4fd8ff, 0 12px 30px rgba(0,0,0,.6); }
.kicker { color: #4fd8ff; }`,
  },
  engine: ENGINE,
});
