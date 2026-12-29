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
import { advance, drawBanner, drawPower, duePower, endless, has, pickUp, spend, twist, type Power, type Stage } from "./endless";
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

export const STAGES: Stage[] = [
  { name: "Gate road", note: "Mind the traffic", twist: "traffic" },
  { name: "Market road", note: "Okadas cut across, carts crawl", twist: "market" },
  { name: "The bridge", note: "Watch for closed lanes", twist: "bridge" },
  { name: "Night rain", note: "Lights off, slippery road", twist: "rain" },
  { name: "Police stop", note: "Find the open lane", twist: "police" },
];
export const POWERS: Power[] = [
  { id: "shield", name: "Shield", seconds: 0, color: "#2563eb", icon: "M12 2l8 3v6c0 5.500-3.400 9.300-8 11-4.600-1.700-8-5.500-8-11V5z" },
  { id: "magnet", name: "Fare magnet", seconds: 10, color: "#c2255c", icon: "M4 3h5v9a3 3 0 0 0 6 0V3h5v9a8 8 0 0 1-16 0z" },
  { id: "turbo", name: "Turbo", seconds: 4, color: "#c2410c", icon: "M13 2L4 14h6l-1 8 9-12h-6z" },
];

const LANES = [92, 180, 268];
const BUS_Y = 600;
const TOP_SPEED = 620;
/** How close, front to back, a vehicle has to be to hit the shuttle. */
const REACH = 92;
/** kind 0 car, 1 okada, 2 lorry, 3 cart, 4 barrier. speed is its share of the shuttle's speed. shift: an okada changing lane once it passes y = at. */
type Car = { lane: number; y: number; kind: number; speed: number; passed: boolean; hit: boolean; hue: string; shift?: { to: number; at: number } };
type Ticket = { lane: number; x: number; y: number; got: boolean; power?: Power };
const HUES = ["#ff4f6d", "#4fd8ff", "#9b7bff", "#7dffb0", "#ff9a4f"];
const SHIFT = 90;

const turns: number[] = [];
if (typeof window !== "undefined") window.addEventListener("keydown", (event) => {
  if (event.repeat) return;
  if (event.key === "ArrowLeft" || event.key === "a") turns.push(-1);
  if (event.key === "ArrowRight" || event.key === "d") turns.push(1);
});

export function fresh() {
  turns.length = 0;
  return { ...run(LANES[1], BUS_Y, "Tap a side to change lane"), ...endless(), lane: 1, cars: [] as Car[], tickets: [] as Ticket[], random: randomSource(),
    nextCar: 0.9, nextTicket: 2.2, nextBlock: 0, lives: 3, hurt: 0, road: 0, fares: 0, streak: 0, lean: 0, count: 0, boost: 1 };
}
type G = ReturnType<typeof fresh>;

export function hud(g: G) {
  return "♥".repeat(g.lives) + "♡".repeat(Math.max(0, 3 - g.lives)) + "  Fares " + g.fares;
}

const progress = (car: Car, y: number) => car.shift ? Math.max(0, Math.min(1, (y - car.shift.at) / SHIFT)) : 0;
const carX = (car: Car) => LANES[car.lane] + (car.shift ? (LANES[car.shift.to] - LANES[car.lane]) * progress(car, car.y) : 0);
/** Would this vehicle hit a shuttle in that lane once the shuttle has gone d further? */
function blocks(car: Car, lane: number, d: number) {
  if (car.hit) return false;
  const y = car.y + (1 - car.speed) * d;
  if (Math.abs(y - BUS_Y) >= REACH + 8) return false;
  const k = progress(car, y);
  return (lane === car.lane && k < 1) || (car.shift !== undefined && lane === car.shift.to && k > 0);
}

/**
 * Is there a way through all of this traffic, from every lane that is free now? Distances, not times, so it stays
 * true when the shuttle speeds up. A lane change needs both lanes free for a third of a second at top speed.
 */
export function wayThrough(cars: Car[], from = [0, 1, 2], spare = 0): boolean {
  const STEP = 16;
  const need = Math.ceil((TOP_SPEED * 0.33) / STEP) + spare;
  const far = Math.max(0, ...cars.map((c) => (BUS_Y + REACH + 20 - c.y) / (1 - c.speed)));
  return from.every((start) => {
    const can = [0, 1, 2].map((lane) => lane === start);
    const cross = [0, 0];
    let leaving = cars.some((c) => blocks(c, start, 0));
    for (let d = 0; d <= far; d += STEP) {
      const free = [0, 1, 2].map((lane) => !cars.some((c) => blocks(c, lane, d)));
      if (leaving && free[start]) leaving = false;
      for (let lane = 0; lane < 3; lane++) if (!free[lane] && !(leaving && lane === start)) can[lane] = false;
      for (const edge of [0, 1]) {
        cross[edge] = free[edge] && free[edge + 1] && (can[edge] || can[edge + 1]) ? cross[edge] + 1 : 0;
        if (cross[edge] >= need) can[edge] = can[edge + 1] = true;
      }
      if (!can.includes(true)) return false;
    }
    return true;
  });
}

/** Puts these on the road only if that leaves a way through. */
function send(g: G, ...cars: Omit<Car, "passed" | "hit">[]) {
  const next = cars.map((c) => ({ ...c, passed: false, hit: false }));
  if (!wayThrough([...g.cars, ...next], [0, 1, 2], 3)) return false;
  g.cars.push(...next);
  return true;
}

function sendTraffic(g: G) {
  const hue = HUES[Math.floor(g.random() * HUES.length)];
  const lane = g.count === 0 ? g.lane : Math.floor(g.random() * 3);
  if (g.count > 0 && twist(g, "market") && g.random() < 0.6) {
    if (g.random() < 0.45) return send(g, { lane, y: -120, kind: 3, speed: 0.12, hue: "#e0a052" });
    const to = lane === 1 ? (g.random() < 0.5 ? 0 : 2) : 1;
    return send(g, { lane, y: -120, kind: 1, speed: 0.45, hue, shift: { to, at: 130 + g.random() * 130 } });
  }
  const kind = Math.floor(g.random() * 3);
  if (!send(g, { lane, y: -120, kind, speed: 0.35 + g.random() * 0.25, hue })) return false;
  // Sometimes a second car blocks another lane.
  if (g.t > 14 && g.random() < 0.1 + g.heat * 0.3 + (g.stage > 0 && twist(g, "traffic") ? 0.2 : 0)) {
    send(g, { lane: (lane + 1 + Math.floor(g.random() * 2)) % 3, y: -260, kind: (kind + 1) % 3, speed: 0.4, hue: HUES[Math.floor(g.random() * HUES.length)] });
  }
  return true;
}

/** Closed lanes on the bridge, and police checkpoints with one lane open. */
function sendBlock(g: G) {
  const barrier = (lane: number, y: number) => ({ lane, y, kind: 4, speed: 0, hue: "#ff9a4f" });
  const lane = Math.floor(g.random() * 3);
  if (twist(g, "police") && (!twist(g, "bridge") || g.random() < 0.5)) {
    return send(g, ...[0, 1, 2].filter((l) => l !== lane).map((l) => barrier(l, -180)));
  }
  return send(g, ...[0, 1, 2, 3].map((i) => barrier(lane, -180 - i * 150)));
}

export function step(g: G, input: GameInput, dt: number, fx: Fx, spawn: (kind: string) => void) {
  if (advance(g, STAGES, dt) && g.lives < 3) {
    g.lives++;
    fx.pop("+1 life", g.x, g.y - 90, "#7dffb0", 24);
  }
  const turbo = has(g, "turbo");
  if (!turbo && g.boost > 1) g.hurt = Math.max(g.hurt, 1.4);
  g.boost = turbo ? 1.45 : 1;
  const target = (270 + (TOP_SPEED - 270) * g.heat) * g.boost;
  g.speed = g.speed ? g.speed + (target - g.speed) * Math.min(1, dt * 2.5) : target;
  // A tap counts on the frame it lands (actionPressed holds it until a frame reads it); keys come from a queue.
  const moves = turns.splice(0);
  if (input.actionPressed && input.pointer.down) moves.push(input.pointer.x > WIDTH / 2 ? 1 : -1);
  for (const press of moves) {
    const lane = Math.max(0, Math.min(2, g.lane + press));
    if (lane !== g.lane) { g.lane = lane; sound.whoosh(); buzz(6); }
  }
  const aim = LANES[g.lane];
  const before = g.x;
  g.x += (aim - g.x) * Math.min(1, dt * (twist(g, "rain") ? 10 : 14));
  g.lean += ((g.x - before) / Math.max(dt, 0.0001) / 2400 - g.lean) * Math.min(1, dt * 10);
  g.hurt = Math.max(0, g.hurt - dt);
  g.road = (g.road + g.speed * dt) % 160;
  g.score += g.speed * dt / 30;

  // Nothing new joins the road while the next stage's name is showing.
  const calm = g.stage > 0 && g.stageAge < 2;
  g.nextCar -= dt;
  if (g.nextCar <= 0 && !calm) {
    if (sendTraffic(g)) {
      g.count++;
      g.nextCar = 1.02 - g.heat * 0.5;
      spawn("traffic");
    } else g.nextCar = 0.15;
  }
  if (twist(g, "bridge") || twist(g, "police")) {
    g.nextBlock -= dt;
    if (g.nextBlock <= 0) {
      const sent = sendBlock(g);
      g.nextBlock = sent ? 4.5 + g.random() * 2 : 0.2;
      if (sent) spawn("barrier");
    }
  }
  g.nextTicket -= dt;
  if (g.nextTicket <= 0) {
    const lane = Math.floor(g.random() * 3);
    g.tickets.push({ lane, x: LANES[lane], y: -60, got: false });
    g.nextTicket = 2 + g.random() * 1.8;
    spawn("fare ticket");
  }
  const power = duePower(g, POWERS, g.random);
  if (power) {
    const lane = Math.floor(g.random() * 3);
    g.tickets.push({ lane, x: LANES[lane], y: -140, got: false, power });
    spawn(power.name.toLowerCase());
  }
  for (const car of g.cars) {
    car.y += g.speed * (1 - car.speed) * dt;
    const x = carX(car);
    const gap = Math.abs(x - g.x);
    if (!car.hit && gap < 48 && Math.abs(car.y - g.y) < REACH && (turbo || g.hurt <= 0)) {
      car.hit = car.passed = true;
      if (turbo) {
        g.score += 15;
        car.y -= 60;
        fx.burst(x, g.y - 70, { count: 22, colors: ["#ffffff", "#ffd36b", car.hue], speed: 320, shape: "square", size: 3 });
        fx.shake(5, 0.15);
        fx.pop("Smash +15", x, g.y - 120, "#ffd36b", 22);
        sound.thud();
      } else if (spend(g, "shield")) {
        g.hurt = 1;
        fx.ring(g.x, g.y, "#8ab4ff", 110, 0.5);
        fx.burst(g.x, g.y - 50, { count: 22, colors: ["#ffffff", "#8ab4ff"], speed: 260, shape: "spark", size: 3 });
        fx.pop("Shield used", g.x, g.y - 110, "#8ab4ff", 24);
        sound.thud();
        buzz([20, 20, 20]);
      } else {
        g.lives--;
        g.hurt = 1.2;
        g.streak = 0;
        fx.burst(g.x, g.y - 50, { count: 26, colors: ["#ffffff", "#ffd36b", car.hue], speed: 260, shape: "square", size: 3 });
        fx.shake(12, 0.4);
        fx.flash("#ff4f6d", 0.35);
        fx.pop("Bump!", g.x, g.y - 110, "#ff8fa3", 26);
        sound.hit();
        buzz([50, 30, 50]);
      }
    } else if (!car.passed && car.y > g.y + 40) {
      car.passed = true;
      if (gap < 100 && gap > 48) {
        g.score += 5;
        fx.pop("Close +5", x, g.y, "#7dffb0", 18);
      }
    }
  }
  g.cars = g.cars.filter((car) => car.y < HEIGHT + 140 && !(car.hit && turbo));
  const pull = has(g, "magnet");
  for (const t of g.tickets) {
    t.y += g.speed * dt;
    if (pull && !t.power && t.y > 260) t.x += (g.x - t.x) * Math.min(1, dt * 9);
    if (!t.got && Math.abs(t.x - g.x) < 44 && Math.abs(t.y - (g.y - 30)) < 70) {
      t.got = true;
      if (t.power) { pickUp(g, t.power, fx, t.x, t.y); continue; }
      g.fares++;
      g.streak++;
      const points = 20 * Math.min(g.streak, 5);
      g.score += points;
      fx.burst(t.x, t.y, { count: 16, colors: ["#fff2d6", "#ffe27a", "#ffffff"], speed: 180, shape: "confetti", size: 3 });
      fx.pop("+" + points, t.x, t.y - 20, "#ffe27a", 24);
      sound.coin(g.streak);
      buzz(10);
    }
  }
  if (g.tickets.some((t) => !t.got && !t.power && t.y > HEIGHT)) g.streak = 0;
  g.tickets = g.tickets.filter((t) => !t.got && t.y < HEIGHT + 40);
  g.detail = STAGES[g.stage % STAGES.length].name + " · " + g.lives + " lives · " + g.fares + " fares";
  if (g.lives <= 0) {
    g.over = SUBJECT + " pulled over on " + STAGES[g.stage % STAGES.length].name.replace("The ", "the ") + " with " + g.fares + " fares.";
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

/** A cart (kind 3) or a striped barrier (kind 4). */
function block(ctx: CanvasRenderingContext2D, x: number, y: number, kind: number) {
  shadow(ctx, x + 5, y + 8, 34, 26, 0.35);
  ctx.strokeStyle = "#0b0718";
  ctx.lineWidth = 3;
  if (kind === 3) {
    ctx.fillStyle = "#8a4f24";
    ctx.beginPath(); ctx.roundRect(-27 + x, y - 34, 54, 68, 6); ctx.fill(); ctx.stroke();
    ["#ff7a45", "#7dd87d", "#ffd36b", "#ff4f6d", "#ffd36b", "#7dd87d"].forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.arc(x - 13 + (i % 2) * 26, y - 20 + Math.floor(i / 2) * 20, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    });
    return;
  }
  ctx.fillStyle = "#fff6e6";
  ctx.beginPath(); ctx.roundRect(x - 38, y - 15, 76, 30, 6); ctx.fill(); ctx.stroke();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = "#ff7a1a";
  for (let i = -3; i < 4; i++) { ctx.beginPath(); ctx.moveTo(x + i * 26, y + 16); ctx.lineTo(x + i * 26 + 13, y + 16); ctx.lineTo(x + i * 26 + 31, y - 16); ctx.lineTo(x + i * 26 + 18, y - 16); ctx.fill(); }
  ctx.restore();
}

/** What the roadside shows on each stage, over the usual kerb. */
function roadside(ctx: CanvasRenderingContext2D, look: string, drift: number, clock: number) {
  if (look === "bridge") {
    for (const x of [0, WIDTH - 44]) {
      ctx.fillStyle = "#123b63";
      ctx.fillRect(x, 0, 44, HEIGHT);
      ctx.fillStyle = "rgba(160,215,255,.35)";
      for (let i = 0; i < 14; i++) ctx.fillRect(x + ((i * 17) % 28), (i * 61 + drift * 0.6) % HEIGHT, 14, 2);
    }
    ctx.fillStyle = "#c9d3e6";
    for (let y = -40 + (drift % 40); y < HEIGHT; y += 40) { ctx.fillRect(40, y, 8, 26); ctx.fillRect(WIDTH - 48, y, 8, 26); }
  }
  if (look === "market") for (let i = 0; i < 7; i++) {
    const y = ((i * 130 + drift) % (HEIGHT + 170)) - 85;
    for (const x of [22, WIDTH - 22]) {
      ctx.fillStyle = ["#ff4f6d", "#ffcf4d", "#38b6a0"][(i + (x > 100 ? 1 : 0)) % 3];
      ctx.beginPath(); ctx.arc(x, y, 21, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.75)";
      for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, 21, k * Math.PI / 2, k * Math.PI / 2 + Math.PI / 4); ctx.fill(); }
    }
  }
  if (look === "police") for (const [x, c] of [[0, "#3b82f6"], [WIDTH, "#ff3355"]] as const) {
    glow(ctx, x, 260, 190, c, 0.3 + 0.12 * Math.sin(clock * 3 + (x ? Math.PI : 0)));
  }
}

export function draw(ctx: CanvasRenderingContext2D, g: G, accent: string, clock: number) {
  side ??= layer(WIDTH, 160, paintSide);
  const drift = g.t === 0 ? (clock * 120) % 160 : g.road;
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
  const dash = g.t === 0 ? (clock * 200) % 80 : g.road % 80;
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
  roadside(ctx, g.look, drift, clock);
  for (const t of g.tickets) {
    if (t.got || t.power) continue;
    const x = t.x;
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
  for (const car of g.cars) {
    const x = carX(car);
    if (car.kind > 2) { block(ctx, x, car.y, car.kind); continue; }
    vehicle(ctx, x, car.y, car.kind, car.hue);
  }
  const dark = g.look === "rain" || g.twists.includes("rain") ? Math.min(1, g.stageAge / 3) : 0;
  if (dark) {
    // Only the shuttle's own light: close traffic is clear, far traffic shows by its lamps.
    const night = ctx.createRadialGradient(g.x, 420, 90, g.x, 420, 430);
    night.addColorStop(0, "rgba(5,3,16,0)");
    night.addColorStop(1, "rgba(5,3,16," + 0.86 * dark + ")");
    ctx.fillStyle = night;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }
  for (const car of g.cars) {
    const x = carX(car);
    if (dark) glow(ctx, x, car.y + 20, 46, car.kind > 2 ? "#ffb066" : "#ff4f6d", 0.7);
    // An okada about to cut across blinks on the side it is going to.
    if (car.shift && car.y < car.shift.at + SHIFT && Math.sin(clock * 22) > -0.2) {
      const side = Math.sign(car.shift.to - car.lane);
      glow(ctx, x + side * 20, car.y, 34, "#ffcf33", 0.95);
      ctx.fillStyle = "#ffcf33";
      ctx.beginPath(); ctx.moveTo(x + side * 44, car.y); ctx.lineTo(x + side * 26, car.y - 12); ctx.lineTo(x + side * 26, car.y + 12); ctx.fill();
    }
  }
  for (const t of g.tickets) if (t.power && !t.got) drawPower(ctx, t.power, t.x, t.y, clock);
  if (has(g, "magnet")) glow(ctx, g.x, g.y, 150, "#ff6b9d", 0.35 + 0.1 * Math.sin(clock * 9));
  if (has(g, "turbo")) {
    glow(ctx, g.x, g.y + 80, 90, "#ff8a3d", 0.9);
    ctx.fillStyle = "rgba(255,255,255,.35)";
    for (let i = 0; i < 12; i++) ctx.fillRect(56 + ((i * 71) % 248), (i * 97 + clock * 1500) % HEIGHT, 3, 70);
  }
  if (!(g.hurt > 0 && Math.floor(g.hurt * 12) % 2)) vehicle(ctx, g.x, g.y, 0, accent, g.lean, true);
  if (has(g, "shield")) {
    ctx.strokeStyle = "#8ab4ff";
    ctx.lineWidth = 4;
    ctx.globalAlpha = 0.65 + 0.25 * Math.sin(clock * 5);
    ctx.beginPath(); ctx.ellipse(g.x, g.y, 48, 84, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
  }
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
  drawBanner(ctx, g, WIDTH);
}
`;

export const laneRacer = createGame({
  id: "lane-racer", day: 12, mode: "arcade",
  name: "Shuttle Weave", tagline: "Keep your campus shuttle moving through the rainy gate traffic.",
  place: "Main gate road · Evening rush", subject: {
    label: "Shuttle fleet", value: "Gate shuttle",
    prompt: "Edit only SUBJECT to name the shuttle. Keep three lanes, the traffic, the fare tickets, the stages and the power-ups.",
  },
  how: ["Tap the left or right side, or press Left and Right, to change lane.",
    "Grab fare tickets in a row for bigger points. Passing traffic closely earns a bonus.",
    "The road never ends, and it changes as you go: market, bridge, night rain, police stop. Three bumps and you are pulled over; each new road gives one back."],
  endless: true,
  powerUps: [
    { name: "Shield", text: "takes the next bump for you." },
    { name: "Fare magnet", text: "pulls in tickets from every lane for 10 seconds." },
    { name: "Turbo", text: "smashes through traffic for 4 seconds." },
  ],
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
