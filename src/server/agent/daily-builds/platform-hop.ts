import { createGame } from "./game-runtime";

export const platformHop = createGame({
  id: "platform-hop", day: 16, mode: "arcade",
  name: "Rooftop Hop", tagline: "Climb past the hostel roofs before the flood reaches you.",
  place: "Rainy term · Hostel roofs", subject: {
    label: "Climber name", value: "Campus courier",
    prompt: "Set SUBJECT to the courier’s short name or role. It appears on the rooftop display. Preserve the jump and landing rules.",
  },
  how: ["The courier bounces on landing. Hold Left or Right, or drag toward a roof.",
    "Land on higher roofs and collect dry parcels for bonus points.",
    "The flood rises faster as you climb. Keep the courier above it."],
  art: {
    colors: ["#372f62", "#faf2ff", "#2b2346", "#614e76", "#ffe38d"],
    font: '"Arial Rounded MT Bold", "Trebuchet MS", sans-serif', shape: "27px", layout: "reversed",
    css: `.daily { background: linear-gradient(152deg,#755887,#372f62 58%,#201c3d); }
.identity { border-radius: 42px 42px 8px 8px; }
.title-menu { border: 0; border-radius: 30px 30px 7px 7px; }
.cabinet { border: 3px solid #dfbadc; }`,
  },
  engine: String.raw`import { clamp } from "../game/juice";
import { box, label, run, type ControlButton, type Feedback, type GameCatalogue, type GameInput } from "./arcade";
import { SUBJECT } from "./identity";
import { randomSource } from "./random";

export const WIDTH = 360;
export const HEIGHT = 430;
export const controls: ControlButton[] = ["left", "right"];
export const catalogue: GameCatalogue = { controls: ["drag", "keys"], obstacles: ["flood"], powerups: ["parcel"] };
type Roof = { x: number; y: number; width: number; parcel: boolean; landed: boolean };
export function fresh() {
  const roofs: Roof[] = [
    { x: 104, y: 382, width: 155, parcel: false, landed: true },
    { x: 136, y: 302, width: 109, parcel: true, landed: false },
    { x: 64, y: 228, width: 104, parcel: false, landed: false },
    { x: 137, y: 151, width: 98, parcel: true, landed: false },
    { x: 228, y: 71, width: 102, parcel: false, landed: false },
  ];
  return { ...run(180, 365, "Ground floor · 0 parcels"), vy: -435, roofs, random: randomSource(),
    flood: 504, camera: 0, floors: 0, parcels: 0, announced: false, bestHeight: 365 };
}

export function step(g: ReturnType<typeof fresh>, input: GameInput, dt: number, feedback: Feedback, spawn: (kind: string) => void) {
  if (!g.announced) { g.announced = true; spawn("flood"); spawn("parcel"); }
  g.speed = Math.min(132, 27 + g.t * 2.4 + g.floors * 1.4);
  g.flood -= g.speed * dt;
  if (input.pointer.down) g.x += clamp((input.pointer.x - g.x) * 12, -265, 265) * dt;
  else g.x += (Number(input.right) - Number(input.left)) * dt * 255;
  g.x = clamp(g.x, 9, WIDTH - 9);
  const previous = g.y;
  g.vy += 810 * dt;
  g.y += g.vy * dt;
  if (g.vy > 0) for (const roof of g.roofs) {
    if (previous + 13 > roof.y || g.y + 13 < roof.y || g.x + 9 < roof.x || g.x - 9 > roof.x + roof.width) continue;
    g.y = roof.y - 13;
    g.vy = -425;
    if (!roof.landed) {
      roof.landed = true; g.floors++; g.score += 10;
      if (roof.parcel) { roof.parcel = false; g.parcels++; g.score += 15; }
      feedback("Roof " + g.floors + " cleared", g.x, g.y - g.camera);
    }
    break;
  }
  if (g.y < g.bestHeight) {
    g.score += (g.bestHeight - g.y) / 32;
    g.bestHeight = g.y;
  }
  g.camera = Math.min(g.camera, g.y - 185);
  const highest = g.roofs[g.roofs.length - 1];
  if (highest.y > g.camera - 65) {
    const width = Math.max(64, 107 - g.t * 1.35);
    const x = clamp(highest.x + g.random() * 165 - 82, 10, WIDTH - width - 10);
    g.roofs.push({ x, y: highest.y - 72 - g.random() * 20, width, parcel: g.roofs.length % 3 === 0, landed: false });
  }
  while (g.roofs[0]?.y > g.camera + HEIGHT + 125) g.roofs.shift();
  g.detail = g.floors + " roofs · " + g.parcels + " parcels";
  if (g.y + 10 >= g.flood || g.y - g.camera > HEIGHT + 36) g.over = "The rain caught up after " + g.floors + " roofs.";
}

export function draw(ctx: CanvasRenderingContext2D, g: ReturnType<typeof fresh>, accent: string) {
  box(ctx, "#48355f", 0, 0, WIDTH, HEIGHT);
  for (let i = 0; i < 9; i++) {
    const h = 75 + (i * 47) % 155;
    const x = i * 45 - 10;
    box(ctx, i % 2 ? "#62476d" : "#593f68", x, HEIGHT - h, 41, h);
    for (let y = HEIGHT - h + 14; y < HEIGHT; y += 20) box(ctx, "#a9819a", x + 13, y, 11, 5);
  }
  ctx.strokeStyle = "#917898"; ctx.lineWidth = 1; ctx.beginPath();
  for (let i = 0; i < 30; i++) {
    const x = (i * 43) % WIDTH;
    const y = (i * 79) % HEIGHT;
    ctx.moveTo(x, y); ctx.lineTo(x - 7, y + 19);
  }
  ctx.stroke();
  for (const roof of g.roofs) {
    const y = roof.y - g.camera;
    box(ctx, "#e3a5a3", roof.x, y, roof.width, 9);
    box(ctx, "#904f68", roof.x + 5, y + 9, roof.width - 10, 18);
    if (roof.parcel) {
      box(ctx, "#ffe98e", roof.x + roof.width / 2 - 8, y - 16, 16, 15);
      box(ctx, "#794c47", roof.x + roof.width / 2 - 2, y - 16, 4, 15);
    }
  }
  const water = g.flood - g.camera;
  if (water < HEIGHT) {
    box(ctx, "#35497d", 0, water, WIDTH, HEIGHT - water);
    box(ctx, "#c0d3ff", 0, water, WIDTH, 3);
  }
  const y = g.y - g.camera;
  box(ctx, "#443355", g.x - 13, y - 4, 24, 18);
  box(ctx, accent, g.x - 9, y - 10, 17, 22);
  box(ctx, "#fae1bf", g.x - 7, y - 16, 14, 8);
  box(ctx, "#47324b", g.x + 1, y - 14, 3, 3);
  label(ctx, SUBJECT, "#fff0ee", 17, 32, "bold 15px sans-serif");
}
`,
});
