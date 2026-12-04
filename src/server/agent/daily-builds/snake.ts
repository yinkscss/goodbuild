import { createGame } from "./game-runtime";

export const snake = createGame({
  id: "snake", day: 14, mode: "arcade",
  name: "Grow the Garden Snake", tagline: "Follow the fruit trail through the botany plot.",
  place: "Botany garden", subject: {
    label: "Fruit to collect", value: "Garden berries",
    prompt: "Change SUBJECT to name the fruit the snake eats. Keep it a short phrase and preserve the wall and tail rules.",
  },
  how: ["Steer with the arrow keys or the four direction pads.",
    "Eat a berry to grow and score. The snake moves faster after each berry.",
    "Stay inside the plot and keep clear of your own tail."],
  art: {
    colors: ["#152f25", "#eaf1d5", "#112d22", "#405b3c", "#bbdf65"],
    font: '"Trebuchet MS", sans-serif', shape: "9px", layout: "center",
    css: `.daily { background: radial-gradient(circle at 10px 10px,#40603f 1px,transparent 2px) 0 0/20px 20px,#152f25; }
.identity { border: 4px solid #bbdf65; }
.title-menu { border: 2px solid #405b3c; }
@media (min-width:740px) { .identity h1 { font-size: clamp(2rem,4vw,3.9rem); } .cabinet { max-width: 560px; width: 100%; justify-self: center; } }`,
  },
  engine: String.raw`import { box, label, run, type ControlButton, type Feedback, type GameCatalogue, type GameInput } from "./arcade";
import { SUBJECT } from "./identity";
import { randomSource } from "./random";

export const WIDTH = 354;
export const HEIGHT = 354;
export const controls: ControlButton[] = ["up", "left", "down", "right"];
export const catalogue: GameCatalogue = { controls: ["keys"], obstacles: ["plot wall"], powerups: ["berry"] };
const size = 14;
const cell = 23;
const inset = 16;
type Point = [number, number];
const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];

export function fresh() {
  return { ...run(3, 7, "0 berries · length 3"), body: [[3, 7], [2, 7], [1, 7]] as Point[],
    vector: [1, 0] as Point, queued: [1, 0] as Point, food: [7, 7] as Point, next: .34,
    random: randomSource(), berries: 0, announced: false, steps: 0 };
}

export function step(g: ReturnType<typeof fresh>, input: GameInput, unused: number, feedback: Feedback, spawn: (kind: string) => void) {
  g.speed = Math.min(11, 4.3 + g.berries * .41 + g.t * .066);
  if (!g.announced) { g.announced = true; spawn("plot wall"); spawn("berry"); }
  const direction: Point | undefined = input.left ? [-1, 0] : input.right ? [1, 0] : input.up ? [0, -1] : input.down ? [0, 1] : undefined;
  if (direction && !same(direction, [-g.vector[0], -g.vector[1]])) g.queued = direction;
  if (g.t < g.next) return;
  g.vector = g.queued;
  g.next += 1 / g.speed;
  const head: Point = [g.x + g.vector[0], g.y + g.vector[1]];
  const eating = same(head, g.food);
  const bodyLimit = g.body.length - Number(!eating);
  if (head.some((v) => v < 0 || v >= size) || g.body.some((p, i) => i < bodyLimit && same(p, head))) {
    g.over = g.berries + " berries picked before the trail ended.";
    return;
  }
  [g.x, g.y] = head;
  g.body.unshift(head);
  g.steps++;
  if (g.steps % 3 === 0) g.score++;
  if (eating) {
    g.berries++;
    g.score += 15;
    feedback(SUBJECT + " +15", inset + head[0] * cell, inset + head[1] * cell);
    const empty: Point[] = [];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const point: Point = [x, y];
      if (!g.body.some((p) => same(p, point))) empty.push(point);
    }
    if (!empty.length) g.over = "You filled the garden!";
    else { g.food = empty[Math.floor(g.random() * empty.length)]; spawn("berry"); }
  } else g.body.pop();
  g.detail = g.berries + " berries · length " + g.body.length;
}

export function draw(ctx: CanvasRenderingContext2D, g: ReturnType<typeof fresh>, accent: string) {
  box(ctx, "#1a3b2d", 0, 0, WIDTH, HEIGHT);
  box(ctx, "#739355", inset - 3, inset - 3, size * cell + 6, size * cell + 6);
  for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) {
    box(ctx, (row + col) % 2 === 0 ? "#2b4e36" : "#24432f", inset + col * cell, inset + row * cell, cell, cell);
  }
  const [fx, fy] = g.food;
  ctx.fillStyle = "#ffb696";
  ctx.beginPath(); ctx.arc(inset + fx * cell + 11, inset + fy * cell + 12, 8, 0, Math.PI * 2); ctx.fill();
  box(ctx, "#fff1c6", inset + fx * cell + 13, inset + fy * cell + 3, 4, 6);
  g.body.forEach(([x, y], i) => {
    box(ctx, i === 0 ? accent : "#84a45d", inset + x * cell + 1, inset + y * cell + 1, cell - 2, cell - 2);
    if (i === 0) {
      box(ctx, "#122f24", inset + x * cell + 7, inset + y * cell + 7, 3, 3);
      box(ctx, "#122f24", inset + x * cell + 15, inset + y * cell + 7, 3, 3);
    }
  });
  if (!g.t) label(ctx, "BOTANY PRACTICAL", "#f1f9df", 30, 43, "bold 16px sans-serif");
}
`,
});
