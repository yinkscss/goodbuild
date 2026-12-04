import { createGame } from "./game-runtime";

export const mazeEscape = createGame({
  id: "maze-escape", day: 22, mode: "board", style: "puzzle",
  name: "Find the Gate", tagline: "Take the shortcut across campus before the gate closes.",
  place: "Campus footpath survey", subject: {
    label: "Destination", value: "East gate", prompt: "Set SUBJECT to the exit’s short campus name. Preserve the generated maze, starting point, and destination tile.",
  },
  cover: ["╚", "╣", "↗"],
  how: ["Use the arrows or the four direction buttons to walk.",
    "Find the gate marked G. New ground earns points. Walls block the way.",
    "Each exit opens a larger generated maze. Make it out before your steps run out."],
  art: {
    colors: ["#dbeaea", "#f3f8f1", "#183c3e", "#425f5a", "#a8e2d3"],
    font: 'Verdana, sans-serif', shape: "0px", layout: "wide",
    css: `.daily { background: linear-gradient(#bbcfc9 1px,transparent 1px) 0 0/26px 26px,linear-gradient(90deg,#bbcfc9 1px,transparent 1px) 0 0/26px 26px,#dbeaea; }
.identity { border: 2px solid #425f5a; border-top: 10px solid #3a7775; }
.cover { background: repeating-linear-gradient(90deg,#285a59 0 6px,transparent 6px 31px),repeating-linear-gradient(0deg,#285a59 0 6px,#dbeaea 6px 31px); }
.cover span { border-width: 4px; }
.maze-map { display: grid; aspect-ratio: 1; width: min(100%,310px); margin-inline: auto; padding: 5px; border: 1px solid #446863; background: #c9ded7; gap: 1px; }
.maze-map span { display: grid; place-items: center; background: #f4f9ee; color: #183c3e; font: 900 .9rem/1 monospace; }
.maze-map span[data-wall="true"] { background: #244a48; }
.maze-map span[data-trail="true"] { background: #b2d5c7; }
.maze-map span[data-player="true"] { background: #205654; color: #fff; }
.maze-map span[data-exit="true"]:not([data-player="true"]) { background: #f4d596; color: #473221; }
.maze-keys { display: grid; grid-template-columns: repeat(4,1fr); gap: 4px; }
.maze-keys button { padding: 0; }`,
  },
  engine: String.raw`import { useEffect } from "react";
import { randomSource, shuffled } from "./random";
import { SUBJECT } from "./identity";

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

export function Board({ state, update }: { state: State; update: Update }) {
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

  return <div className="board-shell" data-game-area>
    <h2>{SUBJECT} · Route {state.level + 1}</h2>
    <p className="board-info" aria-live="polite">{state.detail} · {state.steps} steps</p>
    <div className="maze-map" role="img" aria-label={"Campus maze, row " + (state.y + 1) + ", column " + (state.x + 1) + ". Open paths " +
      names.filter((_, i) => !state.walls[(state.y + directions[i][1]) * state.n + state.x + directions[i][0]]).join(", ")}
      style={{ gridTemplateColumns: "repeat(" + state.n + ",1fr)" }}>
      {state.walls.map((wall, i) => {
        const player = i === state.y * state.n + state.x;
        const exit = i === (state.n - 2) * state.n + state.n - 2;
        return <span key={i} data-wall={wall} data-trail={state.visited.includes(i)} data-player={player} data-exit={exit}
          aria-hidden>{player ? "●" : exit ? "G" : ""}</span>;
      })}
    </div>
    {state.cleared ? <button type="button" className="board-action" onClick={() => update(fresh(state.level + 1, state.score))}>Next route</button>
      : <div className="maze-keys">{arrows.map((arrow, i) => <button key={arrow} type="button" className="board-action"
        aria-label={names[i]} onClick={() => update(walk(state, i))}>{arrow}</button>)}</div>}
  </div>;
}
`,
});
