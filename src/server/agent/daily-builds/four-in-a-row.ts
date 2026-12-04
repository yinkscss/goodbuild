import { createGame } from "./game-runtime";

/** The computer opponent, kept in its own module so tests load it as published (D200). */
export const FOUR_AI = String.raw`export type Cols = number[][];
const W = 7;
const H = 6;
const ORDER = [3, 2, 4, 1, 5, 0, 6];
const WIN = 1000000;

// Every line of four on the board, as cell indexes (column * 6 + row).
const WINDOWS: number[][] = [];
for (let c = 0; c < W; c++) for (let r = 0; r < H; r++) {
  for (const [dc, dr] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const ec = c + dc * 3, er = r + dr * 3;
    if (ec < 0 || ec >= W || er < 0 || er >= H) continue;
    WINDOWS.push([0, 1, 2, 3].map((i) => (c + dc * i) * H + r + dr * i));
  }
}
const LINE = [0, 1, 8, 60, 0];

type Grid = { cells: Int8Array; heights: Int8Array };

function grid(cols: Cols): Grid {
  const cells = new Int8Array(W * H);
  const heights = new Int8Array(W);
  cols.forEach((col, c) => { col.forEach((p, r) => { cells[c * H + r] = p; }); heights[c] = col.length; });
  return { cells, heights };
}

function fours(cells: Int8Array, c: number, r: number, p: number) {
  for (const [dc, dr] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    let n = 1;
    for (const s of [-1, 1]) for (let i = 1; i < 4; i++) {
      const x = c + dc * i * s, y = r + dr * i * s;
      if (x < 0 || x >= W || y < 0 || y >= H || cells[x * H + y] !== p) break;
      n++;
    }
    if (n >= 4) return true;
  }
  return false;
}

/** Positive is good for player p. */
function evaluate(cells: Int8Array, p: number) {
  let score = 0;
  for (const w of WINDOWS) {
    let mine = 0, theirs = 0;
    for (const i of w) {
      const v = cells[i];
      if (v === p) mine++;
      else if (v) theirs++;
    }
    if (!theirs) score += LINE[mine];
    else if (!mine) score -= LINE[theirs] * 1.15;
  }
  for (let r = 0; r < H; r++) {
    const v = cells[3 * H + r];
    if (v) score += v === p ? 4 : -4;
  }
  return score;
}

type Search = { nodes: number; deadline: number; stopped: boolean };

function negamax(g: Grid, depth: number, alpha: number, beta: number, p: number, s: Search): number {
  s.nodes++;
  if ((s.nodes & 2047) === 0 && performance.now() > s.deadline) s.stopped = true;
  if (s.stopped) return 0;
  let any = false;
  for (const c of ORDER) {
    const r = g.heights[c];
    if (r >= H) continue;
    any = true;
    g.cells[c * H + r] = p;
    const won = fours(g.cells, c, r, p);
    g.cells[c * H + r] = 0;
    if (won) return WIN + depth;
  }
  if (!any) return 0;
  if (depth === 0) return evaluate(g.cells, p);
  let best = -Infinity;
  for (const c of ORDER) {
    const r = g.heights[c];
    if (r >= H) continue;
    g.cells[c * H + r] = p;
    g.heights[c]++;
    const score = -negamax(g, depth - 1, -beta, -alpha, 3 - p, s);
    g.heights[c]--;
    g.cells[c * H + r] = 0;
    if (s.stopped) return 0;
    if (score > best) best = score;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

export type Choice = { col: number; depth: number; nodes: number; ms: number };

/**
 * The best column for player p (2 is the computer). Iterative deepening: each finished depth gives a
 * move; the search stops at maxDepth or when the time budget runs out, keeping the last finished depth.
 */
export function bestMove(cols: Cols, maxDepth: number, budgetMs = Infinity, p = 2): Choice {
  const started = performance.now();
  const g = grid(cols);
  const legal = ORDER.filter((c) => g.heights[c] < H);
  if (!legal.length) return { col: -1, depth: 0, nodes: 0, ms: 0 };
  for (const c of legal) {
    g.cells[c * H + g.heights[c]] = p;
    const won = fours(g.cells, c, g.heights[c], p);
    g.cells[c * H + g.heights[c]] = 0;
    if (won) return { col: c, depth: 1, nodes: legal.length, ms: performance.now() - started };
  }
  const s: Search = { nodes: 0, deadline: started + budgetMs, stopped: false };
  let order = legal;
  let choice = legal[0];
  let reached = 0;
  for (let depth = 1; depth <= maxDepth; depth++) {
    let best = -Infinity, pick = order[0];
    let alpha = -Infinity;
    const scores = new Map<number, number>();
    for (const c of order) {
      const r = g.heights[c];
      g.cells[c * H + r] = p;
      g.heights[c]++;
      const score = -negamax(g, depth - 1, -Infinity, -alpha, 3 - p, s);
      g.heights[c]--;
      g.cells[c * H + r] = 0;
      if (s.stopped) break;
      scores.set(c, score);
      if (score > best) { best = score; pick = c; }
      if (best > alpha) alpha = best;
    }
    if (s.stopped && depth > 1) break;
    choice = pick;
    reached = depth;
    order = [...order].sort((a, b) => (scores.get(b) ?? -Infinity) - (scores.get(a) ?? -Infinity));
    if (best >= WIN || depth >= 42) break;
  }
  return { col: choice, depth: reached, nodes: s.nodes, ms: performance.now() - started };
}

/** Easy slips, Medium reads five moves, Hard deepens until about 450 ms (at least depth 8 on a phone). */
export const LEVEL_SEARCH = [
  { depth: 2, budget: Infinity, slip: 0.4 },
  { depth: 5, budget: Infinity, slip: 0 },
  { depth: 20, budget: 450, slip: 0 },
];

export function rivalMove(cols: Cols, depth: number, budgetMs = Infinity) {
  return bestMove(cols, depth, budgetMs).col;
}

export function levelMove(cols: Cols, level: number, random = Math.random) {
  const setting = LEVEL_SEARCH[level] ?? LEVEL_SEARCH[1];
  const open = cols.flatMap((col, c) => col.length < H ? [c] : []);
  const choice = bestMove(cols, setting.depth, setting.budget);
  if (setting.slip && random() < setting.slip && choice.depth > 1) return open[Math.floor(random() * open.length)];
  return choice.col;
}
`;

const TITLE = String.raw`export function TitleArt() {
  const cells = [[0, 0, 1], [0, 2, 2], [1, 1, 1], [1, 2, 1], [2, 0, 2], [2, 1, 2], [2, 2, 1], [3, 2, 2]];
  return <svg viewBox="0 0 320 270" role="img" aria-label="">
    <defs>
      <radialGradient id="lantern" r="55%"><stop offset="0" stopColor="#ffd98a" stopOpacity=".55" /><stop offset="1" stopColor="#ffd98a" stopOpacity="0" /></radialGradient>
      <radialGradient id="gold" cx="35%" cy="30%" r="75%"><stop offset="0" stopColor="#fff2b8" /><stop offset=".5" stopColor="var(--signal)" /><stop offset="1" stopColor="#a8700a" /></radialGradient>
      <radialGradient id="coral" cx="35%" cy="30%" r="75%"><stop offset="0" stopColor="#ffc2c4" /><stop offset=".5" stopColor="#ff5a64" /><stop offset="1" stopColor="#9c1d33" /></radialGradient>
    </defs>
    <circle cx="250" cy="60" r="90" fill="url(#lantern)" />
    <path d="M250 0v28" stroke="#0b0f26" strokeWidth="3" />
    <rect x="234" y="28" width="32" height="44" rx="10" fill="#ffcf6b" stroke="#6b3a12" strokeWidth="4" />
    <rect x="40" y="74" width="214" height="176" rx="18" fill="#1f5f7a" stroke="#123a4d" strokeWidth="6" transform="rotate(-6 147 162)" />
    <g transform="rotate(-6 147 162)">
      {Array.from({ length: 12 }, (_, i) => <circle key={i} cx={78 + (i % 4) * 46} cy={112 + Math.floor(i / 4) * 50} r="18" fill="#0b1030" />)}
      {cells.map(([c, r, p], i) => <circle key={i} cx={78 + c * 46} cy={112 + r * 50} r="18" fill={p === 1 ? "url(#gold)" : "url(#coral)"} />)}
    </g>
    <circle cx="282" cy="196" r="24" fill="url(#gold)" />
    <circle cx="282" cy="196" r="15" fill="none" stroke="#a8700a" strokeOpacity=".5" strokeWidth="3" />
  </svg>;
}
`;

const ENGINE = String.raw`import { useEffect, useState } from "react";
import { buzz, sound, type Song } from "./fx";
import { SUBJECT } from "./identity";
import { levelMove } from "./ai";

export const song: Song = {
  bpm: 92, root: 50, scale: [0, 3, 5, 7, 10],
  bass: [0, null, null, null, 0, null, 2, null, 3, null, null, null, 2, null, 1, null],
  lead: [null, null, null, null, 7, null, null, 6, null, null, 5, null, null, null, null, null, null, null, null, null, 6, null, 7, null, 9, null, null, 7, null, null, null, null],
  drums: "k---h---s---h-h-", bassWave: "sine", leadWave: "triangle", volume: 0.8,
};

type Counter = 0 | 1 | 2;
type Slots = Counter[][];
const rays = [[1, 0], [0, 1], [1, 1], [1, -1]];
const startBoard = (): Slots => Array.from({ length: 7 }, () => []);
const safe = (x: number, y: number) => x >= 0 && x < 7 && y >= 0 && y < 6;
const WIN_POINTS = [40, 60, 90];

function four(b: Slots, col: number) {
  const row = b[col].length - 1;
  const player = b[col][row];
  for (const [dx, dy] of rays) {
    const group = [[col, row]];
    for (const sign of [-1, 1]) for (let i = 1; i < 4; i++) {
      const x = col + dx * i * sign, y = row + dy * i * sign;
      if (!safe(x, y) || b[x][y] !== player) break;
      group.push([x, y]);
    }
    if (group.length >= 4) return group.map(([x, y]) => x + ":" + y);
  }
  return [];
}

export function fresh() {
  return { board: startBoard(), seat: 1, wins: 0, losses: 0, score: 0, detail: "Your turn · gold counters",
    winner: 0, line: [] as string[], over: "", last: null as null | [number, number], turn: 1 as 1 | 2 };
}
export type State = ReturnType<typeof fresh>;
type Update = (next: State, input?: boolean) => void;

function place(state: State, col: number, player: 1 | 2, level: number): State {
  if (col < 0 || state.board[col].length === 6 || state.winner || state.turn !== player) return state;
  const board = state.board.map((c, i) => i === col ? [...c, player] : c);
  const line = four(board, col);
  const winner = line.length ? player : board.every((c) => c.length === 6) ? 3 : 0;
  const row = board[col].length - 1;
  const points = player === 1 ? 1 + Number(row > 0 && board[col][row - 1] === 1) : 0;
  const score = state.score + points + (winner === 1 ? WIN_POINTS[level] ?? 60 : winner === 3 ? 15 : 0);
  const wins = state.wins + Number(winner === 1);
  const losses = state.losses + Number(winner === 2);
  const detail = winner === 1 ? "Four in a row! You take board " + state.seat + "."
    : winner === 2 ? SUBJECT + " takes board " + state.seat + "."
    : winner === 3 ? "The board is full. Draw."
    : player === 1 ? SUBJECT + " is thinking…" : "Your turn · gold counters";
  return { ...state, board, line, winner, wins, losses, score, detail, last: [col, player], turn: player === 1 ? 2 : 1,
    over: winner && state.seat === 3 ? wins + " of 3 boards won." : "" };
}

function nextBoard(state: State): State {
  // The rival opens the second board, so every set has both openings.
  const rivalOpens = state.seat === 1;
  return { ...fresh(), seat: state.seat + 1, score: state.score, wins: state.wins, losses: state.losses,
    turn: rivalOpens ? 2 : 1, detail: rivalOpens ? SUBJECT + " opens this board…" : "Your turn · gold counters" };
}

export function Board({ state, update, level }: { state: State; update: Update; level: number }) {
  const waiting = !state.winner && state.turn === 2;
  const [hover, setHover] = useState(-1);
  const play = (col: number) => { if (!waiting && !state.winner) update(place(state, col, 1, level)); };

  useEffect(() => {
    if (state.last) {
      sound.thud();
      buzz(10);
    }
    if (state.winner === 1) { sound.win(); buzz([20, 40, 20]); }
    if (state.winner === 2) sound.error();
  }, [state.last, state.winner]);

  useEffect(() => {
    if (!waiting) return;
    // A short pause so the move reads as a reply, then the search (a few hundred milliseconds at most).
    const timer = setTimeout(() => update(place(state, levelMove(state.board, level), 2, level), false), 420);
    return () => clearTimeout(timer);
  }, [state, waiting, update, level]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (!event.altKey && !event.ctrlKey && !event.metaKey && /^[1-7]$/.test(event.key)) play(Number(event.key) - 1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const dropRow = (x: number) => state.board[x].length;
  return <div className="veranda board-shell" data-game-area>
    <div className="seats" aria-hidden>
      <div className="seat" data-turn={!state.winner && state.turn === 1}><i className="disc" data-disc="1" /> You <b>{state.wins}</b></div>
      <div className="round">Board {state.seat}<small>of 3</small></div>
      <div className="seat rival" data-turn={waiting}><b>{state.losses}</b> {SUBJECT} <i className="disc" data-disc="2" />{waiting && <span className="dots"><i /><i /><i /></span>}</div>
    </div>
    <h2 className="sr-only">Board {state.seat} of 3</h2>
    <p className="board-info" aria-live="polite" data-tone={state.winner === 1 ? "win" : state.winner === 2 ? "loss" : ""}>{state.detail}</p>
    <div className="frame">
      <div className="counter-grid" aria-label="Counter columns" onPointerLeave={() => setHover(-1)}>
        {state.board.map((column, x) => <button type="button" className="counter-column" key={x}
          aria-label={"Column " + (x + 1) + ", " + (6 - column.length) + " spaces"}
          data-hover={hover === x && !waiting && !state.winner && column.length < 6}
          onPointerEnter={() => setHover(x)} onFocus={() => setHover(x)} onBlur={() => setHover(-1)}
          disabled={Boolean(state.winner || waiting || column.length === 6)} onClick={() => play(x)}>
          <span className="ghost" aria-hidden />
          {Array.from({ length: 6 }, (_, i) => {
            const y = 5 - i, n = column[y] ?? 0;
            const fresh = state.last?.[0] === x && y === column.length - 1;
            return <i key={y} aria-hidden data-owner={n} data-win={state.line.includes(x + ":" + y)} data-new={fresh}
              data-landing={hover === x && y === dropRow(x) && !waiting && !state.winner}
              style={{ ["--fall" as string]: 6 - y }} />;
          })}
        </button>)}
      </div>
    </div>
    {!!state.winner && !state.over && <button type="button" className="board-action" onClick={() => update(nextBoard(state))}>Next board</button>}
  </div>;
}
`;

const CSS = String.raw`
.backdrop { background:
  radial-gradient(circle at 82% 8%, rgba(255,207,107,.35), transparent 26%),
  radial-gradient(circle at 12% 30%, rgba(255,207,107,.16), transparent 22%),
  repeating-linear-gradient(90deg, transparent 0 46px, rgba(0,0,0,.25) 46px 54px),
  linear-gradient(180deg, #0b0f26 0%, #1a2150 55%, #3a2418 55.4%, #22140c 100%); }
.logo { color: #ffe3a1; text-shadow: 0 0 22px rgba(255,201,60,.55), 0 4px 0 #8a4b12, 0 10px 24px rgba(0,0,0,.6); letter-spacing: .01em; }
.kicker { color: #ffe3a1; }
.veranda { gap: 12px; }
.seats { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 8px; color: var(--paper); font-weight: 800; font-size: .9rem; }
.seat { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 8px 10px; border-radius: 14px; background: rgba(11,15,38,.6); border: 2px solid transparent; transition: border-color .2s, box-shadow .2s; overflow: hidden; white-space: nowrap; }
.seat.rival { justify-content: flex-end; }
.seat b { font: 900 1.2rem/1 var(--heading); color: var(--signal); }
.seat[data-turn="true"] { border-color: var(--signal); box-shadow: 0 0 18px rgba(255,201,60,.35); }
.seat .disc { width: 20px; height: 20px; border-radius: 50%; flex: none; }
.round { text-align: center; font: 900 1.05rem/1 var(--heading); }
.round small { display: block; font: 700 .7rem/1.3 system-ui, sans-serif; opacity: .8; }
.dots { display: inline-flex; gap: 3px; }
.dots i { width: 5px; height: 5px; border-radius: 50%; background: var(--paper); }
.veranda .board-info { text-align: center; padding: 8px 12px; border-radius: 12px; background: var(--paper); color: var(--ink); font-weight: 800; }
.veranda .board-info[data-tone="win"] { background: var(--signal); }
.frame { position: relative; padding: 12px 10px 16px; border-radius: 22px; background: linear-gradient(180deg, #2a7896, #1b5570 60%, #133f55); box-shadow: inset 0 3px 0 rgba(255,255,255,.18), inset 0 -6px 0 rgba(0,0,0,.25), 0 22px 40px rgba(0,0,0,.5); }
.frame::after { content: ""; position: absolute; left: -6px; right: -6px; bottom: -14px; height: 18px; border-radius: 0 0 10px 10px; background: linear-gradient(#5b3a22, #2e1b0f); z-index: -1; }
.counter-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; }
.counter-column { position: relative; display: grid; gap: 5px; min-width: 0; padding: 4px 1px; border: 0; border-radius: 12px; background: transparent; }
.counter-column:not(:disabled):hover, .counter-column[data-hover="true"] { background: rgba(255,255,255,.1); }
.counter-column:focus-visible { outline: 3px solid var(--signal); outline-offset: 1px; }
.ghost { height: 10px; border-radius: 6px; margin: 0 14%; background: transparent; }
.counter-column[data-hover="true"] .ghost { background: var(--signal); box-shadow: 0 0 12px var(--signal); }
.counter-column i { display: block; aspect-ratio: 1; border-radius: 50%; background: radial-gradient(circle at 50% 35%, #060920, #111745 80%); box-shadow: inset 0 4px 6px rgba(0,0,0,.65), 0 1px 0 rgba(255,255,255,.12); }
.counter-column i[data-landing="true"] { box-shadow: inset 0 0 0 3px rgba(255,201,60,.5), inset 0 4px 6px rgba(0,0,0,.65); }
.disc[data-disc="1"], .counter-column i[data-owner="1"] { background: radial-gradient(circle at 36% 30%, #fff4c4 0 8%, var(--signal) 45%, #a8700a 100%); box-shadow: inset 0 0 0 4px rgba(120,70,0,.25), inset 0 -3px 4px rgba(0,0,0,.25), 0 3px 6px rgba(0,0,0,.4); }
.disc[data-disc="2"], .counter-column i[data-owner="2"] { background: radial-gradient(circle at 36% 30%, #ffd1d3 0 8%, #ff5a64 45%, #9c1d33 100%); box-shadow: inset 0 0 0 4px rgba(90,0,20,.25), inset 0 -3px 4px rgba(0,0,0,.25), 0 3px 6px rgba(0,0,0,.4); }
.counter-column i[data-win="true"] { outline: 3px solid #fff; outline-offset: 1px; }
@media (prefers-reduced-motion: no-preference) {
  .counter-column i[data-new="true"] { animation: counter-drop .5s cubic-bezier(.33,1.3,.55,1); }
  .counter-column i[data-win="true"] { animation: win-pulse .9s ease-in-out infinite; }
  .dots i { animation: dot 1s infinite; }
  .dots i:nth-child(2) { animation-delay: .15s; }
  .dots i:nth-child(3) { animation-delay: .3s; }
}
@keyframes counter-drop { from { transform: translateY(calc(var(--fall) * -118%)); } }
@keyframes win-pulse { 50% { transform: scale(1.12); box-shadow: 0 0 24px #fff, 0 0 40px var(--signal); } }
@keyframes dot { 50% { transform: translateY(-4px); opacity: .5; } }
@media (min-width: 900px) { .tabletop .stage > * { max-width: 520px; } }
`;

export const fourInARow = createGame({
  id: "four-in-a-row", day: 8, mode: "board", style: "turns", levels: true,
  name: "Four by the Veranda", tagline: "Outthink the next seat over under the veranda lanterns.",
  place: "Hostel veranda · Counter game", subject: {
    label: "Opponent", value: "Veranda rival",
    prompt: "Edit only SUBJECT to name the computer opponent. Use a short display name and preserve the search levels and win rules.",
  },
  how: ["Choose a column with a tap, or use Tab and Enter, or keys 1–7.",
    "Make four of your gold counters in a row across, down, or on a diagonal.",
    "Play a set of three boards. Pick Easy, Medium or Hard; Hard reads at least eight moves ahead."],
  art: {
    colors: ["#141a3a", "#fbf3e4", "#1d1a33", "#5d5677", "#ffc93c"],
    font: '"Futura", "Trebuchet MS", "Arial Black", sans-serif',
    title: TITLE,
    css: CSS,
  },
  extraFiles: { "src/play/ai.ts": FOUR_AI },
  engine: ENGINE,
});
