import { createGame } from "./game-runtime";

export const fourInARow = createGame({
  id: "four-in-a-row", day: 8, mode: "board", style: "turns",
  name: "Four by the Veranda", tagline: "Outthink the next seat over at the hostel common room.",
  place: "Common room · Counter game", subject: {
    label: "Opponent name", value: "Veranda rival",
    prompt: "Edit only SUBJECT to name the computer opponent. Use a short display name and preserve planning depth and win rules.",
  },
  cover: ["●", "×", "●"],
  how: ["Choose a column with a tap, or use Tab and Enter, or keys 1–7.",
    "Make four of your counters in a row across, down, or on a diagonal.",
    "Win seats in a three-board set. Your rival reads further ahead each board."],
  art: {
    colors: ["#1e234f", "#faf1ff", "#2a204b", "#605381", "#ffd75b"],
    font: '"Arial Black", "Trebuchet MS", sans-serif', shape: "12px", layout: "center",
    css: `.daily { background: radial-gradient(ellipse at top,#483c79,#201f4b 62%); }
.identity { border-bottom: 7px solid #ffd75b; }
.cover { background: radial-gradient(circle,#9e8dbb 11px,transparent 12px) 0 0/30px 30px,#35285f; }
.cover span { border-radius: 50%; box-shadow: 0 8px #241d49; }
.cover span:nth-child(2) { background: #e9a6f0; }
.cover span:nth-child(3) { margin-top: 0; }
.counter-grid { min-width: 0; display: grid; grid-template-columns: repeat(7,minmax(0,1fr)); gap: 3px; background: #342858; border-radius: 10px; padding: 5px; }
.counter-column { display: grid; min-width: 0; gap: 3px; background: transparent; padding: 0; border: 0 !important; color: #fff7ea; }
.counter-column:not(:disabled):hover, .counter-column:focus-visible { background: #65518b; }
.counter-column b { line-height: 1.4; }
.counter-column i { display: grid; place-items: center; aspect-ratio: 1; background: #e2d6ed; border-radius: 50%; font-style: normal; color: #2a204b; font-size: clamp(.85rem,3.8vw,1.65rem); }
.counter-column i[data-owner="1"] { background: #ffd75b; }
.counter-column i[data-owner="2"] { background: #e5a3ee; }
.counter-column i[data-win="true"] { outline: 3px solid #281d44; outline-offset: -4px; }
@media (min-width:740px) { .counter-grid { width: min(100%,460px); margin-inline: auto; } .identity h1 { font-size: clamp(2rem,4vw,3.5rem); } }`,
  },
  engine: String.raw`import { useEffect } from "react";
import { SUBJECT } from "./identity";

type Counter = 0 | 1 | 2;
type Slots = Counter[][];
const files = [3, 2, 4, 1, 5, 0, 6];
const rays = [[1, 0], [0, 1], [1, 1], [1, -1]];
const startBoard = (): Slots => Array.from({ length: 7 }, () => []);
const safe = (x: number, y: number) => x >= 0 && x < 7 && y >= 0 && y < 6;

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

function grade(b: Slots) {
  let value = b[3].reduce<number>((sum, n) => sum + (n === 2 ? 5 : -5), 0);
  for (let x = 0; x < 7; x++) for (let y = 0; y < 6; y++) for (const [dx, dy] of rays) {
    if (!safe(x + dx * 3, y + dy * 3)) continue;
    let human = 0, rival = 0;
    for (let i = 0; i < 4; i++) {
      const n = b[x + dx * i][y + dy * i];
      human += Number(n === 1);
      rival += Number(n === 2);
    }
    if (!human) value += [0, 1, 7, 36, 1000][rival];
    if (!rival) value -= [0, 1, 8, 43, 1000][human];
  }
  return value;
}

function search(b: Slots, depth: number, player: 1 | 2, alpha: number, beta: number): number {
  if (!depth) return grade(b);
  let value = player === 2 ? -Infinity : Infinity;
  for (const col of files) {
    if (b[col].length === 6) continue;
    b[col].push(player);
    const points = four(b, col).length ? (player === 2 ? 10000 + depth : -10000 - depth)
      : search(b, depth - 1, player === 2 ? 1 : 2, alpha, beta);
    b[col].pop();
    if (player === 2) { value = Math.max(value, points); alpha = Math.max(alpha, value); }
    else { value = Math.min(value, points); beta = Math.min(beta, value); }
    if (alpha >= beta) break;
  }
  return Number.isFinite(value) ? value : 0;
}

function rivalMove(board: Slots, depth: number) {
  const b = board.map((col) => [...col]);
  let pick = -1, best = -Infinity;
  for (const col of files) {
    if (b[col].length === 6) continue;
    b[col].push(2);
    const points = four(b, col).length ? 20000 : search(b, depth - 1, 1, best, Infinity);
    b[col].pop();
    if (points > best) { best = points; pick = col; }
  }
  return pick;
}

export function fresh() {
  return { board: startBoard(), seat: 1, wins: 0, score: 0, detail: "Your turn · gold counters",
    winner: 0, line: [] as string[], over: "", last: null as null | [number, number] };
}
export type State = ReturnType<typeof fresh>;
type Update = (next: State, input?: boolean) => void;
function place(state: State, col: number, player: 1 | 2): State {
  if (col < 0 || state.board[col].length === 6 || state.winner) return state;
  const board = state.board.map((c, i) => i === col ? [...c, player] : c);
  const line = four(board, col);
  const winner = line.length ? player : board.every((c) => c.length === 6) ? 3 : 0;
  const wins = state.wins + Number(winner === 1);
  const row = board[col].length - 1;
  const points = player === 1 ? 1 + Number(row > 0 && board[col][row - 1] === 1) : 0;
  const score = state.score + points + (winner === 1 ? 50 : winner === 3 ? 15 : 0);
  const detail = winner === 1 ? "Four! You take this board."
    : winner === 2 ? SUBJECT + " takes this board."
    : winner === 3 ? "The board is full. Draw."
    : player === 1 ? SUBJECT + " is thinking…" : "Your turn · gold counters";
  return { ...state, board, line, winner, wins, score, detail, last: [col, player],
    over: winner && state.seat === 3 ? wins + " of 3 boards won." : "" };
}

export function Board({ state, update }: { state: State; update: Update }) {
  const waiting = !state.winner && state.last?.[1] === 1;
  const play = (col: number) => { if (!waiting && !state.winner) update(place(state, col, 1)); };

  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => update(place(state, rivalMove(state.board, state.seat + 2), 2), false), 190);
    return () => clearTimeout(timer);
  }, [state, waiting, update]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (!event.altKey && !event.ctrlKey && !event.metaKey && /^[1-7]$/.test(event.key)) play(Number(event.key) - 1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  return <div className="board-shell" data-game-area>
    <h2>Board {state.seat} of 3</h2>
    <p className="board-info" aria-live="polite">{state.detail}</p>
    <div className="counter-grid" aria-label="Counter columns">
      {state.board.map((column, x) => <button type="button" className="counter-column" key={x}
        aria-label={"Column " + (x + 1) + ", " + (6 - column.length) + " spaces"}
        disabled={Boolean(state.winner || waiting || column.length === 6)} onClick={() => play(x)}>
        <b aria-hidden>{x + 1}</b>
        {Array.from({ length: 6 }, (_, i) => {
          const y = 5 - i, n = column[y] ?? 0;
          return <i key={y} aria-hidden data-owner={n} data-win={state.line.includes(x + ":" + y)}>{n === 1 ? "●" : n === 2 ? "×" : ""}</i>;
        })}
      </button>)}
    </div>
    {!!state.winner && <button type="button" className="board-action" onClick={() => update({
      ...fresh(), seat: state.seat + 1, score: state.score, wins: state.wins,
    })}>Next board</button>}
  </div>;
}
`,
});
