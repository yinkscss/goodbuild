import { createGame } from "./game-runtime";

export const wordScramble = createGame({
  id: "word-scramble", day: 24, mode: "board", style: "puzzle",
  name: "Unscramble the Notes", tagline: "Put the words back in order before the tutorial starts.",
  place: "Tutorial group · Word drill", subject: {
    label: "Study group", value: "Tutorial circle",
    prompt: "Change only SUBJECT to name the study group on the drill. Keep the word bank and clues intact.",
  },
  cover: ["N", "O", "T"],
  how: ["Choose the letter tiles in order, or type the word on your keyboard.",
    "Check when the row is full. You can undo with Backspace or the Undo button.",
    "Six words get progressively longer. A perfect word scores more than partial credit."],
  art: {
    colors: ["#e5ba9e", "#fff7ed", "#3e1f21", "#76494b", "#fbc2c1"],
    font: '"Gill Sans", "Trebuchet MS", sans-serif', shape: "6px", layout: "reversed",
    css: `.daily { background: #e2b39a; }
.identity { border-left: 11px solid #a15e55; }
@media (min-width:740px) { .identity h1 { font-size: clamp(2rem,4.2vw,4.1rem); } }
.cover, .letter-paper { background: repeating-linear-gradient(0deg,#fff7ed 0 25px,#e5c9c0 26px 27px); }
.cover span { box-shadow: 4px 4px #ab7469; margin-top: 9px; border-width: 1px; }
.cover span:nth-child(2) { transform: translateY(-12px) rotate(6deg); }
.cover span:nth-child(3) { transform: rotate(-7deg); }
.letter-paper { border-left: 4px solid #ba7e75; padding: 10px; min-height: 250px; }
.letter-row { display: flex; flex-wrap: wrap; gap: 4px; }
.letter-row button, .letter-row b { flex: 1 0 8.5%; min-width: 31px; display: grid; min-height: 44px; place-items: center; background: #fff4e9; color: #3e1f21; border: 1px solid #8c5c5c; border-radius: 4px; font-size: 1.04rem; }
.letter-row button:disabled { background: #e8d4cb; color: #73575a; }
.letter-row b { border-style: dashed; }
.letter-actions { display: grid; grid-template-columns: repeat(3,1fr); gap: 4px; }
.letter-actions button { padding-inline: 4px; }`,
  },
  engine: String.raw`import { useEffect } from "react";
import { shuffled } from "./random";
import { SUBJECT } from "./identity";

const levels = [
  [{ word: "NOTE", clue: "A brief record you make in class." }, { word: "HALL", clue: "A large room where a lecture or exam can take place." }],
  [{ word: "BOARD", clue: "The surface a lecturer writes on at the front of class." }, { word: "FRESH", clue: "New or recently made, like notes you just wrote." }],
  [{ word: "HOSTEL", clue: "A building where students can live on campus." }, { word: "PENCIL", clue: "Something to write with that you can erase." }],
  [{ word: "FACULTY", clue: "A university division that groups related departments." }, { word: "HANDOUT", clue: "A sheet the tutor gives out to the class." }],
  [{ word: "LECTURER", clue: "The person who gives the lecture." }, { word: "REGISTER", clue: "A list where the class signs to record attendance." }],
  [{ word: "TIMETABLE", clue: "The schedule that tells you when each class meets." }, { word: "COURSEWORK", clue: "Assigned work you complete as part of a course." }],
];

function mixed(word: string) {
  const letters = shuffled([...word]);
  if (letters.join("") === word) letters.push(letters.shift()!);
  return letters;
}

export function fresh() {
  const words = levels.map((level) => shuffled(level)[0]);
  return { words, index: 0, score: 0, chosen: [] as number[], tiles: mixed(words[0].word),
    detail: "Put the letters in order.", feedback: false, solved: 0, over: "" };
}
export type State = ReturnType<typeof fresh>;
type Update = (next: State, input?: boolean) => void;

function select(g: State, index: number): State {
  if (g.feedback || index < 0 || g.chosen.includes(index)) return g;
  // A letter placed in its right spot scores a point at once, so progress shows as you go.
  const right = g.tiles[index] === g.words[g.index].word[g.chosen.length];
  return { ...g, chosen: [...g.chosen, index], score: g.score + Number(right) };
}
function undo(g: State): State {
  if (g.feedback || !g.chosen.length) return g;
  const last = g.chosen.length - 1;
  const right = g.tiles[g.chosen[last]] === g.words[g.index].word[last];
  return { ...g, chosen: g.chosen.slice(0, -1), score: g.score - Number(right) };
}
function answer(g: State, reveal = false): State {
  if (g.feedback || (!reveal && g.chosen.length !== g.tiles.length)) return g;
  const word = g.words[g.index].word;
  const correct = reveal ? 0 : g.chosen.filter((tile, index) => g.tiles[tile] === word[index]).length;
  const solved = correct === word.length;
  // Letters in the right place scored as they were placed; a solved word adds its bonus.
  const points = solved ? 10 + word.length * 2 : 0;
  return { ...g, score: g.score + points, solved: g.solved + Number(solved), feedback: true,
    detail: solved ? "Correct! +" + points : word + (correct ? " · " + correct + " in the right place" : " was the answer.") };
}
function advance(g: State): State {
  if (g.index === g.words.length - 1) return { ...g, over: g.solved + " of " + g.words.length + " words solved." };
  const index = g.index + 1;
  return { ...g, index, feedback: false, tiles: mixed(g.words[index].word), chosen: [], detail: "Put the letters in order." };
}

export function Board({ state, update }: { state: State; update: Update }) {
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) {
        update(state.feedback ? advance(state) : answer(state));
      } else if (event.key === "Backspace" && state.chosen.length && !state.feedback) {
        event.preventDefault();
        update(undo(state));
      } else if (/^[a-z]$/i.test(event.key)) {
        update(select(state, state.tiles.findIndex((letter, i) => letter === event.key.toUpperCase() && !state.chosen.includes(i))));
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [state, update]);

  return <div className="board-shell letter-paper" data-game-area>
    <h2>{SUBJECT} · Word {state.index + 1}</h2>
    <p>{state.words[state.index].clue}</p>
    <div className="letter-row" aria-label="Your answer">{state.tiles.map((_, i) => <b key={i}>{state.tiles[state.chosen[i]] ?? "·"}</b>)}</div>
    <div className="letter-row" aria-label="Letter tiles">{state.tiles.map((letter, i) => <button type="button" key={i}
      disabled={state.feedback || state.chosen.includes(i)} onClick={() => update(select(state, i))}>{letter}</button>)}</div>
    <p className="board-info" aria-live="polite">{state.detail}</p>
    {state.feedback ? <button type="button" className="board-action" onClick={() => update(advance(state))}>
      {state.index === state.words.length - 1 ? "See result" : "Next word"}
    </button> : <div className="letter-actions">
      <button type="button" disabled={!state.chosen.length} onClick={() => update(undo(state))}>Undo</button>
      <button type="button" onClick={() => update(answer(state, true))}>Reveal</button>
      <button type="button" className="board-action" disabled={state.chosen.length !== state.tiles.length} onClick={() => update(answer(state))}>Check</button>
    </div>}
  </div>;
}
`,
});
