import { createGame } from "./game-runtime";

const TITLE = String.raw`export function TitleArt() {
  return <svg viewBox="0 0 320 260" role="img" aria-label="">
    <defs>
      <linearGradient id="dusk" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#ff9a5a" /><stop offset="1" stopColor="#ff5f7e" /></linearGradient>
    </defs>
    <circle cx="230" cy="96" r="54" fill="url(#dusk)" />
    <path d="M0 260v-70h30v-30h26v40h30v-60h34v70h22v-36h30v56h40v-80h28v40h30v-20h50v90z" fill="#3a1d4a" />
    <g transform="translate(40 168)"><rect width="110" height="16" fill="#9aa4b8" /><path d="M0 16h110v70H0z" fill="#5b2d4f" />{Array.from({ length: 9 }, (_, i) => <rect key={i} x={i * 12 + 4} y="2" width="4" height="12" fill="#c7cfdd" />)}</g>
    <g transform="translate(70 128)"><rect width="22" height="30" rx="6" fill="#1b1b2f" /><rect x="3" y="30" width="3" height="10" fill="#1b1b2f" /><rect x="16" y="30" width="3" height="10" fill="#1b1b2f" /></g>
    <g transform="translate(196 92) rotate(-10)">
      <ellipse cx="0" cy="8" rx="18" ry="20" fill="var(--signal)" stroke="#1b1b2f" strokeWidth="4" />
      <circle cx="0" cy="-20" r="13" fill="#8a5a3c" stroke="#1b1b2f" strokeWidth="4" />
      <path d="M-14-24c4-12 24-12 28 0z" fill="#1b1b2f" />
      <rect x="10" y="-2" width="20" height="18" rx="3" fill="#c98a4a" stroke="#1b1b2f" strokeWidth="3" />
      <path d="M-10 26l-8 18M10 26l12 14" stroke="#1b1b2f" strokeWidth="6" strokeLinecap="round" />
    </g>
    <path d="M0 236c30-10 50 10 80 0s50-10 80 0 50 10 80 0 50-10 80 0v24H0z" fill="#3fb6e8" opacity=".85" />
  </svg>;
}
`;

const ENGINE = String.raw`import { run, type Fx, type GameCatalogue, type GameInput, type Song } from "./arcade";
import { buzz, glow, layer, shadow, sound } from "./fx";
import { SUBJECT } from "./identity";
import { randomSource } from "./random";

export const WIDTH = 360;
export const HEIGHT = 740;
export const catalogue: GameCatalogue = { controls: ["drag", "keys"], obstacles: ["flood"], powerups: ["parcel"] };
export const song: Song = {
  bpm: 118, root: 55, scale: [0, 2, 4, 7, 9],
  bass: [0, null, 0, null, 3, null, 3, null, 4, null, 4, null, 2, null, 3, null],
  lead: [7, null, 9, null, 7, 6, null, 4, null, null, 5, null, 7, null, null, null, 9, null, 10, null, 9, 7, null, 6, null, null, 7, null, 4, null, null, null],
  drums: "k-hsk-hsk-hskhsh", bassWave: "triangle", leadWave: "square", volume: 0.75,
};

const GRAVITY = 1250;
const BOUNCE = -700;
type Roof = { x: number; y: number; w: number; kind: "plain" | "spring" | "crumble" | "moving"; landed: boolean; broken: number; vx: number; tank: boolean };
type Parcel = { x: number; y: number; got: boolean };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function fresh() {
  const roofs: Roof[] = [{ x: 60, y: 640, w: 240, kind: "plain", landed: true, broken: 0, vx: 0, tank: true }];
  const random = randomSource();
  let y = 640;
  for (let i = 0; i < 8; i++) {
    y -= 100 + random() * 20;
    roofs.push({ x: 20 + random() * 220, y, w: 110, kind: "plain", landed: false, broken: 0, vx: 0, tank: random() < 0.4 });
  }
  return { ...run(180, 600, "Bounce up the roofs"), vy: BOUNCE, roofs, parcels: [{ x: roofs[2].x + 55, y: roofs[2].y - 40, got: false }] as Parcel[],
    random, camera: 0, flood: 900, floors: 0, delivered: 0, streak: 0, top: 600, squash: 0, face: 1, announced: false, fell: 0 };
}
type G = ReturnType<typeof fresh>;

export function hud(g: G) {
  return Math.floor((600 - g.top) / 10) + " m  · parcels " + g.delivered;
}

export function step(g: G, input: GameInput, dt: number, fx: Fx, spawn: (kind: string) => void) {
  if (!g.announced) { g.announced = true; spawn("flood"); spawn("parcel"); }
  if (g.fell) return;
  g.speed = Math.min(140, 34 + g.t * 2.6 + g.floors * 1.2);
  g.flood -= g.speed * dt;
  const before = g.x;
  if (input.pointer.down) g.x += clamp((input.pointer.x - g.x) * 10, -330, 330) * dt;
  else g.x += (Number(input.right) - Number(input.left)) * 300 * dt;
  if (g.x < -14) g.x += WIDTH + 28;
  if (g.x > WIDTH + 14) g.x -= WIDTH + 28;
  if (Math.abs(g.x - before) > 0.5) g.face = g.x > before ? 1 : -1;
  g.squash = Math.max(0, g.squash - dt * 5);
  const previous = g.y;
  g.vy += GRAVITY * dt;
  g.y += g.vy * dt;

  for (const roof of g.roofs) {
    if (roof.kind === "moving") {
      roof.x += roof.vx * dt;
      if (roof.x < 8 || roof.x + roof.w > WIDTH - 8) roof.vx *= -1;
    }
    if (roof.broken) continue;
    if (g.vy <= 0 || previous > roof.y || g.y < roof.y || g.x < roof.x - 6 || g.x > roof.x + roof.w + 6) continue;
    g.y = roof.y;
    g.vy = roof.kind === "spring" ? BOUNCE * 1.55 : BOUNCE;
    g.squash = 1;
    fx.burst(g.x, roof.y, { count: 6, color: "#e9edf5", speed: 90, size: 2, gravity: 200, spread: Math.PI, angle: -Math.PI / 2 });
    if (roof.kind === "spring") { sound.whoosh(); fx.pop("Boing!", g.x, roof.y - 40, "#7fe3ff", 22); buzz([10, 10, 10]); }
    else sound.bounce(Math.min(g.floors % 12, 12));
    if (roof.kind === "crumble") {
      roof.broken = g.t;
      fx.burst(roof.x + roof.w / 2, roof.y + 6, { count: 18, colors: ["#9aa4b8", "#c7cfdd", "#5b2d4f"], speed: 160, shape: "square", size: 4, gravity: 700 });
      sound.thud();
    }
    if (!roof.landed) {
      roof.landed = true;
      g.floors++;
      g.score += 5;
    }
    break;
  }
  for (const p of g.parcels) {
    if (!p.got && Math.abs(p.x - g.x) < 26 && Math.abs(p.y - (g.y - 20)) < 30) {
      p.got = true;
      g.delivered++;
      g.streak++;
      const points = 25 * Math.min(g.streak, 4);
      g.score += points;
      fx.burst(p.x, p.y, { count: 18, colors: ["#ffd36b", "#c98a4a", "#ffffff"], speed: 180, shape: "confetti", size: 3 });
      fx.pop("+" + points, p.x, p.y - 20, "#ffd36b", 24);
      sound.coin(g.streak);
      buzz(10);
    }
  }
  if (g.y < g.top) {
    g.score += (g.top - g.y) / 10;
    g.top = g.y;
  }
  g.camera = Math.min(g.camera, g.y - 300);
  // New roofs above the screen; they get narrower, and springs, crumbly and moving roofs mix in.
  let highest = g.roofs[g.roofs.length - 1];
  while (highest.y > g.camera - 140) {
    const level = g.floors;
    const w = Math.max(70, 120 - level * 0.9);
    const roll = g.random();
    const kind: Roof["kind"] = level > 4 && roll < 0.14 ? "spring" : level > 8 && roll < 0.3 ? "crumble" : level > 12 && roll < 0.45 ? "moving" : "plain";
    const roof: Roof = { x: clamp(highest.x + (g.random() - 0.5) * 240, 10, WIDTH - w - 10), y: highest.y - 95 - g.random() * Math.min(45, 10 + level), w, kind,
      landed: false, broken: 0, vx: kind === "moving" ? (g.random() < 0.5 ? -60 : 60) : 0, tank: g.random() < 0.35 };
    g.roofs.push(roof);
    if (g.random() < 0.3) { g.parcels.push({ x: roof.x + w / 2, y: roof.y - 44, got: false }); spawn("parcel"); }
    highest = roof;
  }
  g.roofs = g.roofs.filter((r) => r.y < g.camera + HEIGHT + 200 && !(r.broken && g.t - r.broken > 0.6));
  g.parcels = g.parcels.filter((p) => !p.got && p.y < g.camera + HEIGHT + 100);
  if (g.parcels.some((p) => p.y > g.y + 300)) g.streak = 0;
  g.flood = Math.min(g.flood, g.camera + HEIGHT + 80);
  g.detail = g.floors + " roofs · " + g.delivered + " parcels";
  if (g.y + 4 >= g.flood || g.y - g.camera > HEIGHT + 30) {
    g.fell = g.t;
    fx.burst(g.x, Math.min(g.y, g.flood) - g.camera, { count: 30, colors: ["#3fb6e8", "#bfefff", "#ffffff"], speed: 260, size: 4, gravity: 600 });
    fx.shake(10, 0.4);
    sound.hit();
    buzz([60, 40, 60]);
    g.over = "The flood caught " + SUBJECT.toLowerCase() + " after " + g.floors + " roofs and " + g.delivered + " parcels.";
  }
}

let skyline: HTMLCanvasElement | null = null;
function paintSkyline(ctx: CanvasRenderingContext2D) {
  const random = (n: number) => ((Math.sin(n * 91.7) * 43758.5) % 1 + 1) % 1;
  for (const [layerIndex, color, base] of [[0, "rgba(58,29,74,.55)", 200], [1, "#3a1d4a", 260]] as const) {
    ctx.fillStyle = color;
    let x = 0, i = layerIndex * 50;
    while (x < WIDTH) {
      const w = 22 + random(i++) * 40;
      const h = 40 + random(i++) * (layerIndex ? 130 : 180);
      ctx.fillRect(x, base - h + (layerIndex ? 60 : 0), w, h + 400);
      if (layerIndex) {
        ctx.fillStyle = "rgba(255,214,120,.55)";
        for (let wy = base - h + 70; wy < 320; wy += 14) for (let wx = x + 4; wx < x + w - 6; wx += 9) if (random(wx * wy) > 0.6) ctx.fillRect(wx, wy, 4, 6);
        ctx.fillStyle = color;
      }
      x += w + 2;
    }
  }
}

function roofArt(ctx: CanvasRenderingContext2D, r: Roof, y: number, clock: number, accent: string) {
  const fade = r.broken ? Math.max(0, 1 - (clock - r.broken) / 0.6) : 1;
  ctx.globalAlpha = fade;
  const wall = ctx.createLinearGradient(0, y, 0, y + 90);
  wall.addColorStop(0, "#6a3558");
  wall.addColorStop(1, "rgba(58,29,74,0)");
  ctx.fillStyle = wall;
  ctx.fillRect(r.x + 6, y + 10, r.w - 12, 90);
  ctx.fillStyle = "rgba(255,214,120,.7)";
  for (let wx = r.x + 16; wx < r.x + r.w - 16; wx += 22) ctx.fillRect(wx, y + 26, 9, 12);
  ctx.fillStyle = r.kind === "crumble" ? "#a58a6e" : "#9aa4b8";
  ctx.beginPath(); ctx.roundRect(r.x, y - 2, r.w, 14, 3); ctx.fill();
  ctx.fillStyle = r.kind === "crumble" ? "#c8ae90" : "#d6dce8";
  for (let sx = r.x + 4; sx < r.x + r.w - 4; sx += 10) ctx.fillRect(sx, y, 4, 10);
  if (r.kind === "crumble") {
    ctx.strokeStyle = "#5a3d2a";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(r.x + r.w * 0.3, y - 2); ctx.lineTo(r.x + r.w * 0.38, y + 6); ctx.lineTo(r.x + r.w * 0.32, y + 12); ctx.stroke();
  }
  if (r.kind === "spring") {
    ctx.fillStyle = "#7fe3ff";
    ctx.fillRect(r.x + r.w / 2 - 14, y - 12, 28, 6);
    ctx.strokeStyle = "#1b1b2f";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) { ctx.moveTo(r.x + r.w / 2 - 10, y - 6 + i * 2); ctx.lineTo(r.x + r.w / 2 + 10, y - 5 + i * 2); }
    ctx.stroke();
  }
  if (r.kind === "moving") { ctx.fillStyle = accent; ctx.fillRect(r.x, y + 10, r.w, 3); }
  if (r.tank && r.kind !== "spring") {
    ctx.fillStyle = "#1b1b2f";
    ctx.beginPath(); ctx.roundRect(r.x + r.w - 30, y - 30, 22, 28, 5); ctx.fill();
    ctx.fillRect(r.x + r.w - 28, y - 4, 3, 4);
    ctx.fillRect(r.x + r.w - 13, y - 4, 3, 4);
  }
  ctx.globalAlpha = 1;
}

function courier(ctx: CanvasRenderingContext2D, g: G, y: number, accent: string) {
  const stretch = g.vy < 0 ? Math.min(0.18, -g.vy / 4000) : 0;
  const sx = 1 + g.squash * 0.3 - stretch, sy = 1 - g.squash * 0.28 + stretch;
  shadow(ctx, g.x, y + 2, 12, 3, 0.2);
  ctx.save();
  ctx.translate(g.x, y);
  ctx.scale(sx * g.face, sy);
  ctx.strokeStyle = "#1b1b2f";
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(-5, -10); ctx.lineTo(-8, 0); ctx.moveTo(5, -10); ctx.lineTo(8, 0); ctx.stroke();
  ctx.fillStyle = "#c98a4a";
  ctx.beginPath(); ctx.roundRect(-18, -28, 12, 13, 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = accent;
  ctx.beginPath(); ctx.ellipse(0, -20, 11, 13, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#8a5a3c";
  ctx.beginPath(); ctx.arc(1, -40, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#1b1b2f";
  ctx.beginPath(); ctx.moveTo(-9, -42); ctx.quadraticCurveTo(1, -54, 11, -42); ctx.lineTo(15, -41); ctx.lineTo(-9, -41); ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath(); ctx.arc(5, -40, 2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

export function draw(ctx: CanvasRenderingContext2D, g: G, accent: string, clock: number) {
  const height = Math.max(0, -g.camera);
  const night = Math.min(1, height / 4000);
  const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  sky.addColorStop(0, night > 0.5 ? "#140c2e" : "#3b1f5e");
  sky.addColorStop(0.55, night > 0.5 ? "#3b1f5e" : "#ff6f7e");
  sky.addColorStop(1, night > 0.5 ? "#7a3a6a" : "#ffb26b");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  if (night > 0.2) {
    ctx.fillStyle = "rgba(255,255,255," + Math.min(0.9, night) + ")";
    for (let i = 0; i < 50; i++) ctx.fillRect((i * 73) % WIDTH, ((i * 131 + height * 0.05) % HEIGHT), 2, 2);
  }
  glow(ctx, 270, 250 + height * 0.04, 160, night > 0.5 ? "#c9d4ff" : "#ffd27a", 0.45);
  ctx.fillStyle = night > 0.5 ? "#e9edff" : "#ffcf7a";
  ctx.beginPath(); ctx.arc(270, 250 + height * 0.04, 34, 0, Math.PI * 2); ctx.fill();
  skyline ??= layer(WIDTH, 360, paintSkyline);
  ctx.drawImage(skyline, 0, HEIGHT - 300 + Math.min(260, height * 0.15), WIDTH, 360);
  for (const r of g.roofs) roofArt(ctx, r, r.y - g.camera, g.t || clock, accent);
  for (const p of g.parcels) {
    if (p.got) continue;
    const y = p.y - g.camera + Math.sin(clock * 4 + p.x) * 4;
    glow(ctx, p.x, y, 40, "#ffd36b", 0.45);
    ctx.fillStyle = "#c98a4a";
    ctx.strokeStyle = "#1b1b2f";
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.roundRect(p.x - 13, y - 11, 26, 22, 3); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#f4e3c1";
    ctx.fillRect(p.x - 2, y - 11, 4, 22);
  }
  if (!g.fell) courier(ctx, g, g.y - g.camera, accent);
  // The flood: layered waves with foam.
  const fy = g.flood - g.camera;
  if (fy < HEIGHT + 40) {
    for (const [i, color] of [[0, "rgba(63,182,232,.55)"], [1, "rgba(30,120,190,.9)"]] as const) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, HEIGHT);
      for (let x = 0; x <= WIDTH; x += 12) ctx.lineTo(x, fy + i * 10 + Math.sin(x / 30 + clock * (2 + i)) * 6);
      ctx.lineTo(WIDTH, HEIGHT);
      ctx.fill();
    }
    ctx.strokeStyle = "rgba(255,255,255,.7)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 0; x <= WIDTH; x += 12) ctx.lineTo(x, fy + Math.sin(x / 30 + clock * 2) * 6);
    ctx.stroke();
  }
}
`;

export const platformHop = createGame({
  id: "platform-hop", day: 16, mode: "arcade",
  name: "Rooftop Hop", tagline: "Climb past the hostel roofs before the flood reaches you.",
  place: "Hostel row · Rainy season", subject: {
    label: "Climber name", value: "Campus courier",
    prompt: "Edit only SUBJECT to name the climber. Keep the bounce, roofs, parcels and the rising flood.",
  },
  how: ["The courier bounces on every roof. Drag, or hold Left and Right, to steer. The edges wrap.",
    "Grab parcels in a row for bigger points. Blue springs launch you high; cracked roofs break.",
    "The flood rises faster the higher you climb. Falling into it ends the run."],
  art: {
    colors: ["#2a1538", "#fff5ec", "#2a1538", "#6b4a6e", "#ffb547"],
    font: '"Rockwell", "Arial Black", "Trebuchet MS", sans-serif',
    title: TITLE,
    css: `.backdrop { background: linear-gradient(#3b1f5e, #ff6f7e 60%, #ffb26b); }
.logo { color: #fff5ec; text-shadow: 0 4px 0 #ff5f7e, 0 8px 0 #3a1d4a, 0 16px 28px rgba(0,0,0,.45); }
.kicker { color: #ffe0b8; }`,
  },
  engine: ENGINE,
});
