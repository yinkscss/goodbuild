import { createGame } from "./game-runtime";

export const higherOrLower = createGame({
  id: "higher-or-lower", day: 20, mode: "board", style: "turns",
  name: "Call the Card", tagline: "Read the deck at the hostel games table.",
  place: "Hostel games table", subject: {
    label: "Deck name", value: "Common room deck", prompt: "Set SUBJECT to a short name for the deck. Preserve ranks, odds and tie handling.",
  },
  cover: ["7♦", "?", "K♣"],
  how: ["Guess whether the next card outranks the face-up card. Ace is high.",
    "Tap Higher or Lower, or press Up or Down. A tie is a push.",
    "Wrong calls cost a life, then two after card eight. Later cards are worth more."],
  art: {
    colors: ["#103d3a", "#eaf5eb", "#10322f", "#3d6154", "#f5d776"],
    font: '"Baskerville", Georgia, serif', shape: "18px", layout: "reversed",
    css: `.daily { background: radial-gradient(ellipse at center,#2b6454,#113b37 75%); }
.identity { border: 2px solid #b3c7a8; }
.cover { background: #20594c; border: 3px double #aecfb1; }
.cover span { aspect-ratio: .78; background: #f5f3df; transform: rotate(-13deg); color: #822c36; }
.cover span:nth-child(2) { transform: rotate(3deg); background: #f5d776; color: #10322f; }
.cover span:nth-child(3) { transform: rotate(13deg); color: #10322f; }
.card-table { background: #20594c; color: #fff4d9; border-radius: 12px; padding: 12px; }
.card-table .board-info { color: #edf6e8; }
.dealt { display: flex; align-items: center; justify-content: center; gap: 12px; padding: 6px; }
.play-card { display: grid; place-content: center; text-align: center; width: min(28%,98px); aspect-ratio: .72; background: #f6f4e6; border: 3px double #765847; border-radius: 10px; color: #133430; font: 800 clamp(1.55rem,8vw,2.6rem)/.98 var(--heading); }
.play-card[data-red="true"] { color: #912b35; }
.play-card.back { background: repeating-linear-gradient(45deg,#ecce75 0 5px,#f6e3a3 6px 10px); }
.card-calls { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }`,
  },
  engine: String.raw`import { useEffect } from "react";
import { shuffled } from "./random";
import { SUBJECT } from "./identity";

const suits = ["♣", "♦", "♠", "♥"];
const suitNames = ["clubs", "diamonds", "spades", "hearts"];
const faces = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
type Card = { rank: number; suit: number };
export function fresh() {
  const deck = shuffled(faces.flatMap((_, rank) => suits.map((_, suit) => ({ rank, suit }))));
  return { deck, index: 0, score: 0, streak: 0, lives: 3, detail: "Call the next rank.", over: "" };
}
export type State = ReturnType<typeof fresh>;
type Update = (next: State, input?: boolean) => void;

function guess(g: State, higher: boolean): State {
  const index = g.index + 1;
  if (g.over || index >= g.deck.length) return g;
  const diff = g.deck[index].rank - g.deck[g.index].rank;
  const correct = diff !== 0 && (diff > 0) === higher;
  const lives = Math.max(0, g.lives - Number(!correct && diff !== 0) * (index > 8 ? 2 : 1));
  const streak = correct ? g.streak + 1 : diff === 0 ? g.streak : 0;
  const phase = Math.min(3, 1 + Math.floor(g.index / 4));
  const points = 10 * phase + Math.min(streak - 1, 4) * 5;
  const detail = correct ? "Good call +" + points : diff === 0 ? "Same rank. Push." : "Opposite rank. Life lost.";
  return { ...g, index, streak, lives, score: g.score + (correct ? points : 0), detail,
    over: !lives ? "Three missed calls in " + index + " cards." : index === 12 ? "Twelve cards called. Deck closed." : "" };
}
function Face({ card }: { card: Card }) {
  return <div className="play-card" data-red={card.suit % 2 === 1} aria-label={faces[card.rank] + " of " + suitNames[card.suit]}>
    <span aria-hidden>{faces[card.rank]}</span><span aria-hidden>{suits[card.suit]}</span>
  </div>;
}
export function Board({ state, update }: { state: State; update: Update }) {
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      if (!event.repeat) update(guess(state, event.key === "ArrowUp"));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [state, update]);
  return <div className="board-shell card-table" data-game-area>
    <h2>{SUBJECT}</h2>
    <p className="board-info">Card {state.index + 1} · {state.lives} lives · streak {state.streak}</p>
    <div className="dealt">
      {state.index > 0 && <Face card={state.deck[state.index - 1]} />}
      <Face card={state.deck[state.index]} />
      <div className="play-card back" aria-hidden>?</div>
    </div>
    <p className="board-info" aria-live="polite">{state.detail}</p>
    <div className="card-calls">
      <button type="button" className="board-action" onClick={() => update(guess(state, true))}>↑ Higher</button>
      <button type="button" className="board-action" onClick={() => update(guess(state, false))}>↓ Lower</button>
    </div>
  </div>;
}
`,
});
