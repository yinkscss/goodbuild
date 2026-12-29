// src/play/endless.ts for daily games that go on until you lose (D274): stages with their own twist, and
// power-ups that start when you pick them up. Everything runs on the run's own clock (g.t), so pausing just works.
// Generated code: no template literals inside, so String.raw stays safe.
export const ENDLESS = String.raw`import type { ActivePower, Fx } from "./arcade";
import { buzz, sound } from "./fx";

/** A stage of the run: its name, one line on what is new, and the twist the engine switches on. */
export type Stage = { name: string; note: string; twist: string };
/** icon is an SVG path on a 24 by 24 grid. seconds: how long it lasts, or 0 to keep it until it is used. */
export type Power = Omit<ActivePower, "left"> & { seconds: number };

export const STAGE_SECONDS = 45;
/** Quiet seconds at the start of a new stage, while its name shows and before its twist begins. */
const BREATHER = 3;

/** Which stage a moment belongs to. After the last, they come round again with a second stage's twist, paired differently each time. */
export function stageAt(t: number, stages: Stage[]) {
  const n = Math.floor(t / STAGE_SECONDS);
  const lap = Math.floor(n / stages.length);
  const main = stages[n % stages.length];
  const extra = lap ? stages[(n + 1 + ((lap - 1) % (stages.length - 1))) % stages.length] : undefined;
  return { n, main, extra };
}

/** The fields an endless run adds to run(). */
export function endless() {
  return { stage: -1, stageAge: 0, look: "", twists: [] as string[], heat: 0, banner: { title: "", note: "" }, powers: [] as ActivePower[], nextPower: 8, lastPower: "" };
}
type E = ReturnType<typeof endless> & { t: number };

/** Call first in step(). True on the frame a new stage begins (not for the opening one). */
export function advance(g: E, stages: Stage[], dt: number): boolean {
  for (const p of g.powers) p.left -= dt;
  g.powers = g.powers.filter((p) => p.left > 0);
  const now = stageAt(g.t, stages);
  g.stageAge = g.t - now.n * STAGE_SECONDS;
  // Each stage starts easier than the last one ended, then climbs a little higher. It tops out in the ninth.
  g.heat = Math.min(1, now.n * 0.1 + (g.stageAge / STAGE_SECONDS) * 0.26);
  if (now.n === g.stage) return false;
  const opening = g.stage < 0 && now.n === 0;
  g.stage = now.n;
  g.look = now.main.twist;
  g.twists = [now.main.twist, ...(now.extra ? [now.extra.twist] : [])];
  g.banner = { title: now.main.name, note: now.extra ? now.main.note + " + " + now.extra.name.toLowerCase() : now.main.note };
  if (!opening) { sound.win(); buzz([12, 30, 12]); }
  return !opening;
}

/** Is this twist on? It waits out the breather at the start of a stage. */
export const twist = (g: E, id: string) => g.twists.includes(id) && (g.stage === 0 || g.stageAge > BREATHER);

export const has = (g: E, id: string) => g.powers.some((p) => p.id === id);
/** Uses up a power that was being kept (a shield). True when there was one. */
export function spend(g: E, id: string) {
  if (!has(g, id)) return false;
  g.powers = g.powers.filter((p) => p.id !== id);
  return true;
}

/** The next power-up to send down, when it is time for one: never one already working, or the same one twice running. */
export function duePower(g: E, all: Power[], random: () => number): Power | undefined {
  if (g.t < g.nextPower) return undefined;
  g.nextPower = g.t + 15 + random() * 7;
  const fresh = all.filter((p) => !has(g, p.id) && p.id !== g.lastPower);
  const pick = fresh[Math.floor(random() * fresh.length)];
  if (pick) g.lastPower = pick.id;
  return pick;
}

export function pickUp(g: E, power: Power, fx: Fx, x: number, y: number) {
  const { seconds, ...rest } = power;
  g.powers = [...g.powers.filter((p) => p.id !== power.id), { ...rest, left: seconds || Infinity }];
  fx.burst(x, y, { count: 24, colors: [power.color, "#ffffff"], speed: 220, shape: "spark", size: 3 });
  fx.ring(x, y, "#ffffff", 60, 0.5);
  fx.pop(power.name + "!", Math.max(90, Math.min(270, x)), y - 34, "#ffffff", 26);
  sound.fanfare();
  buzz([10, 20, 30]);
}

const paths: Record<string, Path2D> = {};
/** The same round badge in every game, so a power-up is easy to spot. */
export function drawPower(ctx: CanvasRenderingContext2D, power: Power, x: number, y: number, clock: number) {
  const icon = (paths[power.id] ??= new Path2D(power.icon));
  ctx.save();
  ctx.translate(x, y);
  // A pulsing ring, not a glow: a glow turns grey on a light background.
  const pulse = (clock * 0.9) % 1;
  ctx.strokeStyle = "rgba(255,255,255," + 0.8 * (1 - pulse) + ")";
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, 18 + pulse * 14, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = power.color;
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, 18, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.translate(-10.8, -10.8);
  ctx.scale(0.9, 0.9);
  ctx.fillStyle = "#ffffff";
  ctx.fill(icon, "evenodd");
  ctx.restore();
}

/** The stage's name for its first seconds. Call last in draw(). */
export function drawBanner(ctx: CanvasRenderingContext2D, g: E, width: number, y = 190) {
  const age = g.stageAge;
  if (!g.banner.title || age > 2.6 || g.t === 0) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, age * 5, (2.6 - age) * 2.5);
  ctx.textAlign = "center";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(10,8,20,.85)";
  ctx.fillStyle = "#ffffff";
  const line = (text: string, size: number, at: number) => {
    ctx.font = "900 " + size + "px system-ui, sans-serif";
    const fit = Math.min(1, (width - 32) / ctx.measureText(text).width);
    ctx.font = "900 " + Math.floor(size * fit) + "px system-ui, sans-serif";
    ctx.lineWidth = size / 4;
    ctx.strokeText(text, width / 2, at);
    ctx.fillText(text, width / 2, at);
  };
  line(g.banner.title, 34, y);
  line(g.banner.note, 17, y + 28);
  ctx.restore();
}
`;
