// @vitest-environment node
import { runInThisContext } from "node:vm";
import { transformSync } from "esbuild";
import { describe, expect, it } from "vitest";

import { chess } from "./chess";
import { fourInARow } from "./four-in-a-row";
import { GAME_BUILDS } from "./games";
import { mazeEscape } from "./maze-escape";

type Promotion = "q" | "r" | "b" | "n";
type Move = { from: number; to: number; promotion?: Promotion; enPassant?: true; castle?: "king" | "queen" };
type Position = { board: string[]; turn: "w" | "b"; rights: string; ep: number; half: number; ply: number };
type Chess = {
  initial(): Position;
  fromFen(fen: string): Position;
  indexOfSquare(square: string): number;
  legalMoves(g: Position): Move[];
  apply(g: Position, move: Move): Position;
  inCheck(g: Position): boolean;
  outcome(g: Position, moves: Move[], times: number): string;
  computerMoves(g: Position, depth: number, options?: { budgetMs?: number; noise?: number; seen?: Record<string, number>; report?: { depth: number; nodes: number; ms: number } }): Generator<void, Move | undefined>;
  LEVELS: { depth: number; budgetMs: number; noise: number }[];
};

function loadGenerated<T>(path: string, source: string, dependencies: Record<string, unknown> = {}, clock: { now(): number } = performance): T {
  const { code } = transformSync(source, { format: "cjs", loader: path.endsWith(".tsx") ? "tsx" : "ts" });
  const load = runInThisContext("(function(module, require, performance) {\n" + code + "\n})", { filename: path });
  const generated = { exports: {} };
  load(generated, (id: string) => {
    if (!Object.hasOwn(dependencies, id)) throw new Error("Unexpected generated import " + id);
    return dependencies[id];
  }, clock);
  return generated.exports as T;
}

const rules = loadGenerated<Chess>("rules.ts", chess.files["src/play/rules.ts"]);
const { initial, fromFen, indexOfSquare: at, legalMoves, apply, inCheck, outcome, computerMoves } = rules;
function computerMove(g: Position, depth: number): Move {
  const search = computerMoves(g, depth);
  let part = search.next();
  while (!part.done) part = search.next();
  expect(part.value).toBeDefined();
  return part.value!;
}
function perft(g: Position, depth: number): number {
  if (!depth) return 1;
  return legalMoves(g).reduce((sum, move) => sum + perft(apply(g, move), depth - 1), 0);
}
function move(g: Position, from: string, to: string) {
  const found = legalMoves(g).find((m) => m.from === at(from) && m.to === at(to));
  expect(found, from + " to " + to).toBeDefined();
  return found!;
}

describe("published chess move generator", () => {
  it("matches reference node counts from the start and the Kiwipete position", () => {
    const kiwipete = fromFen("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1");
    expect([1, 2, 3, 4].map((depth) => perft(initial(), depth))).toEqual([20, 400, 8902, 197281]);
    expect([1, 2, 3].map((depth) => perft(kiwipete, depth))).toEqual([48, 2039, 97862]);
  });

  // Reference counts from chessprogramming.org "Perft Results" (positions 3, 4 and its mirror, and 5).
  it("matches reference node counts for endgame, promotion-heavy and tricky-check positions", () => {
    expect([1, 2, 3, 4].map((d) => perft(fromFen("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1"), d))).toEqual([14, 191, 2812, 43238]);
    expect([1, 2, 3].map((d) => perft(fromFen("r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1"), d))).toEqual([6, 264, 9467]);
    expect([1, 2, 3].map((d) => perft(fromFen("r2q1rk1/pP1p2pp/Q4n2/bbp1p3/Np6/1B3NBn/pPPP1PPP/R3K2R b KQ - 0 1"), d))).toEqual([6, 264, 9467]);
    expect([1, 2, 3].map((d) => perft(fromFen("rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8"), d))).toEqual([44, 1486, 62379]);
  });

  it("moves the rook on both castles and forbids castling through attack", () => {
    const clear = fromFen("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
    const kingside = apply(clear, move(clear, "e1", "g1"));
    expect(kingside.board[at("f1")]).toBe("R");
    expect(kingside.rights).toBe("kq");
    const queenside = apply(clear, move(clear, "e1", "c1"));
    expect(queenside.board[at("d1")]).toBe("R");
    const attacked = fromFen("r3kr1r/8/8/8/8/8/8/R3K2R w KQ - 0 1");
    expect(legalMoves(attacked).filter((m) => m.castle).map((m) => m.castle)).toEqual(["queen"]);
  });

  it("permits en passant immediately, removes the passed pawn, and respects pins", () => {
    const ready = fromFen("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2");
    const capture = move(ready, "e5", "d6");
    expect(capture.enPassant).toBe(true);
    const next = apply(ready, capture);
    expect(next.board[at("d5")]).toBe("");
    expect(next.board[at("d6")]).toBe("P");
    expect(next.ep).toBe(-1);
    const pinned = fromFen("4r1k1/8/8/3pP3/8/8/8/4K3 w - d6 0 2");
    expect(legalMoves(pinned).some((m) => m.enPassant)).toBe(false);
  });

  it("allows all four promotions for either colour, including an underpromotion capture", () => {
    const white = fromFen("1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1");
    const choices = legalMoves(white).filter((m) => m.from === at("a7") && m.to === at("b8"));
    expect(choices.map((m) => m.promotion)).toEqual(["q", "r", "b", "n"]);
    expect(apply(white, choices[3]).board[at("b8")]).toBe("N");
    const black = fromFen("4k3/8/8/8/8/8/p7/4K3 b - - 0 1");
    expect(legalMoves(black).filter((m) => m.from === at("a2")).map((m) => m.promotion)).toEqual(["q", "r", "b", "n"]);
  });

  it("distinguishes checkmate, stalemate, and automatic draws", () => {
    const mate = fromFen("7k/6Q1/5K2/8/8/8/8/8 b - - 150 80");
    const stale = fromFen("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
    expect(inCheck(mate)).toBe(true);
    expect(inCheck(stale)).toBe(false);
    expect(outcome(mate, legalMoves(mate), 1)).toBe("White wins by checkmate.");
    expect(outcome(stale, legalMoves(stale), 1)).toBe("Draw by stalemate.");
    const bare = fromFen("7k/8/8/8/8/8/8/K7 w - - 0 1");
    expect(outcome(bare, legalMoves(bare), 1)).toBe("Draw by insufficient material.");
    const half = fromFen("r3k3/8/8/8/8/8/8/R3K3 w - - 100 80");
    expect(outcome(half, legalMoves(half), 1)).toBe("Draw by the 50-move rule.");
    const early = fromFen("r3k3/8/8/8/8/8/8/R3K3 w - - 99 80");
    expect(outcome(early, legalMoves(early), 2)).toBe("");
    expect(outcome(initial(), legalMoves(initial()), 3)).toBe("Draw by threefold repetition.");
    // Checkmate on or after the hundredth half-move still wins.
    expect(outcome(mate, legalMoves(mate), 3)).toBe("White wins by checkmate.");
    const knights = fromFen("7k/8/8/8/8/8/8/KNN5 w - - 0 1");
    expect(outcome(knights, legalMoves(knights), 1)).toBe("");
  });

  it("finds an immediate mate and sees the recapture behind poisoned material", () => {
    const finish = fromFen("8/8/8/8/8/5k2/4q3/7K b - - 0 1");
    const matingMove = computerMove(finish, 2);
    const mated = apply(finish, matingMove);
    expect(outcome(mated, legalMoves(mated), 1)).toBe("Black wins by checkmate.");
    const trap = fromFen("4k3/8/3q4/8/3R4/8/8/3RK3 b - - 0 1");
    expect(legalMoves(trap)).toContainEqual(computerMove(trap, 2));
    expect(computerMove(trap, 2)).not.toEqual(move(trap, "d6", "d4"));
  });
  // Runs on a pretend clock, so the speed of the machine running the test can't change the result (D283).
  // The search yields every 64 positions. Each yield counts as 3 ms, about 21 positions a millisecond: a
  // healthy CI runner manages about 36, and the slow one that stopped a release managed 12.
  // Depth 3 takes 7,044 positions here. Medium's budget allows about 11,700 and Hard's about 21,300, so a
  // search that wastes positions, or a smaller budget, falls short of depth 3.
  it("Medium and Hard answer within their time budgets and reach at least depth 3 in a busy middlegame", () => {
    const msPerYield = 3;
    let clock = 0;
    const timed = loadGenerated<Chess>("rules.ts", chess.files["src/play/rules.ts"], {}, { now: () => clock });
    const busy = fromFen("r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R b KQkq - 2 10");
    for (const [name, level] of [["medium", timed.LEVELS[1]], ["hard", timed.LEVELS[2]]] as const) {
      const report = { depth: 0, nodes: 0, ms: 0 };
      const latest = level.budgetMs + 2 * msPerYield;
      clock = 0;
      let yields = 0;
      const search = timed.computerMoves(busy, level.depth, { budgetMs: level.budgetMs, report });
      let part = search.next();
      while (!part.done) {
        yields++;
        clock += msPerYield;
        // Checked inside the loop: a search that ignores its budget would otherwise run for minutes.
        if (clock > latest) expect.fail(name + " was still searching after its " + level.budgetMs + " ms budget");
        part = search.next();
      }
      console.info("chess " + name, report);
      expect(legalMoves(busy)).toContainEqual(part.value);
      expect(report.ms).toBeLessThanOrEqual(latest);
      expect(report.depth).toBeGreaterThanOrEqual(3);
      // The pretend clock only holds if the search really yields, and checks the time, every 64 positions.
      expect(report.nodes).toBeLessThan((yields + 1) * 64);
    }
  });

  it("takes a hanging queen and does not hang its own", () => {
    const hanging = fromFen("4k3/8/8/2b5/3Q4/8/8/4K3 b - - 0 1");
    expect(apply(hanging, computerMove(hanging, 3)).board.includes("Q")).toBe(false);
    // Black's queen on d5 is attacked by the knight on c3: it must move or be defended, not sit.
    const threatened = fromFen("4k3/8/8/3q4/8/2N5/8/4K3 b - - 0 1");
    const reply = apply(threatened, computerMove(threatened, 3));
    expect(legalMoves(reply).some((m) => reply.board[m.to] === "q")).toBe(false);
  });

  it("yields while searching a busy third ply, and returns a legal move", () => {
    const busy = fromFen("r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R b KQkq - 2 10");
    const search = computerMoves(busy, 3);
    let yields = 0;
    let part = search.next();
    while (!part.done) { yields++; part = search.next(); }
    expect(yields).toBeGreaterThan(20);
    expect(legalMoves(busy)).toContainEqual(part.value);
  });

});

describe("published four-in-a-row opponent", () => {
  type Cols = number[][];
  const ai = loadGenerated<{
    rivalMove(b: Cols, depth: number): number;
    bestMove(b: Cols, maxDepth: number, budgetMs?: number, p?: number): { col: number; depth: number; nodes: number; ms: number };
    levelMove(b: Cols, level: number, random?: () => number): number;
    LEVEL_SEARCH: { depth: number; budget: number; slip: number }[];
  }>("ai.ts", fourInARow.files["src/play/ai.ts"]);

  function wins(b: Cols, col: number) {
    const row = b[col].length - 1, p = b[col][row];
    const at = (x: number, y: number) => x >= 0 && x < 7 && y >= 0 && y < 6 && b[x][y] === p;
    return [[1, 0], [0, 1], [1, 1], [1, -1]].some(([dx, dy]) => {
      let n = 1;
      for (const s of [-1, 1]) for (let i = 1; i < 4 && at(col + dx * i * s, row + dy * i * s); i++) n++;
      return n >= 4;
    });
  }

  /** Plays a full game; returns the winner (1, 2) or 0 for a draw. */
  function playOut(first: (b: Cols) => number, second: (b: Cols) => number) {
    const b: Cols = [[], [], [], [], [], [], []];
    for (let ply = 0; ply < 42; ply++) {
      const p = ply % 2 ? 2 : 1;
      const col = (p === 1 ? first : second)(b.map((c) => c.map((v) => (v === p ? 2 : 1))));
      expect(b[col]?.length ?? 6).toBeLessThan(6);
      b[col].push(p);
      if (wins(b, col)) return p;
    }
    return 0;
  }

  it("takes its win, blocks a rival win, and prefers the centre on a blank board", () => {
    const board = [[], [], [], [2, 2, 2], [], [], []];
    expect(ai.rivalMove(board, 3)).toBe(3);
    expect(ai.rivalMove([[], [], [1, 1, 1], [], [], [], []], 3)).toBe(2);
    expect(ai.rivalMove([[], [], [], [], [], [], []], 3)).toBe(3);
    expect(board[3]).toEqual([2, 2, 2]);
  });

  it("sees a two-way threat coming and stops it a move early", () => {
    // Human holds b1 and c1 with a1, d1 and e1 open: d1 next would threaten both ends. Only a1, d1 or e1 hold.
    const open = [[], [1], [1], [], [], [], [2]];
    expect([0, 3, 4]).toContain(ai.rivalMove(open, 4));
    expect([0, 3, 4]).toContain(ai.levelMove(open, 1));
  });

  it("Hard searches at least depth 8 inside its time budget", () => {
    const hard = ai.LEVEL_SEARCH[2];
    for (const board of [[[], [], [], [], [], [], []], [[1], [2], [1, 2], [2, 1, 1], [], [2], [1]]]) {
      const choice = ai.bestMove(board, hard.depth, hard.budget);
      console.info("four-in-a-row hard", { depth: choice.depth, nodes: choice.nodes, ms: Math.round(choice.ms) });
      expect(choice.depth).toBeGreaterThanOrEqual(8);
      expect(choice.ms).toBeLessThan(hard.budget + 150);
    }
  });

  it("Hard beats Medium and Easy more often than it loses, from varied openings", () => {
    const tally = { hardWins: 0, hardLosses: 0 };
    let seed = 7;
    const random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
    const hard = (b: Cols) => ai.bestMove(b, 9).col;
    for (const opponent of [1, 0]) for (let game = 0; game < 4; game++) {
      const other = (b: Cols) => ai.levelMove(b, opponent, random);
      // Two random opening moves each, so the games differ.
      let opened = 0;
      const opener = (inner: (b: Cols) => number) => (b: Cols) => {
        if (opened++ < 2) { const open = b.flatMap((c, i) => (c.length < 6 ? [i] : [])); return open[Math.floor(random() * open.length)]; }
        return inner(b);
      };
      const hardFirst = game % 2 === 0;
      const result = hardFirst ? playOut(opener(hard), opener(other)) : playOut(opener(other), opener(hard));
      const hardSide = hardFirst ? 1 : 2;
      if (result === hardSide) tally.hardWins++;
      else if (result) tally.hardLosses++;
    }
    console.info("four-in-a-row hard vs medium/easy", tally);
    expect(tally.hardWins).toBeGreaterThan(tally.hardLosses * 2);
  });
});

describe("published maze generator", () => {
  it("carves connected, non-cyclic layouts with a reachable exit across sizes and seeds", () => {
    const randomFile = mazeEscape.files["src/play/random.ts"];
    const random = loadGenerated("random.ts", randomFile, { "../game/probe": { checkSeed: () => undefined } });
    const { generateMaze } = loadGenerated<{ generateMaze(n: number, rng: () => number): boolean[] }>(
      "maze.tsx", mazeEscape.files["src/play/engine.tsx"], { react: {}, "./fx": {}, "./random": random, "./identity": {} },
    );
    for (const n of [7, 9, 11]) {
      const unique = new Set<string>();
      for (let seed = 1; seed <= 24; seed++) {
        let state = seed;
        const map = generateMaze(n, () => {
          state = (Math.imul(1664525, state) + 1013904223) >>> 0;
          return state / 4294967296;
        });
        unique.add(map.map(Number).join(""));
        const seen = new Set([n + 1]);
        const queue = [n + 1];
        let edges = 0;
        for (const p of queue) {
          for (const next of [p - 1, p + 1, p - n, p + n]) {
            if (map[next]) continue;
            edges++;
            if (!seen.has(next)) { seen.add(next); queue.push(next); }
          }
        }
        expect(seen.has((n - 2) * n + n - 2)).toBe(true);
        expect(seen.size).toBe(map.filter((wall) => !wall).length);
        expect(edges / 2).toBe(seen.size - 1);
      }
      expect(unique.size).toBeGreaterThan(5);
    }
  });
});

function luminance(hex: string) {
  const rgb = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
    .map((n) => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4);
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function contrast(a: string, b: string) {
  const left = luminance(a), right = luminance(b);
  return (Math.max(left, right) + 0.05) / (Math.min(left, right) + 0.05);
}

describe("daily game contrast", () => {
  for (const game of GAME_BUILDS) {
    it(game.name + " has 4.5:1 contrast for its main text and button", () => {
      const css = game.files["src/styles.css"];
      const colors = new Map(Array.from(css.matchAll(/--([a-z-]+): (#[0-9a-f]{6});/g), ([, key, value]) => [key, value]));
      const paper = colors.get("paper")!;
      const ink = colors.get("ink")!;
      const accent = colors.get("signal")!;
      const muted = colors.get("muted") ?? "#455d58";
      for (const [fg, bg] of [[ink, paper], [muted, paper], [ink, accent]]) {
        expect(contrast(fg, bg), game.id + " " + fg + " against " + bg).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});
