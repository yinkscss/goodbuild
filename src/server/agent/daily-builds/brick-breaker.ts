import { SCORES_RULE_JSON } from "../kits/game-2d";
import type { DailyBuild } from "./types";

const NAME = "After the Bell";
const TAGLINE = "Clear the desk before the next paper lands.";

const IDENTITY = `export const GAME_NAME = ${JSON.stringify(NAME)};
export const TAGLINE = ${JSON.stringify(TAGLINE)};
`;

const ART = String.raw`export const WIDTH = 480;
export const HEIGHT = 550;
export const DESK = "#132d37";
export const INK = "#102a35";
export const PAPER = "#fff4d9";
export const LEFT = 27;
export const TOP = 100;
export const PADDLE_Y = 497;
export const CARD_W = 62;
export const CARD_H = 36;
export const COLUMNS = 6;
export const ROWS = 5;
export const CARD_X_STEP = 72;
export const CARD_Y_STEP = 44;
export const TARGET_LABEL = "exam papers";
export const TARGET_SCORE_LABEL = "Papers";
const TARGETS = ["MTH", "GST", "PHY", "CSC", "ENG"];

export function drawDesk(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = DESK;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.strokeStyle = "#385762";
  ctx.lineWidth = 1;
  ctx.strokeRect(14.5, 14.5, WIDTH - 29, HEIGHT - 29);
  ctx.beginPath();
  for (let y = 84.5; y < HEIGHT - 20; y += 22) {
    ctx.moveTo(15, y);
    ctx.lineTo(WIDTH - 15, y);
  }
  ctx.stroke();
  ctx.strokeStyle = "#748990";
  ctx.setLineDash([3, 5]);
  ctx.beginPath();
  ctx.moveTo(15, PADDLE_Y + 15.5);
  ctx.lineTo(WIDTH - 15, PADDLE_Y + 15.5);
  ctx.stroke();
  ctx.setLineDash([]);
}

export function drawPaper(ctx: CanvasRenderingContext2D, x: number, y: number, row: number, hits: number, tough: boolean) {
  ctx.fillStyle = tough ? "#d2e5dd" : row % 2 ? "#f5e5bd" : PAPER;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + CARD_W - 10, y);
  ctx.lineTo(x + CARD_W, y + 10);
  ctx.lineTo(x + CARD_W, y + CARD_H);
  ctx.lineTo(x, y + CARD_H);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = tough ? "#497464" : "#d0ae78";
  ctx.fillRect(x, y, 3, CARD_H);
  ctx.fillRect(x + CARD_W - 10, y + 10, 10, 1);
  ctx.fillStyle = INK;
  ctx.font = "700 11px monospace";
  ctx.fillText(TARGETS[row], x + 9, y + 16);
  ctx.fillStyle = "#617572";
  ctx.fillRect(x + 9, y + 22, 33, 1);
  ctx.fillRect(x + 9, y + 27, 22, 1);
  if (tough) {
    ctx.strokeStyle = "#3c665a";
    ctx.strokeRect(x + 47.5, y + 22.5, 7, 7);
    if (hits === 1) {
      ctx.beginPath();
      ctx.moveTo(x + 43, y + 1);
      ctx.lineTo(x + 38, y + 15);
      ctx.lineTo(x + 47, y + 21);
      ctx.lineTo(x + 40, y + 35);
      ctx.stroke();
    }
  }
}
`;

const GAME = String.raw`import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { ArrowLeft, ArrowRight, Pause, Volume2, VolumeX } from "lucide-react";
import { GameCanvas, type Frame } from "../game/GameCanvas";
import { GameMenu } from "../game/GameMenu";
import { GameOver } from "../game/GameOver";
import { Leaderboard, PostScore } from "../game/Leaderboard";
import { Combo, prefersReducedMotion } from "../game/extras";
import { Particles, Shake, clamp } from "../game/juice";
import { useLeaderboard } from "../game/leaderboard";
import { declareGame, probe, spawned } from "../game/probe";
import { isMuted, setMuted, sfx } from "../game/sound";
import { bestScore, saveBest } from "../game/storage";
import { GAME_NAME, TAGLINE } from "./identity";
import { CARD_H, CARD_W, CARD_X_STEP, CARD_Y_STEP, COLUMNS, HEIGHT, LEFT, PADDLE_Y, PAPER, ROWS, TARGET_LABEL, TARGET_SCORE_LABEL, TOP, WIDTH, drawDesk, drawPaper } from "./desk";

declareGame({ style: "action", controls: ["drag", "sides", "keys"], obstacles: ["examStack"], powerups: ["extension", "carbonCopy"] });

const KEY = "after-the-bell";
const RADIUS = 6;
const POWER_NAMES = { extension: "Extra time", carbonCopy: "Carbon copy" } as const;
const MODES = ["First sitting", "Resit", "Finals"];
type Power = keyof typeof POWER_NAMES;
type Screen = "menu" | "playing" | "paused" | "over";
type Ball = { x: number; y: number; vx: number; vy: number };
type Brick = { x: number; y: number; row: number; hits: number; tough: boolean };
type Pickup = { x: number; y: number; kind: Power };

function layout(level: number) {
  const bricks: Brick[] = [];
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLUMNS; col++) {
      const pattern = level % MODES.length;
      if (pattern === 1 && row >= 2 && (col === row - 2 || col === COLUMNS + 1 - row)) continue;
      if (pattern === 2 && row !== 2 && (row + col) % 3 === 0) continue;
      const tough = row === 0 || (pattern === 2 && row === 2);
      bricks.push({ x: LEFT + col * CARD_X_STEP, y: TOP + row * CARD_Y_STEP, row, hits: tough ? 2 : 1, tough });
    }
  }
  return bricks;
}

function fresh() {
  return {
    bricks: layout(0), balls: [] as Ball[], pickups: [] as Pickup[],
    x: WIDTH / 2, target: WIDTH / 2, t: 0, score: 0, lives: 3, level: 0, cleared: 0,
    nextDrop: 3.1, drops: 0, wideUntil: 0, serveAt: 0.35, note: "", noteUntil: 0, began: false,
    accent: "#f6a65f", reduced: false, combo: new Combo(), particles: new Particles(100), shake: new Shake(),
  };
}

type Run = ReturnType<typeof fresh>;
const paddleWidth = (run: Run) => run.t < run.wideUntil ? 145 : 99;
const launch = (run: Run, direction: number): Ball => ({ x: run.x, y: PADDLE_Y - 12, vx: direction * 0.31, vy: -0.95 });

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, color = PAPER, size = 15) {
  ctx.fillStyle = color;
  ctx.font = "700 " + size + "px monospace";
  ctx.fillText(value, x, y);
}

function draw(run: Run, ctx: CanvasRenderingContext2D, best: number, screen: Screen) {
  drawDesk(ctx);
  ctx.save();
  if (!run.reduced) run.shake.apply(ctx);
  for (const brick of run.bricks) if (brick.hits > 0) drawPaper(ctx, brick.x, brick.y, brick.row, brick.hits, brick.tough);
  for (const pickup of run.pickups) {
    ctx.fillStyle = pickup.kind === "extension" ? "#9ed7b9" : run.accent;
    ctx.fillRect(pickup.x - 16, pickup.y - 10, 32, 20);
    text(ctx, pickup.kind === "extension" ? "+W" : "x2", pickup.x - 10, pickup.y + 4, "#102a35", 13);
  }
  const width = paddleWidth(run);
  ctx.fillStyle = run.accent;
  ctx.fillRect(run.x - width / 2, PADDLE_Y, width, 9);
  ctx.fillStyle = "#fff4d9";
  ctx.fillRect(run.x - width / 2 + 5, PADDLE_Y, width - 10, 2);
  for (const ball of run.balls) {
    if (!run.reduced) circle(ctx, ball.x - ball.vx * 10, ball.y - ball.vy * 10, 4, run.accent);
    circle(ctx, ball.x, ball.y, RADIUS, PAPER);
  }
  if (!run.balls.length && screen === "playing") circle(ctx, run.x, PADDLE_Y - 12, RADIUS, PAPER);
  if (!run.reduced) run.particles.draw(ctx);
  ctx.restore();

  text(ctx, "SCORE", 27, 36, "#bad0d0", 12);
  text(ctx, String(run.score).padStart(4, "0"), 27, 62, PAPER, 25);
  text(ctx, "BEST", 149, 36, "#bad0d0", 12);
  text(ctx, String(Math.max(run.score, best)).padStart(4, "0"), 149, 62, PAPER, 25);
  text(ctx, "LIVES", 360, 36, "#bad0d0", 12);
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = run.accent;
    ctx.strokeRect(361 + i * 23, 46, 14, 14);
    if (i < run.lives) {
      ctx.fillStyle = run.accent;
      ctx.fillRect(364 + i * 23, 49, 8, 8);
    }
  }
  text(ctx, MODES[run.level % MODES.length] + " / " + String(run.level + 1), 27, HEIGHT - 22, "#bad0d0", 12);
  ctx.textAlign = "right";
  text(ctx, "CHAIN ×" + run.combo.multiplier, WIDTH - 27, HEIGHT - 22, run.accent, 13);
  ctx.textAlign = "start";
  if (run.noteUntil > run.t && screen === "playing") {
    ctx.save();
    ctx.translate(WIDTH / 2, 363);
    ctx.rotate(run.reduced ? 0 : -0.11);
    ctx.font = "700 21px monospace";
    const width = ctx.measureText(run.note).width + 24;
    ctx.strokeStyle = run.accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(-width / 2, -20, width, 33);
    ctx.textAlign = "center";
    text(ctx, run.note, 0, 4, run.accent, 21);
    ctx.restore();
  }
}

function keepButtonKeys(event: ReactKeyboardEvent<HTMLDivElement>) {
  if ((event.key === "Enter" || event.key === " ") && event.target instanceof HTMLButtonElement) event.stopPropagation();
}

function note(run: Run, message: string) {
  run.note = message;
  run.noteUntil = run.t + 1.25;
}

function hitBall(run: Run, ball: Ball, speed: number, dt: number) {
  const previousY = ball.y;
  ball.x += ball.vx * speed * dt;
  ball.y += ball.vy * speed * dt;
  if (ball.x < 16 + RADIUS || ball.x > WIDTH - 16 - RADIUS) {
    ball.x = clamp(ball.x, 16 + RADIUS, WIDTH - 16 - RADIUS);
    ball.vx *= -1;
  }
  if (ball.y < 75 + RADIUS) {
    ball.y = 75 + RADIUS;
    ball.vy = Math.abs(ball.vy);
  }
  const half = paddleWidth(run) / 2;
  if (ball.vy > 0 && previousY + RADIUS <= PADDLE_Y && ball.y + RADIUS >= PADDLE_Y && Math.abs(ball.x - run.x) <= half + RADIUS) {
    const angle = clamp((ball.x - run.x) / half, -1, 1) * 1.07;
    ball.vx = Math.sin(angle);
    ball.vy = -Math.cos(angle);
    ball.y = PADDLE_Y - RADIUS;
    sfx.tap();
  }

  for (const brick of run.bricks) {
    if (brick.hits === 0 || ball.x + RADIUS < brick.x || ball.x - RADIUS > brick.x + CARD_W ||
      ball.y + RADIUS < brick.y || ball.y - RADIUS > brick.y + CARD_H) continue;
    if (previousY + RADIUS <= brick.y || previousY - RADIUS >= brick.y + CARD_H) {
      ball.y = ball.vy > 0 ? brick.y - RADIUS : brick.y + CARD_H + RADIUS;
      ball.vy *= -1;
    } else {
      ball.x = ball.vx > 0 ? brick.x - RADIUS : brick.x + CARD_W + RADIUS;
      ball.vx *= -1;
    }
    brick.hits--;
    if (!run.reduced) run.particles.burst(ball.x, ball.y, { color: PAPER, count: brick.hits ? 5 : 13 });
    if (brick.hits === 0) {
      run.cleared++;
      run.combo.hit();
      run.score += 80 * run.combo.multiplier;
      if (!run.reduced) run.shake.hit(3, 0.12);
      if (run.combo.multiplier > 1) note(run, "MARKED ×" + run.combo.multiplier);
    }
    sfx.tap();
    break;
  }
}

export default function Game() {
  const [screen, setScreen] = useState<Screen>("menu");
  const [muted, setSoundMuted] = useState(isMuted);
  const [best, setBest] = useState(() => bestScore(KEY));
  const playfield = useRef<HTMLDivElement>(null);
  const pauseButton = useRef<HTMLButtonElement>(null);
  const resumeButton = useRef<HTMLButtonElement>(null);
  const run = useRef<Run | null>(null);
  const board = useLeaderboard();
  if (!run.current) run.current = fresh();
  const game = run.current;

  useEffect(() => {
    if (screen === "playing") pauseButton.current?.focus({ preventScroll: true });
    if (screen === "paused") resumeButton.current?.focus({ preventScroll: true });
  }, [screen]);

  useEffect(() => {
    function pause(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.repeat) return;
      setScreen((state) => state === "playing" ? "paused" : state === "paused" ? "playing" : state);
    }
    window.addEventListener("keydown", pause);
    return () => window.removeEventListener("keydown", pause);
  }, []);

  function start() {
    const next = fresh();
    next.accent = getComputedStyle(playfield.current!).getPropertyValue("--signal").trim() || next.accent;
    next.reduced = prefersReducedMotion();
    run.current = next;
    sfx.tap();
    setScreen("playing");
  }

  function frame({ ctx, dt, input }: Frame) {
    const g = run.current!;
    if (g.lives <= 0) return;
    g.t += dt;
    if (!g.began) {
      spawned("examStack");
      g.began = true;
    }
    const direction = Number(input.right) - Number(input.left);
    if (input.pointer.down) g.target = input.pointer.x;
    if (direction) g.target = g.x + direction * 420 * dt;
    g.target = clamp(g.target, 16 + paddleWidth(g) / 2, WIDTH - 16 - paddleWidth(g) / 2);
    g.x += (g.target - g.x) * (direction ? 1 : 1 - Math.exp(-dt * 27));

    const speed = Math.min(630, 320 + g.level * 38 + g.t * 5);
    if (!g.balls.length && g.t >= g.serveAt) g.balls.push(launch(g, g.lives % 2 ? 1 : -1));
    for (let i = g.balls.length - 1; i >= 0; i--) {
      const ball = g.balls[i];
      hitBall(g, ball, speed, dt / 2);
      hitBall(g, ball, speed, dt / 2);
      if (ball.y > HEIGHT + RADIUS) g.balls.splice(i, 1);
    }
    if (!g.balls.length && g.t >= g.serveAt) {
      g.lives--;
      g.serveAt = g.t + 0.52;
      g.combo.break();
      if (!g.reduced) g.shake.hit(5, 0.16);
      note(g, "MISSED");
      sfx.hit();
      if (g.lives === 0) {
        saveBest(g.score, KEY);
        setScreen("over");
      }
    }

    if (g.t >= g.nextDrop) {
      const kind = g.drops % 2 === 0 ? "extension" : "carbonCopy";
      const x = g.drops % 2 === 0 ? WIDTH * 0.44 : WIDTH * 0.62;
      g.pickups.push({ x, y: TOP + ROWS * CARD_Y_STEP - 6, kind });
      spawned(kind);
      g.nextDrop = g.t + 3.3;
      g.drops++;
    }
    for (let i = g.pickups.length - 1; i >= 0; i--) {
      const pickup = g.pickups[i];
      const previousY = pickup.y;
      pickup.y += dt * 115;
      if (previousY < PADDLE_Y && pickup.y >= PADDLE_Y && Math.abs(pickup.x - g.x) <= paddleWidth(g) / 2 + 10) {
        if (pickup.kind === "extension") g.wideUntil = g.t + 8;
        else if (g.balls.length > 0 && g.balls.length < 3) {
          const source = g.balls[0];
          const vx = source.vx > 0 ? -0.56 : 0.56;
          g.balls.push({ x: source.x, y: source.y, vx, vy: Math.sign(source.vy) * Math.sqrt(1 - vx * vx) });
        } else if (!g.balls.length && g.lives > 0) {
          g.balls.push(launch(g, 1), launch(g, -1));
        }
        note(g, POWER_NAMES[pickup.kind].toUpperCase());
        sfx.coin();
        g.pickups.splice(i, 1);
      } else if (pickup.y > HEIGHT) g.pickups.splice(i, 1);
    }

    if (g.lives > 0 && g.bricks.every((brick) => brick.hits === 0)) {
      g.level++;
      g.bricks = layout(g.level);
      g.balls.length = 0;
      g.pickups.length = 0;
      g.serveAt = g.t + 0.65;
      note(g, MODES[g.level % MODES.length].toUpperCase());
      sfx.win();
    }
    g.combo.update(dt);
    if (!g.reduced) {
      g.particles.update(dt);
      g.shake.update(dt);
    }
    probe(g.score, g.x, PADDLE_Y, speed);
    draw(g, ctx, best, "playing");
  }

  function nudge(direction: number) {
    const g = run.current!;
    g.target += direction * 52;
  }

  return <>
    <div className="court" ref={playfield}>
      <div className="court-top" onKeyDown={keepButtonKeys}>
        <span>Reading room arcade</span>
        <div>
          <button type="button" aria-label="Mute sound" aria-pressed={muted} onClick={() => { setMuted(!muted); setSoundMuted(!muted); }}>
            {muted ? <VolumeX size={18} aria-hidden /> : <Volume2 size={18} aria-hidden />}
          </button>
          {screen === "playing" && <button ref={pauseButton} type="button" aria-label="Pause" onClick={() => setScreen("paused")}><Pause size={18} aria-hidden /></button>}
        </div>
      </div>
      <div className="field" data-game-area>
        <GameCanvas width={WIDTH} height={HEIGHT} style={{ maxWidth: "none" }}
          label={TARGET_LABEL + " brick breaker playfield"}
          paused={screen !== "playing"} onHidden={() => setScreen("paused")}
          onIdleFrame={({ ctx }) => draw(run.current!, ctx, best, screen)} onFrame={frame} />
        {screen === "menu" && <GameMenu
          className="start-sheet" card={false} title={GAME_NAME} tagline={TAGLINE} best={best}
          art={<span className="paper-mark" aria-hidden>100<span>/</span>100</span>}
          onPlay={start}
          howTo={[
            "Drag across the desk or use the arrow keys to move your ruler. The ball serves automatically.",
            "Break the " + TARGET_LABEL + ". Double-marked targets take two hits. Land hits close together for a higher multiplier.",
            "Catch falling extras. Miss three balls and your sitting is over.",
          ]}
          powerUps={[
            { name: POWER_NAMES.extension, text: "makes your ruler wider for eight seconds." },
            { name: POWER_NAMES.carbonCopy, text: "adds a second ball." },
          ]}
          wallet
        />}
        {screen === "paused" && <section className="pause-sheet" aria-label="Game paused">
          <h2>Break time</h2><p>Your desk will be here when you’re ready.</p>
          <button ref={resumeButton} type="button" onClick={() => setScreen("playing")}>Resume</button>
        </section>}
        {screen === "over" && <GameOver score={game.score} best={best}
          stats={[{ label: TARGET_SCORE_LABEL, value: game.cleared }, { label: "Sittings", value: game.level + 1 }]}
          onAgain={() => { setBest(Math.max(best, game.score)); start(); }}
          shareText={"I scored " + game.score + " in " + GAME_NAME + ". Beat me after class."}>
          <PostScore board={board} score={game.score} extra={game.cleared + " " + TARGET_LABEL + " cleared"} />
        </GameOver>}
      </div>
      <div className="court-bottom" onKeyDown={keepButtonKeys}>
        <button type="button" aria-label="Move left" disabled={screen !== "playing"} onClick={() => nudge(-1)}><ArrowLeft size={18} aria-hidden /></button>
        <span>{screen === "playing" ? "Drag or use ← →" : "Three lives per sitting"}</span>
        <button type="button" aria-label="Move right" disabled={screen !== "playing"} onClick={() => nudge(1)}><ArrowRight size={18} aria-hidden /></button>
      </div>
    </div>
    <Leaderboard className="class-board" board={board} title="Class leaderboard" />
  </>;
}
`;

const APP = String.raw`import Game from "./play/Game";
import { GAME_NAME } from "./play/identity";
import { TARGET_LABEL } from "./play/desk";

export default function App() {
  return <div className="arcade">
    <header className="arcade-top"><h1>{GAME_NAME}</h1><span>Campus arcade</span></header>
    <main>
      <div className="arcade-intro">
        <p className="arcade-kicker">Reading room arcade</p>
        <h2>{GAME_NAME}</h2>
        <p>Three lives. A desk full of {TARGET_LABEL}. See how many you can clear before the next lecture.</p>
      </div>
      <Game />
    </main>
  </div>;
}
`;

const CSS = String.raw`html { color-scheme: dark; }
body { margin: 0; background: #0e222a; }
.arcade {
  --signal: #f6a65f;
  --paper: #fff4d9;
  --ink: #102a35;
  --muted-paper: #bacdcb;
  --color-primary: var(--signal);
  --color-primary-foreground: var(--ink);
  --color-accent: #834014;
  --color-border: #94a6a2;
  --color-card: var(--paper);
  --color-muted: #ebdbb7;
  --color-foreground: var(--ink);
  --color-muted-foreground: #455d58;
  --color-ring: var(--signal);
  min-height: 100svh;
  color: var(--paper);
  font: 400 .94rem/1.4 "Avenir Next", "Segoe UI", sans-serif;
  padding: env(safe-area-inset-top) max(14px, env(safe-area-inset-right)) max(18px, env(safe-area-inset-bottom)) max(14px, env(safe-area-inset-left));
}
.arcade *, .arcade *::before, .arcade *::after { box-sizing: border-box; }
.arcade :focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
.arcade button { cursor: pointer; }
.arcade button:disabled { cursor: default; }
.arcade-top, .arcade main { width: min(100%, 1000px); margin-inline: auto; }
.arcade-top { min-height: 60px; display: flex; align-items: center; justify-content: space-between; gap: 12px; border-bottom: 1px solid #54717a; }
.arcade-top h1 { margin: 0; font-weight: 800; font-size: 1.08rem; }
.arcade-top > span:last-child { color: var(--signal); font: 700 .76rem/1.2 ui-monospace, monospace; }
.arcade main { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; margin-top: 14px; }
.arcade-intro { display: none; }
.court { min-width: 0; border: 1px solid #54717a; border-radius: 11px; background: #132d37; }
.court-top, .court-bottom { display: flex; justify-content: space-between; align-items: center; padding: 3px 8px; color: var(--muted-paper); font: 700 .73rem/1.2 ui-monospace, monospace; }
.court-top { padding-inline-start: 13px; border-bottom: 1px solid #54717a; }
.court-top > div { display: flex; gap: 3px; }
.court-top button, .court-bottom button { display: inline-grid; place-items: center; width: 44px; height: 44px; background: transparent; border: 1px solid transparent; border-radius: 5px; color: var(--paper); }
.court-top button[aria-pressed="true"], .court-top button:hover, .court-bottom button:hover:not(:disabled) { border-color: #789394; color: var(--signal); }
.court-bottom button:disabled { opacity: .38; }
.field { position: relative; overflow: hidden; }
.field canvas { border-radius: 0 !important; }
.start-sheet, .pause-sheet { position: absolute; inset-inline: 10px; bottom: 10px; max-height: calc(100% - 20px); overflow: auto; padding: 13px; background: var(--paper); color: var(--ink); border: 1px solid #d7b98a; border-radius: 8px; }
.start-sheet h2, .pause-sheet h2 { margin: 0; font-family: Rockwell, Georgia, serif; font-size: 1.6rem; font-weight: 700; line-height: 1; letter-spacing: -.035em; }
.start-sheet h2 + p { margin-top: 4px; }
.paper-mark { flex-shrink: 0; display: grid; place-content: center; grid-auto-flow: column; width: 50px; height: 42px; font: 700 .72rem/1 ui-monospace, monospace; color: #8b3c12; border: 2px solid #8b3c12; transform: rotate(-8deg); border-radius: 4px; }
.paper-mark span { margin-inline: 1px; }
.arcade [data-game-play], .pause-sheet button { min-height: 48px; width: 100%; background: var(--signal); color: var(--ink); border-radius: 5px; font: 800 1rem/1 "Avenir Next", "Segoe UI", sans-serif; }
.arcade [data-game-play]:hover, .pause-sheet button:hover { box-shadow: inset 0 0 0 100px #0001; }
.start-sheet button, .arcade [aria-label="Game over"] button { min-width: 44px; min-height: 44px; color: var(--ink); }
.start-sheet button, .start-sheet [role="region"] { border-radius: 5px; }
.pause-sheet p { margin: 7px 0 12px; }
.arcade [role="dialog"][aria-label="Game over"] { border-radius: 8px; }
.arcade .class-board { min-width: 0; padding: 13px; color: var(--ink); border: 1px solid #a99f86; border-radius: 8px; }
.arcade .class-board h2 { font-family: Rockwell, Georgia, serif; font-size: 1.16rem; }
.arcade .class-board button { min-height: 44px; }
.arcade .class-board h2 svg { color: #834014; }
@media (min-width: 760px) {
  .arcade { padding-inline: max(32px, env(safe-area-inset-left), env(safe-area-inset-right)); }
  .arcade-top { min-height: 69px; }
  .arcade main { grid-template-columns: minmax(0, 1fr) minmax(390px, 520px); grid-template-rows: auto 1fr; gap: 24px 44px; margin-top: 24px; align-items: start; }
  .arcade-intro { display: block; padding: 34px 0 6px; }
  .arcade-kicker { color: var(--signal); font: 700 .83rem/1 ui-monospace, monospace; }
  .arcade-intro h2 { color: var(--paper); margin: 12px 0; max-width: 9ch; font: 700 clamp(3.1rem, 6.4vw, 6rem)/.93 Rockwell, Georgia, serif; letter-spacing: -.06em; }
  .arcade-intro > p:last-child { max-width: 31ch; color: var(--muted-paper); }
  .court { grid-column: 2; grid-row: 1 / span 2; }
  .start-sheet, .pause-sheet { inset-inline: 19px; bottom: 19px; padding: 17px; }
  .arcade .class-board { grid-column: 1; max-width: 350px; }
}
`;

export const brickBreaker: DailyBuild = {
  id: "brick-breaker",
  day: 4,
  kind: "game",
  name: NAME,
  tagline: TAGLINE,
  files: {
    "src/App.tsx": APP,
    "src/styles.css": CSS,
    "src/play/Game.tsx": GAME,
    "src/play/desk.ts": ART,
    "src/play/identity.ts": IDENTITY,
    "src/lib/dataRules.json": "{ \"collections\": { " + SCORES_RULE_JSON + " } }\n",
  },
  kits: ["game-2d"],
  slots: [
    { key: "name", label: "Game name", default: NAME, prompt: "Change only GAME_NAME to the new arcade name. Keep the score storage key and title export stable.", files: ["src/play/identity.ts"] },
    { key: "papers", label: "What to break", default: "Exam papers", prompt: "Redraw the targets in drawPaper and update TARGETS, TARGET_LABEL and TARGET_SCORE_LABEL to match the new theme. Preserve card dimensions, row count, one- and two-hit distinctions, and the background.", files: ["src/play/desk.ts"] },
    { key: "accent", label: "Accent colour", default: "#f6a65f", prompt: "Change only --signal. Keep at least 4.5:1 contrast with the dark court and the dark text on the main button.", files: ["src/styles.css"] },
  ],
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
      { press: "Enter" },
      { expect: { role: "heading", name: "Break time" } },
      { click: { role: "button", name: "Mute sound" } },
      { click: { role: "button", name: "Resume" } },
      { expect: { role: "button", name: "Pause" } },
    ] },
  ],
  title: { from: "./play/identity", name: "GAME_NAME" },
};
