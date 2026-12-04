import { createGame } from "./game-runtime";

export const memoryPairs = createGame({
  id: "memory-pairs", day: 10, mode: "board", style: "puzzle",
  name: "Match the Stamp", tagline: "Pair the checkout stamps before the library desk closes.",
  place: "Library loans desk", subject: {
    label: "Collection name", value: "Faculty loans", prompt: "Change SUBJECT to a short collection name. It labels the active stamp set.",
  },
  cover: ["VOL", "LOAN", "VOL"],
  how: ["Turn over two cards. Use touch, or Tab and Enter.",
    "First reveals earn one point. Matching stamps stay face up and earn fifteen.",
    "You have a limited number of tries per set. Later sets have more pairs."],
  art: {
    colors: ["#ad713b", "#fff1d2", "#492c20", "#714438", "#f6ba85"],
    font: '"Palatino Linotype", Palatino, serif', shape: "3px", layout: "split",
    css: `.daily { background: repeating-linear-gradient(0deg,#a76b43 0 2px,#b67e4a 3px 38px); }
.identity { border: 5px double #855340; }
.cover { background: repeating-linear-gradient(0deg,#f4d8ac 0 24px,#d8a77b 25px 26px); align-items: flex-start; }
.cover span { border: 4px double #714438; transform: rotate(-7deg); font-size: clamp(1.05rem,4vw,1.8rem); }
.cover span:nth-child(2) { transform: rotate(8deg); background: #fff1d2; }
.stamp-grid { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 6px; }
.stamp-grid button { aspect-ratio: 1.14; background: #75463b; color: #fff1d2; font: 800 1.23rem/1 var(--heading); }
.stamp-grid button[data-show="true"] { background: #f6ba85; color: #492c20; border: 3px double #714438; font-size: clamp(.68rem,3vw,1rem); }
.stamp-grid button[data-match="true"] { background: #dbebbf; color: #283d25; border-color: #526346; }
@media (min-width:740px) { .stamp-grid { max-width: 360px; } }`,
  },
  engine: String.raw`import { useEffect } from "react";
import { shuffled } from "./random";
import { SUBJECT } from "./identity";

const stamps = ["LOAN", "REF", "ARTS", "SCI", "VOL", "MAP", "LAW", "MED", "ENG", "EDU"];
function deck(level: number) {
  const chosen = stamps.slice(0, [4, 6, 8][level]);
  return shuffled([...chosen, ...chosen]);
}
export function fresh(level = 0, score = 0) {
  return { cards: deck(level), opened: [] as number[], paired: [] as number[], seen: [] as number[], level, score,
    tries: [9, 12, 15][level], over: "", detail: "Turn over a stamp.", clear: false };
}
export type State = ReturnType<typeof fresh>;
type Update = (next: State, input?: boolean) => void;

function flip(state: State, index: number): State {
  if (state.opened.length === 2 || state.paired.includes(index) || state.opened.includes(index)) return state;
  const newStamp = !state.seen.includes(index);
  const revealed = { ...state, seen: newStamp ? [...state.seen, index] : state.seen, score: state.score + Number(newStamp) };
  const first = state.opened[0];
  if (first === undefined) return { ...revealed, opened: [index], detail: newStamp ? "New stamp +1. Find its match." : "Find the matching stamp." };
  const tries = state.tries - 1;
  if (state.cards[first] !== state.cards[index]) return { ...revealed, tries, opened: [first, index],
    detail: "Different stamps. Remember their places." };
  const paired = [...state.paired, first, index];
  const clear = paired.length === state.cards.length;
  const score = revealed.score + 15 + (clear ? tries : 0);
  return { ...revealed, tries, paired, score, clear, opened: [],
    over: clear && state.level === 2 ? "All three stamp sets filed." : !clear && tries === 0 ? "The loans desk has closed." : "",
    detail: clear ? "Set filed. Keep going!" : "Matched +15" };
}

export function Board({ state, update }: { state: State; update: Update }) {
  useEffect(() => {
    if (state.opened.length !== 2) return;
    const timer = setTimeout(() => update({ ...state, opened: [],
      detail: "Try another pair.", over: state.tries ? "" : "The loans desk has closed." }, false), 660);
    return () => clearTimeout(timer);
  }, [state, update]);

  return <div className="board-shell" data-game-area>
    <h2>{SUBJECT} · Set {state.level + 1}</h2>
    <p className="board-info" aria-live="polite">{state.detail} · {state.tries} tries left</p>
    <div className="stamp-grid" aria-label="Stamp cards">
      {state.cards.map((card, index) => {
        const matched = state.paired.includes(index);
        const shown = matched || state.opened.includes(index);
        return <button key={index} type="button" data-match={matched} data-show={shown}
          aria-label={shown ? "Card " + (index + 1) + ", " + card + (matched ? ", matched" : "") : "Turn card " + (index + 1)}
          disabled={shown || state.opened.length === 2} onClick={() => update(flip(state, index))}>
          {shown ? card : "✦"}
        </button>;
      })}
    </div>
    {state.clear && <button type="button" className="board-action" onClick={() => update(fresh(state.level + 1, state.score))}>Next set</button>}
  </div>;
}
`,
});
