// @vitest-environment node
import { runInThisContext } from "node:vm";
import { transformSync } from "esbuild";
import { describe, expect, it } from "vitest";

import { catchAndDodge } from "./catch-and-dodge";
import { laneRacer } from "./lane-racer";
import { snake } from "./snake";
import type { DailyBuild } from "./types";

/* The published engines of the games that go on until you lose (D274), played here without a browser by two robots:
 * one that can't lose, to see that a ten-minute run keeps bringing something new, and one that plays like a person. */

const DT = 1 / 60;
const STAGE = 45;
type Input = { left: boolean; right: boolean; up: boolean; down: boolean; action: boolean; actionPressed: boolean; pointer: { x: number; y: number; down: boolean } };
type Run = { t: number; x: number; y: number; speed: number; score: number; over: string; stage: number; twists: string[]; powers: { id: string }[] };
type Engine<G extends Run> = {
  fresh(): G;
  step(g: G, input: Input, dt: number, fx: unknown, spawn: (kind: string) => void): void;
  STAGES: { name: string; note: string; twist: string }[];
  POWERS: { id: string; name: string; seconds: number }[];
};

function numbers(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function load<T>(build: DailyBuild, seed: number): T {
  const quiet: unknown = new Proxy(() => undefined, { get: () => quiet, apply: () => undefined });
  const ready: Record<string, unknown> = { "./fx": { buzz: quiet, glow: quiet, layer: quiet, shadow: quiet, sound: quiet }, "../game/probe": { checkSeed: () => seed } };
  const open = (path: string): unknown => {
    if (ready[path]) return ready[path];
    const { code } = transformSync(build.files["src/play/" + path.slice(2) + ".ts"], { format: "cjs", loader: "ts" });
    const generated = { exports: {} };
    runInThisContext("(function(module, require) {\n" + code + "\n})", { filename: path })(generated, open);
    return (ready[path] = generated.exports);
  };
  return open("./engine") as T;
}

const nothing: (word: string) => void = () => {};
const fx = { burst() {}, ring() {}, pop: nothing, shake() {}, flash() {} };
const idle = (): Input => ({ left: false, right: false, up: false, down: false, action: false, actionPressed: false, pointer: { x: 0, y: 0, down: false } });
const tapAt = (x: number, y = 600): Input => ({ ...idle(), action: true, actionPressed: true, pointer: { x, y, down: true } });

/** Plays until it is over or the time is up. each() runs before every step and says what to press. */
function play<G extends Run>(engine: Engine<G>, seconds: number, each: (g: G) => Input, seen: (kind: string) => void = () => {}, effects: typeof fx = fx) {
  const g = engine.fresh();
  while (g.t < seconds && !g.over) {
    const input = each(g);
    g.t += DT;
    engine.step(g, input, DT, effects, seen);
  }
  return g;
}

/** What each 45-second window of a run brought: its stage and twists. */
function watcher() {
  const windows = new Map<number, string>();
  return { windows, look: (g: Run) => { if (g.stage >= 0) windows.set(g.stage, [...g.twists].sort().join("+")); } };
}

function expectNews(windows: Map<number, string>, seconds: number) {
  const all = [...windows.values()];
  expect(all).toHaveLength(Math.floor(seconds / STAGE) + (seconds % STAGE ? 1 : 0));
  expect(new Set(all).size, "a window repeated an earlier one: " + all.join(", ")).toBe(all.length);
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/** A run nobody is steering has to end by itself, or a score could be left to climb. */
function expectEnds<G extends Run>(engine: Engine<G>, seconds: number) {
  const g = play(engine, seconds, idle);
  expect(g.over, "nobody playing, and still going after " + seconds + " seconds").not.toBe("");
}

/** Checks a person-like robot's runs: most people see the second stage, and everyone loses in the end. */
function expectFairPace(name: string, lengths: number[]) {
  const mid = median(lengths);
  console.info(name + " robot run lengths, seconds", { shortest: Math.round(Math.min(...lengths)), middle: Math.round(mid), longest: Math.round(Math.max(...lengths)) });
  expect(mid, name + " middle run").toBeGreaterThan(50);
  expect(mid, name + " middle run").toBeLessThan(300);
  expect(Math.max(...lengths), name + " longest run").toBeLessThan(1200);
}

describe("Shuttle Weave without an end", () => {
  type Car = { lane: number; y: number; speed: number; hit: boolean; shift?: { to: number; at: number } };
  type G = Run & { lane: number; lives: number; hurt: number; cars: Car[]; tickets: unknown[]; random: () => number };
  type Weave = Engine<G>;

  /**
   * Works out the whole road ahead for itself, back to front: from which lane, at which point, can everything still be missed?
   * It crosses only when staying would leave no way out. One crash means the road was blocked.
   */
  function planner() {
    const STEP = 12;
    const inLane = (c: Car, lane: number, d: number) => {
      const y = c.y + (1 - c.speed) * d;
      if (c.hit || Math.abs(y - 600) > 100) return false;
      if (!c.shift) return c.lane === lane;
      return (c.lane === lane && y < c.shift.at + 90) || (c.shift.to === lane && y > c.shift.at);
    };
    return (g: G) => {
      if (Math.abs(g.x - [92, 180, 268][g.lane]) > 4) return idle();
      const steps = Math.ceil(Math.max(0, ...g.cars.map((c) => (720 - c.y) / (1 - c.speed))) / STEP) + 1;
      const free = [0, 1, 2].map((lane) => Array.from({ length: steps + 1 }, (_, i) => !g.cars.some((c) => inLane(c, lane, i * STEP))));
      const ok = [0, 1, 2].map(() => new Array<boolean>(steps + 1).fill(true));
      const across = Math.ceil((g.speed * 0.34) / STEP);
      const crosses = (from: number, to: number, i: number) => {
        for (let k = i; k <= Math.min(steps, i + across); k++) if (!free[from][k] || !free[to][k]) return false;
        return ok[to][Math.min(steps, i + across)];
      };
      const next = (lane: number) => [lane - 1, lane + 1].filter((l) => l >= 0 && l < 3);
      for (let i = steps - 1; i >= 0; i--) for (const lane of [0, 1, 2]) ok[lane][i] = free[lane][i] && (ok[lane][i + 1] || next(lane).some((to) => crosses(lane, to, i)));
      const wait = Math.min(steps, 2);
      if (ok[g.lane][wait]) return idle();
      const way = next(g.lane).find((to) => crosses(g.lane, to, 0));
      return way === undefined ? idle() : tapAt(way > g.lane ? 300 : 60);
    };
  }

  it("brings something new in every 45 seconds for ten minutes, with all power-ups, and always leaves a way through", () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const engine = load<Weave>(laneRacer, seed);
      const kinds = new Set<string>();
      const { windows, look } = watcher();
      const plan = planner();
      let bumps = 0, most = 0, fastest = 0;
      const end = play(engine, 600, (g) => {
        look(g);
        if (g.lives < 3) { bumps += 3 - g.lives; g.lives = 3; }
        // Without the shield, so it can't hide a crash.
        g.powers = g.powers.filter((p) => p.id !== "shield");
        most = Math.max(most, g.cars.length + g.tickets.length);
        if (!g.powers.some((p) => p.id === "turbo")) fastest = Math.max(fastest, g.speed);
        return plan(g);
      }, (k) => kinds.add(k), { ...fx, pop: (word) => { if (word === "Shield used") bumps++; } });
      bumps += 3 - end.lives;
      expectNews(windows, 600);
      for (const p of engine.POWERS) expect(kinds).toContain(p.name.toLowerCase());
      expect(kinds).toContain("barrier");
      expect(most).toBeLessThan(30);
      expect(fastest).toBeLessThan(900);

      expect(bumps).toBe(0);
    }
  });

  it("is fair: a robot that plays like a person sees later stages, and loses in the end", () => {
    const lengths = (slips: number) => Array.from({ length: 60 }, (_, seed) => {
      const engine = load<Weave>(laneRacer, seed + 100);
      const luck = numbers(seed * 7 + 5);
      let think = 0, press = 0;
      return play(engine, 1200, (g) => {
        // Looks again every 0.28 s, acts on what it saw then, and sometimes slips.
        if (g.t >= think) {
          think = g.t + 0.28;
          const room = [0, 1, 2].map((lane) => Math.min(900, ...g.cars.filter((c) => !c.hit && c.y < 700 && (c.lane === lane || c.shift?.to === lane)).map((c) => (510 - c.y) / (1 - c.speed)).map((d) => Math.max(d, 0))));
          press = 0;
          if (luck() < slips) press = luck() < 0.5 ? -1 : 1;
          else if (room[g.lane] < 420) {
            const best = [g.lane - 1, g.lane + 1].filter((l) => l >= 0 && l < 3).sort((a, b) => room[b] - room[a])[0];
            if (room[best] > room[g.lane] + 40) press = best - g.lane;
          }
          if (press) return tapAt(press > 0 ? 300 : 60);
        }
        return idle();
      }).t;
    });
    // A clumsier player, who slips about every four seconds, still sees the second stage.
    const clumsy = median(lengths(0.07));
    console.info("Shuttle Weave clumsy robot, middle run", Math.round(clumsy));
    expect(clumsy).toBeGreaterThan(STAGE);
    expectFairPace("Shuttle Weave", lengths(0.04));
  });
});

describe("A run nobody is steering", () => {
  it("ends by itself", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      expectEnds(load<Engine<Run>>(laneRacer, seed), 300);
      expectEnds(load<Engine<Run>>(catchAndDodge, seed), 300);
      expectEnds(load<Engine<Run>>(snake, seed), 300);
    }
  });
});

describe("Tray Catch without an end", () => {
  type Drop = { x: number; y: number; vx: number; vy: number; kind: number };
  type G = Run & { lives: number; drops: Drop[]; splash: { x: number; at: number }; wind: number; stageAge: number };
  const hold = (x: number): Input => ({ ...idle(), action: true, pointer: { x, y: 600, down: true } });
  /** About how many seconds until a drop is at the tray. */
  const lands = (g: G, d: Drop) => (618 - d.y) / Math.max(d.vy, g.speed * 0.8);

  /**
   * Looks at everything hot in the air and works back from the last to land: where can the tray be for each one,
   * and still get to a safe place for the next, moving no faster than the arrow keys do, and starting 0.12 s late? A burn means there was nowhere.
   */
  function plan(g: G) {
    const REACH = 340;
    const hot = g.drops.filter((d) => d.kind === 1 && d.y < 618).map((d) => {
      let { x, y, vy } = d, after = 0, wind = g.wind;
      while (y < 618) {
        vy = Math.min(g.speed * 1.1, vy + 520 * DT); y += vy * DT; after += DT;
        // Sees the wind turning, as a player does from the way things fall.
        wind += ((g.twists.includes("wind") ? Math.sin((g.stageAge + after) * 0.9) * 62 : 0) - wind) * DT * 3;
        x += (d.vx + wind) * DT;
      }
      return { x: Math.max(20, Math.min(340, x)), after };
    });
    if (g.splash.at > g.t - DT) hot.push({ x: g.splash.x, after: Math.max(0, g.splash.at - g.t) });
    hot.sort((a, b) => a.after - b.after);
    const spots = Array.from({ length: 65 }, (_, i) => 52 + i * 4);
    for (const clear of [74, 68, 64]) {
      let safe = spots, later = Infinity;
      for (const h of [...hot].reverse()) {
        const reach = Math.max(0, later - h.after - 0.12) * REACH;
        const next = safe;
        safe = spots.filter((x) => Math.abs(x - h.x) > clear && next.some((n) => Math.abs(n - x) <= reach));
        later = h.after;
      }
      const near = safe.filter((x) => Math.abs(x - g.x) <= later * REACH + 4).sort((a, b) => Math.abs(a - g.x) - Math.abs(b - g.x))[0];
      if (near !== undefined) return near;
    }
    return g.x;
  }

  it("brings something new in every 45 seconds for ten minutes, with all power-ups, and never makes a pepper impossible to dodge", () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
      const engine = load<Engine<G>>(catchAndDodge, seed);
      const kinds = new Set<string>();
      const { windows, look } = watcher();
      let burns = 0, most = 0, fastest = 0;
      const end = play(engine, 600, (g) => {
        look(g);
        if (g.lives < 3) { burns += 3 - g.lives; g.lives = 3; }
        // Without the guard, so it can't hide a burn.
        g.powers = g.powers.filter((p) => p.id !== "guard");
        most = Math.max(most, g.drops.length);
        fastest = Math.max(fastest, g.speed);
        // With the arrow keys, the slowest way to move the tray.
        const way = plan(g) - g.x;
        return { ...idle(), left: way < -3, right: way > 3 };
      }, (k) => kinds.add(k), { ...fx, pop: (word) => { if (word === "Guard used") burns++; } });
      burns += 3 - end.lives;
      expectNews(windows, 600);
      for (const p of engine.POWERS) expect(kinds).toContain(p.name.toLowerCase());
      expect(kinds).toContain("hot oil");
      expect(most).toBeLessThan(40);
      expect(fastest).toBeLessThan(440);
      expect(burns).toBe(0);
    }
  });

  it("ends the run, and still draws the hearts, when oil and a pepper land together on the last chance", () => {
    const engine = load<Engine<G> & { hud(g: G): string }>(catchAndDodge, 1);
    const g = engine.fresh();
    g.t = 1;
    g.lives = 1;
    g.splash = { x: g.x, at: g.t };
    g.drops = [0, 0].map(() => ({ x: g.x, y: 615, vx: 0, vy: 200, kind: 1, spin: 0, a: 0 }));
    engine.step(g, idle(), 1 / 30, fx, () => {});
    expect(g.drops.filter((d) => d.kind === 1), "both peppers landed").toHaveLength(0);
    expect(g.lives).toBe(0);
    expect(g.over).not.toBe("");
    expect(engine.hud(g)).toBe("♡♡♡");
  });

  it("is fair: a robot that plays like a person sees later stages, and loses in the end", () => {
    const lengths = Array.from({ length: 60 }, (_, seed) => {
      const engine = load<Engine<G>>(catchAndDodge, seed + 100);
      const luck = numbers(seed * 7 + 5);
      let think = 0, aim = 180;
      return play(engine, 1200, (g) => {
        // Looks again every 0.28 s, goes for the next snack unless a pepper lands there first, is a little off, and sometimes misjudges.
        if (g.t >= think) {
          think = g.t + 0.28;
          const next = g.drops.filter((d) => d.kind !== 1 && d.y < 600).sort((a, b) => b.y - a.y)[0];
          aim = (next ? next.x : g.x) + (luck() - 0.5) * 40;
          const hot = g.drops.filter((d) => d.kind === 1 && d.y < 620 && lands(g, d) < 0.8).map((d) => d.x);
          if (g.splash.at > g.t) hot.push(g.splash.x);
          for (const x of hot) if (Math.abs(x - aim) < 74 && luck() > 0.12) aim = x > 180 ? x - 78 : x + 78;
        }
        const x = Math.max(52, Math.min(308, aim));
        return hold(g.x + Math.max(-9, Math.min(9, x - g.x)) * 3);
      }).t;
    });
    expectFairPace("Tray Catch", lengths);
  });
});

describe("Garden Snake without an end", () => {
  type P = { x: number; y: number };
  type G = Run & { dead: number; body: P[]; prev: P[]; hedges: P[]; mushrooms: (P & { at: number })[]; beetles: P[]; berry: P; treat: P | null; dir: number; acc: number; swipe: unknown };
  const COLS = 15, ROWS = 27;
  const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const to = (p: P, d: number) => ({ x: (p.x + DIRS[d][0] + COLS) % COLS, y: (p.y + DIRS[d][1] + ROWS) % ROWS });
  const key = (p: P) => p.y * COLS + p.x;
  const shut = (g: G, from: P, d: number) => {
    const p = to(from, d);
    return g.twists.includes("fence") && (Math.abs(p.x - from.x) > 1 || Math.abs(p.y - from.y) > 1);
  };
  const blocked = (g: G) => new Set([...g.body.slice(0, -1), ...g.hedges, ...g.mushrooms, ...g.beetles].map(key));
  /** A press beside the head turns the snake that way. */
  const steer = (g: G, d: number): Input => tapAt(g.x + DIRS[d][0] * 60, g.y + DIRS[d][1] * 60);

  /** The first move of the shortest way to a cell, or of the way with the most room. */
  function route(g: G, goal: P) {
    const walls = blocked(g);
    const first = new Map<number, number>();
    const queue: P[] = [];
    for (const d of [0, 1, 2, 3]) {
      const p = to(g.body[0], d);
      if ((d + 2) % 4 !== g.dir && !shut(g, g.body[0], d) && !walls.has(key(p)) && !first.has(key(p))) { first.set(key(p), d); queue.push(p); }
    }
    for (let i = 0; i < queue.length; i++) for (const d of [0, 1, 2, 3]) {
      const p = to(queue[i], d);
      if (!shut(g, queue[i], d) && !walls.has(key(p)) && !first.has(key(p))) { first.set(key(p), first.get(key(queue[i]))!); queue.push(p); }
    }
    return first.get(key(goal)) ?? (queue.length ? first.get(key(queue[queue.length - 1])) : undefined) ?? g.dir;
  }

  it("brings something new in every 45 seconds for ten minutes, with all power-ups, fairly placed", () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const engine = load<Engine<G>>(snake, seed);
      const kinds = new Set<string>();
      const { windows, look } = watcher();
      let clock = 0, falls = 0, last = "", before = new Set<number>();
      while (clock < 600) {
        const g = engine.fresh();
        g.t = clock;
        while (g.t < 600 && !g.over) {
          const now = key(g.body[0]) + ":" + g.dir;
          const input = now === last ? idle() : steer(g, route(g, g.treat ?? g.berry));
          last = now;
          g.t += DT;
          engine.step(g, input, DT, fx, (k) => kinds.add(k));
          look(g);
          const things = [...g.hedges, ...g.mushrooms];
          expect(g.hedges.length).toBeLessThanOrEqual(16);
          expect(g.mushrooms.length).toBeLessThan(60);
          expect(g.beetles.length).toBeLessThan(6);
          expect(g.speed).toBeLessThan(290);
          // Nothing new ever grows right in front of the head.
          for (const p of things) if (!before.has(key(p)) && before.size) {
            const dx = Math.abs(p.x - g.body[0].x), dy = Math.abs(p.y - g.body[0].y);
            expect(Math.min(dx, COLS - dx) + Math.min(dy, ROWS - dy)).toBeGreaterThan(3);
          }
          before = new Set(things.map(key));
        }
        before = new Set();
        clock = g.t;
        if (g.over) falls++;
      }
      expectNews(windows, 600);
      for (const p of engine.POWERS) expect(kinds).toContain(p.name.toLowerCase());
      for (const k of ["plot wall", "mushroom", "beetle", "golden berry"]) expect(kinds).toContain(k);
      console.info("Garden Snake careful robot, seed " + seed, { falls });
    }
  });

  it("is fair: a robot that plays like a person sees later stages, and loses in the end", () => {
    const lengths = Array.from({ length: 60 }, (_, seed) => {
      const engine = load<Engine<G>>(snake, seed + 100);
      const luck = numbers(seed * 7 + 5);
      let last = "", look = 0;
      return play(engine, 1200, (g) => {
        const now = String(key(g.body[0]));
        // Heads straight for the fruit, looking only at the next cell, and misses about one danger in fifteen.
        if (now === last || g.t < look) return idle();
        last = now;
        look = g.t + 0.1;
        const walls = blocked(g);
        const cost = (d: number) => {
          const p = to(g.body[0], d);
          const dx = Math.abs(p.x - g.berry.x), dy = Math.abs(p.y - g.berry.y);
          return dx + dy + (walls.has(key(p)) || shut(g, g.body[0], d) ? 1000 : 0) + (walls.has(key(to(p, d))) ? 6 : 0);
        };
        const inTheWay = walls.has(key(to(g.body[0], g.dir))) || shut(g, g.body[0], g.dir);
        if (inTheWay && luck() < 0.065) return idle();
        const best = [g.dir, (g.dir + 1) % 4, (g.dir + 3) % 4].sort((a, b) => cost(a) - cost(b))[0];
        return best === g.dir ? idle() : steer(g, best);
      }).t;
    });
    expectFairPace("Garden Snake", lengths);
  });
});
