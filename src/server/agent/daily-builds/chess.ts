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
  // Against a computer nobody needs to claim: threefold repetition and the 50-move rule end the game at once (D200).
  if (times >= 3) return "Draw by threefold repetition.";
  if (g.half >= 100) return "Draw by the 50-move rule.";
  return "";
}

// ---------- Evaluation: material plus piece-square tables (Michniewski's simplified evaluation) ----------
const PST: Record<string, number[]> = {
  p: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  n: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  b: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  r: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  q: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  k: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
  e: [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30,
    -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50],
};

/** Score for the side to move, in centipawns. */
export function evaluate(g: Position) {
  let white = 0, phase = 0;
  const kings: number[] = [];
  for (let at = 0; at < 64; at++) {
    const p = g.board[at];
    if (!p) continue;
    const kind = p.toLowerCase();
    const w = p !== kind;
    const sq = w ? at : at ^ 56;
    if (kind === "k") { kings[w ? 0 : 1] = sq; continue; }
    if (kind !== "p") phase += values[kind];
    white += (w ? 1 : -1) * (values[kind] + PST[kind][sq]);
  }
  // Kings walk to the centre once the heavy pieces are gone.
  const t = Math.max(0, Math.min(1, (phase - 1300) / 3800));
  kings.forEach((sq, side) => {
    if (sq !== undefined) white += (side === 0 ? 1 : -1) * Math.round(PST.k[sq] * t + PST.e[sq] * (1 - t));
  });
  return g.turn === "w" ? white : -white;
}

const MATE = 100000;
const isCapture = (g: Position, m: Move) => Boolean(g.board[m.to]) || Boolean(m.enPassant);

function priority(g: Position, m: Move, killers?: Move[]) {
  const victim = m.enPassant ? 100 : g.board[m.to] ? values[g.board[m.to].toLowerCase()] : 0;
  if (victim) return 100000 + victim * 10 - values[g.board[m.from].toLowerCase()] / 10;
  if (m.promotion) return 90000 + values[m.promotion];
  if (killers?.some((k) => k && k.from === m.from && k.to === m.to)) return 80000;
  return m.castle ? 50 : 0;
}

function ordered(g: Position, moves: Move[], killers?: Move[]) {
  return moves.map((m) => [priority(g, m, killers), m] as const).sort((a, b) => b[0] - a[0]).map(([, m]) => m);
}

type Control = { nodes: number; deadline: number; stopped: boolean; killers: Move[][]; seen: Record<string, number> };

/** The board and side to move, the part of a position that can repeat. */
export const boardKey = (g: Position) => g.board.join(",") + g.turn;

/** A repetition can only happen when no pawn moved and nothing was taken for four plies. */
function repeated(g: Position, ctl: Control, path: string[]) {
  if (g.half < 4) return false;
  const key = boardKey(g);
  return (ctl.seen[key] ?? 0) >= 1 || path.includes(key);
}

function* quiesce(g: Position, alpha: number, beta: number, ctl: Control, depth: number): Generator<void, number> {
  if (++ctl.nodes % 64 === 0) { yield; if (performance.now() > ctl.deadline) ctl.stopped = true; }
  const stand = evaluate(g);
  if (stand >= beta || depth === 0) return stand;
  if (stand > alpha) alpha = stand;
  const noisy = candidates(g).filter((m) => isCapture(g, m) || m.promotion === "q");
  for (const move of ordered(g, noisy)) {
    const next = apply(g, move);
    if (inCheck(next, g.turn)) continue;
    const score = -(yield* quiesce(next, -beta, -alpha, ctl, depth - 1));
    if (ctl.stopped) return 0;
    if (score >= beta) return score;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

function* negamax(g: Position, depth: number, alpha: number, beta: number, ply: number, ctl: Control, path: string[]): Generator<void, number> {
  if (++ctl.nodes % 64 === 0) { yield; if (performance.now() > ctl.deadline) ctl.stopped = true; }
  if (ctl.stopped) return 0;
  if (ply > 0 && (g.half >= 100 || repeated(g, ctl, path))) return 0;
  const moves = legalMoves(g);
  const checked = inCheck(g);
  if (!moves.length) return checked ? -MATE + ply : 0;
  if (deadMaterial(g)) return 0;
  if (depth <= 0 && !checked) return yield* quiesce(g, alpha, beta, ctl, 6);
  const nextPath = g.half >= 3 ? [...path, boardKey(g)] : path;
  let best = -Infinity;
  const killers = ctl.killers[ply] ?? (ctl.killers[ply] = []);
  for (const move of ordered(g, moves, killers)) {
    const score = -(yield* negamax(apply(g, move), depth - 1, -beta, -alpha, ply + 1, ctl, nextPath));
    if (ctl.stopped) return 0;
    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) {
      if (!isCapture(g, move)) { killers[1] = killers[0]; killers[0] = move; }
      break;
    }
  }
  return best;
}

export type SearchOptions = {
  /** Wall-clock budget in milliseconds. Depth 1 always finishes. */
  budgetMs?: number;
  /** boardKey counts for positions already played, so the search treats returning to one as a draw. */
  seen?: Record<string, number>;
  /** Random centipawns added to each root score: an easy opponent that slips. */
  noise?: number;
  random?: () => number;
  /** Filled in with what the search reached. */
  report?: { depth: number; nodes: number; ms: number };
};

/**
 * The computer's move: iterative deepening up to depth with alpha-beta, quiescence on captures, MVV-LVA and
 * killer ordering. A generator: it yields every few dozen nodes so the page stays responsive, and stops at
 * the time budget, keeping the last finished depth.
 */
export function* computerMoves(g: Position, depth: number, options: SearchOptions = {}): Generator<void, Move | undefined> {
  const started = performance.now();
  const ctl: Control = { nodes: 0, deadline: Infinity, stopped: false, killers: [], seen: options.seen ?? {} };
  let roots = ordered(g, legalMoves(g));
  if (!roots.length) return undefined;
  const random = options.random ?? Math.random;
  let choice = roots[0];
  let reached = 0;
  const path = [boardKey(g)];
  for (let d = 1; d <= Math.max(1, depth) && roots.length > 1; d++) {
    let alpha = -Infinity;
    const scores = new Map<Move, number>();
    for (const move of roots) {
      const raw = -(yield* negamax(apply(g, move), d - 1, -Infinity, -alpha, 1, ctl, path));
      if (ctl.stopped) break;
      scores.set(move, raw);
      if (raw > alpha) alpha = raw;
    }
    if (ctl.stopped) break;
    roots = [...roots].sort((a, b) => scores.get(b)! - scores.get(a)!);
    reached = d;
    const noise = options.noise ?? 0;
    choice = noise ? roots.map((m) => [scores.get(m)! + (random() * 2 - 1) * noise, m] as const).sort((a, b) => b[0] - a[0])[0][1] : roots[0];
    if (Math.abs(scores.get(roots[0])!) > MATE - 100) break;
    if (d === 1 && options.budgetMs !== undefined) ctl.deadline = started + options.budgetMs;
  }
  if (options.report) Object.assign(options.report, { depth: reached, nodes: ctl.nodes, ms: performance.now() - started });
  return choice;
}

/** Easy slips by about a pawn, Medium thinks up to half a second, Hard up to a second (deeper on a fast phone). */
export const LEVELS = [
  { depth: 2, budgetMs: 300, noise: 120 },
  { depth: 4, budgetMs: 550, noise: 0 },
  { depth: 7, budgetMs: 1000, noise: 0 },
];
`;

const PIECES = String.raw`// Chess pieces drawn for this game (D200): ivory and ebony silhouettes in a 45 × 45 box.
const BASE = "M10.5 34.5h24a2 2 0 0 1 2 2v3.5h-28v-3.5a2 2 0 0 1 2-2z";
const SHAPES: Record<string, string[]> = {
  p: ["M22.5 7.5a5.5 5.5 0 1 1 0 11a5.5 5.5 0 1 1 0-11z", "M17 20.5h11l-1.5 2.5c1 4 4 7 4.5 11.5h-17c.5-4.5 3.5-7.5 4.5-11.5z"],
  r: ["M12.5 8h4v3.5h3.5V8h5v3.5h3.5V8h4v7.5h-20z", "M15 15.5h15l-1 15h-13z", "M13 30.5h19v4h-19z"],
  n: ["M14.5 34.5c.5-6 3-9.5 6-12.5-3.5.5-7 1-9.5-1.5-1.5-1.5-.5-4 2-6.5l5-4.5 1-4.5 2.5 3c6.5.5 11.5 5.5 11.5 14.5 0 5-1 8.5-.5 12z"],
  b: ["M22.5 5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 1 1 0-5z", "M22.5 9.5c5 3.5 7.5 8.5 5.5 14h-11c-2-5.5.5-10.5 5.5-14z", "M16.5 23.5h12l-1.5 3c1 3 2.5 5 3 8h-15c.5-3 2-5 3-8z"],
  q: ["M10 12.5l4 15h17l4-15-6 8-3.5-11-3 10.5-3-10.5-3.5 11z", "M14 27.5h17l-1 7h-15z"],
  k: ["M21 3.5h3v3h3v3h-3v4h-3v-4h-3v-3h3z", "M13.5 28.5c-2.5-7 1-13 9-13s11.5 6 9 13z", "M14 28.5h17l-1 6h-15z"],
};
const BALLS: Record<string, [number, number][]> = { q: [[10, 11.5], [16.5, 8.5], [22.5, 7.5], [28.5, 8.5], [35, 11.5]] };
const DETAIL: Record<string, string> = {
  b: "M20 15.5l5 5", n: "M24 14.5a1.2 1.2 0 1 1 0 .1M13 21.5l2-1", k: "M17 23h11", q: "M15 24h15", r: "M15.5 19h14", p: "",
};

export function Piece({ code }: { code: string }) {
  const kind = code.toLowerCase();
  const white = code !== kind;
  const fill = white ? "#fbf3e2" : "#2b211c";
  const edge = white ? "#3d2b1c" : "#0d0907";
  const shine = white ? "rgba(255,255,255,.9)" : "rgba(255,230,190,.28)";
  return <svg viewBox="0 0 45 45" width="45" height="45" aria-hidden className="piece" data-side={white ? "w" : "b"}>
    <path d={BASE} fill={fill} stroke={edge} strokeWidth="1.6" strokeLinejoin="round" />
    {SHAPES[kind].map((d, i) => <path key={i} d={d} fill={fill} stroke={edge} strokeWidth="1.6" strokeLinejoin="round" />)}
    {(BALLS[kind] ?? []).map(([x, y], i) => <circle key={i} cx={x} cy={y} r="2.2" fill={fill} stroke={edge} strokeWidth="1.4" />)}
    {DETAIL[kind] && <path d={DETAIL[kind]} fill="none" stroke={white ? edge : "#d9c4a0"} strokeWidth="1.4" strokeLinecap="round" />}
    <path d="M12 36.5h8" stroke={shine} strokeWidth="1.4" strokeLinecap="round" />
  </svg>;
}
`;

const TITLE = String.raw`import { Piece } from "./pieces";

export function TitleArt() {
  return <svg viewBox="0 0 320 260" role="img" aria-label="">
    <defs>
      <radialGradient id="quadlamp" r="60%"><stop offset="0" stopColor="#ffe2a3" stopOpacity=".5" /><stop offset="1" stopColor="#ffe2a3" stopOpacity="0" /></radialGradient>
      <linearGradient id="wood" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#6e4527" /><stop offset="1" stopColor="#3a2414" /></linearGradient>
    </defs>
    <circle cx="160" cy="110" r="130" fill="url(#quadlamp)" />
    <g transform="translate(160 198) scale(1 .42) rotate(45)">
      <rect x="-118" y="-118" width="236" height="236" rx="10" fill="url(#wood)" />
      {Array.from({ length: 16 }, (_, i) => <rect key={i} x={-100 + (i % 4) * 50} y={-100 + Math.floor(i / 4) * 50} width="50" height="50"
        fill={(i + Math.floor(i / 4)) % 2 ? "#9c6b43" : "#ead2a6"} />)}
    </g>
    <g transform="translate(70 70) scale(3)"><Piece code="N" /></g>
    <g transform="translate(150 40) scale(3.6)"><Piece code="k" /></g>
    <circle cx="282" cy="40" r="9" fill="var(--signal)" />
    <path d="M282 49v40" stroke="var(--signal)" strokeWidth="3" opacity=".6" />
  </svg>;
}
`;

const ENGINE = String.raw`import { useEffect, useMemo } from "react";
import { buzz, sound, type Song } from "./fx";
import { SUBJECT } from "./identity";
import { Piece } from "./pieces";
import { LEVELS, apply, boardKey, colorOf, computerMoves, inCheck, initial, legalMoves, names, outcome, positionKey, promotions, square, type Move, type Promotion } from "./rules";

export const song: Song = {
  bpm: 72, root: 45, scale: [0, 2, 3, 5, 7, 8, 10],
  bass: [0, null, null, null, null, null, null, null, 5, null, null, null, 3, null, null, null],
  lead: [null, null, 7, null, null, null, 9, null, null, null, 8, null, 7, null, null, null, null, null, 4, null, null, null, 5, null, 4, null, null, null, 2, null, null, null],
  drums: "----------------", bassWave: "sine", leadWave: "triangle", volume: 0.7,
};

const material: Record<string, number> = { p: 10, n: 30, b: 30, r: 50, q: 90 };
const START: Record<string, number> = { P: 8, N: 2, B: 2, R: 2, Q: 1, p: 8, n: 2, b: 2, r: 2, q: 1 };
const WORTH: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };

export function fresh() {
  const pos = initial(), legal = legalMoves(pos);
  return { pos, legal, history: { [positionKey(pos, legal)]: 1 } as Record<string, number>, boards: { [boardKey(pos)]: 1 } as Record<string, number>,
    score: 0, detail: "Your move · White", over: "", selected: -1, promoting: [] as Move[], last: null as Move | null };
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
  const bk = boardKey(pos);
  return { ...g, pos, legal, score, over, history: { ...g.history, [key]: times }, boards: { ...g.boards, [bk]: (g.boards[bk] ?? 0) + 1 },
    selected: -1, promoting: [], last: move,
    detail: over || notation + (check ? " · Check" : "") + (player ? " · " + SUBJECT + " to move" : " · Your move") };
}

function pick(g: State, target: number): State {
  if (g.pos.turn !== "w" || g.over || g.promoting.length) return g;
  const piece = g.pos.board[target];
  if (piece && colorOf(piece) === "w" && !g.legal.some((m) => m.from === g.selected && m.to === target)) {
    if (!g.legal.some((move) => move.from === target)) return g;
    return { ...g, selected: target === g.selected ? -1 : target };
  }
  const legal = g.legal.filter((move) => move.from === g.selected && move.to === target);
  if (!legal.length) return g;
  if (legal.length > 1) return { ...g, promoting: legal, detail: "Choose a piece for your pawn." };
  return execute(g, legal[0]);
}

function taken(board: string[], side: "w" | "b") {
  const left: Record<string, number> = {};
  for (const p of board) if (p) left[p] = (left[p] ?? 0) + 1;
  // Pieces of the other side that this side has taken, biggest first.
  return Object.keys(START).filter((p) => (side === "w" ? p === p.toLowerCase() : p !== p.toLowerCase()))
    .sort((a, b) => WORTH[b.toLowerCase()] - WORTH[a.toLowerCase()])
    .flatMap((p) => Array<string>(Math.max(0, START[p] - (left[p] ?? 0))).fill(p));
}

export function Board({ state, update, level }: { state: State; update: Update; level: number }) {
  const waiting = state.pos.turn === "b" && !state.over;
  const checked = inCheck(state.pos);
  const king = state.pos.board.indexOf(state.pos.turn === "w" ? "K" : "k");

  useEffect(() => {
    if (!state.last) return;
    if (state.over) return;
    if (checked) { sound.error(); buzz([20, 30, 20]); }
    else if (state.history && state.last && state.pos.board[state.last.to]) { sound.thud(); buzz(8); }
  }, [state.last]);

  useEffect(() => {
    if (!waiting) return;
    const setting = LEVELS[level] ?? LEVELS[1];
    const work = computerMoves(state.pos, setting.depth, { budgetMs: setting.budgetMs, noise: setting.noise, seen: state.boards });
    let raf = 0;
    const advance = () => {
      // Think in slices so the board keeps painting while the computer searches.
      const until = performance.now() + 12;
      do {
        const part = work.next();
        if (part.done) {
          if (part.value) update(execute(state, part.value), false);
          return;
        }
      } while (performance.now() < until);
      raf = requestAnimationFrame(advance);
    };
    const timer = setTimeout(() => { raf = requestAnimationFrame(advance); }, 260);
    return () => { clearTimeout(timer); cancelAnimationFrame(raf); };
  }, [state, waiting, update, level]);

  const lost = useMemo(() => ({ w: taken(state.pos.board, "w"), b: taken(state.pos.board, "b") }), [state.pos.board]);
  const lead = lost.w.reduce((n, p) => n + WORTH[p.toLowerCase()], 0) - lost.b.reduce((n, p) => n + WORTH[p.toLowerCase()], 0);
  const last = state.last;

  return <div className="board-shell quad" data-game-area>
    <div className="player rival" data-turn={waiting} aria-hidden>
      <span className="avatar">{SUBJECT.slice(0, 1)}</span>
      <span className="who">{SUBJECT}<small>{["Easy", "Medium", "Hard"][level]} · Black</small></span>
      <span className="loot">{lost.b.map((p, i) => <Piece key={i} code={p} />)}{lead < 0 && <b>+{-lead}</b>}</span>
      {waiting && <span className="dots"><i /><i /><i /></span>}
    </div>
    <div className="table">
      <div className="chess-grid" aria-label="Chessboard">
        {state.pos.board.map((p, at) => {
          const own = p && colorOf(p) === "w";
          const selected = state.selected === at;
          const legal = state.legal.some((move) => move.from === state.selected && move.to === at);
          const movable = own && state.legal.some((move) => move.from === at);
          const label = square(at) + (p ? ", " + (own ? "White " : "Black ") + names[p.toLowerCase()] : ", empty") + (legal ? ", legal target" : "");
          const arrived = last?.to === at;
          const dx = last ? (last.from % 8) - (last.to % 8) : 0;
          const dy = last ? Math.floor(last.from / 8) - Math.floor(last.to / 8) : 0;
          return <button type="button" key={at} aria-label={label} disabled={waiting || Boolean(state.promoting.length) || (!movable && !legal)}
            aria-pressed={own ? selected : undefined} data-selected={selected} data-dark={(at % 8 + Math.floor(at / 8)) % 2 === 1}
            data-last={last?.from === at || last?.to === at} data-legal={legal} data-capture={legal && Boolean(p)}
            data-check={checked && at === king}
            onClick={() => { const next = pick(state, at); update(next, Boolean(next.last !== state.last)); }}>
            {at % 8 === 0 && <small className="rank" aria-hidden>{square(at)[1]}</small>}
            {at >= 56 && <small className="file" aria-hidden>{square(at)[0]}</small>}
            {p && <span className={arrived ? "slide" : undefined} style={arrived ? { ["--dx" as string]: dx, ["--dy" as string]: dy } : undefined}><Piece code={p} /></span>}
          </button>;
        })}
      </div>
      {state.promoting.length > 0 && <div className="promotion" role="group" aria-label="Choose a promotion">
        <p>Promote to</p>
        {promotions.map((p: Promotion) => <button key={p} type="button" aria-label={names[p]}
          onClick={() => update(execute(state, state.promoting.find((move) => move.promotion === p)!))}><Piece code={p.toUpperCase()} /></button>)}
      </div>}
    </div>
    <div className="player you" data-turn={!waiting && !state.over} aria-hidden>
      <span className="avatar">You</span>
      <span className="who">You<small>White</small></span>
      <span className="loot">{lost.w.map((p, i) => <Piece key={i} code={p} />)}{lead > 0 && <b>+{lead}</b>}</span>
    </div>
    <p className="board-info" aria-live="polite" data-check={checked}>{state.detail}</p>
  </div>;
}
`;

const CSS = String.raw`
.backdrop { background:
  radial-gradient(ellipse at 50% -10%, rgba(255,226,163,.38), transparent 55%),
  repeating-linear-gradient(8deg, rgba(0,0,0,.18) 0 3px, transparent 3px 11px),
  linear-gradient(#24170f, #3b2617 60%, #1a100a); }
.logo { color: #f7e6c4; font-variant: small-caps; letter-spacing: .02em; text-shadow: 0 2px 0 #6e4527, 0 12px 28px rgba(0,0,0,.6); }
.kicker { color: #efcd83; }
.quad { gap: 10px; max-width: 520px !important; }
.player { position: relative; display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 16px; background: rgba(20,12,7,.6); color: #f7ecd9; border: 2px solid transparent; }
.player[data-turn="true"] { border-color: var(--signal); box-shadow: 0 0 18px rgba(239,205,131,.3); }
.avatar { display: grid; place-items: center; width: 38px; height: 38px; border-radius: 50%; background: var(--signal); color: #2b1d10; font: 900 .85rem/1 var(--heading); flex: none; }
.player.you .avatar { background: #fbf3e2; }
.who { display: grid; font-weight: 800; line-height: 1.15; min-width: 0; }
.who small { font-weight: 650; opacity: .85; font-size: .74rem; }
.loot { margin-left: auto; display: flex; align-items: center; flex-wrap: wrap; justify-content: flex-end; max-width: 50%; }
.loot .piece { width: 20px; height: 20px; margin-left: -6px; }
.loot b { margin-left: 4px; color: var(--signal); font-size: .85rem; }
.player .dots { position: absolute; right: 10px; bottom: -6px; display: flex; gap: 3px; }
.player .dots i { width: 6px; height: 6px; border-radius: 50%; background: var(--signal); }
.table { position: relative; padding: 10px; border-radius: 14px; background: linear-gradient(145deg, #7a4d2b, #4a2c17); box-shadow: inset 0 2px 0 rgba(255,255,255,.15), 0 24px 50px rgba(0,0,0,.55); }
.chess-grid { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); border-radius: 4px; overflow: hidden; box-shadow: 0 0 0 2px #2b1a0e; }
.chess-grid button { position: relative; display: grid; place-items: center; min-width: 0; min-height: 0; aspect-ratio: 1; padding: 0; border: 0; border-radius: 0;
  background: #ecd5a8 repeating-linear-gradient(100deg, rgba(150,100,50,.07) 0 2px, transparent 2px 7px); color: #6e4527; }
.chess-grid button[data-dark="true"] { background: #a8744a repeating-linear-gradient(100deg, rgba(60,30,10,.12) 0 2px, transparent 2px 6px); color: #f3e1bd; }
.chess-grid button[data-last="true"] { box-shadow: inset 0 0 0 100px rgba(255,214,90,.32); }
.chess-grid button[data-selected="true"] { box-shadow: inset 0 0 0 100px rgba(255,200,60,.55), inset 0 0 0 3px #6e4a12; }
.chess-grid button[data-check="true"] { background: radial-gradient(circle, #ff4b3a 0 30%, rgba(255,75,58,.4) 55%, transparent 75%), #ecd5a8; }
.chess-grid button[data-legal="true"]::after { content: ""; position: absolute; width: 30%; aspect-ratio: 1; border-radius: 50%; background: rgba(40,26,14,.38); pointer-events: none; }
.chess-grid button[data-capture="true"]::after { width: 88%; background: transparent; border: 4px solid rgba(40,26,14,.45); }
.chess-grid button:focus-visible { outline: 3px solid #1a7cff; outline-offset: -3px; z-index: 2; }
.chess-grid button > span { display: block; width: 90%; height: 90%; z-index: 1; }
.chess-grid .piece { width: 100%; height: 100%; filter: drop-shadow(0 2px 1.5px rgba(0,0,0,.45)); }
.chess-grid small { position: absolute; font: 800 .55rem/1 system-ui, sans-serif; pointer-events: none; }
.chess-grid .rank { left: 3px; top: 3px; }
.chess-grid .file { right: 3px; bottom: 2px; }
.promotion { position: absolute; inset: 30% 6%; z-index: 3; display: grid; grid-template-columns: repeat(4, 1fr); align-content: center; gap: 8px; padding: 14px; border-radius: 18px; background: var(--paper); box-shadow: 0 20px 50px rgba(0,0,0,.5); }
.promotion p { grid-column: 1 / -1; margin: 0; text-align: center; font: 900 1.1rem/1 var(--heading); color: var(--ink); }
.promotion button { aspect-ratio: 1; padding: 6px; border: 2px solid var(--color-border); border-radius: 12px; background: #ecd5a8; }
.promotion .piece { width: 100%; height: 100%; }
.quad .board-info { text-align: center; padding: 8px 12px; border-radius: 12px; background: var(--paper); color: var(--ink); font-weight: 800; }
.quad .board-info[data-check="true"] { background: #ffd2c8; }
@media (prefers-reduced-motion: no-preference) {
  .slide { animation: slide .28s cubic-bezier(.2,.8,.3,1); }
  .player .dots i { animation: dot 1s infinite; }
  .player .dots i:nth-child(2) { animation-delay: .15s; }
  .player .dots i:nth-child(3) { animation-delay: .3s; }
}
@keyframes slide { from { transform: translate(calc(var(--dx) * 111%), calc(var(--dy) * 111%)); } }
@keyframes dot { 50% { transform: translateY(-4px); opacity: .5; } }
`;

export const chess = createGame({
  id: "chess", day: 28, mode: "board", style: "turns", levels: true,
  name: "Checkmate at the Quad", tagline: "Take White against the quad’s chess regular under the evening lamp.",
  place: "Student union · Chess table", subject: {
    label: "Chess rival", value: "Quad regular",
    prompt: "Set SUBJECT to a short name for the computer rival. Leave the rules and search untouched.",
  },
  how: ["Select a White piece, then choose a highlighted square. Tab and Enter also work.",
    "Castle by moving the king two squares. Choose a piece when a pawn reaches the far rank.",
    "Checkmate wins. Repeating a position three times, fifty moves without a capture or pawn move, or stalemate draws."],
  art: {
    colors: ["#24170f", "#f7efe0", "#2b1d10", "#6b4c36", "#efcd83"],
    font: '"Didot", "Bodoni 72", "Book Antiqua", Georgia, serif',
    title: TITLE,
    css: CSS,
  },
  extraFiles: { "src/play/rules.ts": CHESS_RULES, "src/play/pieces.tsx": PIECES },
  engine: ENGINE,
});
