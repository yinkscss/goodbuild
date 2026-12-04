import { createGame } from "./game-runtime";

const TITLE = String.raw`export function TitleArt() {
  const notes = [["N", 70, 150, -10, "#ffe27a"], ["O", 132, 136, 6, "#ffb3c7"], ["T", 192, 152, -5, "#a8e0ff"], ["E", 250, 138, 9, "#b9f0b0"]] as const;
  return <svg viewBox="0 0 320 260" role="img" aria-label="">
    <rect x="30" y="18" width="260" height="214" rx="8" fill="#000" opacity=".28" transform="translate(5 8)" />
    <rect x="30" y="18" width="260" height="214" rx="8" fill="#fff9ef" />
    {Array.from({ length: 9 }, (_, i) => <path key={i} d={"M30 " + (50 + i * 20) + "H290"} stroke="#a9c8e6" strokeWidth="1.6" />)}
    <path d="M62 18V232" stroke="#e58a8a" strokeWidth="2" />
    {Array.from({ length: 6 }, (_, i) => <circle key={i} cx="44" cy={42 + i * 34} r="5" fill="#7a3f33" opacity=".6" />)}
    <path d="M78 66h120" stroke="#ffe34d" strokeWidth="14" strokeLinecap="round" opacity=".75" />
    <text x="80" y="72" fontSize="17" fontWeight="800" fill="#3e1f21" fontFamily="'Bradley Hand', 'Segoe Print', cursive">Put the letters in order</text>
    {notes.map(([letter, x, y, r, c]) => <g key={letter} transform={"translate(" + x + " " + y + ") rotate(" + r + ")"}>
      <rect x="-26" y="-24" width="54" height="54" rx="3" fill="#000" opacity=".25" transform="translate(3 5)" />
      <rect x="-26" y="-26" width="54" height="54" rx="3" fill={c} /><path d="M10 28l18-18v18z" fill="#000" opacity=".12" />
      <text y="14" textAnchor="middle" fontSize="38" fontWeight="900" fill="#3e1f21">{letter}</text>
    </g>)}
    <g transform="translate(94 206) rotate(-4)"><rect width="140" height="16" rx="3" fill="var(--signal)" stroke="#c46a72" strokeWidth="2" /><rect x="140" y="2" width="14" height="12" rx="2" fill="#3e1f21" /></g>
    <g transform="translate(228 218) rotate(-10)"><text fontSize="22" fontWeight="900" fill="#c2303b" stroke="#c2303b" strokeWidth=".8" letterSpacing="2">✓ A+</text></g>
  </svg>;
}
`;

const ENGINE = String.raw`import { useEffect } from "react";
import { buzz, sound, type Song } from "./fx";
import { shuffled } from "./random";
import { SUBJECT } from "./identity";

export const song: Song = {
  bpm: 112, root: 60, scale: [0, 2, 4, 5, 7, 9, 11],
  bass: [0, null, null, 4, null, null, 3, null, 0, null, null, 4, null, null, 5, null],
  lead: [4, null, 5, 7, null, 9, 7, null, 5, null, 4, null, 2, null, 4, null, 7, null, 9, 11, null, 9, 7, null, 5, null, 7, null, 4, null, null, null],
  drums: "k-h-s-h-k-h-s-hh", bassWave: "triangle", leadWave: "square", volume: 0.6,
};

const NOTE_COLORS = ["#ffe27a", "#ffb3c7", "#a8e0ff", "#b9f0b0"];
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

export function Board({ state, update }: { state: State; update: Update; level?: number }) {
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

  const ok = state.feedback && state.detail.startsWith("Correct!");
  useEffect(() => {
    if (!state.feedback) return;
    if (ok) { sound.win(); buzz([15, 30, 15, 30, 40]); } else { sound.error(); buzz(60); }
  }, [state.feedback]);

  const word = state.words[state.index].word;
  return <div className="notes board-shell" data-game-area>
    <div className="notes-head">
      <h2>{SUBJECT} · Word {state.index + 1}</h2>
      <div className="marks" aria-hidden>{state.words.map((_, i) => <i key={i} data-done={i < state.index || (i === state.index && state.feedback)} data-now={i === state.index} />)}</div>
    </div>
    <div className="page" data-state={state.feedback ? (ok ? "ok" : "no") : "open"}>
      <p className="clue"><mark>{state.words[state.index].clue}</mark></p>
      <div className="slots" aria-label="Your answer">{state.tiles.map((_, i) => {
        const letter = state.tiles[state.chosen[i]];
        const missed = state.feedback && !ok;
        const right = letter === word[i];
        return <b key={i + ":" + (letter ?? "")} data-filled={Boolean(letter) || missed} data-right={state.feedback && right} data-key={missed && !right}>
          {missed && !right ? word[i] : letter ?? "·"}
        </b>;
      })}</div>
      <p className="board-info" aria-live="polite">{state.detail}</p>
      {state.feedback && <div className="verdict" aria-hidden data-ok={ok}>{ok ? "CORRECT" : "NOT QUITE"}</div>}
    </div>
    <div className="tray" aria-label="Letter tiles">{state.tiles.map((letter, i) => <button type="button" key={i}
      style={{ ["--note" as string]: NOTE_COLORS[i % NOTE_COLORS.length], ["--turn" as string]: ((i * 7) % 5 - 2) * 1.8 + "deg" }}
      disabled={state.feedback || state.chosen.includes(i)} onClick={() => update(select(state, i))}>{letter}</button>)}</div>
    {state.feedback ? <button type="button" className="board-action" onClick={() => update(advance(state))}>
      {state.index === state.words.length - 1 ? "See result" : "Next word"}
    </button> : <div className="letter-actions">
      <button type="button" disabled={!state.chosen.length} onClick={() => update(undo(state))}>Undo</button>
      <button type="button" onClick={() => update(answer(state, true))}>Reveal</button>
      <button type="button" className="board-action" disabled={state.chosen.length !== state.tiles.length} onClick={() => update(answer(state))}>Check</button>
    </div>}
  </div>;
}
`;

const CSS = String.raw`
.backdrop { background:
  radial-gradient(ellipse 70% 40% at 30% 0, rgba(255,226,170,.45), transparent 70%),
  repeating-linear-gradient(0deg, rgba(0,0,0,.05) 0 2px, transparent 2px 26px),
  linear-gradient(180deg, #8a4a3a, #6a362c); }
.logo { color: #fff1dc; text-shadow: 0 3px 0 #3e1f21, 0 8px 0 rgba(0,0,0,.3), 0 16px 26px rgba(0,0,0,.4); }
.kicker, .tagline { color: #fff1dc; }
.notes { gap: 10px; align-content: center; }
.notes-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; color: #fff1dc; }
.notes-head h2 { font: 900 1.2rem/1.1 var(--heading); text-shadow: 0 2px 6px rgba(0,0,0,.5); }
.marks { display: flex; gap: 5px; }
.marks i { width: 22px; height: 8px; border-radius: 4px; background: rgba(255,241,220,.3); transition: background .3s; }
.marks i[data-now="true"] { background: #fff1dc; } .marks i[data-done="true"] { background: var(--signal); }
.page { position: relative; padding: 14px 14px 12px 52px; border-radius: 8px 12px 12px 8px; min-height: 230px; overflow: hidden;
  background:
    radial-gradient(circle at 20px 22px, #6a362c 0 5px, transparent 6px) 0 0 / 40px 40px repeat-y,
    linear-gradient(90deg, transparent 36px, #e58a8a 36px 38px, transparent 38px),
    repeating-linear-gradient(0deg, #fff9ef 0 29px, #b7d0ea 29px 30px);
  box-shadow: 0 4px 0 #d9c7ae, 0 18px 30px rgba(0,0,0,.4); }
.clue { margin: 0 0 12px; font: 700 1.05rem/1.8 "Bradley Hand", "Segoe Print", "Chalkboard SE", cursive; color: #3e1f21; }
.clue mark { background: linear-gradient(transparent 50%, rgba(255,226,60,.85) 50%); color: inherit; padding: 0 3px; }
.slots { display: flex; gap: 5px; margin-bottom: 8px; }
.slots b { flex: 1 1 0; max-width: 46px; min-width: 24px; height: 52px; display: grid; place-items: center; border-bottom: 3px solid #3e1f21; color: #3e1f21; font: 900 1.5rem/1 "Bradley Hand", "Segoe Print", var(--heading); }
.slots b[data-filled="false"] { color: #b7a79a; }
.slots b[data-right="true"] { background: linear-gradient(transparent 40%, rgba(120,220,120,.6) 40%); }
.slots b[data-key="true"] { background: linear-gradient(transparent 40%, rgba(255,226,60,.8) 40%); color: #c2303b; }
.page .board-info { margin: 0; font-weight: 800; color: #3e1f21; font-size: .92rem; }
.verdict { position: absolute; right: 12px; bottom: 28px; padding: 4px 12px; border: 4px solid currentColor; border-radius: 8px; font: 900 1.7rem/1 var(--heading); letter-spacing: .08em; transform: rotate(-9deg); color: #2b8a4a; mix-blend-mode: multiply; opacity: .9; }
.verdict[data-ok="false"] { color: #c2303b; }
.tray { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; padding: 4px 0; }
.tray button { position: relative; width: 52px; height: 52px; padding: 0; border: 0; border-radius: 3px; background: var(--note); color: #3e1f21; font: 900 1.5rem/1 "Bradley Hand", "Segoe Print", var(--heading); transform: rotate(var(--turn)); box-shadow: 0 4px 0 rgba(0,0,0,.2), 0 8px 12px rgba(0,0,0,.3); transition: transform .12s, opacity .2s; }
.tray button::after { content: ""; position: absolute; right: 0; bottom: 0; border: 7px solid transparent; border-bottom-color: rgba(0,0,0,.15); border-right-color: rgba(0,0,0,.15); }
.tray button:not(:disabled):active { transform: rotate(0) scale(.92); }
.tray button:disabled { opacity: .22; box-shadow: none; transform: scale(.85); }
.letter-actions { display: grid; grid-template-columns: 1fr 1fr 1.4fr; gap: 8px; }
.letter-actions button { border: 2px solid rgba(255,241,220,.6); border-radius: 14px; background: rgba(62,31,33,.55); color: #fff1dc; font-weight: 800; }
.letter-actions button:disabled { opacity: .4; }
.letter-actions .board-action { background: var(--signal); color: var(--ink); border-color: transparent; }
@media (prefers-reduced-motion: no-preference) {
  .slots b[data-filled="true"] { animation: slot-in .24s cubic-bezier(.3, 1.5, .5, 1); }
  .verdict { animation: thunk .42s cubic-bezier(.3, 1.4, .5, 1); }
  .page[data-state="no"] .slots { animation: nope .4s; }
}
@keyframes slot-in { from { transform: translateY(46px) scale(.5) rotate(-14deg); opacity: 0; } }
@keyframes thunk { from { transform: rotate(-9deg) scale(2.2); opacity: 0; } 60% { transform: rotate(-9deg) scale(.92); opacity: 1; } to { transform: rotate(-9deg) scale(1); } }
@keyframes nope { 25%, 75% { transform: translateX(-6px); } 50% { transform: translateX(6px); } }
@media (min-width: 900px) { .tabletop .stage > * { max-width: 520px; } }
`;

export const wordScramble = createGame({
  id: "word-scramble", day: 24, mode: "board", style: "puzzle",
  name: "Unscramble the Notes", tagline: "Put the words back in order before the tutorial starts.",
  place: "Tutorial group · Word drill", subject: {
    label: "Study group", value: "Tutorial circle",
    prompt: "Change only SUBJECT to name the study group on the drill. Keep the word bank and clues intact.",
  },
  how: ["Tap the sticky notes in order, or type the word on your keyboard.",
    "Check when the row is full. You can undo with Backspace or the Undo button.",
    "Six words get progressively longer. A perfect word scores more than partial credit."],
  art: {
    colors: ["#6a362c", "#fff7ed", "#3e1f21", "#76494b", "#fbc2c1"],
    font: '"Bradley Hand", "Segoe Print", "Gill Sans", "Trebuchet MS", sans-serif',
    title: TITLE,
    css: CSS,
  },
  engine: ENGINE,
});
