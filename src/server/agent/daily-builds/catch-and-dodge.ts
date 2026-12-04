import { createGame } from "./game-runtime";

const TITLE = String.raw`export function TitleArt() {
  return <svg viewBox="0 0 320 260" role="img" aria-label="">
    <defs>
      <radialGradient id="puff" cx="38%" cy="32%" r="70%"><stop offset="0" stopColor="#ffe3a0" /><stop offset=".55" stopColor="#e9a23f" /><stop offset="1" stopColor="#a65616" /></radialGradient>
      <radialGradient id="pep" cx="35%" cy="30%" r="75%"><stop offset="0" stopColor="#ff8a6b" /><stop offset=".5" stopColor="#e2261b" /><stop offset="1" stopColor="#8e0d0b" /></radialGradient>
      <radialGradient id="lamp" r="60%"><stop offset="0" stopColor="#fff2c4" stopOpacity=".38" /><stop offset="1" stopColor="#fff2c4" stopOpacity="0" /></radialGradient>
    </defs>
    <circle cx="160" cy="120" r="118" fill="url(#lamp)" />
    <path d="M100 70c-8-18 10-26 2-44M160 60c-8-18 10-26 2-44M220 70c-8-18 10-26 2-44" stroke="#fff4df" strokeOpacity=".45" strokeWidth="5" fill="none" strokeLinecap="round" />
    <ellipse cx="160" cy="232" rx="128" ry="16" fill="#000" opacity=".35" />
    <ellipse cx="160" cy="206" rx="132" ry="34" fill="var(--signal)" />
    <ellipse cx="160" cy="200" rx="116" ry="25" fill="#fff4df" />
    <ellipse cx="160" cy="200" rx="104" ry="20" fill="none" stroke="#2f7f8c" strokeWidth="3" strokeDasharray="7 6" />
    {[[112, 186], [160, 190], [208, 186], [136, 158], [184, 158], [160, 128]].map(([x, y], i) => <g key={i}>
      <circle cx={x} cy={y} r="27" fill="url(#puff)" />
      <circle cx={x - 9} cy={y - 10} r="6" fill="#fff" opacity=".45" />
      <circle cx={x + 7} cy={y + 4} r="1.8" fill="#fff6dc" /><circle cx={x - 3} cy={y + 11} r="1.5" fill="#fff6dc" />
    </g>)}
    <g transform="translate(262 92) rotate(24)">
      <path d="M-18 -4c0-18 36-18 36 0 4 10 0 22-8 26-6 3-14 3-20 0-8-4-12-16-8-26z" fill="url(#pep)" />
      <path d="M0 -14c2-8 8-12 14-12" stroke="#2f8f3a" strokeWidth="6" strokeLinecap="round" fill="none" />
      <ellipse cx="-7" cy="-2" rx="5" ry="8" fill="#fff" opacity=".35" />
    </g>
  </svg>;
}
`;

const ENGINE = String.raw`import { run, type Fx, type GameCatalogue, type GameInput, type Song } from "./arcade";
import { buzz, glow, layer, shadow, sound } from "./fx";
import { SUBJECT } from "./identity";
import { randomSource } from "./random";

export const WIDTH = 360;
export const HEIGHT = 740;
export const catalogue: GameCatalogue = { controls: ["drag", "keys"], obstacles: ["pepper"], powerups: ["snack", "golden puff"] };
export const song: Song = {
  bpm: 116, root: 57, scale: [0, 2, 4, 7, 9],
  bass: [0, null, null, 0, null, 2, null, null, 3, null, null, 3, null, 4, 2, null],
  lead: [null, null, 7, null, 6, null, 7, null, null, 9, null, 7, 6, null, 5, null, null, null, 5, null, 4, null, 5, null, null, 7, null, 5, 4, null, 2, null],
  drums: "k-h-s-hkk-h-s-hh", bassWave: "triangle", leadWave: "square",
};

const TRAY_Y = 628;
const HALF = 52;
const ROUND = 40;
type Drop = { x: number; y: number; vx: number; vy: number; kind: 0 | 1 | 2; spin: number; a: number };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function fresh() {
  return { ...run(180, TRAY_Y, "Tray ready · 3 chances"), drops: [] as Drop[], next: 0.3, count: 0, random: randomSource(),
    lives: 3, streak: 0, combo: 1, caught: 0, served: 0, tip: 0, vx: 0, tilt: 0, pile: 0, hurt: 0, goldenAt: 7, glowAt: -9 };
}
type G = ReturnType<typeof fresh>;

export function hud(g: G) {
  return "♥".repeat(g.lives) + "♡".repeat(Math.max(0, 3 - g.lives)) + (g.combo > 1 ? "  ×" + g.combo : "") + "  " + Math.max(0, Math.ceil(ROUND - g.t)) + "s";
}

export function step(g: G, input: GameInput, dt: number, fx: Fx, spawn: (kind: string) => void) {
  g.speed = Math.min(430, 175 + g.t * 7.2);
  const before = g.x;
  if (input.pointer.down) g.x += (input.pointer.x - g.x) * Math.min(1, dt * 18);
  else g.x += (Number(input.right) - Number(input.left)) * 340 * dt;
  g.x = clamp(g.x, HALF, WIDTH - HALF);
  g.vx += ((g.x - before) / Math.max(dt, 0.0001) - g.vx) * Math.min(1, dt * 10);
  g.tilt += (clamp(g.vx / 1400, -0.2, 0.2) - g.tilt) * Math.min(1, dt * 9);
  g.hurt = Math.max(0, g.hurt - dt);

  // Steady tips while the stall is open keep the score moving between catches.
  g.tip += dt;
  while (g.tip >= 0.5) { g.tip -= 0.5; g.score += 1; }

  if (g.t >= g.next) {
    const golden = g.t >= g.goldenAt;
    if (golden) g.goldenAt += 10 + g.random() * 6;
    const hot = !golden && (g.count % 3 === 1 || (g.t > 14 && g.count % 4 === 0));
    const x = g.count === 0 ? 180 : 34 + g.random() * (WIDTH - 68);
    g.drops.push({ x, y: 40, vx: (g.random() - 0.5) * 40, vy: 60, kind: golden ? 2 : hot ? 1 : 0, spin: (g.random() - 0.5) * 6, a: 0 });
    g.next += Math.max(0.34, 0.86 - g.t * 0.016);
    g.count++;
    spawn(golden ? "golden puff" : hot ? "pepper" : "snack");
  }

  for (let i = g.drops.length - 1; i >= 0; i--) {
    const d = g.drops[i];
    const top = g.speed * (d.kind === 1 ? 1.1 : 1);
    d.vy = Math.min(top, d.vy + 520 * dt);
    const prev = d.y;
    d.y += d.vy * dt;
    d.x = clamp(d.x + d.vx * dt, 20, WIDTH - 20);
    d.a += d.spin * dt;
    const lip = TRAY_Y - 10 - Math.min(g.pile, 6) * 3;
    if (prev < lip && d.y >= lip && Math.abs(d.x - g.x) <= HALF + 10) {
      g.drops.splice(i, 1);
      if (d.kind === 1) {
        g.lives--;
        g.streak = 0;
        g.combo = 1;
        g.hurt = 0.5;
        fx.burst(d.x, lip, { count: 18, colors: ["#e2261b", "#ff8a6b", "#2f8f3a"], speed: 220, shape: "square", size: 3 });
        if (g.pile) fx.burst(g.x, TRAY_Y - 10, { count: g.pile * 4, colors: ["#e9a23f", "#a65616"], speed: 260, size: 5, gravity: 600 });
        g.pile = 0;
        fx.shake(10, 0.35);
        fx.flash("#ff3b2f", 0.32);
        fx.pop("Pepper!", d.x, lip - 30, "#ff8a6b", 26);
        sound.hit();
        buzz([40, 30, 40]);
      } else {
        g.streak++;
        g.caught++;
        const combo = Math.min(5, 1 + Math.floor(g.streak / 4));
        if (combo > g.combo) {
          fx.ring(g.x, TRAY_Y - 20, "#ffd36b", 70, 0.5);
          fx.pop("COMBO ×" + combo, WIDTH / 2, 250, "#ffd36b", 34);
          sound.coin(combo * 2);
          g.glowAt = g.t;
        }
        g.combo = combo;
        const points = (d.kind === 2 ? 50 : 10) * combo;
        g.score += points;
        g.pile++;
        fx.burst(d.x, lip, { count: d.kind === 2 ? 26 : 10, colors: d.kind === 2 ? ["#fff3b0", "#ffd36b", "#ffffff"] : ["#fff6dc", "#ffd38a"], speed: 150, size: 2.4, gravity: 340, shape: d.kind === 2 ? "spark" : "dot" });
        fx.pop("+" + points, d.x, lip - 26, d.kind === 2 ? "#fff3b0" : "#ffffff", d.kind === 2 ? 30 : 22);
        sound.pop(g.streak);
        buzz(d.kind === 2 ? [10, 20, 10] : 8);
        if (g.pile >= 7) {
          g.pile = 0;
          g.served++;
          g.score += 25 * combo;
          fx.burst(g.x, TRAY_Y - 40, { count: 30, colors: ["#ffd36b", "#fff4df", "#2f7f8c", "#e2261b"], speed: 260, shape: "confetti", size: 4, gravity: 420 });
          fx.pop("Tray served +" + 25 * combo, g.x, TRAY_Y - 70, "#ffd36b", 24);
          sound.win();
        }
      }
    } else if (d.y >= TRAY_Y + 40) {
      g.drops.splice(i, 1);
      if (d.kind === 1) {
        g.score += 2;
      } else {
        if (g.streak >= 4) fx.pop("Streak lost", d.x, TRAY_Y - 10, "#ffb4a2", 18);
        g.streak = 0;
        g.combo = 1;
        fx.burst(d.x, TRAY_Y + 40, { count: 6, color: "#c27a2c", speed: 90, size: 3 });
        sound.thud();
      }
    }
  }
  g.detail = g.lives + " chances · " + g.caught + " caught · streak " + g.streak;
  if (g.lives <= 0) g.over = g.caught + " " + SUBJECT.toLowerCase() + " served before closing.";
  else if (g.t >= ROUND) g.over = "Closing bell · " + g.caught + " " + SUBJECT.toLowerCase() + " served.";
  if (g.over) fx.burst(g.x, TRAY_Y - 20, { count: 24, colors: ["#ffd36b", "#fff4df"], speed: 240, shape: "confetti", size: 4 });
}

let wall: HTMLCanvasElement | null = null;
function paintWall(ctx: CanvasRenderingContext2D) {
  const paint = ctx.createLinearGradient(0, 0, 0, 470);
  paint.addColorStop(0, "#3d1219");
  paint.addColorStop(1, "#7a2a30");
  ctx.fillStyle = paint;
  ctx.fillRect(0, 0, WIDTH, 470);
  ctx.globalAlpha = 0.07;
  ctx.fillStyle = "#000";
  for (let x = 0; x < WIDTH; x += 24) ctx.fillRect(x, 0, 12, 470);
  ctx.globalAlpha = 1;
  // Chalk menu board.
  ctx.fillStyle = "#6b3f22";
  ctx.beginPath(); ctx.roundRect(22, 104, 150, 108, 10); ctx.fill();
  ctx.fillStyle = "#1f2a26";
  ctx.beginPath(); ctx.roundRect(30, 112, 134, 92, 6); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.85)";
  ctx.font = "700 13px 'Marker Felt', 'Comic Sans MS', cursive";
  ctx.fillText("TODAY", 44, 134);
  ctx.font = "700 17px 'Marker Felt', 'Comic Sans MS', cursive";
  ctx.fillText(SUBJECT.slice(0, 13), 44, 160);
  ctx.fillStyle = "#ffd36b";
  ctx.fillText("₦100 / 5", 44, 188);
  // Shelf with jars.
  ctx.fillStyle = "#4a2316";
  ctx.fillRect(196, 196, 146, 9);
  const jars = ["#e9a23f", "#d9e8d0", "#e2261b", "#f4dca6"];
  jars.forEach((c, i) => {
    const x = 206 + i * 34;
    ctx.fillStyle = "rgba(255,255,255,.18)";
    ctx.beginPath(); ctx.roundRect(x, 150, 26, 46, 6); ctx.fill();
    ctx.fillStyle = c;
    ctx.beginPath(); ctx.roundRect(x + 3, 166, 20, 28, 4); ctx.fill();
    ctx.fillStyle = "#2b140f";
    ctx.fillRect(x + 2, 144, 22, 8);
  });
  // Tiles.
  for (let y = 470; y < 664; y += 28) for (let x = 0; x < WIDTH; x += 28) {
    const even = ((x + y) / 28) % 2 === 0;
    ctx.fillStyle = even ? "#e9dcc3" : "#2f7f8c";
    ctx.fillRect(x + 1, y + 1, 26, 26);
    ctx.fillStyle = "rgba(255,255,255,.16)";
    ctx.fillRect(x + 3, y + 3, 10, 3);
  }
  const shade = ctx.createLinearGradient(0, 470, 0, 664);
  shade.addColorStop(0, "rgba(40,10,14,.65)");
  shade.addColorStop(1, "rgba(40,10,14,.05)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 470, WIDTH, 194);
  // Counter.
  const wood = ctx.createLinearGradient(0, 660, 0, HEIGHT);
  wood.addColorStop(0, "#b8743a");
  wood.addColorStop(0.12, "#8a4f24");
  wood.addColorStop(1, "#3c1d0e");
  ctx.fillStyle = wood;
  ctx.fillRect(0, 660, WIDTH, HEIGHT - 660);
  ctx.fillStyle = "#e1a463";
  ctx.fillRect(0, 660, WIDTH, 4);
  ctx.fillStyle = "rgba(0,0,0,.18)";
  for (let x = 0; x < WIDTH; x += 60) ctx.fillRect(x, 676, 2, HEIGHT);
  // Vignette.
  const v = ctx.createRadialGradient(WIDTH / 2, 360, 120, WIDTH / 2, 360, 470);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(1, "rgba(0,0,0,.45)");
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
}

function puff(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, a: number, golden = false) {
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, golden ? "#fffbe0" : "#ffe3a0");
  g.addColorStop(0.55, golden ? "#ffd23f" : "#e9a23f");
  g.addColorStop(1, golden ? "#c98a00" : "#a65616");
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "rgba(255,248,225,.9)";
  for (let i = 0; i < 6; i++) {
    const t = a + i * 1.7;
    ctx.fillRect(x + Math.cos(t) * r * 0.55, y + Math.sin(t * 1.3) * r * 0.5, 1.8, 1.8);
  }
  ctx.fillStyle = "rgba(255,255,255,.4)";
  ctx.beginPath(); ctx.ellipse(x - r * 0.35, y - r * 0.42, r * 0.28, r * 0.18, -0.5, 0, Math.PI * 2); ctx.fill();
}

function pepper(ctx: CanvasRenderingContext2D, x: number, y: number, a: number, clock: number) {
  glow(ctx, x, y, 34, "#ff2a1a", 0.25 + 0.12 * Math.sin(clock * 10));
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  const g = ctx.createRadialGradient(-5, -6, 2, 0, 0, 18);
  g.addColorStop(0, "#ff9a7a");
  g.addColorStop(0.5, "#e2261b");
  g.addColorStop(1, "#8e0d0b");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(-14, -4);
  ctx.bezierCurveTo(-14, -18, 14, -18, 14, -4);
  ctx.bezierCurveTo(18, 6, 12, 16, 4, 18);
  ctx.bezierCurveTo(-2, 20, -8, 18, -12, 12);
  ctx.bezierCurveTo(-16, 6, -16, 0, -14, -4);
  ctx.fill();
  ctx.strokeStyle = "#2f8f3a";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(0, -13); ctx.quadraticCurveTo(3, -22, 11, -22); ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,.4)";
  ctx.beginPath(); ctx.ellipse(-6, -4, 3.5, 6, 0.2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

const PILE = [[-26, 0], [0, 0], [26, 0], [-13, -18], [13, -18], [0, -35], [0, -35]];

function tray(ctx: CanvasRenderingContext2D, g: G, accent: string) {
  shadow(ctx, g.x - g.tilt * 40, 668, 58, 7, 0.28);
  ctx.save();
  ctx.translate(g.x, TRAY_Y);
  ctx.rotate(g.tilt);
  ctx.fillStyle = accent;
  ctx.beginPath(); ctx.ellipse(0, 6, HALF + 12, 15, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = g.hurt > 0 && Math.floor(g.hurt * 20) % 2 ? "#ffb4a2" : "#fff4df";
  ctx.beginPath(); ctx.ellipse(0, 2, HALF + 2, 10, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#2f7f8c";
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 4]);
  ctx.beginPath(); ctx.ellipse(0, 2, HALF - 6, 7, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  for (let i = 0; i < Math.min(g.pile, 6); i++) puff(ctx, PILE[i][0], PILE[i][1] - 8, 13, i * 2.1);
  ctx.restore();
}

export function draw(ctx: CanvasRenderingContext2D, g: G, accent: string, clock: number) {
  wall ??= layer(WIDTH, HEIGHT, paintWall);
  ctx.drawImage(wall, 0, 0, WIDTH, HEIGHT);
  // Hanging bulbs swing a little.
  for (const [bx, phase] of [[96, 0], [268, 1.7]]) {
    const sway = Math.sin(clock * 1.3 + phase) * 6;
    ctx.strokeStyle = "#1b0a0c";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(bx, 0); ctx.lineTo(bx + sway, 70); ctx.stroke();
    glow(ctx, bx + sway, 80, 150, "#ffdc8a", 0.32);
    ctx.fillStyle = "#2b140f";
    ctx.fillRect(bx + sway - 8, 64, 16, 10);
    ctx.fillStyle = "#fff1c2";
    ctx.beginPath(); ctx.arc(bx + sway, 82, 10, 0, Math.PI * 2); ctx.fill();
  }
  if (g.t - g.glowAt < 0.6) glow(ctx, g.x, TRAY_Y, 160, accent, 0.5 * (1 - (g.t - g.glowAt) / 0.6));
  // Steam from the fryer behind the counter.
  ctx.strokeStyle = "rgba(255,244,223,.12)";
  ctx.lineWidth = 8;
  ctx.lineCap = "round";
  for (let i = 0; i < 4; i++) {
    const x = 40 + i * 92, k = (clock * 0.4 + i * 0.27) % 1;
    ctx.globalAlpha = 1 - k;
    ctx.beginPath(); ctx.moveTo(x, 660 - k * 160); ctx.quadraticCurveTo(x + 14, 620 - k * 160, x, 590 - k * 160); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  if (g.t === 0 && !g.drops.length) {
    puff(ctx, 110, 330 + Math.sin(clock * 2) * 8, 18, clock);
    puff(ctx, 200, 280 + Math.sin(clock * 2 + 1) * 8, 18, clock + 1, true);
    pepper(ctx, 270, 360 + Math.sin(clock * 2 + 2) * 8, Math.sin(clock) * 0.4, clock);
  }
  for (const d of g.drops) {
    shadow(ctx, d.x, 690, 10 + (d.y / TRAY_Y) * 6, 3, 0.08 + (d.y / TRAY_Y) * 0.18);
    if (d.kind === 1) pepper(ctx, d.x, d.y, d.a, clock);
    else {
      if (d.kind === 2) glow(ctx, d.x, d.y, 46, "#ffe36b", 0.55);
      puff(ctx, d.x, d.y, d.kind === 2 ? 19 : 17, d.a, d.kind === 2);
    }
  }
  tray(ctx, g, accent);
  if (g.combo > 1) {
    ctx.fillStyle = "rgba(255,211,107," + (0.25 + 0.1 * Math.sin(clock * 8)) + ")";
    ctx.fillRect(0, 728, (WIDTH * Math.min(g.streak % 4, 4)) / 4, 12);
  }
}
`;

export const catchAndDodge = createGame({
  id: "catch-and-dodge", day: 2, mode: "arcade",
  name: "Tray Catch", tagline: "Keep the puff-puff coming and the peppers off your tray.",
  place: "Hostel canteen · Night shift", subject: {
    label: "Snack to catch", value: "Puff-puff",
    prompt: "Edit only SUBJECT to name the fried snack in the round. Keep the separate pepper hazard and use a short name.",
  },
  how: ["Drag the tray or hold Left and Right to slide it along the counter.",
    "Catch the snacks. Every four in a row raises your combo, up to ×5. Golden puffs are worth five.",
    "Dodge the peppers: three on the tray closes the canteen. Seven on the tray serves an order."],
  art: {
    colors: ["#2a1216", "#fff4df", "#2a1216", "#7a3b45", "#ffc24b"],
    font: '"Cooper Black", "Bookman Old Style", Georgia, serif',
    title: TITLE,
    css: `.backdrop { background: radial-gradient(ellipse at 50% 12%, rgba(255,220,138,.22), transparent 45%), repeating-linear-gradient(90deg, rgba(0,0,0,.12) 0 12px, transparent 12px 24px), linear-gradient(#3d1219, #7a2a30 62%, #2f7f8c 62%, #2f7f8c 63%, #3c1d0e 63%); }
.logo { color: #ffd98a; font-style: italic; text-shadow: 0 3px 0 #b8432f, 0 6px 0 #6e1d1f, 0 14px 26px rgba(0,0,0,.55); }
.kicker { color: #ffd98a; }`,
  },
  engine: ENGINE,
});
