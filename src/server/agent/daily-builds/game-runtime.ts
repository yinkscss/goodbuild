import { SCORES_RULE_JSON } from "../kits/game-2d";
import type { DailyBuild } from "./types";

type Art = {
  colors: [background: string, paper: string, ink: string, muted: string, accent: string];
  font: string;
  shape: string;
  layout: "split" | "center" | "reversed" | "wide";
  css: string;
};

type GameSpec = {
  id: string;
  day: DailyBuild["day"];
  name: string;
  tagline: string;
  place: string;
  how: [string, string, string];
  subject: { label: string; value: string; prompt: string };
  cover?: [string, string, string];
  art: Art;
  engine: string;
  extraFiles?: DailyBuild["files"];
} & ({ mode: "arcade" } | { mode: "board"; style: "puzzle" | "turns" });

const IDENTITY = "src/play/identity.ts";
const CSS_PATH = "src/styles.css";

export function createGame(spec: GameSpec): DailyBuild {
  const { id, day, name, tagline, place, how, subject, cover, art } = spec;
  const [background, paper, ink, muted, accent] = art.colors;
  return {
    id, day, kind: "game", name, tagline, kits: ["game-2d"],
    title: { from: "./play/identity", name: "GAME_NAME" },
    files: {
      "src/App.tsx": spec.mode === "arcade" ? ARCADE : BOARD.replace("__STYLE__", JSON.stringify(spec.style)),
      [IDENTITY]: [
        ["GAME_NAME", name], ["TAGLINE", tagline], ["PLACE", place], ["HOW", how],
        ["SUBJECT", subject.value], ["COVER", cover ?? []], ["GAME_ID", id], ["LAYOUT", art.layout],
      ].map(([key, value]) => "export const " + key + (key === "GAME_ID" ? ": string" : "") + " = " + JSON.stringify(value) + ";").join("\n") + "\n",
      [CSS_PATH]: `body { background: ${background}; }
.daily {
  --surface: ${background};
  --paper: ${paper};
  --ink: ${ink};
  --muted: ${muted};
  --signal: ${accent};
  --heading: ${art.font};
  --shape: ${art.shape};
}
` + BASE_CSS + art.css,
      "src/play/chrome.tsx": CHROME,
      "src/play/random.ts": RANDOM,
      [spec.mode === "arcade" ? "src/play/engine.ts" : "src/play/engine.tsx"]: spec.engine,
      "src/lib/dataRules.json": '{ "collections": { ' + SCORES_RULE_JSON + " } }\n",
      ...(spec.mode === "arcade" ? { "src/play/arcade.ts": ARCADE_TYPES } : {}),
      ...spec.extraFiles,
    },
    slots: [
      { key: "name", label: "Game name", default: name, prompt: "Set GAME_NAME to the requested title. Preserve GAME_ID so scores stay attached.", files: [IDENTITY] },
      { key: "theme", label: subject.label, default: subject.value, prompt: subject.prompt, files: [IDENTITY] },
      { key: "accent", label: "Accent colour", default: accent, prompt: "Edit only --signal. Keep at least 4.5:1 contrast for the dark ink on that colour and preserve all game-state colours.", files: [CSS_PATH] },
    ],
    acceptance: [
      { name: "Open the rules from the title screen", needs: "local", steps: [
        { expect: { role: "button", name: "Play" } },
        { click: { role: "button", name: "How to play" } },
        { expect: { role: "region", name: "How to play" } },
        { expect: { text: how[0] } },
      ] },
      { name: "Play, pause by keyboard, mute and resume", needs: "local", steps: [
        { click: { role: "button", name: "Play" } },
        { expect: { role: "button", name: "Pause" } },
        { press: "Escape" },
        { expect: { role: "heading", name: "Paused" } },
        { click: { role: "button", name: "Mute sound" } },
        { expect: { role: "button", name: "Unmute sound" } },
        { click: { role: "button", name: "Resume" } },
        { expect: { role: "button", name: "Pause" } },
      ] },
    ],
  };
}

const RANDOM = String.raw`import { checkSeed } from "../game/probe";

export function randomSource() {
  const seed = checkSeed();
  if (seed === undefined) return Math.random;
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function shuffled<T>(values: readonly T[], random = randomSource()): T[] {
  const copy = [...values];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
`;

const CHROME = String.raw`import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pause, Volume2, VolumeX } from "lucide-react";
import { GameMenu } from "../game/GameMenu";
import { GameOver } from "../game/GameOver";
import { Leaderboard, PostScore } from "../game/Leaderboard";
import { useLeaderboard } from "../game/leaderboard";
import { bestScore, saveBest } from "../game/storage";
import { isMuted, setMuted, sfx } from "../game/sound";
import { GAME_ID, GAME_NAME, TAGLINE, PLACE, HOW, COVER, LAYOUT } from "./identity";

export type Screen = "menu" | "playing" | "paused" | "over";

export function useSession() {
  const [screen, setScreen] = useState<Screen>("menu");
  const [muted, setSound] = useState(isMuted);
  const [best, setBest] = useState(() => bestScore(GAME_ID));
  const [result, setResult] = useState({ score: 0, note: "" });
  const active = useRef<Screen>("menu");

  function go(next: Screen) {
    active.current = next;
    setScreen(next);
  }

  function finish(score: number, note: string) {
    if (active.current !== "playing" && active.current !== "paused") return;
    setResult({ score, note });
    saveBest(score, GAME_ID);
    sfx.lose();
    go("over");
  }

  function start() {
    setBest(bestScore(GAME_ID));
    sfx.tap();
    go("playing");
  }

  function mute() {
    setMuted(!muted);
    setSound(!muted);
    if (muted) sfx.tap();
  }

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.repeat && active.current === "playing") {
        event.preventDefault();
        go("paused");
      }
    };
    const hidden = () => { if (document.hidden && active.current === "playing") go("paused"); };
    window.addEventListener("keydown", key);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("keydown", key);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, []);

  return { screen, muted, best, result, active, go, start, finish, mute };
}

export type Session = ReturnType<typeof useSession>;

export function Chrome({ session, start, children, preview, score, status, arcade, abandon }: {
  session: Session;
  start: () => void;
  children: ReactNode;
  preview?: ReactNode;
  score: number;
  status: string;
  arcade?: boolean;
  abandon?: () => void;
}) {
  const board = useLeaderboard();
  const { screen, muted, best, result, go, mute } = session;
  const playFocus = useRef<HTMLDivElement>(null);
  const resumeFocus = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (screen === "playing") playFocus.current?.focus({ preventScroll: true });
    if (screen === "paused") resumeFocus.current?.focus({ preventScroll: true });
  }, [screen]);

  return <main className={"daily " + (arcade ? "arcade" : "tabletop")} data-layout={LAYOUT}>
    <div className="game-layout">
      <header className="identity">
        <p>{PLACE}</p>
        <h1>{GAME_NAME}</h1>
        <span>{TAGLINE}</span>
      </header>
      <section className="cabinet" aria-label={GAME_NAME + " game"}>
        <div className="toolbar">
          <span className="readout">{screen === "menu" ? (best > 0 ? "Best " + best : "First session") : "Score " + score.toLocaleString()}</span>
          <div onKeyDown={(event) => { if (event.key === " " || event.key === "Enter") event.stopPropagation(); }}>
            {screen === "playing" && <button type="button" aria-label="Pause" onClick={() => go("paused")}><Pause size={18} aria-hidden /></button>}
            <button type="button" aria-label={muted ? "Unmute sound" : "Mute sound"} onClick={mute}>
              {muted ? <VolumeX size={18} aria-hidden /> : <Volume2 size={18} aria-hidden />}
            </button>
          </div>
        </div>
        <div className="stage" data-state={screen} tabIndex={-1} ref={playFocus} aria-label="Game controls">
          {arcade ? children : screen === "playing" ? children : null}
          {!arcade && screen === "menu" && (preview ?? <div className="cover" aria-hidden="true">{COVER.map((mark, index) => <span key={index}>{mark}</span>)}</div>)}
          {screen === "menu" && <GameMenu className="title-menu" card={false} title={GAME_NAME} tagline={TAGLINE}
            best={best} howTo={HOW} onPlay={start} wallet />}
          {screen === "paused" && <section className="pause-panel" aria-label="Pause menu">
            <h2>Paused</h2>
            <p>{status || "Your place is saved for this round."}</p>
            <button type="button" onClick={() => go("playing")} ref={resumeFocus}>Resume</button>
            {abandon && <button type="button" onClick={abandon}>{GAME_ID === "chess" ? "Resign" : "End session"}</button>}
          </section>}
          {screen === "over" && <GameOver score={result.score} best={best} onAgain={start}
            shareText={"I scored " + result.score + " in " + GAME_NAME + "."}>
            {result.note && <p className="result-note">{result.note}</p>}
            <PostScore board={board} score={result.score} extra={result.note} />
          </GameOver>}
        </div>
        {arcade && <p className="game-status">{status}</p>}
      </section>
      <Leaderboard className="rankings" board={board} title="Campus leaderboard" />
    </div>
  </main>;
}
`;

const ARCADE = String.raw`import { useEffect, useRef, useState } from "react";
import { GameCanvas, type Frame } from "./game/GameCanvas";
import { prefersReducedMotion } from "./game/extras";
import { Particles } from "./game/juice";
import { declareGame, probe, spawned } from "./game/probe";
import { sfx } from "./game/sound";
import { Chrome, useSession } from "./play/chrome";
import { GAME_NAME, HOW } from "./play/identity";
import { WIDTH, HEIGHT, controls, catalogue, fresh, step, draw } from "./play/engine";

declareGame({ style: "action", ...catalogue });

export default function App() {
  const session = useSession();
  const run = useRef<ReturnType<typeof fresh> | null>(null);
  const current = run.current ?? (run.current = fresh());
  const particles = useRef<Particles | null>(null);
  const flash = useRef({ text: "", until: 0 });
  const accent = useRef("#fff0a3");
  const quiet = useRef(false);
  const [hud, setHud] = useState({ score: 0, detail: HOW[0] });
  const shown = useRef(hud);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const refresh = () => { quiet.current = preference.matches; };
    refresh();
    const root = document.querySelector(".daily");
    if (root) accent.current = getComputedStyle(root).getPropertyValue("--signal").trim();
    preference.addEventListener("change", refresh);
    return () => preference.removeEventListener("change", refresh);
  }, []);

  function start() {
    run.current = fresh();
    particles.current = new Particles(48);
    flash.current = { text: "", until: 0 };
    accent.current = getComputedStyle(document.querySelector(".daily")!).getPropertyValue("--signal").trim();
    quiet.current = prefersReducedMotion();
    shown.current = { score: 0, detail: HOW[0] };
    setHud(shown.current);
    session.start();
  }

  function frame({ ctx, input, dt }: Frame) {
    const game = run.current!;
    if (session.active.current !== "playing") return;
    game.t += dt;
    step(game, input, dt, (note, x, y, kind) => {
      flash.current = { text: note, until: game.t + 0.75 };
      if (!quiet.current) particles.current?.burst(x, y, { count: 10, color: accent.current, speed: 95, life: 0.35 });
      if (kind === "hit") sfx.hit();
      else sfx.coin();
    }, (kind) => spawned(kind));
    const score = Math.floor(game.score);
    if (shown.current.score !== score || shown.current.detail !== game.detail) {
      shown.current = { score, detail: game.detail };
      setHud(shown.current);
    }
    probe(score, game.x, game.y, game.speed);
    draw(ctx, game, accent.current);
    if (!quiet.current) {
      particles.current?.update(dt);
      particles.current?.draw(ctx);
    }
    if (flash.current.until > game.t) {
      ctx.save();
      ctx.font = "bold 16px system-ui";
      ctx.textAlign = "center";
      const label = flash.current.text;
      const w = ctx.measureText(label).width + 24;
      ctx.fillStyle = "#141a22";
      ctx.fillRect((WIDTH - w) / 2, 13, w, 30);
      ctx.fillStyle = "#fff";
      ctx.fillText(label, WIDTH / 2, 34);
      ctx.restore();
    }
    if (game.over) session.finish(score, game.over);
  }

  return <Chrome session={session} start={start} score={hud.score} status={hud.detail} arcade
    abandon={() => session.finish(hud.score, "Run ended · " + hud.detail)}>
    <GameCanvas width={WIDTH} height={HEIGHT} label={GAME_NAME} controls={controls}
      maxHeight="min(55svh, 490px)" paused={session.screen !== "playing"}
      onFrame={frame} onIdleFrame={({ ctx }) => draw(ctx, run.current ?? current, accent.current)} />
  </Chrome>;
}
`;

const BOARD = String.raw`import { useEffect, useRef, useState } from "react";
import { declareGame, moved, probe, round } from "./game/probe";
import { sfx } from "./game/sound";
import { Chrome, useSession } from "./play/chrome";
import { Board, fresh, type State } from "./play/engine";
import { GAME_ID } from "./play/identity";

declareGame({ style: __STYLE__, controls: ["buttons"] });

export default function App() {
  const session = useSession();
  const latest = useRef<State | null>(null);
  const [state, setState] = useState<State | null>(null);

  function start() {
    const next = fresh();
    latest.current = next;
    setState(next);
    round(true);
    probe(0);
    session.start();
  }

  function finish(score: number, note: string) {
    round(false);
    session.finish(score, note);
  }

  function update(next: State, input = true) {
    if (session.active.current !== "playing" || !latest.current || latest.current === next) return;
    if (input) {
      moved();
      if (next.score > latest.current.score) sfx.coin();
      else sfx.tap();
    } else if (next.score > latest.current.score) sfx.coin();
    latest.current = next;
    setState(next);
    probe(next.score);
    if (next.over) finish(next.score, next.over);
  }

  function abandon() {
    if (!latest.current) return;
    finish(latest.current.score, GAME_ID === "chess" ? "You resigned the game." : "Session ended.");
  }

  useEffect(() => () => round(false), []);

  return <Chrome session={session} start={start} score={state?.score ?? 0} status={state?.detail ?? ""}
    abandon={abandon}>
    {state && <Board state={state} update={update} />}
  </Chrome>;
}
`;

const BASE_CSS = String.raw`
.daily, .daily * { box-sizing: border-box; }
.daily {
  --color-primary: var(--signal);
  --color-primary-foreground: var(--ink);
  --color-foreground: var(--ink);
  --color-muted-foreground: var(--muted);
  --color-accent: var(--muted);
  --color-card: var(--paper);
  --color-muted: color-mix(in srgb, var(--paper) 91%, var(--ink));
  --color-border: color-mix(in srgb, var(--paper) 70%, var(--ink));
  --color-ring: var(--muted);
  min-height: 100svh;
  color: var(--ink);
  padding: max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) 54px max(12px, env(safe-area-inset-left));
  font: 500 15px/1.4 system-ui, sans-serif;
}
.daily button, .daily input { min-height: 44px; }
.daily button:not(:disabled) { cursor: pointer; }
.daily button:focus-visible, .daily a:focus-visible, .daily input:focus-visible { outline: 3px solid currentColor; outline-offset: -4px; }
.game-layout { display: grid; gap: 10px; max-width: 1060px; margin-inline: auto; }
.identity, .cabinet, .daily .rankings { background: var(--paper); border-radius: var(--shape); min-width: 0; }
.identity { padding: 10px 14px; }
.identity p { margin: 0 0 2px; color: var(--muted); font-size: .76rem; font-weight: 800; }
.identity h1 { margin: 0; font: 800 clamp(1.5rem, 7vw, 2.7rem)/.96 var(--heading); letter-spacing: -.04em; overflow-wrap: anywhere; }
.identity > span { display: none; }
.cabinet { padding: 7px; }
.toolbar { display: flex; justify-content: space-between; align-items: center; gap: 6px; padding: 0 3px 5px 8px; }
.toolbar > div { display: flex; gap: 4px; }
.toolbar button { display: grid; min-width: 44px; place-items: center; border: 1px solid var(--color-border); border-radius: var(--shape); background: var(--paper); color: var(--ink); }
.readout { font: 800 .78rem/1.2 ui-monospace, monospace; }
.stage { position: relative; outline: 0; min-height: 322px; isolation: isolate; }
.stage[data-state="paused"], .stage[data-state="over"] { background: var(--color-muted); }
.stage canvas { border-radius: calc(var(--shape) / 2); margin-inline: auto; }
.game-status { padding: 6px 8px 0; margin: 0; color: var(--muted); font-size: .78rem; font-weight: 700; min-height: 26px; }
.title-menu, .pause-panel {
  position: absolute; inset: auto 8px 8px; z-index: 2; background: var(--paper);
  color: var(--ink); padding: 12px; border: 1px solid var(--color-border); border-radius: var(--shape);
}
.title-menu h2, .pause-panel h2, .rankings h2 { margin: 0; font-family: var(--heading); font-weight: 800; }
.title-menu h2 { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); overflow: hidden; }
.title-menu h2 + p { font-size: .94rem; font-weight: 650; }
.title-menu [data-game-play], .pause-panel button:first-of-type, .board-action {
  background: var(--signal); color: var(--ink); font-weight: 800; border-radius: var(--shape);
}
.title-menu button, .title-menu [role="region"] { border-radius: var(--shape); }
.title-menu [role="region"] { max-height: 132px; }
.pause-panel { top: 50%; bottom: auto; transform: translateY(-50%); }
.pause-panel h2 { font-size: 1.65rem; }
.pause-panel p { margin: 4px 0 12px; }
.pause-panel button { display: block; width: 100%; margin-top: 4px; }
.daily [aria-label="Game over"] { background: var(--paper); z-index: 3; border-radius: var(--shape); }
.result-note { margin: 0 0 8px; font-size: .81rem; font-weight: 750; }
.daily .rankings { padding: 12px; }
.rankings h2 { font-size: 1.08rem; }
.rankings h2 svg { color: var(--muted); }
.cover { min-height: 322px; padding: 10px; display: flex; gap: 8px; align-items: flex-start; justify-content: center; overflow: hidden; background: var(--color-muted); border-radius: var(--shape); }
.cover span {
  display: grid; place-items: center; width: clamp(55px, 19vw, 108px); aspect-ratio: 1;
  background: var(--signal); color: var(--ink); border: 2px solid var(--ink); border-radius: var(--shape);
  font: 800 clamp(1.55rem, 7vw, 3rem)/1 var(--heading); letter-spacing: -.05em;
}
.cover span:nth-child(2) { margin-top: 15px; }
.cover span:nth-child(3) { margin-top: 28px; }
.board-shell { position: relative; display: grid; gap: 8px; padding: 7px; }
.board-shell h2, .board-shell p { margin: 0; }
.board-shell h2 { font: 800 clamp(1.18rem, 4vw, 1.65rem)/1.08 var(--heading); }
.board-info { color: var(--muted); font-size: .83rem; font-weight: 750; min-height: 1.3em; }
.board-shell button { border: 1px solid var(--color-border); }
.board-shell button:disabled { cursor: default; }
.board-action { padding-inline: 10px; }
.board-options { display: grid; gap: 6px; }
.board-options button { text-align: left; padding: 7px 10px; background: var(--paper); border-radius: var(--shape); color: var(--ink); font-weight: 700; }
.board-options button:not(:disabled):hover { background: var(--color-muted); }
.board-options button[data-correct="true"] { background: var(--signal); color: var(--ink); }
@media (prefers-reduced-motion: no-preference) {
  .board-shell button:not(:disabled), .toolbar button { transition: background-color 120ms, color 120ms; }
}
@media (min-width: 740px) {
  .daily { padding: 28px 24px 54px; }
  .game-layout { grid-template-columns: minmax(235px, .8fr) minmax(375px, 1.2fr); grid-template-rows: max-content 1fr; gap: 16px 26px; align-items: start; }
  .identity { padding: 25px; }
  .identity h1 { font-size: clamp(2.3rem, 4.5vw, 4.6rem); margin-block: 12px; text-wrap: balance; }
  .identity > span { display: block; max-width: 34ch; }
  .cabinet { grid-area: 1 / 2 / 3 / 3; padding: 10px; }
  .rankings { grid-area: 2 / 1 / 3 / 2; }
  .stage { min-height: 400px; }
  .cover { min-height: 400px; padding: 23px; }
  .title-menu { padding: 16px; inset-inline: 13px; bottom: 13px; }
  [data-layout="reversed"] .game-layout { grid-template-columns: minmax(375px, 1.2fr) minmax(235px, .8fr); }
  [data-layout="reversed"] .cabinet { grid-area: 1 / 1 / 3 / 2; }
  [data-layout="reversed"] .rankings { grid-area: 2 / 2 / 3 / 3; }
  [data-layout="center"] .game-layout { max-width: 855px; grid-template-columns: minmax(0, 1fr) minmax(195px, .43fr); grid-template-rows: auto auto; align-items: start; }
  [data-layout="center"] .identity { grid-area: 1 / 1; }
  [data-layout="center"] .cabinet { grid-area: 2 / 1 / 3 / 3; width: min(100%, 650px); justify-self: center; }
  [data-layout="center"] .identity h1 { margin-block: 4px; }
  [data-layout="center"] .identity > span { max-width: none; }
  [data-layout="center"] .rankings { grid-area: 1 / 2; }
  [data-layout="wide"] .game-layout { grid-template-columns: 1fr minmax(230px, .42fr); grid-template-rows: auto auto; }
  [data-layout="wide"] .identity { grid-area: 1 / 1 / 2 / 3; display: grid; grid-template-columns: auto 1fr; align-items: end; column-gap: 24px; }
  [data-layout="wide"] .identity p { grid-column: 1 / 3; }
  [data-layout="wide"] .identity h1 { margin-bottom: 0; }
  [data-layout="wide"] .cabinet { grid-area: 2 / 1; }
  [data-layout="wide"] .rankings { grid-area: 2 / 2; }
  .arcade[data-layout="wide"] .stage[data-state="menu"] { display: grid; grid-template-columns: minmax(0, 1fr) minmax(190px, .7fr); align-items: center; gap: 12px; }
  .arcade[data-layout="wide"] .stage[data-state="menu"] .title-menu { position: relative; inset: auto; }
  .tabletop[data-layout="wide"] .cover { justify-content: flex-start; }
}
@media (min-width:740px) and (max-width:920px) {
  .arcade[data-layout="wide"] .stage[data-state="menu"] { display: block; }
  .arcade[data-layout="wide"] .stage[data-state="menu"] .title-menu { position: absolute; inset: auto 13px 13px; }
}
`;

const ARCADE_TYPES = String.raw`export type { GameInput, ControlButton } from "../game/GameCanvas";
export type { GameCatalogue } from "../game/probe";

export type Feedback = (message: string, x: number, y: number, kind?: "hit") => void;

export function run(x: number, y: number, detail: string) {
  return { x, y, t: 0, speed: 0, score: 0, detail, over: "" };
}

export function box(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

export function label(ctx: CanvasRenderingContext2D, text: string, color: string, x: number, y: number, font: string) {
  ctx.fillStyle = color;
  ctx.font = font;
  ctx.fillText(text, x, y);
}
`;
