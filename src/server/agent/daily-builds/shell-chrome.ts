// The v2 shell every daily game shares (D200): a full-screen stage, an overlaid HUD, a designed title
// screen, pause, a game-over panel with the board, a leaderboard sheet and a difficulty picker.
// Generated code: no template literals inside, so String.raw stays safe.

export const CHROME = String.raw`import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pause, Trophy, Volume2, VolumeX, X } from "lucide-react";
import { GameMenu } from "../game/GameMenu";
import { GameOver } from "../game/GameOver";
import { Leaderboard, PostScore } from "../game/Leaderboard";
import { useLeaderboard } from "../game/leaderboard";
import { bestScore, saveBest } from "../game/storage";
import { isMuted, setMuted } from "../game/sound";
import { buzz, music, sound, type Song } from "./fx";
import { TitleArt } from "./title";
import { GAME_ID, GAME_NAME, TAGLINE, PLACE, HOW, SUBJECT, SUBJECT_LABEL, LEVELS, PAUSE_TITLE, POWER_UPS } from "./identity";

export type Screen = "menu" | "playing" | "paused" | "over";
const LEVEL_NAMES = ["Easy", "Medium", "Hard"];

function savedLevel() {
  try {
    const saved = window.localStorage.getItem("level:" + GAME_ID);
    return saved === "0" ? 0 : saved === "2" ? 2 : 1;
  } catch {
    return 1;
  }
}

export function useSession(song?: Song) {
  const [screen, setScreen] = useState<Screen>("menu");
  const [muted, setSound] = useState(isMuted);
  const [best, setBest] = useState(() => bestScore(GAME_ID));
  const [result, setResult] = useState({ score: 0, note: "", fresh: false });
  const [level, setLevelState] = useState(savedLevel);
  const active = useRef<Screen>("menu");

  function go(next: Screen) {
    active.current = next;
    setScreen(next);
    if (next === "playing" && song) music.play(song);
    else music.stop();
  }

  function finish(score: number, note: string) {
    if (active.current !== "playing" && active.current !== "paused") return;
    const previous = bestScore(GAME_ID);
    const fresh = score > 0 && score > previous;
    setResult({ score, note, fresh });
    saveBest(score, GAME_ID);
    if (fresh) { sound.fanfare(); buzz([30, 40, 60]); } else { sound.lose(); buzz(80); }
    go("over");
  }

  function start() {
    setBest(bestScore(GAME_ID));
    sound.select();
    go("playing");
  }

  function mute() {
    setMuted(!muted);
    setSound(!muted);
    if (muted) {
      sound.tap();
      if (active.current === "playing" && song) music.play(song);
    } else music.stop();
  }

  function setLevel(n: number) {
    setLevelState(n);
    try { window.localStorage.setItem("level:" + GAME_ID, String(n)); } catch { /* fine */ }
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
      music.stop();
    };
  }, []);

  return { screen, muted, best, result, level, active, go, start, finish, mute, setLevel };
}

export type Session = ReturnType<typeof useSession>;

function Confetti() {
  return <div className="confetti" aria-hidden>{Array.from({ length: 28 }, (_, i) => <i key={i} style={{
    left: ((i * 37) % 100) + "%", animationDelay: ((i % 7) * 0.09) + "s", transform: "rotate(" + (i * 47) + "deg)",
  }} />)}</div>;
}

export function Chrome({ session, start, children, score, status, arcade, abandon, hud }: {
  session: Session;
  start: () => void;
  children: ReactNode;
  score: number;
  status: string;
  arcade?: boolean;
  abandon?: () => void;
  /** Extra HUD chips from the game (lives, combo, turn). */
  hud?: ReactNode;
}) {
  const board = useLeaderboard();
  const { screen, muted, best, result, level, go, mute, setLevel } = session;
  const [sheet, setSheet] = useState(false);
  const playFocus = useRef<HTMLElement>(null);
  const resumeFocus = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (screen === "playing") playFocus.current?.focus({ preventScroll: true });
    if (screen === "paused") resumeFocus.current?.focus({ preventScroll: true });
    if (screen !== "menu") setSheet(false);
  }, [screen]);

  return <main className={"daily " + (arcade ? "arcade" : "tabletop")} data-screen={screen} data-game={GAME_ID}>
    <div className="backdrop" aria-hidden />
    <section className="stage" aria-label={GAME_NAME + " game"} tabIndex={-1} ref={playFocus}>
      {arcade || screen !== "menu" ? children : null}
    </section>
    <header className="hud">
      <div className="hud-score">
        <small>{screen === "menu" ? "Best" : "Score"}</small>
        <b key={screen === "menu" ? "best" : score} className={screen === "menu" ? "" : "bump"}>{(screen === "menu" ? best : score).toLocaleString()}</b>
      </div>
      {screen !== "menu" && hud && <div className="hud-chips">{hud}</div>}
      <div className="hud-buttons" onKeyDown={(event) => { if (event.key === " " || event.key === "Enter") event.stopPropagation(); }}>
        {screen === "playing" && <button type="button" aria-label="Pause" onClick={() => go("paused")}><Pause size={20} aria-hidden /></button>}
        <button type="button" aria-label={muted ? "Unmute sound" : "Mute sound"} onClick={mute}>
          {muted ? <VolumeX size={20} aria-hidden /> : <Volume2 size={20} aria-hidden />}
        </button>
      </div>
    </header>
    {arcade && <p className="status sr-only" aria-live="polite">{screen === "playing" ? status : ""}</p>}
    {screen === "menu" && <div className="title-screen">
      <div className="title-art" aria-hidden><TitleArt /></div>
      <div className="title-copy">
        <p className="kicker">{PLACE}</p>
        <h1 className="logo">{GAME_NAME}</h1>
        <p className="tagline">{TAGLINE}</p>
        <p className="subject"><span>{SUBJECT_LABEL}</span> {SUBJECT}</p>
      </div>
      <GameMenu className="title-menu" card={false} title={GAME_NAME} tagline={TAGLINE} best={best} howTo={HOW}
        powerUps={POWER_UPS} onPlay={start} wallet>
        {LEVELS && <fieldset className="levels">
          <legend>Opponent</legend>
          {LEVEL_NAMES.map((name, i) => <label key={name} data-on={level === i}>
            <input type="radio" name="level" checked={level === i} onChange={() => { setLevel(i); sound.tap(); }} />{name}
          </label>)}
        </fieldset>}
        <button type="button" className="sheet-open" onClick={() => setSheet(true)}><Trophy size={16} aria-hidden /> Leaderboard</button>
      </GameMenu>
    </div>}
    {screen === "paused" && <div className="scrim"><section className="pause-panel" aria-label="Pause menu">
      <h2>{PAUSE_TITLE}</h2>
      <p>{status || "Your place is saved for this round."}</p>
      <button type="button" className="primary" onClick={() => go("playing")} ref={resumeFocus}>Resume</button>
      {abandon && <button type="button" onClick={abandon}>{GAME_ID === "chess" ? "Resign" : "End session"}</button>}
    </section></div>}
    {screen === "over" && <div className="scrim over">
      {result.fresh && <Confetti />}
      <GameOver score={result.score} best={best} onAgain={start} shareText={"I scored " + result.score + " in " + GAME_NAME + "."}>
        {result.note && <p className="result-note">{result.note}</p>}
        <PostScore board={board} score={result.score} extra={result.note} />
        <Leaderboard className="rankings" board={board} title="Campus leaderboard" />
      </GameOver>
    </div>}
    {sheet && <div className="scrim" onClick={() => setSheet(false)}>
      <section className="sheet" role="dialog" aria-label="Campus leaderboard" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="sheet-close" aria-label="Close leaderboard" onClick={() => setSheet(false)} autoFocus><X size={18} aria-hidden /></button>
        <Leaderboard className="rankings" board={board} title="Campus leaderboard" />
      </section>
    </div>}
  </main>;
}
`;

export const ARCADE = String.raw`import { useEffect, useRef, useState } from "react";
import { GameCanvas, type Frame } from "./game/GameCanvas";
import { declareGame, probe, spawned } from "./game/probe";
import { Chrome, useSession } from "./play/chrome";
import { Fx } from "./play/fx";
import { GAME_NAME, HOW } from "./play/identity";
import { WIDTH, HEIGHT, catalogue, fresh, step, draw, hud, song } from "./play/engine";

declareGame({ style: "action", ...catalogue });

function readAccent() {
  const root = document.querySelector(".daily");
  return root ? getComputedStyle(root).getPropertyValue("--signal").trim() || "#ffd179" : "#ffd179";
}

type View = { score: number; detail: string; chips: string; powers: { id: string; name: string; color: string; icon: string; left: string }[] };
const FIRST: View = { score: 0, detail: HOW[0], chips: "", powers: [] };

export default function App() {
  const session = useSession(song);
  const run = useRef<ReturnType<typeof fresh>>(fresh());
  const fx = useRef(new Fx());
  const accent = useRef("#ffd179");
  const idle = useRef(0);
  const [view, setView] = useState<View>(FIRST);
  const shown = useRef(view);

  useEffect(() => { accent.current = readAccent(); }, []);

  function start() {
    run.current = fresh();
    fx.current.reset();
    accent.current = readAccent();
    shown.current = FIRST;
    setView(shown.current);
    session.start();
  }

  function frame({ ctx, input, dt }: Frame) {
    const game = run.current;
    if (session.active.current !== "playing") return;
    game.t += dt;
    step(game, input, dt, fx.current, (kind: string) => spawned(kind));
    fx.current.update(dt);
    const score = Math.floor(game.score);
    const chips = hud(game);
    // Whole seconds only, so a power-up redraws its chip once a second, not every frame.
    const powers = game.powers.map(({ id, name, color, icon, left }) => ({ id, name, color, icon, left: left === Infinity ? "" : String(Math.ceil(left)) }));
    const before = shown.current;
    const same = before.powers.length === powers.length && powers.every((p, i) => p.id === before.powers[i].id && p.left === before.powers[i].left);
    if (before.score !== score || before.detail !== game.detail || before.chips !== chips || !same) {
      shown.current = { score, detail: game.detail, chips, powers: same ? before.powers : powers };
      setView(shown.current);
    }
    probe(score, game.x, game.y, game.speed);
    fx.current.begin(ctx);
    draw(ctx, game, accent.current, game.t);
    fx.current.end(ctx, WIDTH, HEIGHT);
    if (game.over) session.finish(score, game.over);
  }

  function idleFrame({ ctx, dt }: Frame) {
    idle.current += dt;
    fx.current.update(dt);
    fx.current.begin(ctx);
    draw(ctx, run.current, accent.current, idle.current);
    fx.current.end(ctx, WIDTH, HEIGHT);
  }

  const aspect = (WIDTH / HEIGHT).toFixed(4);
  return <Chrome session={session} start={start} score={view.score} status={view.detail} arcade
    hud={<>
      {view.chips && <span className="chip">{view.chips}</span>}
      {view.powers.map((p) => <span key={p.id} className="chip power" title={p.name}>
        <svg viewBox="0 0 24 24" width="16" height="16" style={{ background: p.color }} aria-hidden><path d={p.icon} fill="#fff" fillRule="evenodd" /></svg>
        <span className="sr-only">{p.name}</span>{p.left && p.left + "s"}
      </span>)}
    </>}
    abandon={() => session.finish(view.score, "Run ended · " + view.detail)}>
    <GameCanvas width={WIDTH} height={HEIGHT} label={GAME_NAME} controls={[]} maxHeight="100svh"
      className="screen" style={{ maxWidth: "min(100vw, calc(100svh * " + aspect + "))" }}
      paused={session.screen !== "playing"} onFrame={frame} onIdleFrame={idleFrame} />
  </Chrome>;
}
`;

export const BOARD = String.raw`import { useEffect, useRef, useState } from "react";
import { declareGame, moved, probe, round } from "./game/probe";
import { buzz, sound } from "./play/fx";
import { Chrome, useSession } from "./play/chrome";
import { Board, fresh, song, type State } from "./play/engine";
import { GAME_ID } from "./play/identity";

declareGame({ style: __STYLE__, controls: ["buttons"] });

export default function App() {
  const session = useSession(song);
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
    const gained = next.score - latest.current.score;
    // Small gains (a first look at a card, a letter in place) only tick; real points ring the coin.
    if (input) {
      moved();
      if (gained >= 5) { sound.coin(); buzz(15); } else sound.tap();
    } else if (gained >= 5) sound.coin();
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

  return <Chrome session={session} start={start} score={state?.score ?? 0} status={state?.detail ?? ""} abandon={abandon}>
    {state && <Board state={state} update={update} level={session.level} />}
  </Chrome>;
}
`;
