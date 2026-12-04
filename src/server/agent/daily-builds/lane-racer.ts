import { createGame } from "./game-runtime";

export const laneRacer = createGame({
  id: "lane-racer", day: 12, mode: "arcade",
  name: "Shuttle Weave", tagline: "Keep your campus shuttle moving through gate traffic.",
  place: "Campus shuttle service", subject: {
    label: "Shuttle fleet", value: "Gate shuttle",
    prompt: "Edit SUBJECT to the new short fleet name. It appears above the track; keep it under twenty characters.",
  },
  how: ["Tap a lane or use Left and Right to steer the shuttle.",
    "Pass parked buses and collect fare tickets. Clean overtakes add points.",
    "Three bumps end the run. Watch for faster traffic as you travel."],
  art: {
    colors: ["#263523", "#f8f0c7", "#292d19", "#515635", "#fcb750"],
    font: 'Impact, "Arial Narrow", sans-serif', shape: "5px", layout: "wide",
    css: `.daily { background: repeating-linear-gradient(135deg,#263523 0 22px,#30412a 22px 44px); }
.identity { border-top: 8px solid #fcb750; }
.title-menu { border: 2px dashed #515635; }
.readout { text-transform: uppercase; letter-spacing: .09em; }`,
  },
  engine: String.raw`import { clamp } from "../game/juice";
import { box, label, run, type ControlButton, type Feedback, type GameCatalogue, type GameInput } from "./arcade";
import { SUBJECT } from "./identity";
import { randomSource } from "./random";

export const WIDTH = 360;
export const HEIGHT = 440;
export const controls: ControlButton[] = ["left", "right"];
export const catalogue: GameCatalogue = { controls: ["sides", "keys"], obstacles: ["traffic"], powerups: ["fare ticket"] };
const center = (lane: number) => 77 + lane * 103;
type RoadItem = { lane: number; y: number; ticket: boolean; done: boolean };
export function fresh() {
  return { ...run(180, 352, "Full tank · 3 bumpers"), lane: 1, steering: 0, next: .3, count: 0,
    items: [] as RoadItem[], random: randomSource(), lives: 3, tickets: 0, overtakes: 0 };
}

export function step(g: ReturnType<typeof fresh>, input: GameInput, dt: number, feedback: Feedback, spawn: (kind: string) => void) {
  g.speed = Math.min(415, 146 + g.t * 8);
  const direction = Number(input.right) - Number(input.left);
  if (input.actionPressed && input.pointer.y > 0 && (input.pointer.down || !input.action)) g.lane = clamp(Math.floor((input.pointer.x - 25) / 103), 0, 2);
  if (direction && direction !== g.steering) g.lane = clamp(g.lane + direction, 0, 2);
  g.steering = direction;
  g.x += (center(g.lane) - g.x) * Math.min(1, dt * 16);
  if (g.t >= g.next) {
    const lane = Math.floor(g.random() * 3);
    const ticket = g.count % 3 === 1;
    g.items.push({ lane, y: -45, ticket, done: false });
    spawn(ticket ? "fare ticket" : "traffic");
    g.count++;
    g.next += Math.max(.48, 1.25 - g.t * .024);
  }
  for (const item of g.items) {
    item.y += g.speed * dt;
    if (item.done) continue;
    if (Math.abs(item.y - g.y) < 32 && Math.abs(center(item.lane) - g.x) < 32) {
      item.done = true;
      if (item.ticket) { g.score += 25; g.tickets++; feedback("Fare collected +25", g.x, g.y); }
      else { g.lives--; feedback("Bumper hit!", g.x, g.y, "hit"); }
    } else if (!item.ticket && item.y > g.y + 37) {
      item.done = true; g.overtakes++; g.score += 10;
      feedback("Clean pass +10", g.x, g.y);
    }
  }
  while (g.items[0]?.y > HEIGHT + 58) g.items.shift();
  g.score += dt * 4;
  g.detail = g.lives + " bumpers · " + g.tickets + " fares · " + g.overtakes + " passes";
  if (g.lives <= 0 || g.t >= 40) g.over = g.overtakes + " clear passes and " + g.tickets + " fares collected.";
}

function bus(ctx: CanvasRenderingContext2D, x: number, y: number, body: string, player: boolean) {
  box(ctx, "#15191a", x - 28, y - 20, 56, 44);
  box(ctx, body, x - 23, y - 32, 46, 64);
  box(ctx, "#273838", x - 17, y - 23, 34, 15);
  box(ctx, "#273838", x - 17, y + 12, 34, 8);
  box(ctx, "#fff1ca", x - 19, y - 29, 9, 4);
  box(ctx, "#fff1ca", x + 10, y - 29, 9, 4);
  if (player) label(ctx, "GB", "#232222", x - 9, y + 7, "bold 12px monospace");
}

export function draw(ctx: CanvasRenderingContext2D, g: ReturnType<typeof fresh>, accent: string) {
  box(ctx, "#354832", 0, 0, WIDTH, HEIGHT);
  box(ctx, "#252829", 25, 0, 310, HEIGHT);
  for (const x of [26, 332]) box(ctx, "#ebcb91", x, 0, 3, HEIGHT);
  const offset = (g.t * (146 + g.speed) / 2) % 60;
  for (const x of [128, 231]) for (let y = offset - 60; y < HEIGHT; y += 60) box(ctx, "#939187", x, y, 3, 27);
  if (!g.t) { bus(ctx, center(0), 126, "#c97059", false); bus(ctx, center(2), 164, "#c97059", false); }
  for (const item of g.items) {
    if (item.done && item.ticket) continue;
    if (item.ticket) {
      box(ctx, "#f5e9c2", center(item.lane) - 13, item.y - 10, 26, 20);
      label(ctx, "FARE", "#252829", center(item.lane) - 11, item.y + 3, "bold 9px monospace");
    } else bus(ctx, center(item.lane), item.y, "#c97059", false);
  }
  bus(ctx, g.x, g.y, accent, true);
  box(ctx, "#1d271b", 34, 35, 173, 25);
  label(ctx, SUBJECT.toUpperCase(), "#fff0bc", 44, 52, "bold 13px monospace");
}
`,
});
