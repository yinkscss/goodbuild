import { createGame } from "./game-runtime";

export const caveFlyer = createGame({
  id: "cave-flyer", day: 6, mode: "arcade",
  name: "Grotto Glide", tagline: "Pilot the fieldwork drone through the survey tunnel.",
  place: "Geology field trip", subject: {
    label: "Survey craft", value: "Fieldwork drone",
    prompt: "Set SUBJECT to a short craft name used in the cockpit. Leave the tunnel layout and the control instructions intact.",
  },
  how: ["Hold Space or touch the tunnel to climb. Release to descend.",
    "Thread each opening. Fly close to the middle for a clean-pass bonus.",
    "A graze costs one of three hull plates. The openings tighten further in."],
  art: {
    colors: ["#091e2a", "#e1f8ef", "#102837", "#385764", "#71ead4"],
    font: '"Courier New", monospace', shape: "2px", layout: "split",
    css: `.daily { background: radial-gradient(ellipse at 65% 20%,#164252,#091e2a 70%); }
.identity { border-left: 6px solid #71ead4; }
.title-menu { border-left: 6px solid var(--signal); }
.cabinet { box-shadow: 0 0 0 1px #528d97, 0 11px 0 #061017; }`,
  },
  engine: String.raw`import { clamp } from "../game/juice";
import { box, label, run, type ControlButton, type Feedback, type GameCatalogue, type GameInput } from "./arcade";
import { SUBJECT } from "./identity";
import { randomSource } from "./random";

export const WIDTH = 480;
export const HEIGHT = 370;
export const controls: ControlButton[] = ["action"];
export const catalogue: GameCatalogue = { controls: ["hold", "keys"], obstacles: ["rock gate"] };
type Gate = { x: number; center: number; opening: number; cleared: boolean; touched: boolean };
export function fresh() {
  return { ...run(95, 175, "Hull 3 · clearances 0"), gates: [] as Gate[], random: randomSource(),
    next: 0.2, vy: 0, hull: 3, safe: 0, cleared: 0 };
}

export function step(g: ReturnType<typeof fresh>, input: GameInput, dt: number, feedback: Feedback, spawn: (kind: string) => void) {
  g.speed = Math.min(290, 116 + g.t * 5);
  const lifting = input.action || input.up;
  g.vy = clamp(g.vy + (lifting ? -520 : 235) * dt, -125, 110);
  g.y += g.vy * dt;
  if (g.t >= g.next) {
    g.gates.push({ x: WIDTH, center: 127 + g.random() * 114, opening: Math.max(96, 179 - g.t * 2.1), cleared: false, touched: false });
    g.next += Math.max(1.15, 2.05 - g.t * 0.022);
    spawn("rock gate");
  }
  for (const gate of g.gates) gate.x -= g.speed * dt;
  const gate = g.gates.find((one) => one.x < g.x + 12 && one.x + 44 > g.x - 12);
  const wall = g.y < 23 || g.y > HEIGHT - 25;
  const rock = gate && !gate.touched && Math.abs(g.y - gate.center) + 10 > gate.opening / 2;
  if ((wall || rock) && g.t >= g.safe) {
    if (rock) gate.touched = true;
    g.safe = g.t + 0.7;
    g.hull--;
    g.y = clamp(g.y, 28, HEIGHT - 28);
    g.vy = g.y > HEIGHT / 2 ? -105 : 85;
    feedback("Hull scrape!", g.x, g.y, "hit");
  }
  g.y = clamp(g.y, 18, HEIGHT - 18);
  for (const one of g.gates) if (!one.cleared && one.x + 44 < g.x - 12) {
    one.cleared = true;
    const clean = !one.touched && Math.abs(g.y - one.center) < 32;
    if (!one.touched) {
      g.cleared++;
      g.score += clean ? 20 : 10;
      feedback(clean ? "Clean passage +20" : "Gate clear +10", g.x, g.y);
    }
  }
  while (g.gates[0]?.x < -50) g.gates.shift();
  g.score += dt * 3;
  g.detail = "Hull " + g.hull + " · clearances " + g.cleared;
  if (!g.hull || g.t >= 42) g.over = g.cleared + " survey gates cleared.";
}

function columns(ctx: CanvasRenderingContext2D, x: number, middle: number, opening: number) {
  const top = middle - opening / 2;
  const bottom = middle + opening / 2;
  box(ctx, "#334d5c", x, 0, 44, top);
  box(ctx, "#334d5c", x, bottom, 44, HEIGHT - bottom);
  box(ctx, "#5b7b82", x, top - 4, 44, 4);
  box(ctx, "#5b7b82", x, bottom, 44, 4);
}

export function draw(ctx: CanvasRenderingContext2D, g: ReturnType<typeof fresh>, accent: string) {
  box(ctx, "#102630", 0, 0, WIDTH, HEIGHT);
  for (let y = 50; y < HEIGHT - 25; y += 29) box(ctx, "#234653", 0, y, WIDTH, 1);
  for (let i = 0; i < 16; i++) {
    const x = (i * 83 - g.t * 33 % WIDTH + WIDTH) % WIDTH;
    box(ctx, "#56838b", x, 56 + (i * 59) % 290, 3, 2);
  }
  if (g.t === 0) { columns(ctx, 242, 170, 132); columns(ctx, 391, 122, 135); }
  for (const gate of g.gates) columns(ctx, gate.x, gate.center, gate.opening);
  box(ctx, "#587681", 0, 0, WIDTH, 15);
  box(ctx, "#587681", 0, HEIGHT - 15, WIDTH, 15);
  label(ctx, SUBJECT.toUpperCase(), "#bdf4e7", 17, 45, "bold 13px monospace");
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(g.x - 20, g.y + 6); ctx.lineTo(g.x + 22, g.y); ctx.lineTo(g.x - 13, g.y - 12);
  ctx.closePath(); ctx.fill();
  box(ctx, "#fbf1c4", g.x - 28, g.y + 1, 8, 4);
}
`,
});
