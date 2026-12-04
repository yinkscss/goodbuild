import { createGame } from "./game-runtime";

export const stackTower = createGame({
  id: "stack-tower", day: 18, mode: "arcade",
  name: "Crate Stack", tagline: "Build a straight tower before the market stall opens.",
  place: "Faculty market day", subject: {
    label: "Stack material", value: "Produce crates",
    prompt: "Set SUBJECT to a short material name for the load tag. Preserve the overlap widths and the drop timing.",
  },
  how: ["Tap the rig or press Space to release the moving crate.",
    "Only the part directly above the last crate stays. Center it for a perfect drop.",
    "The hoist speeds up as you stack. A complete miss ends the round."],
  art: {
    colors: ["#103448", "#e8f3f6", "#102f40", "#3b5d70", "#ffad94"],
    font: '"Times New Roman", serif', shape: "0px", layout: "wide",
    css: `.daily { background: linear-gradient(#20495c 1px,transparent 1px) 0 0/24px 24px,linear-gradient(90deg,#20495c 1px,transparent 1px) 0 0/24px 24px,#103448; }
.identity { border-left: 11px solid #ffad94; }
.title-menu { border: 1px solid #3b5d70; }
.toolbar { border-bottom: 2px solid #3b5d70; }`,
  },
  engine: String.raw`import { box, label, run, type ControlButton, type Feedback, type GameCatalogue, type GameInput } from "./arcade";
import { SUBJECT } from "./identity";

export const WIDTH = 408;
export const HEIGHT = 420;
export const controls: ControlButton[] = ["action"];
export const catalogue: GameCatalogue = { controls: ["tap", "keys"], obstacles: ["hoist"] };
type Crate = { x: number; width: number };
export function fresh() {
  return { ...run(136, 309, "Hoist ready · level 0"), crates: [{ x: 123, width: 160 }] as Crate[],
    left: 136, width: 160, direction: 1, released: 0, perfect: 0, announced: false };
}

export function step(g: ReturnType<typeof fresh>, input: GameInput, dt: number, feedback: Feedback, spawn: (kind: string) => void) {
  g.speed = Math.min(360, 104 + g.crates.length * 15 + g.t * 2);
  if (!g.announced) { g.announced = true; spawn("hoist"); }
  g.left += g.direction * g.speed * dt;
  const right = WIDTH - g.width - 17;
  if (g.left > right || g.left < 17) {
    g.left = Math.max(17, Math.min(right, g.left));
    g.direction *= -1;
  }
  g.x = g.left + g.width / 2;
  if (g.t - g.released > 9) { g.over = "Hoist returned to the depot."; return; }
  if (!input.actionPressed || g.t - g.released < .16) return;
  const last = g.crates[g.crates.length - 1];
  const close = Math.abs(g.left - last.x) <= 9;
  const from = close ? last.x : Math.max(last.x, g.left);
  const to = close ? last.x + last.width : Math.min(last.x + last.width, g.left + g.width);
  if (to - from < 5) { feedback("Crate missed", g.x, g.y, "hit"); g.over = "Tower topped out at " + (g.crates.length - 1) + " crates."; return; }
  g.released = g.t;
  g.crates.push({ x: from, width: to - from });
  g.width = to - from;
  g.perfect += Number(close);
  g.score += close ? 25 : 10;
  g.detail = (g.crates.length - 1) + " stacked · " + g.perfect + " perfect";
  feedback(close ? "Flush fit +25" : "Crate secured +10", g.x, g.y);
  g.left = g.direction > 0 ? 17 : WIDTH - g.width - 17;
}

function crate(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, color: string) {
  box(ctx, color, x, y, width, 22);
  box(ctx, "#20394a", x + 3, y + 4, Math.max(0, width - 6), 2);
  box(ctx, "#20394a", x + 3, y + 16, Math.max(0, width - 6), 2);
}

export function draw(ctx: CanvasRenderingContext2D, g: ReturnType<typeof fresh>, accent: string) {
  box(ctx, "#15384b", 0, 0, WIDTH, HEIGHT);
  for (let x = 12; x < WIDTH; x += 24) box(ctx, "#294b58", x, 0, 1, HEIGHT);
  for (let y = 12; y < HEIGHT; y += 24) box(ctx, "#294b58", 0, y, WIDTH, 1);
  box(ctx, "#557b8a", 13, 64, WIDTH - 26, 4);
  box(ctx, "#557b8a", 13, 68, 4, HEIGHT - 91);
  box(ctx, "#557b8a", WIDTH - 17, 68, 4, HEIGHT - 91);
  const count = g.crates.length;
  const deck = 360 + Math.max(0, count - 8) * 23;
  for (let i = Math.max(0, count - 13); i < count; i++) {
    const item = g.crates[i];
    crate(ctx, item.x, deck - i * 23, item.width, i % 2 ? "#ebaf8c" : "#c6ddea");
  }
  const movingY = deck - count * 23 - 26;
  box(ctx, "#f2eccc", g.left + g.width / 2, 68, 2, movingY - 68);
  crate(ctx, g.left, movingY, g.width, accent);
  label(ctx, SUBJECT.toUpperCase(), "#e5f4f8", 23, 42, "bold 16px monospace");
  box(ctx, "#abc7ce", 13, 391, WIDTH - 26, 4);
}
`,
});
