import { createGame } from "./game-runtime";

const TITLE = String.raw`export function TitleArt() {
  return <svg viewBox="0 0 320 260" role="img" aria-label="">
    <defs>
      <linearGradient id="slate" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2c5a4d" /><stop offset="1" stopColor="#173a32" /></linearGradient>
      <linearGradient id="wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f7d98a" /><stop offset=".55" stopColor="#e0aa45" /><stop offset="1" stopColor="#b9822c" /></linearGradient>
      <radialGradient id="chalklight" r="70%"><stop offset="0" stopColor="#fff" stopOpacity=".28" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
    </defs>
    <rect x="22" y="14" width="276" height="200" rx="12" fill="#6b4423" />
    <rect x="30" y="22" width="260" height="184" rx="7" fill="url(#slate)" />
    <rect x="30" y="22" width="260" height="184" rx="7" fill="url(#chalklight)" />
    <g fill="none" stroke="#fff4d9" strokeOpacity=".3" strokeWidth="2.4" strokeLinecap="round">
      <path d="M48 48c20-6 32 4 52-2s34-4 50 0" /><path d="M48 66c24-4 40 4 60 0" />
    </g>
    {[0, 1, 2, 3, 4, 5].map((i) => <g key={i} transform={"translate(" + (50 + i * 40) + " 92)"}>
      <rect x="2" y="3" width="34" height="22" rx="2" fill="#000" opacity=".3" />
      <rect width="34" height="22" rx="2" fill={["#fff6dd", "#fdebb8", "#e4f2ea"][i % 3]} />
      <path d="M3 8h22M3 13h16" stroke="#2c4d78" strokeOpacity=".4" strokeWidth="1.4" />
      <text x="4" y="7" fontSize="6" fontWeight="800" fill="#17324a">{["MTH", "GST", "PHY"][i % 3]}</text>
      <circle cx="26" cy="16" r="4" fill="none" stroke="#d6453c" strokeWidth="1.2" />
    </g>)}
    <path d="M110 190C150 130 210 120 250 150" fill="none" stroke="#fff4d9" strokeOpacity=".55" strokeWidth="2.5" strokeDasharray="2 7" strokeLinecap="round" />
    <g transform="translate(250 150)">
      <circle r="10" fill="#fff4d9" stroke="#d8c9a2" strokeWidth="1.5" />
      <path d="M-6-4l7-4 3 7-7 5zM2 2l6-2-1 6z" fill="#e7d9b5" />
      <circle cx="-3" cy="-4" r="2.6" fill="#fff" opacity=".7" />
    </g>
    <g transform="translate(110 188)">
      <rect x="-70" y="2" width="140" height="18" rx="5" fill="#000" opacity=".3" />
      <rect x="-70" y="-4" width="140" height="18" rx="5" fill="url(#wood)" />
      <rect x="-70" y="-4" width="16" height="18" rx="5" fill="var(--signal)" /><rect x="54" y="-4" width="16" height="18" rx="5" fill="var(--signal)" />
      <path d="M-46 -4v6M-38 -4v9M-30 -4v6M-22 -4v6M-14 -4v6M-6 -4v9M2 -4v6M10 -4v6M18 -4v6M26 -4v6M34 -4v9M42 -4v6" stroke="#5a3410" strokeWidth="1.5" />
    </g>
    <rect x="22" y="214" width="276" height="14" rx="5" fill="#8a5a2c" />
    <rect x="60" y="208" width="30" height="6" rx="3" fill="#fff4d9" /><rect x="236" y="204" width="34" height="12" rx="3" fill="#3a2a22" /><rect x="236" y="204" width="34" height="6" rx="3" fill="#d9a441" />
  </svg>;
}
`;

const ENGINE = String.raw`import { run, type Fx, type GameCatalogue, type GameInput, type Song } from "./arcade";
import { buzz, glow, layer, shadow, sound, easeOut } from "./fx";
import { SUBJECT } from "./identity";
import { randomSource } from "./random";

export const WIDTH = 360;
export const HEIGHT = 740;
export const catalogue: GameCatalogue = { controls: ["drag", "keys"], obstacles: ["examStack"], powerups: ["extension", "carbonCopy"] };
export const song: Song = {
  bpm: 126, root: 62, scale: [0, 2, 4, 7, 9],
  bass: [0, null, 0, null, 2, null, 2, null, 3, null, 3, null, 2, null, 1, null],
  lead: [null, 4, 5, 7, null, 5, 4, null, 2, null, 4, 5, null, 4, 2, null, 0, null, 2, 4, null, 5, 7, 9, null, 7, 5, null, 4, null, 2, null],
  drums: "k-h-s-h-k-hks-h-", bassWave: "triangle", leadWave: "square", volume: 0.8,
};

const WALL = 10;
const CEIL = 66;
const PAD_Y = 668;
const PAD_H = 12;
const R = 6;
const BW = 50;
const BH = 28;
const COLS = 6;
const ROWS = 5;
const LEFT = 15;
const TOP = 104;
const STEP_X = 56;
const STEP_Y = 34;
const SITTINGS = ["First sitting", "Resit", "Finals"];
const TINTS = ["#fff6dd", "#fdebb8", "#e4f2ea", "#fddbd2", "#e6e9f8"];
const CODES = ["MTH", "GST", "PHY", "CSC", "ENG"];
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

type Brick = { x: number; y: number; row: number; col: number; hits: number; tough: boolean; born: number; mark: number };
type Ball = { x: number; y: number; dx: number; dy: number; trail: { x: number; y: number }[]; spin: number };
type Pickup = { x: number; y: number; kind: "extension" | "carbonCopy"; phase: number };
type Scrap = { x: number; y: number; vx: number; vy: number; a: number; va: number; row: number; life: number };

function layout(level: number, now: number): Brick[] {
  const bricks: Brick[] = [];
  const pattern = level % 3;
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      if (pattern === 1 && row >= 2 && (col === row - 2 || col === COLS + 1 - row)) continue;
      if (pattern === 2 && row !== 2 && (row + col) % 3 === 0) continue;
      const tough = row === 0 || (pattern === 2 && row === 2) || (level >= 3 && row === 1);
      bricks.push({ x: LEFT + col * STEP_X, y: TOP + row * STEP_Y, row, col, hits: tough ? 2 : 1, tough, born: now + row * 0.07 + col * 0.03, mark: 38 + ((row * 17 + col * 29 + level * 11) % 55) });
    }
  }
  return bricks;
}

export function fresh() {
  return { ...run(WIDTH / 2, PAD_Y, "Drag the ruler or use the arrow keys"), bricks: layout(0, 0), balls: [] as Ball[], pickups: [] as Pickup[], scraps: [] as Scrap[],
    target: WIDTH / 2, pw: 84, lives: 3, level: 0, cleared: 0, chain: 0, mult: 1, lastBreak: -9, wideUntil: 0, serveAt: 0.45, nextDrop: 3, drops: 0,
    kick: 0, tilt: 0, vx: 0, hurt: 0, banner: "", bannerAt: -9, announced: false, random: randomSource() };
}
type G = ReturnType<typeof fresh>;

const widthNow = (g: G) => (g.t < g.wideUntil ? 128 : 84);

export function hud(g: G) {
  return "♥".repeat(g.lives) + "♡".repeat(Math.max(0, 3 - g.lives)) + (g.mult > 1 ? "  ×" + g.mult : "");
}

function say(g: G, text: string) {
  g.banner = text;
  g.bannerAt = g.t;
}

function serve(g: G, dirX: number): Ball {
  const len = Math.hypot(dirX, 1);
  return { x: g.x, y: PAD_Y - R - 1, dx: dirX / len, dy: -1 / len, trail: [], spin: 0 };
}

function breakBrick(g: G, b: Brick, fx: Fx) {
  const cx = b.x + BW / 2, cy = b.y + BH / 2;
  b.hits--;
  if (b.hits > 0) {
    fx.burst(cx, cy, { count: 6, colors: ["#fff4d9", "#d8c9a2"], speed: 120, size: 2.5, shape: "square" });
    g.score += 10;
    sound.thud();
    buzz(8);
    return;
  }
  g.cleared++;
  g.chain = g.t - g.lastBreak < 1.6 ? g.chain + 1 : 1;
  g.lastBreak = g.t;
  g.mult = Math.min(5, 1 + Math.floor((g.chain - 1) / 2));
  const points = 60 * g.mult;
  g.score += points;
  fx.burst(cx, cy, { count: 16, colors: [TINTS[b.row], "#fff4d9", "#d6453c"], speed: 190, size: 3, shape: "confetti", gravity: 340 });
  fx.burst(cx, cy, { count: 8, colors: ["rgba(255,255,255,.55)"], speed: 70, size: 7, gravity: -20, life: 0.7 });
  fx.pop("+" + points + (g.mult > 1 ? "  ×" + g.mult : ""), cx, cy - 10, g.mult > 1 ? "#ffd179" : "#fff4d9", 18 + g.mult * 2);
  fx.shake(2 + g.mult * 0.6, 0.12);
  for (let i = 0; i < 2 && g.scraps.length < 40; i++) {
    g.scraps.push({ x: cx + (i ? 10 : -10), y: cy, vx: (i ? 1 : -1) * (40 + g.random() * 60), vy: -80 - g.random() * 60, a: 0, va: (g.random() - 0.5) * 9, row: b.row, life: 1.6 });
  }
  sound.pop(g.chain);
  buzz(g.mult > 2 ? [8, 20, 8] : 8);
  if (g.mult > 1 && g.chain % 2 === 1) say(g, "MARKED ×" + g.mult);
}

function moveBall(g: G, b: Ball, h: number, fx: Fx): boolean {
  const speed = g.speed;
  const before = b.y;
  b.x += b.dx * speed * h;
  b.y += b.dy * speed * h;
  b.spin += h * 7 * b.dx;
  if (b.x < WALL + R) { b.x = WALL + R; b.dx = Math.abs(b.dx); }
  if (b.x > WIDTH - WALL - R) { b.x = WIDTH - WALL - R; b.dx = -Math.abs(b.dx); }
  if (b.y < CEIL + R) { b.y = CEIL + R; b.dy = Math.abs(b.dy); }
  const half = g.pw / 2;
  if (b.dy > 0 && before + R <= PAD_Y + 2 && b.y + R >= PAD_Y && Math.abs(b.x - g.x) <= half + R) {
    const angle = clamp((b.x - g.x) / half, -1, 1) * 1.0;
    b.dx = Math.sin(angle);
    b.dy = -Math.cos(angle);
    b.y = PAD_Y - R;
    g.kick = 1;
    fx.burst(b.x, PAD_Y, { count: 5, colors: ["#fff4d9"], speed: 70, size: 2.5, angle: -Math.PI / 2, spread: 2.2, gravity: 120 });
    sound.bounce(Math.min(6, g.chain));
    buzz(6);
  }
  for (const k of g.bricks) {
    if (k.hits <= 0 || g.t < k.born) continue;
    const cx = clamp(b.x, k.x, k.x + BW), cy = clamp(b.y, k.y, k.y + BH);
    const dx = b.x - cx, dy = b.y - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 >= R * R) continue;
    let nx: number, ny: number;
    if (d2 > 0.0001) {
      const d = Math.sqrt(d2);
      nx = dx / d; ny = dy / d;
      b.x += nx * (R - d); b.y += ny * (R - d);
    } else {
      const left = b.x - k.x, right = k.x + BW - b.x, up = b.y - k.y, down = k.y + BH - b.y;
      const m = Math.min(left, right, up, down);
      nx = m === left ? -1 : m === right ? 1 : 0;
      ny = m === up ? -1 : m === down ? 1 : 0;
    }
    const dot = b.dx * nx + b.dy * ny;
    if (dot < 0) { b.dx -= 2 * dot * nx; b.dy -= 2 * dot * ny; }
    // Never let the ball settle into a flat, endless horizontal bounce.
    if (Math.abs(b.dy) < 0.22) { b.dy = (b.dy < 0 ? -1 : 1) * 0.22; const l = Math.hypot(b.dx, b.dy); b.dx /= l; b.dy /= l; }
    breakBrick(g, k, fx);
    break;
  }
  return b.y <= HEIGHT + R;
}

export function step(g: G, input: GameInput, dt: number, fx: Fx, spawn: (kind: string) => void) {
  if (g.over) return;
  if (!g.announced) {
    g.announced = true;
    spawn("examStack");
  }
  g.speed = Math.min(700, 430 + g.level * 35 + g.t * 3.5);
  const dir = Number(input.right) - Number(input.left);
  const previous = g.x;
  g.pw += (widthNow(g) - g.pw) * Math.min(1, dt * 12);
  if (input.pointer.down) g.target = input.pointer.x;
  if (dir) g.target = g.x + dir * 560 * dt;
  g.target = clamp(g.target, WALL + g.pw / 2, WIDTH - WALL - g.pw / 2);
  g.x += (g.target - g.x) * (dir ? 1 : 1 - Math.exp(-dt * 30));
  g.vx += ((g.x - previous) / Math.max(dt, 0.0001) - g.vx) * Math.min(1, dt * 10);
  g.tilt += (clamp(g.vx / 3600, -0.07, 0.07) - g.tilt) * Math.min(1, dt * 10);
  g.kick = Math.max(0, g.kick - dt * 6);
  g.hurt = Math.max(0, g.hurt - dt);
  if (g.t - g.lastBreak > 1.6 && g.mult > 1) g.mult = 1;

  if (!g.balls.length && g.t >= g.serveAt) g.balls.push(serve(g, g.lives % 2 ? 0.28 : -0.28));
  const steps = Math.max(1, Math.ceil((g.speed * dt) / 4));
  for (let i = g.balls.length - 1; i >= 0; i--) {
    const b = g.balls[i];
    let alive = true;
    for (let s = 0; s < steps && alive; s++) alive = moveBall(g, b, dt / steps, fx);
    b.trail.push({ x: b.x, y: b.y });
    if (b.trail.length > 9) b.trail.shift();
    if (!alive) g.balls.splice(i, 1);
  }
  if (!g.balls.length && g.t >= g.serveAt && g.lives > 0 && !g.over) {
    g.lives--;
    g.chain = 0;
    g.mult = 1;
    g.hurt = 0.5;
    g.serveAt = g.t + 0.75;
    fx.shake(8, 0.3);
    fx.flash("#d6453c", 0.28);
    sound.hit();
    buzz([40, 30, 40]);
    if (g.lives === 0) {
      g.over = "The bell rang with " + g.cleared + " " + SUBJECT.toLowerCase() + " marked across " + (g.level + 1) + (g.level ? " sittings." : " sitting.");
      return;
    }
    say(g, g.lives === 1 ? "LAST CHANCE" : "MISSED IT");
  }

  if (g.t >= g.nextDrop) {
    const kind = g.drops % 2 === 0 ? "extension" : "carbonCopy";
    g.pickups.push({ x: 50 + g.random() * (WIDTH - 100), y: TOP + ROWS * STEP_Y - 6, kind, phase: g.random() * 6 });
    spawn(kind);
    g.nextDrop = g.t + 4.5;
    g.drops++;
  }
  for (let i = g.pickups.length - 1; i >= 0; i--) {
    const p = g.pickups[i];
    const before = p.y;
    p.y += dt * 150;
    p.phase += dt * 5;
    if (before < PAD_Y && p.y >= PAD_Y - 6 && Math.abs(p.x - g.x) <= g.pw / 2 + 16) {
      if (p.kind === "extension") g.wideUntil = g.t + 8;
      else if (g.balls.length > 0 && g.balls.length < 3) {
        const src = g.balls[0];
        const turn = src.dx > 0 ? -0.55 : 0.55;
        const c = Math.cos(turn), s = Math.sin(turn);
        g.balls.push({ x: src.x, y: src.y, dx: src.dx * c - src.dy * s, dy: src.dx * s + src.dy * c, trail: [], spin: 0 });
      } else if (!g.balls.length) g.balls.push(serve(g, 0.3), serve(g, -0.3));
      say(g, p.kind === "extension" ? "EXTRA TIME" : "CARBON COPY");
      fx.ring(g.x, PAD_Y, "#ffd179", 60, 0.45);
      fx.burst(p.x, PAD_Y, { count: 14, colors: ["#ffd179", "#fff4d9"], speed: 160, shape: "spark", angle: -Math.PI / 2, spread: 2.6 });
      g.score += 25;
      sound.coin(g.drops);
      buzz([10, 20, 10]);
      g.pickups.splice(i, 1);
    } else if (p.y > HEIGHT) g.pickups.splice(i, 1);
  }
  for (let i = g.scraps.length - 1; i >= 0; i--) {
    const s = g.scraps[i];
    s.life -= dt;
    s.vy += 380 * dt;
    s.vx *= 1 - dt * 1.2;
    s.x += s.vx * dt + Math.sin(g.t * 6 + i) * 18 * dt;
    s.y += s.vy * dt;
    s.a += s.va * dt;
    if (s.life <= 0 || s.y > HEIGHT) g.scraps.splice(i, 1);
  }

  if (g.bricks.every((k) => k.hits <= 0)) {
    g.level++;
    g.bricks = layout(g.level, g.t + 0.35);
    g.balls.length = 0;
    g.pickups.length = 0;
    g.serveAt = g.t + 1.3;
    g.score += 200;
    say(g, SITTINGS[g.level % SITTINGS.length].toUpperCase() + (g.level >= SITTINGS.length ? " · " + (g.level + 1) : ""));
    fx.flash("#fff4d9", 0.35);
    fx.ring(WIDTH / 2, 380, "#ffd179", 200, 0.7);
    sound.win();
    buzz([20, 30, 20, 30, 40]);
  }
  g.detail = "Lives " + g.lives + " · " + g.cleared + " " + SUBJECT.toLowerCase() + " marked";
}

// ---------- Drawing ----------
const sprites = new Map<string, HTMLCanvasElement>();
const PAD = 8;

function sheetSprite(b: Brick) {
  const key = b.row + "," + b.col + "," + b.hits + "," + b.mark;
  let cached = sprites.get(key);
  if (cached) return cached;
  cached = layer(BW + PAD * 2, BH + PAD * 2, (ctx) => {
    ctx.translate(PAD, PAD);
    ctx.fillStyle = "rgba(0,0,0,.34)";
    ctx.beginPath(); ctx.roundRect(3, 4, BW, BH, 3); ctx.fill();
    if (b.tough) {
      ctx.fillStyle = "#d8cdaa";
      ctx.beginPath(); ctx.roundRect(3, -3, BW, BH, 3); ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,.18)"; ctx.lineWidth = 1; ctx.stroke();
    }
    ctx.fillStyle = TINTS[b.row];
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(BW - 10, 0); ctx.lineTo(BW, 10); ctx.lineTo(BW, BH); ctx.lineTo(0, BH); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "rgba(0,0,0,.13)";
    ctx.beginPath(); ctx.moveTo(BW - 10, 0); ctx.lineTo(BW - 10, 10); ctx.lineTo(BW, 10); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.55)";
    ctx.fillRect(0, 0, BW - 10, 2);
    ctx.strokeStyle = "rgba(214,69,60,.55)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(8.5, 1); ctx.lineTo(8.5, BH - 1); ctx.stroke();
    ctx.strokeStyle = "rgba(44,77,120,.3)";
    ctx.beginPath(); ctx.moveTo(12, 19.5); ctx.lineTo(BW - 6, 19.5); ctx.moveTo(12, 24.5); ctx.lineTo(BW - 14, 24.5); ctx.stroke();
    ctx.fillStyle = "#17324a";
    ctx.font = "800 10px ui-monospace, Menlo, monospace";
    ctx.fillText(CODES[b.row], 12, 13);
    ctx.fillStyle = "#d6453c";
    ctx.font = "italic 800 10px ui-monospace, Menlo, monospace";
    ctx.fillText(String(b.mark), BW - 22, BH - 4);
    ctx.strokeStyle = "#d6453c"; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(BW - 15.5, BH - 7.5, 9, 6, -0.15, 0, Math.PI * 2); ctx.stroke();
    if (b.tough) {
      ctx.strokeStyle = "#8d98a3"; ctx.lineWidth = 1.6; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(14, -2); ctx.lineTo(14, 9); ctx.arc(16, 9, 2, Math.PI, 0, true); ctx.lineTo(18, -2); ctx.stroke();
    }
    if (b.tough && b.hits === 1) {
      ctx.strokeStyle = "rgba(20,30,40,.5)"; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(BW * 0.56, 0); ctx.lineTo(BW * 0.45, BH * 0.38); ctx.lineTo(BW * 0.6, BH * 0.62); ctx.lineTo(BW * 0.48, BH); ctx.stroke();
    }
  });
  sprites.set(key, cached);
  return cached;
}

let board: HTMLCanvasElement | null = null;
function paintBoard(ctx: CanvasRenderingContext2D) {
  const wood = ctx.createLinearGradient(0, 0, WIDTH, 0);
  wood.addColorStop(0, "#7a4d27"); wood.addColorStop(0.5, "#8a5a2c"); wood.addColorStop(1, "#6b4423");
  ctx.fillStyle = wood;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const slate = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  slate.addColorStop(0, "#2a5748"); slate.addColorStop(0.55, "#1d4136"); slate.addColorStop(1, "#16342c");
  ctx.fillStyle = slate;
  ctx.beginPath(); ctx.roundRect(6, 6, WIDTH - 12, 702, 6); ctx.fill();
  // Eraser smudges.
  for (let i = 0; i < 22; i++) {
    ctx.save();
    ctx.translate((i * 83) % WIDTH, 40 + ((i * 131) % 640));
    ctx.rotate(((i * 37) % 30) / 30 - 0.5);
    ctx.fillStyle = "rgba(255,255,255," + (0.018 + (i % 4) * 0.007) + ")";
    ctx.beginPath(); ctx.ellipse(0, 0, 50 + (i % 5) * 14, 9 + (i % 3) * 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  ctx.strokeStyle = "rgba(255,244,217,.05)"; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let y = 84.5; y < 700; y += 28) { ctx.moveTo(12, y); ctx.lineTo(WIDTH - 12, y); }
  ctx.stroke();
  // Chalk writing.
  ctx.fillStyle = "rgba(255,244,217,.2)";
  ctx.textAlign = "center";
  ctx.save(); ctx.translate(WIDTH / 2, 470); ctx.rotate(-0.04);
  ctx.font = "italic 700 24px 'Chalkboard SE','Bradley Hand','Segoe Print',cursive";
  ctx.fillText("Quiet please. Exam in progress.", 0, 0);
  ctx.font = "italic 600 16px 'Chalkboard SE','Bradley Hand','Segoe Print',cursive";
  ctx.fillText("Matric no. on the top right, no pens down early", 0, 30);
  ctx.restore();
  ctx.save(); ctx.translate(WIDTH / 2, 566); ctx.rotate(0.03);
  ctx.font = "italic 600 18px 'Chalkboard SE','Bradley Hand','Segoe Print',cursive";
  ctx.fillText("CSC 201 · Test 2 · 40 minutes", 0, 0);
  ctx.restore();
  ctx.textAlign = "start";
  // Mortarboard doodle.
  ctx.strokeStyle = "rgba(255,244,217,.22)"; ctx.lineWidth = 2.4; ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.beginPath(); ctx.moveTo(40, 610); ctx.lineTo(70, 596); ctx.lineTo(100, 610); ctx.lineTo(70, 624); ctx.closePath();
  ctx.moveTo(54, 617); ctx.lineTo(54, 630); ctx.quadraticCurveTo(70, 640, 86, 630); ctx.lineTo(86, 617); ctx.moveTo(100, 610); ctx.lineTo(100, 628); ctx.stroke();
  // Deadline: a dashed chalk line the ball must not cross.
  ctx.strokeStyle = "rgba(255,244,217,.28)"; ctx.setLineDash([4, 8]);
  ctx.beginPath(); ctx.moveTo(16, PAD_Y + 30); ctx.lineTo(WIDTH - 16, PAD_Y + 30); ctx.stroke(); ctx.setLineDash([]);
  // Chalk ledge with chalk and an eraser.
  const ledge = ctx.createLinearGradient(0, 706, 0, HEIGHT);
  ledge.addColorStop(0, "#b07a3c"); ledge.addColorStop(0.3, "#8a5a2c"); ledge.addColorStop(1, "#5c3a1a");
  ctx.fillStyle = ledge; ctx.fillRect(0, 706, WIDTH, HEIGHT - 706);
  ctx.fillStyle = "rgba(255,255,255,.28)"; ctx.fillRect(0, 706, WIDTH, 2);
  ctx.fillStyle = "#fff4d9";
  ctx.beginPath(); ctx.roundRect(40, 716, 34, 7, 3); ctx.fill();
  ctx.beginPath(); ctx.roundRect(52, 726, 28, 6, 3); ctx.fill();
  ctx.fillStyle = "#3a2a22"; ctx.beginPath(); ctx.roundRect(262, 712, 52, 20, 4); ctx.fill();
  ctx.fillStyle = "#d9a441"; ctx.beginPath(); ctx.roundRect(262, 712, 52, 9, 4); ctx.fill();
  // Frame highlight and a lit-from-above vignette.
  ctx.strokeStyle = "rgba(255,255,255,.18)"; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.roundRect(6, 6, WIDTH - 12, 702, 6); ctx.stroke();
  const light = ctx.createRadialGradient(WIDTH / 2, 160, 20, WIDTH / 2, 300, 460);
  light.addColorStop(0, "rgba(255,255,255,.09)"); light.addColorStop(1, "rgba(0,0,0,.34)");
  ctx.fillStyle = light; ctx.fillRect(0, 0, WIDTH, HEIGHT);
}

function pickupIcon(ctx: CanvasRenderingContext2D, p: Pickup, clock: number) {
  glow(ctx, p.x, p.y, 40, p.kind === "extension" ? "#9ed7b9" : "#ffd179", 0.6);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(Math.sin(p.phase) * 0.16);
  ctx.fillStyle = "rgba(0,0,0,.35)";
  ctx.beginPath(); ctx.roundRect(-16, -11, 36, 30, 4); ctx.fill();
  ctx.fillStyle = p.kind === "extension" ? "#b9ecd0" : "#ffe27a";
  ctx.beginPath(); ctx.roundRect(-18, -14, 36, 30, 4); ctx.fill();
  ctx.fillStyle = "rgba(0,0,0,.1)"; ctx.fillRect(-18, -14, 36, 5);
  ctx.strokeStyle = "#102a35"; ctx.fillStyle = "#102a35"; ctx.lineWidth = 2; ctx.lineCap = "round";
  if (p.kind === "extension") {
    ctx.beginPath(); ctx.arc(0, 3, 8, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, 3); ctx.lineTo(0, -2); ctx.moveTo(0, 3); ctx.lineTo(4, 5); ctx.stroke();
    ctx.fillRect(-2, -9, 4, 3);
  } else {
    ctx.font = "900 17px system-ui, sans-serif"; ctx.textAlign = "center";
    ctx.fillText("x2", 0, 7);
  }
  ctx.restore();
  void clock;
}

function drawBall(ctx: CanvasRenderingContext2D, b: Ball, accent: string, hot: boolean) {
  for (let i = 0; i < b.trail.length; i++) {
    const t = b.trail[i], k = (i + 1) / b.trail.length;
    ctx.globalAlpha = k * 0.3;
    ctx.fillStyle = hot ? accent : "#fff4d9";
    ctx.beginPath(); ctx.arc(t.x, t.y, R * (0.35 + k * 0.5), 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (hot) glow(ctx, b.x, b.y, 26, accent, 0.7);
  shadow(ctx, b.x + 2, b.y + 5, R, 2.5, 0.25);
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(b.spin);
  ctx.fillStyle = "#fff4d9";
  ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#d8c9a2";
  ctx.beginPath(); ctx.moveTo(-5, -1); ctx.lineTo(0, -5); ctx.lineTo(1, 0); ctx.lineTo(-3, 3); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(2, 1); ctx.lineTo(5, -2); ctx.lineTo(4, 4); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "rgba(120,100,60,.5)"; ctx.lineWidth = 0.8;
  ctx.beginPath(); ctx.arc(0, 0, R - 0.5, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,.75)";
  ctx.beginPath(); ctx.arc(-2, -2.4, 1.6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function ruler(ctx: CanvasRenderingContext2D, g: G, accent: string, bob: number) {
  const w = g.pw;
  shadow(ctx, g.x, PAD_Y + PAD_H + 14, w / 2, 4, 0.3);
  ctx.save();
  ctx.translate(g.x, PAD_Y + PAD_H / 2 + bob);
  ctx.rotate(g.tilt);
  ctx.scale(1 + g.kick * 0.07, 1 - g.kick * 0.32);
  const grad = ctx.createLinearGradient(0, -6, 0, 6);
  grad.addColorStop(0, "#f7d98a"); grad.addColorStop(0.55, "#e0aa45"); grad.addColorStop(1, "#b9822c");
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.roundRect(-w / 2, -6, w, PAD_H, 4); ctx.fill();
  ctx.strokeStyle = "rgba(90,52,16,.75)"; ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (let i = 0, x = -w / 2 + 14; x < w / 2 - 12; x += 6, i++) { ctx.moveTo(x, -6); ctx.lineTo(x, i % 5 === 0 ? 1 : -2); }
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.beginPath(); ctx.roundRect(-w / 2, -6, 10, PAD_H, 4); ctx.fill();
  ctx.beginPath(); ctx.roundRect(w / 2 - 10, -6, 10, PAD_H, 4); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.5)";
  ctx.fillRect(-w / 2 + 6, -6, w - 12, 1.6);
  ctx.restore();
  if (g.t < g.wideUntil) {
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.8;
    ctx.fillRect(g.x - w / 2, PAD_Y + PAD_H + 3, w * Math.min(1, (g.wideUntil - g.t) / 8), 2.5);
    ctx.globalAlpha = 1;
  }
}

export function draw(ctx: CanvasRenderingContext2D, g: G, accent: string, clock: number) {
  board ??= layer(WIDTH, HEIGHT, paintBoard);
  ctx.drawImage(board, 0, 0, WIDTH, HEIGHT);
  // Before the first frame of a round only the board shows, so the title screen stays clean.
  if (g.t === 0) return;
  const now = g.t;
  for (const k of g.bricks) {
    if (k.hits <= 0 || now < k.born) continue;
    const age = easeOut((now - k.born) / 0.45);
    ctx.globalAlpha = Math.min(1, age * 1.4);
    ctx.drawImage(sheetSprite(k), k.x - PAD, k.y - PAD - (1 - age) * 46, BW + PAD * 2, BH + PAD * 2);
  }
  ctx.globalAlpha = 1;
  for (const s of g.scraps) {
    ctx.save();
    ctx.translate(s.x, s.y); ctx.rotate(s.a);
    ctx.scale(1, Math.cos(s.a * 1.7));
    ctx.globalAlpha = Math.min(1, s.life * 2);
    ctx.fillStyle = TINTS[s.row];
    ctx.fillRect(-11, -8, 22, 16);
    ctx.fillStyle = "rgba(44,77,120,.35)"; ctx.fillRect(-8, -2, 16, 1.4); ctx.fillRect(-8, 3, 11, 1.4);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  for (const p of g.pickups) pickupIcon(ctx, p, clock);
  const bob = g.t === 0 ? Math.sin(clock * 3) * 1.5 : 0;
  ruler(ctx, g, accent, bob);
  const hot = g.mult > 2;
  if (!g.balls.length && !g.over && g.lives > 0) drawBall(ctx, { x: g.x, y: PAD_Y - R - 1 + bob, dx: 0, dy: -1, trail: [], spin: clock }, accent, false);
  for (const b of g.balls) drawBall(ctx, b, accent, hot);
  if (g.hurt > 0) {
    ctx.fillStyle = "rgba(214,69,60," + g.hurt * 0.35 + ")";
    ctx.fillRect(0, PAD_Y + 20, WIDTH, 30);
  }
  const bannerAge = g.t - g.bannerAt;
  if (g.banner && bannerAge < 1.4 && g.t > 0) {
    const k = easeOut(bannerAge / 0.25);
    ctx.save();
    ctx.translate(WIDTH / 2, 392);
    ctx.rotate(-0.1);
    ctx.scale(0.7 + k * 0.3, 0.7 + k * 0.3);
    ctx.globalAlpha = Math.min(1, (1.4 - bannerAge) * 3) * k;
    ctx.font = "900 28px system-ui, sans-serif";
    const w = ctx.measureText(g.banner).width + 34;
    ctx.fillStyle = "rgba(16,42,53,.7)"; ctx.fillRect(-w / 2, -30, w, 48);
    ctx.strokeStyle = accent; ctx.lineWidth = 3; ctx.strokeRect(-w / 2, -30, w, 48);
    ctx.fillStyle = accent; ctx.textAlign = "center";
    ctx.fillText(g.banner, 0, 5);
    ctx.restore();
  }
  if (g.t < 3 && !g.over) {
    ctx.fillStyle = "rgba(255,244,217," + (0.5 + 0.3 * Math.sin(clock * 3.2)) + ")";
    ctx.font = "800 13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("DRAG THE RULER  ·  OR USE ← →", WIDTH / 2, 628);
    ctx.textAlign = "start";
  }
}
`;

export const brickBreaker = createGame({
  id: "brick-breaker", day: 4, mode: "arcade",
  name: "After the Bell", tagline: "Clear the desk before the next paper lands.",
  place: "Reading room · Exam week", subject: {
    label: "What to break", value: "Exam papers",
    prompt: "Edit only SUBJECT to name what the ball clears. Keep the row count, the two-hit rows and the board.",
  },
  how: ["Drag across the board or use the arrow keys to slide your ruler. The ball serves by itself.",
    "Break the papers. Stacked papers take two hits. Break more within a second and a half to build a mark multiplier, up to ×5.",
    "Catch the falling notes. Miss three balls and the bell rings on your sitting."],
  pauseTitle: "Break time",
  powerUps: [
    { name: "Extra time", text: "makes your ruler wider for eight seconds." },
    { name: "Carbon copy", text: "adds a second ball." },
  ],
  art: {
    colors: ["#10302a", "#fff4d9", "#102a35", "#455d58", "#f6a65f"],
    font: '"Chalkboard SE", "Bradley Hand", "Segoe Print", "Trebuchet MS", sans-serif',
    title: TITLE,
    css: `.backdrop { background: radial-gradient(ellipse at 50% 0, rgba(255,255,255,.12), transparent 55%), linear-gradient(#24493f, #10302a); }
.title-screen { background: linear-gradient(180deg, rgba(16,48,42,.05) 0%, rgba(16,48,42,.45) 40%, rgba(16,48,42,.95) 72%); }
.logo { color: #fff4d9; text-shadow: 0 0 3px rgba(255,255,255,.5), 3px 4px 0 rgba(0,0,0,.35); letter-spacing: 0; }
.kicker, .tagline { color: #fff4d9; }`,
  },
  engine: ENGINE,
  acceptance: [
    { name: "The menu explains the controls and both power-ups", needs: "local", steps: [
      { expect: { role: "button", name: "Play" } },
      { click: { role: "button", name: "How to play" } },
      { expect: { role: "region", name: "How to play" } },
      { click: { role: "button", name: "Power-ups" } },
      { expect: { text: "makes your ruler wider for eight seconds." } },
      { expect: { text: "adds a second ball." } },
    ] },
    { name: "Play without a wallet, pause, mute and resume", needs: "local", steps: [
      { click: { role: "button", name: "Play" } },
      { expect: { role: "button", name: "Pause" } },
      { press: "Escape" },
      { expect: { role: "heading", name: "Break time" } },
      { click: { role: "button", name: "Mute sound" } },
      { expect: { role: "button", name: "Unmute sound" } },
      { click: { role: "button", name: "Resume" } },
      { expect: { role: "button", name: "Pause" } },
    ] },
  ],
});
