import { createGame } from "./game-runtime";

const TITLE = String.raw`export function TitleArt() {
  return <svg viewBox="0 0 320 260" role="img" aria-label="">
    <defs>
      <radialGradient id="lantern" r="60%"><stop offset="0" stopColor="#ffd98a" stopOpacity=".7" /><stop offset="1" stopColor="#ffd98a" stopOpacity="0" /></radialGradient>
      <linearGradient id="paper" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f3e6c6" /><stop offset="1" stopColor="#d9c394" /></linearGradient>
      <linearGradient id="beam" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#fff2b8" stopOpacity=".9" /><stop offset="1" stopColor="#fff2b8" stopOpacity="0" /></linearGradient>
    </defs>
    <g transform="rotate(-3 160 130)">
      <rect x="22" y="36" width="276" height="196" rx="8" fill="#000" opacity=".3" transform="translate(5 7)" />
      <rect x="22" y="36" width="276" height="196" rx="8" fill="url(#paper)" stroke="#8a6a3a" strokeWidth="3" />
      <g fill="#2f6b4a" opacity=".85"><rect x="44" y="58" width="52" height="30" rx="6" /><rect x="214" y="62" width="64" height="26" rx="6" /><rect x="44" y="176" width="70" height="34" rx="6" /></g>
      <g fill="#34476e"><rect x="120" y="58" width="68" height="30" rx="3" /><rect x="214" y="176" width="64" height="34" rx="3" /><rect x="132" y="108" width="40" height="46" rx="3" /></g>
      <path d="M52 132H110V104H192V150H246V196" fill="none" stroke="#fff6dc" strokeWidth="12" strokeLinejoin="round" strokeLinecap="round" />
      <path d="M52 132H110V104H192V150H246V196" fill="none" stroke="var(--signal)" strokeWidth="4" strokeDasharray="2 9" strokeLinecap="round" />
      <circle cx="52" cy="132" r="9" fill="#1f2a4a" /><circle cx="52" cy="132" r="4" fill="#ffd98a" />
      <g transform="translate(246 196)"><path d="M-12 0V-44M12 0V-44" stroke="#4a3320" strokeWidth="6" /><path d="M-18-44h36" stroke="#4a3320" strokeWidth="6" strokeLinecap="round" />
        <path d="M-14 -44L-34 -150H34L14 -44z" fill="url(#beam)" opacity=".9" /><text y="-52" textAnchor="middle" fontSize="16" fontWeight="900" fill="#8a4a10">G</text></g>
    </g>
    {[[36, 36], [292, 214]].map(([x, y]) => <g key={x}><circle cx={x} cy={y} r="34" fill="url(#lantern)" /><circle cx={x} cy={y} r="6" fill="#ffd98a" stroke="#6b4a1a" strokeWidth="2" /></g>)}
  </svg>;
}
`;

const ENGINE = String.raw`import { useEffect, useRef } from "react";
import { buzz, sound, type Song } from "./fx";
import { randomSource, shuffled } from "./random";
import { SUBJECT } from "./identity";

export const song: Song = {
  bpm: 100, root: 55, scale: [0, 2, 3, 5, 7, 8, 10],
  bass: [0, null, null, null, 0, null, 3, null, 2, null, null, null, 2, null, 4, null],
  lead: [null, null, null, 4, null, 5, null, null, 4, null, 2, null, null, null, null, null, null, 4, null, 7, null, 5, null, null, 4, null, 2, null, 0, null, null, null],
  drums: "k-------k---h---", bassWave: "triangle", leadWave: "sine", volume: 0.75,
};

const directions = [[0, -1], [-1, 0], [0, 1], [1, 0]];
const keys = ["ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight"];
const arrows = ["↑", "←", "↓", "→"];
const names = ["Up", "Left", "Down", "Right"];

export function generateMaze(n: number, random = randomSource()) {
  const walls = Array<boolean>(n * n).fill(true);
  const stack = [[1, 1]];
  walls[n + 1] = false;
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const option = shuffled(directions, random).find(([dx, dy]) => {
      const nx = x + dx * 2, ny = y + dy * 2;
      return nx > 0 && ny > 0 && nx < n - 1 && ny < n - 1 && walls[ny * n + nx];
    });
    if (!option) { stack.pop(); continue; }
    const [dx, dy] = option;
    const nx = x + dx * 2, ny = y + dy * 2;
    walls[(y + dy) * n + x + dx] = walls[ny * n + nx] = false;
    stack.push([nx, ny]);
  }
  return walls;
}

export function fresh(level = 0, score = 0) {
  const n = [7, 9, 11][level];
  return { level, n, score, walls: generateMaze(n), x: 1, y: 1, visited: [n + 1],
    steps: n * n - 4, cleared: false, detail: "Start at the porter’s lodge.", over: "" };
}
export type State = ReturnType<typeof fresh>;
type Update = (next: State, input?: boolean) => void;

function walk(g: State, direction: number): State {
  if (g.cleared || g.over) return g;
  const [dx, dy] = directions[direction];
  const x = g.x + dx, y = g.y + dy;
  const index = y * g.n + x;
  const wall = g.walls[index];
  const steps = g.steps - 1;
  const found = !wall && !g.visited.includes(index);
  const cleared = !wall && x === g.n - 2 && y === g.n - 2;
  const score = g.score + (found ? 2 : 0) + (cleared ? 25 + steps : 0);
  const detail = cleared ? SUBJECT + " reached!" : wall ? "Wall ahead. Find another turn." : found ? "New path +2" : "Back on a marked path.";
  return { ...g, x: wall ? g.x : x, y: wall ? g.y : y, steps, score, cleared, detail,
    visited: found ? [...g.visited, index] : g.visited,
    over: cleared && g.level === 2 ? "All three gates reached." : !cleared && steps === 0 ? "The gate closed." : "" };
}

export function Board({ state, update }: { state: State; update: Update; level?: number }) {
  const start = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const next = keys.indexOf(event.key);
      if (next < 0 || event.repeat) return;
      event.preventDefault();
      update(walk(state, next));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [state, update]);

  useEffect(() => {
    if (state.detail.startsWith("Wall")) { sound.thud(); buzz(25); }
  }, [state.steps]);
  useEffect(() => {
    if (state.cleared) { sound.win(); buzz([20, 40, 20, 40, 60]); }
  }, [state.cleared]);

  const { n } = state;
  const seen = new Set(state.visited);
  const open = names.filter((_, i) => !state.walls[(state.y + directions[i][1]) * n + state.x + directions[i][0]]);
  function remembered(cx: number, cy: number) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x >= 0 && y >= 0 && x < n && y < n && seen.has(y * n + x)) return true;
    }
    return false;
  }
  const total = state.n * state.n - 4;
  return <div className="campus board-shell" data-game-area>
    <div className="campus-head">
      <h2>{SUBJECT} · Route {state.level + 1}</h2>
      <b className="oil" data-low={state.steps < total * 0.25}>{state.steps} steps</b>
    </div>
    <div className="oil-bar" aria-hidden><i style={{ width: Math.max(0, state.steps / total * 100) + "%" }} /></div>
    <p className="board-info" aria-live="polite">{state.detail} · {state.steps} steps</p>
    <div className="maze-map" role="img" style={{ gridTemplateColumns: "repeat(" + n + ",1fr)" }}
      aria-label={"Campus maze, row " + (state.y + 1) + ", column " + (state.x + 1) + ". Open paths " + open.join(", ")}
      onPointerDown={(event) => { start.current = { x: event.clientX, y: event.clientY }; }}
      onPointerUp={(event) => {
        const from = start.current;
        start.current = null;
        if (!from) return;
        const dx = event.clientX - from.x, dy = event.clientY - from.y;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
        update(walk(state, Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 3 : 1) : (dy > 0 ? 2 : 0)));
      }}>
      {state.walls.map((wall, i) => {
        const cx = i % n, cy = Math.floor(i / n);
        const exit = cx === n - 2 && cy === n - 2;
        const distance = Math.hypot(cx - state.x, cy - state.y);
        const light = Math.min(1, Math.max(0, 1 - (distance - 1.5) / 1.6));
        const floor = remembered(cx, cy) ? 0.5 : 0.06;
        return <span key={i} data-wall={wall} data-hedge={wall && (cx + cy) % 3 === 0} data-trail={seen.has(i)} data-exit={exit}
          style={{ opacity: exit ? 1 : Math.max(light, floor) }} aria-hidden>{exit ? "G" : ""}</span>;
      })}
      <div className="hero" aria-hidden style={{ left: state.x / n * 100 + "%", top: state.y / n * 100 + "%", width: 100 / n + "%", height: 100 / n + "%" }}>
        <i key={state.steps} data-wall={state.detail.startsWith("Wall")} />
      </div>
    </div>
    {state.cleared ? <button type="button" className="board-action" onClick={() => update(fresh(state.level + 1, state.score))}>Next route</button>
      : <div className="maze-keys">{arrows.map((arrow, i) => <button key={arrow} type="button" className="board-action" data-dir={names[i]}
        aria-label={names[i]} onClick={() => update(walk(state, i))}>{arrow}</button>)}</div>}
  </div>;
}
`;

const CSS = String.raw`
.backdrop { background:
  radial-gradient(1.5px 1.5px at 12% 14%, #fff, transparent), radial-gradient(1.5px 1.5px at 38% 8%, #fff, transparent), radial-gradient(1px 1px at 64% 18%, #fff, transparent),
  radial-gradient(1.5px 1.5px at 86% 10%, #fff, transparent), radial-gradient(1px 1px at 24% 28%, #fff, transparent), radial-gradient(1px 1px at 76% 30%, #fff, transparent),
  linear-gradient(180deg, #121a3c 0%, #2f2d63 42%, #a8566a 78%, #f0a56a 100%); }
.backdrop::before { content: ""; position: absolute; inset: auto 0 0 0; height: 24%; background:
  linear-gradient(#0e1530, #0e1530) 4% 100% / 9% 62% no-repeat, linear-gradient(#0e1530, #0e1530) 15% 100% / 11% 82% no-repeat,
  linear-gradient(#0e1530, #0e1530) 29% 100% / 8% 50% no-repeat, linear-gradient(#0e1530, #0e1530) 40% 100% / 13% 70% no-repeat,
  linear-gradient(#0e1530, #0e1530) 56% 100% / 9% 90% no-repeat, linear-gradient(#0e1530, #0e1530) 68% 100% / 12% 58% no-repeat,
  linear-gradient(#0e1530, #0e1530) 82% 100% / 10% 76% no-repeat, linear-gradient(#0e1530, #0e1530) 94% 100% / 8% 48% no-repeat; opacity: .9; }
.logo { color: #fff2c4; text-shadow: 0 0 20px rgba(255,200,110,.6), 0 4px 0 #8a4a20, 0 10px 24px rgba(0,0,0,.55); }
.kicker { color: #ffd98a; }
.campus { gap: 10px; align-content: center; }
.campus-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; color: #fff2c4; }
.campus-head h2 { font: 900 1.2rem/1.1 var(--heading); text-shadow: 0 2px 6px rgba(0,0,0,.6); }
.oil { padding: 3px 10px; border-radius: 999px; background: rgba(14,21,48,.7); font: 800 .8rem/1.3 system-ui, sans-serif; }
.oil[data-low="true"] { background: #c2303b; color: #fff; }
.oil-bar { height: 8px; border-radius: 6px; background: rgba(14,21,48,.7); overflow: hidden; }
.oil-bar i { display: block; height: 100%; border-radius: 6px; background: linear-gradient(90deg, #ffb347, var(--signal)); transition: width .2s; }
.campus .board-info { text-align: center; padding: 7px 12px; border-radius: 12px; background: var(--paper); color: var(--ink); font-weight: 800; font-size: .9rem; }
.maze-map { position: relative; display: grid; aspect-ratio: 1; width: min(100%, 420px); margin-inline: auto; overflow: hidden; touch-action: none; user-select: none; background: #07101d; border: 4px solid #6b4a2a; border-radius: 14px; box-shadow: 0 0 0 2px #2a1c10, 0 20px 40px rgba(0,0,0,.5), inset 0 0 40px rgba(0,0,0,.6); }
.maze-map > span { position: relative; display: grid; place-items: center; background: #ead9b0; font: 900 1rem/1 system-ui, sans-serif; color: #8a4a10; transition: opacity .25s; box-shadow: inset 0 0 0 .5px rgba(120,90,40,.3); }
.maze-map > span[data-trail="true"] { background: radial-gradient(circle at 50% 50%, rgba(138,90,42,.35) 0 14%, transparent 16%), #e3cf9c; }
.maze-map > span[data-wall="true"] { background: linear-gradient(180deg, #4a5f8c, #2c3b63 60%, #212d4c); box-shadow: inset 0 2px 0 rgba(255,255,255,.22), inset 0 -4px 0 rgba(0,0,0,.35); }
.maze-map > span[data-hedge="true"] { background: radial-gradient(circle at 30% 30%, #4f9a5c 0 18%, transparent 20%), radial-gradient(circle at 70% 60%, #4f9a5c 0 16%, transparent 18%), linear-gradient(180deg, #357a47, #1f5a34); box-shadow: inset 0 2px 0 rgba(255,255,255,.18), inset 0 -4px 0 rgba(0,0,0,.35); }
.maze-map > span[data-exit="true"] { z-index: 2; background: radial-gradient(circle, #fff2b8 0 30%, #ffc94a 70%); box-shadow: 0 0 24px 6px rgba(255,214,110,.9); }
.maze-map > span[data-exit="true"]::after { content: ""; position: absolute; left: 50%; bottom: 55%; width: 70%; height: 300%; transform: translateX(-50%); background: linear-gradient(to top, rgba(255,242,184,.75), transparent); clip-path: polygon(22% 100%, 78% 100%, 100% 0, 0 0); pointer-events: none; }
.hero { position: absolute; z-index: 3; display: grid; place-items: center; pointer-events: none; transition: left .13s ease-out, top .13s ease-out; }
.hero::before { content: ""; position: absolute; width: 520%; aspect-ratio: 1; border-radius: 50%; background: radial-gradient(circle, rgba(255,214,130,.34) 0, rgba(255,190,90,.12) 40%, transparent 68%); }
.hero i { position: relative; width: 66%; height: 66%; border-radius: 50%; background: radial-gradient(circle at 36% 30%, #fff 0 12%, var(--signal) 45%, #a35a10 100%); box-shadow: 0 0 14px 3px color-mix(in srgb, var(--signal) 70%, transparent), 0 3px 4px rgba(0,0,0,.5); }
.maze-keys { display: grid; grid-template-columns: repeat(3, 64px); grid-template-areas: ". up ." "left down right"; justify-content: center; gap: 8px; }
.maze-keys button { padding: 0; width: 64px; min-height: 56px; font-size: 1.4rem; }
.maze-keys [data-dir="Up"] { grid-area: up; } .maze-keys [data-dir="Left"] { grid-area: left; } .maze-keys [data-dir="Down"] { grid-area: down; } .maze-keys [data-dir="Right"] { grid-area: right; }
@media (prefers-reduced-motion: no-preference) {
  .hero i[data-wall="true"] { animation: bonk .26s; }
  .maze-map > span[data-exit="true"] { animation: beacon 1.6s ease-in-out infinite; }
}
@keyframes bonk { 0%, 100% { transform: scale(1); } 40% { transform: scale(.7, 1.15); } 70% { transform: scale(1.15, .8); } }
@keyframes beacon { 50% { box-shadow: 0 0 34px 10px rgba(255,214,110,1); } }
@media (min-width: 900px) { .tabletop .stage > * { max-width: 520px; } }
`;

export const mazeEscape = createGame({
  id: "maze-escape", day: 22, mode: "board", style: "puzzle",
  name: "Find the Gate", tagline: "Take the shortcut across campus before the gate closes.",
  place: "Campus footpath survey · Dusk", subject: {
    label: "Destination", value: "East gate", prompt: "Set SUBJECT to the exit’s short campus name. Preserve the generated maze, starting point, and destination tile.",
  },
  how: ["Swipe across the map, use the arrow keys, or tap the four direction buttons to walk.",
    "Your lantern only lights the paths close to you. Follow the gold light to the gate marked G. New ground earns points. Walls block the way.",
    "Each exit opens a larger generated maze. Make it out before your steps run out."],
  art: {
    colors: ["#1a2347", "#f3f8f1", "#183c3e", "#425f5a", "#ffc94a"],
    font: '"Trebuchet MS", Verdana, sans-serif',
    title: TITLE,
    css: CSS,
  },
  engine: ENGINE,
});
