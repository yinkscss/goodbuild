import { createGame } from "./game-runtime";

export const catchAndDodge = createGame({
  id: "catch-and-dodge", day: 2, mode: "arcade",
  name: "Tray Catch", tagline: "Keep the puff-puff coming and the peppers off your tray.",
  place: "Hostel canteen", subject: {
    label: "Snack to catch", value: "Puff-puff",
    prompt: "Edit only SUBJECT to name the fried snack in the round. Keep the separate pepper hazard and use a short name.",
  },
  how: ["Drag the tray or hold Left and Right. Touch controls sit beneath the counter.",
    "Catch the round snacks. Consecutive catches build a streak worth more points.",
    "Avoid the pointed peppers. Three hits close the canteen."],
  art: {
    colors: ["#431b25", "#fff5dc", "#301318", "#783747", "#ffd179"],
    font: "Georgia, serif", shape: "19px", layout: "reversed",
    css: `.daily { background: repeating-linear-gradient(105deg,#431b25 0 23px,#51222c 23px 46px); }
.identity { border-bottom: 5px double #783747; }
.title-menu { border: 3px double #9b6052; }
.cabinet { border: 2px solid #de936d; }`,
  },
  engine: String.raw`import { clamp } from "../game/juice";
import { box, label, run, type ControlButton, type Feedback, type GameCatalogue, type GameInput } from "./arcade";
import { SUBJECT } from "./identity";
import { randomSource } from "./random";

export const WIDTH = 360;
export const HEIGHT = 405;
export const controls: ControlButton[] = ["left", "right"];
export const catalogue: GameCatalogue = { controls: ["drag", "keys"], obstacles: ["pepper"], powerups: ["snack"] };
type Drop = { x: number; y: number; hot: boolean };
export function fresh() {
  return { ...run(180, 355, "Tray ready · 3 chances"), drops: [] as Drop[], next: 0.25, count: 0,
    random: randomSource(), lives: 3, streak: 0, caught: 0, tray: 0 };
}

export function step(g: ReturnType<typeof fresh>, input: GameInput, dt: number, feedback: Feedback, spawn: (kind: string) => void) {
  g.speed = Math.min(335, 136 + g.t * 6.8);
  if (input.pointer.down) g.x += (input.pointer.x - g.x) * Math.min(1, dt * 21);
  else g.x += (Number(input.right) - Number(input.left)) * 280 * dt;
  g.x = clamp(g.x, 41, 319);
  if (g.t >= g.next) {
    const hot = g.count % 3 === 1 || (g.t > 15 && g.count % 4 === 0);
    const x = g.count === 0 ? 180 : 28 + g.random() * 304;
    g.drops.push({ x, y: -12, hot });
    g.next += Math.max(0.37, 0.92 - g.t * 0.018);
    g.count++;
    spawn(hot ? "pepper" : "snack");
  }
  for (let i = g.drops.length - 1; i >= 0; i--) {
    const item = g.drops[i];
    const prev = item.y;
    item.y += g.speed * dt * (item.hot ? 1.08 : 1);
    if (prev < g.y && item.y >= g.y && Math.abs(item.x - g.x) <= 45) {
      g.drops.splice(i, 1);
      if (item.hot) {
        g.lives--;
        g.streak = 0;
        feedback("Pepper on the tray!", g.x, g.y, "hit");
      } else {
        g.caught++;
        g.streak++;
        g.score += 10 + Math.min(20, (g.streak - 1) * 5);
        feedback(g.streak > 1 ? g.streak + " in a row!" : SUBJECT + " caught!", g.x, g.y);
      }
    } else if (item.y >= HEIGHT + 15) {
      if (!item.hot) g.streak = 0;
      else g.score += 2;
      g.drops.splice(i, 1);
    }
  }
  const tips = Math.floor(g.t / 2);
  if (tips > g.tray) { g.score += tips - g.tray; g.tray = tips; }
  g.detail = g.lives + " chances · " + g.caught + " caught · streak " + g.streak;
  if (g.lives <= 0) g.over = g.caught + " snacks served before closing.";
  if (g.t >= 39) g.over = "Closing bell · " + g.caught + " snacks served.";
}

function snack(ctx: CanvasRenderingContext2D, x: number, y: number, hot: boolean) {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  if (hot) {
    ctx.moveTo(-12, -11); ctx.quadraticCurveTo(18, -13, 7, 15); ctx.quadraticCurveTo(3, 0, -12, 1);
    ctx.fillStyle = "#ffad9e"; ctx.fill();
    box(ctx, "#cbf5bc", -15, -14, 5, 9);
  } else {
    ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fillStyle = "#ffcc71"; ctx.fill();
    box(ctx, "#702718", -5, -3, 3, 2); box(ctx, "#702718", 3, 4, 3, 2);
  }
  ctx.restore();
}

export function draw(ctx: CanvasRenderingContext2D, g: ReturnType<typeof fresh>, accent: string) {
  box(ctx, "#49252c", 0, 0, WIDTH, HEIGHT);
  for (let row = 0; row < 14; row++) for (let col = 0; col < 12; col++) {
    if ((row + col) % 2 === 0) box(ctx, "#552b32", col * 30, row * 30, 30, 30);
  }
  box(ctx, "#200f18", 0, 33, WIDTH, 32);
  label(ctx, "CANTEEN SERVICE", "#fff1ce", 18, 54, "bold 15px Georgia");
  label(ctx, "●  " + g.lives, "#fff1ce", 294, 54, "bold 15px monospace");
  for (const item of g.drops) snack(ctx, item.x, item.y, item.hot);
  if (g.t === 0) {
    snack(ctx, 102, 118, false); snack(ctx, 190, 146, false); snack(ctx, 270, 105, true);
    label(ctx, "CATCH", "#fff1ce", 74, 153, "bold 12px monospace");
    label(ctx, "DODGE", "#fff1ce", 249, 140, "bold 12px monospace");
  }
  box(ctx, "#25121a", 0, 372, WIDTH, 33);
  box(ctx, accent, g.x - 45, g.y, 90, 8);
  box(ctx, "#f6b588", g.x - 38, g.y + 8, 76, 8);
}
`,
});
