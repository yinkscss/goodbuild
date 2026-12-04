import { createGame } from "./game-runtime";

// Kept as a standalone generated module so the rules are independent of React and testable as published.
export const CHESS_RULES = String.raw`export type Color = "w" | "b";
type Kind = "p" | "n" | "b" | "r" | "q" | "k";
export type Promotion = "q" | "r" | "b" | "n";
export type Move = { from: number; to: number; promotion?: Promotion; enPassant?: true; castle?: "king" | "queen" };
export type Position = { board: string[]; turn: Color; rights: string; ep: number; half: number; ply: number };
export const promotions: Promotion[] = ["q", "r", "b", "n"];
export const names: Record<string, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
export const square = (i: number) => "abcdefgh"[i % 8] + (8 - Math.floor(i / 8));
export const indexOfSquare = (s: string) => (8 - Number(s[1])) * 8 + "abcdefgh".indexOf(s[0]);
export const enemy = (color: Color): Color => color === "w" ? "b" : "w";
export const colorOf = (piece: string): Color => piece === piece.toUpperCase() ? "w" : "b";
const pieceFor = (kind: Kind, c: Color) => c === "w" ? kind.toUpperCase() : kind;
const inside = (x: number, y: number) => x >= 0 && x < 8 && y >= 0 && y < 8;
const idx = (x: number, y: number) => y * 8 + x;
const rookDirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const bishopDirs = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
const kingDirs = [...rookDirs, ...bishopDirs];
const knightDirs = [[2, 1], [1, 2], [-1, 2], [-2, 1], [-2, -1], [-1, -2], [1, -2], [2, -1]];
const values: Record<string, number> = { p: 100, n: 320, b: 335, r: 500, q: 900, k: 0 };

export function fromFen(fen: string): Position {
  const [pieces, active, castling, target, half, full] = fen.split(" ");
  const board = [...pieces].flatMap((c) => c === "/" ? [] : /^[1-8]$/.test(c) ? Array<string>(Number(c)).fill("") : [c]);
  return { board, turn: active === "b" ? "b" : "w", rights: castling === "-" ? "" : castling,
    ep: target === "-" ? -1 : indexOfSquare(target), half: Number(half), ply: (Number(full) - 1) * 2 + Number(active === "b") };
}
export const initial = () => fromFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");

function attacked(board: string[], at: number, by: Color): boolean {
  const x = at % 8, y = Math.floor(at / 8);
  const has = (dx: number, dy: number, kind: Kind) => inside(x + dx, y + dy) && board[idx(x + dx, y + dy)] === pieceFor(kind, by);
  const pawnRow = by === "w" ? 1 : -1;
  if (has(-1, pawnRow, "p") || has(1, pawnRow, "p")) return true;
  if (knightDirs.some(([dx, dy]) => has(dx, dy, "n"))) return true;
  if (kingDirs.some(([dx, dy]) => has(dx, dy, "k"))) return true;
  for (const [dx, dy] of kingDirs) for (let i = 1; inside(x + dx * i, y + dy * i); i++) {
    const p = board[idx(x + dx * i, y + dy * i)];
    if (!p) continue;
    const type = p.toLowerCase();
    if (colorOf(p) === by && (type === "q" || type === (dx && dy ? "b" : "r"))) return true;
    break;
  }
  return false;
}

export const inCheck = (g: Position, side = g.turn) => attacked(g.board, g.board.indexOf(pieceFor("k", side)), enemy(side));
const rightByRook: Record<number, string> = { 0: "q", 7: "k", 56: "Q", 63: "K" };

export function apply(g: Position, move: Move): Position {
  const { from, to, promotion, enPassant, castle } = move;
  const board = g.board.slice();
  const piece = board[from];
  const pawn = piece.toLowerCase() === "p";
  const capture = board[to] || enPassant;
  let rights = g.rights;
  if (piece === "K") rights = rights.replace(/[KQ]/g, "");
  if (piece === "k") rights = rights.replace(/[kq]/g, "");
  for (const at of [from, to]) {
    const right = rightByRook[at];
    if (right) rights = rights.replace(right, "");
  }
  board[to] = promotion ? pieceFor(promotion, g.turn) : piece;
  board[from] = "";
  if (enPassant) board[to + (g.turn === "w" ? 8 : -8)] = "";
  if (castle) {
    const source = castle === "king" ? from + 3 : from - 4;
    const dest = castle === "king" ? from + 1 : from - 1;
    board[dest] = board[source];
    board[source] = "";
  }
  return { board, turn: enemy(g.turn), rights, ep: pawn && Math.abs(from - to) === 16 ? (from + to) / 2 : -1,
    half: pawn || capture ? 0 : g.half + 1, ply: g.ply + 1 };
}

function candidates(g: Position): Move[] {
  const { board, turn } = g;
  const result: Move[] = [];
  for (let from = 0; from < 64; from++) {
    const piece = board[from];
    if (!piece || colorOf(piece) !== turn) continue;
    const kind = piece.toLowerCase();
    const x = from % 8, y = Math.floor(from / 8);
    const add = (to: number, extra?: Pick<Move, "enPassant" | "castle">) => {
      if (kind === "p" && (to < 8 || to >= 56)) {
        for (const promotion of promotions) result.push({ from, to, promotion });
      } else result.push({ from, to, ...extra });
    };
    if (kind === "p") {
      const dir = turn === "w" ? -1 : 1;
      const nextRow = y + dir;
      if (!inside(x, nextRow)) continue;
      const next = idx(x, nextRow);
      if (!board[next]) {
        add(next);
        if (y === (turn === "w" ? 6 : 1) && !board[next + dir * 8]) add(next + dir * 8);
      }
      for (const nx of [x - 1, x + 1]) {
        if (!inside(nx, nextRow)) continue;
        const to = idx(nx, nextRow);
        const target = board[to];
        if (target && colorOf(target) !== turn && target.toLowerCase() !== "k") add(to);
        else if (!target && to === g.ep && board[idx(nx, y)] === pieceFor("p", enemy(turn))) add(to, { enPassant: true });
      }
      continue;
    }
    const rays = kind === "k" || kind === "q" ? kingDirs : kind === "r" ? rookDirs : kind === "b" ? bishopDirs : knightDirs;
    const limit = kind === "k" || kind === "n" ? 1 : 7;
    for (const [dx, dy] of rays) for (let i = 1; i <= limit && inside(x + dx * i, y + dy * i); i++) {
      const to = idx(x + dx * i, y + dy * i);
      const p = board[to];
      if (!p || (colorOf(p) !== turn && p.toLowerCase() !== "k")) add(to);
      if (p) break;
    }
    if (kind !== "k" || from !== (turn === "w" ? 60 : 4) || inCheck(g)) continue;
    const transit = (to: number) => {
      const crossing = board.slice();
      crossing[to] = crossing[from];
      crossing[from] = "";
      return !attacked(crossing, to, enemy(turn));
    };
    const left = turn === "w" ? "Q" : "q";
    const right = turn === "w" ? "K" : "k";
    if (g.rights.includes(right) && !board[from + 1] && !board[from + 2] &&
        board[from + 3] === pieceFor("r", turn) && transit(from + 1)) add(from + 2, { castle: "king" });
    if (g.rights.includes(left) && !board[from - 1] && !board[from - 2] && !board[from - 3] &&
        board[from - 4] === pieceFor("r", turn) && transit(from - 1)) add(from - 2, { castle: "queen" });
  }
  return result;
}

export function legalMoves(g: Position): Move[] {
  return candidates(g).filter((move) => !inCheck(apply(g, move), g.turn));
}

export function positionKey(g: Position, options = legalMoves(g)) {
  const ep = options.some((move) => move.enPassant) ? g.ep : -1;
  return g.board.map((p) => p || ".").join("") + g.turn + g.rights + ":" + ep;
}

export function deadMaterial(g: Position) {
  const pieces = g.board.flatMap((p, at) => p && p.toLowerCase() !== "k" ? [{ kind: p.toLowerCase(), at }] : []);
  if (!pieces.length) return true;
  if (pieces.length === 1) return ["b", "n"].includes(pieces[0].kind);
  const parity = (at: number) => (at % 8 + Math.floor(at / 8)) % 2;
  return pieces.every(({ kind, at }) => kind === "b" && parity(at) === parity(pieces[0].at));
}

export function outcome(g: Position, legal: Move[], times: number) {
  if (!legal.length) return inCheck(g) ? (g.turn === "w" ? "Black wins by checkmate." : "White wins by checkmate.") : "Draw by stalemate.";
  if (deadMaterial(g)) return "Draw by insufficient material.";
  if (times >= 5) return "Draw by fivefold repetition.";
  if (g.half >= 150) return "Draw by the 75-move rule.";
  return "";
}

function evaluate(g: Position) {
  return g.board.reduce((total, p, at) => {
    if (!p) return total;
    const side = colorOf(p);
    const kind = p.toLowerCase();
    const file = at % 8, row = Math.floor(at / 8);
    const center = 7 - Math.abs(3.5 - file) - Math.abs(3.5 - row);
    const position = kind === "n" || kind === "b" ? center * 8 : kind === "p" ? center * 2 + (side === "w" ? 6 - row : row - 1) * 4 : 0;
    return total + (side === "b" ? 1 : -1) * (values[kind] + position);
  }, 0);
}

function ordered(g: Position, moves: Move[]) {
  const priority = (m: Move) => (g.board[m.to] ? 12 * values[g.board[m.to].toLowerCase()] - values[g.board[m.from].toLowerCase()] : 0) +
    (m.promotion ? values[m.promotion] : 0) + (m.castle ? 70 : 0) + (m.enPassant ? 100 : 0);
  return [...moves].sort((a, b) => priority(b) - priority(a));
}

function* search(g: Position, depth: number, alpha: number, beta: number, work: { nodes: number }): Generator<void, number> {
  if (++work.nodes % 12 === 0) yield;
  if (!depth) {
    const canMove = candidates(g).some((move) => !inCheck(apply(g, move), g.turn));
    if (!canMove) return inCheck(g) ? (g.turn === "w" ? 100000 : -100000) : 0;
    return deadMaterial(g) || g.half >= 150 ? 0 : evaluate(g);
  }
  const choices = legalMoves(g);
  if (!choices.length) return inCheck(g) ? (g.turn === "w" ? 100000 + depth : -100000 - depth) : 0;
  if (deadMaterial(g) || g.half >= 150) return 0;
  const max = g.turn === "b";
  let value = max ? -Infinity : Infinity;
  for (const move of ordered(g, choices)) {
    const score = yield* search(apply(g, move), depth - 1, alpha, beta, work);
    if (max) { value = Math.max(value, score); alpha = Math.max(alpha, value); }
    else { value = Math.min(value, score); beta = Math.min(beta, value); }
    if (alpha >= beta) break;
  }
  return value;
}

export function* computerMoves(g: Position, depth: number): Generator<void, Move | undefined> {
  const work = { nodes: 0 };
  const max = g.turn === "b";
  let best = max ? -Infinity : Infinity;
  let choice: Move | undefined;
  for (const move of ordered(g, legalMoves(g))) {
    const points = yield* search(apply(g, move), Math.max(2, depth) - 1, max ? best : -Infinity, max ? Infinity : best, work);
    if (max ? points > best : points < best) { best = points; choice = move; }
  }
  return choice;
}
`;

export const chess = createGame({
  id: "chess", day: 28, mode: "board", style: "turns",
  name: "Checkmate at the Quad", tagline: "Take White against the quad’s chess regular.",
  place: "Student union · Chess table", subject: {
    label: "Chess rival", value: "Quad regular",
    prompt: "Set SUBJECT to a short name for the computer rival. Leave the rules and search untouched.",
  },
  cover: ["♙", "♘", "♚"],
  how: ["Select a White piece, then choose a highlighted square. Tab and Enter also work.",
    "For castling, move the king two squares. Choose a piece when a pawn reaches the far rank.",
    "Find checkmate. The computer searches deeper later in the game. You can resign from Pause."],
  art: {
    colors: ["#2f231a", "#f5edd8", "#312319", "#6b4c36", "#efcd83"],
    font: '"Book Antiqua", Georgia, serif', shape: "2px", layout: "split",
    css: `.daily { background: repeating-linear-gradient(6deg,#2f231a 0 9px,#3c2a1e 10px 12px,#2f231a 13px 18px); }
.identity { border: 5px double #987756; }
@media (min-width:740px) { .identity h1 { font-size: clamp(2rem,4.15vw,4.2rem); } }
.cover { background: conic-gradient(#8a694c 25%,#e8cb9a 0 50%,#8a694c 0 75%,#e8cb9a 0) 0 0/88px 88px; padding-top: 15px; }
.cover span { background: #f4e1b5; border: 5px double #77573a; border-radius: 50%; }
.cover span:nth-child(2) { background: #e7bf77; }
.chess-shell { padding-inline: 0; }
.chess-grid { width: min(100%,430px); display: grid; grid-template-columns: repeat(8,minmax(0,1fr)); margin-inline: auto; border: 2px solid #654229; }
.chess-grid button { display: grid; position: relative; place-items: center; min-width: 0; min-height: 0; aspect-ratio: 1; padding: 0; border: 0; background: #f6e1b1; color: #21150b; font: 800 clamp(1.35rem,6.8vw,2.15rem)/1 "Arial Unicode MS","DejaVu Sans",serif; }
.chess-grid button[data-dark="true"] { background: #b58c64; }
.chess-grid button[data-last="true"] { box-shadow: inset 0 0 0 3px #6e552c; }
.chess-grid button[data-selected="true"] { background: #ffcf66; box-shadow: inset 0 0 0 3px #614e25; }
.chess-grid button[data-legal="true"]::after { content: ""; position: absolute; width: 32%; aspect-ratio: 1; border: 3px solid #39271d; border-radius: 50%; pointer-events: none; }
.chess-grid button[data-capture="true"]::after { width: 91%; border-radius: 0; }
.chess-grid small { position: absolute; left: 2px; top: 2px; font: 800 .54rem/1 monospace; }
.promotion { display: grid; grid-template-columns: repeat(2,1fr); gap: 4px; }
@media (max-width:500px) { .cabinet { padding-inline: 5px; } }
@media (min-width:740px) { .chess-grid button { min-height: 44px; } }`,
  },
  extraFiles: { "src/play/rules.ts": CHESS_RULES },
  engine: String.raw`import { useEffect } from "react";
import { SUBJECT } from "./identity";
import { apply, colorOf, computerMoves, inCheck, initial, legalMoves, names, outcome, positionKey, promotions, square, type Move, type Promotion } from "./rules";

const figurines: Record<string, string> = { K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘", P: "♙",
  k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const material: Record<string, number> = { p: 10, n: 30, b: 30, r: 50, q: 90 };

export function fresh() {
  const pos = initial(), legal = legalMoves(pos);
  return { pos, legal, history: { [positionKey(pos, legal)]: 1 }, score: 0, detail: "Your move · White",
    over: "", selected: -1, promoting: [] as Move[], last: null as Move | null };
}
export type State = ReturnType<typeof fresh>;
type Update = (next: State, input?: boolean) => void;

function execute(g: State, move: Move): State {
  const player = g.pos.turn === "w";
  const victim = move.enPassant ? "p" : g.pos.board[move.to].toLowerCase();
  const pos = apply(g.pos, move), legal = legalMoves(pos);
  const key = positionKey(pos, legal);
  const times = (g.history[key] ?? 0) + 1;
  const over = outcome(pos, legal, times);
  const check = inCheck(pos);
  const score = g.score + (player ? 1 + (material[victim] ?? 0) + (check ? 4 : 0) : 0) +
    (over.startsWith("White wins") ? 100 : over.startsWith("Draw") ? 20 : 0);
  const notation = square(move.from) + "–" + square(move.to) + (move.promotion ? "=" + move.promotion.toUpperCase() : "");
  return { ...g, pos, legal, score, over, history: { ...g.history, [key]: times }, selected: -1, promoting: [], last: move,
    detail: over || notation + (check ? " · Check" : "") + (player ? " · " + SUBJECT + " to move" : " · Your move") };
}

function pick(g: State, target: number): State {
  if (g.pos.turn !== "w" || g.over || g.promoting.length) return g;
  const piece = g.pos.board[target];
  if (piece && colorOf(piece) === "w") {
    if (!g.legal.some((move) => move.from === target)) return g;
    return { ...g, selected: target === g.selected ? -1 : target };
  }
  const legal = g.legal.filter((move) => move.from === g.selected && move.to === target);
  if (!legal.length) return g;
  if (legal.length > 1) return { ...g, promoting: legal, detail: "Choose a piece for your pawn." };
  return execute(g, legal[0]);
}

export function Board({ state, update }: { state: State; update: Update }) {
  const waiting = state.pos.turn === "b";
  const claim = !waiting && (state.pos.half >= 100 || (state.history[positionKey(state.pos, state.legal)] ?? 0) >= 3);
  useEffect(() => {
    if (!waiting) return;
    const work = computerMoves(state.pos, state.pos.ply < 18 ? 2 : 3);
    let raf = 0;
    const advance = () => {
      // Keep input and paint responsive during a crowded middlegame search.
      const until = performance.now() + 4;
      do {
        const part = work.next();
        if (part.done) {
          if (part.value) update(execute(state, part.value), false);
          return;
        }
      } while (performance.now() < until);
      raf = requestAnimationFrame(advance);
    };
    const timer = setTimeout(() => { raf = requestAnimationFrame(advance); }, 170);
    return () => { clearTimeout(timer); cancelAnimationFrame(raf); };
  }, [state, waiting, update]);

  return <div className="board-shell chess-shell" data-game-area>
    <h2>White vs. {SUBJECT}</h2>
    <p className="board-info" aria-live="polite">{state.detail}</p>
    <div className="chess-grid" aria-label="Chessboard">
      {state.pos.board.map((p, at) => {
        const own = p && colorOf(p) === "w";
        const selected = state.selected === at;
        const legal = state.legal.some((move) => move.from === state.selected && move.to === at);
        const movable = own && state.legal.some((move) => move.from === at);
        const label = square(at) + (p ? ", " + (own ? "White " : "Black ") + names[p.toLowerCase()] : ", empty") + (legal ? ", legal target" : "");
        return <button type="button" key={at} aria-label={label} disabled={waiting || Boolean(state.promoting.length) || (!movable && !legal)}
          aria-pressed={own ? selected : undefined} data-selected={selected} data-dark={(at % 8 + Math.floor(at / 8)) % 2 === 1}
          data-last={state.last?.from === at || state.last?.to === at} data-legal={legal} data-capture={legal && Boolean(p)}
          onClick={() => { const next = pick(state, at); update(next, Boolean(next.last !== state.last)); }}>
          {(at % 8 === 0 || at >= 56) && <small aria-hidden>{at === 56 ? "a1" : at >= 56 ? square(at)[0] : square(at)[1]}</small>}
          <span aria-hidden>{figurines[p]}</span>
        </button>;
      })}
    </div>
    {state.promoting.length > 0 && <div className="promotion" aria-label="Choose a promotion">
      {promotions.map((p: Promotion) => <button key={p} type="button" className="board-action"
        onClick={() => update(execute(state, state.promoting.find((move) => move.promotion === p)!))}>{names[p]}</button>)}
    </div>}
    {claim && <button type="button" className="board-action" onClick={() => update({
      ...state, over: state.pos.half >= 100 ? "Draw claimed by the 50-move rule." : "Draw claimed by threefold repetition.",
    })}>Claim draw</button>}
  </div>;
}
`,
});
