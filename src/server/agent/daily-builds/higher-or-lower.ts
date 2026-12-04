import { createGame } from "./game-runtime";

const TITLE = String.raw`export function TitleArt() {
  const card = (x: number, rot: number, rank: string, red: boolean, fill = "#fbf8ef") => <g transform={"translate(" + x + " 120) rotate(" + rot + ")"}>
    <rect x="-44" y="-62" width="88" height="124" rx="9" fill="#000" opacity=".3" transform="translate(4 7)" />
    <rect x="-44" y="-62" width="88" height="124" rx="9" fill={fill} stroke="#c9c1a8" strokeWidth="2" />
    <text x="-33" y="-38" fontSize="20" fontWeight="900" fill={red ? "#c2303b" : "#1b2530"} textAnchor="middle">{rank}</text>
    <text y="16" fontSize="54" fontWeight="900" fill={red ? "#c2303b" : "#1b2530"} textAnchor="middle">{red ? "♦" : "♣"}</text>
  </g>;
  return <svg viewBox="0 0 320 260" role="img" aria-label="">
    <defs>
      <radialGradient id="lamp" r="60%"><stop offset="0" stopColor="#fff2b8" stopOpacity=".55" /><stop offset="1" stopColor="#fff2b8" stopOpacity="0" /></radialGradient>
      <pattern id="cardback" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="10" height="10" fill="#f0c95a" /><rect width="5" height="10" fill="#fbe39a" /></pattern>
    </defs>
    <circle cx="160" cy="118" r="112" fill="url(#lamp)" />
    {card(78, -16, "7", true)}
    <g transform="translate(160 120) rotate(2)"><rect x="-44" y="-62" width="88" height="124" rx="9" fill="#000" opacity=".3" transform="translate(4 7)" /><rect x="-44" y="-62" width="88" height="124" rx="9" fill="url(#cardback)" stroke="#8a6a16" strokeWidth="3" />
      <rect x="-32" y="-50" width="64" height="100" rx="5" fill="none" stroke="#8a6a16" strokeWidth="2" /><text y="14" fontSize="48" fontWeight="900" fill="#8a2a36" textAnchor="middle">?</text></g>
    {card(242, 16, "K", false)}
    <g transform="translate(160 232)">{[-60, -20, 20, 60].map((x, i) => <g key={x} transform={"translate(" + x + " " + (i % 2 ? 2 : -2) + ")"}>
      <ellipse rx="18" ry="7" cy="5" fill="#000" opacity=".3" />
      <ellipse rx="18" ry="7" fill={i === 1 ? "var(--signal)" : ["#c2303b", "#1f4a8a", "#2b6b3f", "#1b2530"][i]} stroke="#fff" strokeWidth="2" strokeDasharray="5 4" />
    </g>)}</g>
  </svg>;
}
`;

const ENGINE = String.raw`import { useEffect } from "react";
import { buzz, sound, type Song } from "./fx";
import { shuffled } from "./random";
import { SUBJECT } from "./identity";

export const song: Song = {
  bpm: 92, root: 57, scale: [0, 2, 3, 5, 7, 8, 10],
  bass: [0, null, null, 0, null, null, 3, null, 4, null, null, 4, null, null, 2, null],
  lead: [null, null, 4, null, 5, null, 4, null, 2, null, null, null, 0, null, null, null, null, null, 4, null, 5, null, 7, null, 6, null, 4, null, 2, null, null, null],
  drums: "k---h-s-k--hh-s-", bassWave: "sine", leadWave: "triangle", volume: 0.7,
};

const suits = ["♣", "♦", "♠", "♥"];
const suitNames = ["clubs", "diamonds", "spades", "hearts"];
const suitIds = ["club", "diamond", "spade", "heart"];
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

// Pip positions on a 100 x 140 card: [x, y, upside down].
const L = 32, C = 50, R = 68;
const PIPS: Record<string, [number, number, boolean?][]> = {
  "2": [[C, 30], [C, 110, true]],
  "3": [[C, 30], [C, 70], [C, 110, true]],
  "4": [[L, 30], [R, 30], [L, 110, true], [R, 110, true]],
  "5": [[L, 30], [R, 30], [C, 70], [L, 110, true], [R, 110, true]],
  "6": [[L, 30], [R, 30], [L, 70], [R, 70], [L, 110, true], [R, 110, true]],
  "7": [[L, 30], [R, 30], [C, 50], [L, 70], [R, 70], [L, 110, true], [R, 110, true]],
  "8": [[L, 30], [R, 30], [C, 50], [L, 70], [R, 70], [C, 90, true], [L, 110, true], [R, 110, true]],
  "9": [[L, 30], [R, 30], [L, 57], [R, 57], [C, 70], [L, 83, true], [R, 83, true], [L, 110, true], [R, 110, true]],
  "10": [[L, 30], [R, 30], [C, 44], [L, 57], [R, 57], [L, 83, true], [R, 83, true], [C, 96, true], [L, 110, true], [R, 110, true]],
};

function Suit({ suit, x, y, w, flip }: { suit: number; x: number; y: number; w: number; flip?: boolean }) {
  const h = w * 1.1;
  return <use href={"#s-" + suitIds[suit]} x={x - w / 2} y={y - h / 2} width={w} height={h} transform={flip ? "rotate(180 " + x + " " + y + ")" : undefined} />;
}

function Face({ card }: { card: Card }) {
  const rank = faces[card.rank];
  const color = card.suit % 2 === 1 ? "#c2303b" : "#1b2530";
  const court = rank === "J" || rank === "Q" || rank === "K";
  const corner = (flip: boolean) => <g transform={flip ? "rotate(180 50 70)" : undefined}>
    <text x="12" y="23" fontSize={rank === "10" ? 16 : 19} fontWeight="800" textAnchor="middle" fill={color}>{rank}</text>
    <Suit suit={card.suit} x={12} y={34} w={11} />
  </g>;
  return <svg className="play-card" viewBox="0 0 100 140" role="img" aria-label={rank + " of " + suitNames[card.suit]} fill={color}>
    <rect x="1.5" y="1.5" width="97" height="137" rx="9" fill="#fbf8ef" stroke="#c9c1a8" strokeWidth="2" />
    <rect x="1.5" y="1.5" width="97" height="60" rx="9" fill="#fff" opacity=".5" />
    {corner(false)}{corner(true)}
    {court && <g>
      <rect x="25" y="20" width="50" height="100" rx="4" fill={color} fillOpacity=".08" stroke={color} strokeWidth="1.6" />
      <path d="M25 70h50" stroke={color} strokeWidth="1" opacity=".5" />
      <text x="50" y="80" fontSize="44" fontWeight="900" textAnchor="middle" fill={color} fontFamily="Georgia, serif">{rank}</text>
      {rank === "K" && <path d="M36 44l4 -10 5 7 5-9 5 9 5-7 4 10z" fill="#e0aa45" stroke={color} strokeWidth="1.2" />}
      {rank === "Q" && <circle cx="50" cy="38" r="6" fill="#e0aa45" stroke={color} strokeWidth="1.2" />}
      {rank === "J" && <path d="M38 42h24l-4-9h-16z" fill="#e0aa45" stroke={color} strokeWidth="1.2" />}
      <Suit suit={card.suit} x={38} y={104} w={12} /><Suit suit={card.suit} x={62} y={104} w={12} />
    </g>}
    {rank === "A" && <Suit suit={card.suit} x={50} y={70} w={38} />}
    {!court && rank !== "A" && PIPS[rank].map(([x, y, flip], i) => <Suit key={i} suit={card.suit} x={x} y={y} w={17} flip={flip} />)}
  </svg>;
}

export function Board({ state, update }: { state: State; update: Update; level?: number }) {
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      if (!event.repeat) update(guess(state, event.key === "ArrowUp"));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [state, update]);

  useEffect(() => {
    if (!state.index) return;
    sound.whoosh();
    if (state.detail.startsWith("Good")) { sound.coin(state.streak); buzz([12, 30, 12]); }
    else if (state.detail.startsWith("Opposite")) { sound.error(); buzz([60, 40, 60]); }
    else sound.tap();
  }, [state.index]);

  const result = !state.index ? "" : state.detail.startsWith("Good") ? "good" : state.detail.startsWith("Opposite") ? "bad" : "push";
  const left = state.deck.length - state.index - 1;
  return <div className="felt board-shell" data-game-area>
    <svg width="0" height="0" aria-hidden className="defs"><defs>
      <symbol id="s-club" viewBox="0 0 20 22"><circle cx="10" cy="6" r="4.8" /><circle cx="5" cy="13" r="4.8" /><circle cx="15" cy="13" r="4.8" /><path d="M10 11l-3.5 10.5h7z" /></symbol>
      <symbol id="s-diamond" viewBox="0 0 20 22"><path d="M10 0l9 11-9 11-9-11z" /></symbol>
      <symbol id="s-spade" viewBox="0 0 20 22"><path d="M10 0C3 7 0 10 0 14a5 5 0 0 0 8.5 3.5C8 19.5 7 21 5 22h10c-2-1-3-2.5-3.5-4.5A5 5 0 0 0 20 14c0-4-3-7-10-14z" /></symbol>
      <symbol id="s-heart" viewBox="0 0 20 22"><path d="M10 22C2 15 0 11 0 7a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 4-2 8-10 15z" /></symbol>
    </defs></svg>
    <div className="table-head">
      <h2>{SUBJECT}</h2>
      <div className="lives" role="img" aria-label={state.lives + " lives"}>{[0, 1, 2].map((i) => <i key={i} data-on={i < state.lives} />)}</div>
    </div>
    <p className="board-info">Card {state.index + 1} · {state.lives} lives · streak {state.streak}{state.streak > 1 ? " · bonus" : ""}</p>
    <div className="dealt" data-result={result}>
      <div className="seen" aria-hidden>{state.deck.slice(0, state.index).slice(-7).map((c, i) => <span key={state.index + "-" + i} data-red={c.suit % 2 === 1}>{faces[c.rank]}</span>)}</div>
      <div className="slot" key={state.index}>
        <div className="flipper">
          <div className="fc back" aria-hidden />
          <div className="fc front"><Face card={state.deck[state.index]} /></div>
        </div>
      </div>
      <p className="left">{left} cards left in the deck</p>
    </div>
    <p className="board-info call-info" aria-live="polite" data-result={result}>{state.detail}</p>
    <div className="card-calls">
      <button type="button" className="board-action" onClick={() => update(guess(state, true))}>↑ Higher</button>
      <button type="button" className="board-action lower" onClick={() => update(guess(state, false))}>↓ Lower</button>
    </div>
  </div>;
}
`;

const CSS = String.raw`
.backdrop { background:
  radial-gradient(ellipse 80% 55% at 50% 38%, rgba(255,236,170,.34), transparent 70%),
  radial-gradient(ellipse at center, #1f6a58 0, #134a40 55%, #0a2c27 100%); }
.backdrop::after { content: ""; position: absolute; inset: 0; background: repeating-radial-gradient(circle at 50% 40%, rgba(255,255,255,.025) 0 2px, transparent 2px 7px); }
.logo { color: #f5e2a0; text-shadow: 0 3px 0 #6a4a10, 0 8px 0 rgba(0,0,0,.35), 0 16px 26px rgba(0,0,0,.5); font-style: italic; }
.kicker { color: #f5e2a0; }
.felt { gap: 10px; align-content: center; }
.defs { position: absolute; }
.table-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; color: #eaf5eb; }
.table-head h2 { font: 900 1.25rem/1.1 var(--heading); text-shadow: 0 2px 6px rgba(0,0,0,.5); }
.lives { display: flex; gap: 6px; }
.lives i { width: 26px; height: 26px; border-radius: 50%; border: 3px dashed rgba(255,255,255,.85); background: #c2303b; box-shadow: 0 3px 0 rgba(0,0,0,.35), inset 0 0 0 2px rgba(0,0,0,.18); transition: transform .3s, opacity .3s, background .3s; }
.lives i:nth-child(2) { background: #1f4a8a; } .lives i:nth-child(3) { background: #2b6b3f; }
.lives i[data-on="false"] { opacity: .25; transform: scale(.7) translateY(8px); background: #555; }
.felt .board-info { text-align: center; padding: 7px 12px; border-radius: 12px; background: rgba(10,44,39,.65); color: #eaf5eb; font-weight: 800; font-size: .9rem; }
.felt .call-info { background: var(--paper); color: var(--ink); min-height: 2.4em; }
.call-info[data-result="good"] { background: #bfe8b8; } .call-info[data-result="bad"] { background: #f4b9b4; }
.dealt { position: relative; display: grid; justify-items: center; gap: 10px; padding: 14px 6px 6px; perspective: 1000px; }
.seen { display: flex; gap: 5px; min-height: 26px; }
.seen span { display: grid; place-items: center; min-width: 26px; height: 26px; padding: 0 4px; border-radius: 6px; background: #fbf8ef; color: #1b2530; font: 800 .78rem/1 system-ui, sans-serif; opacity: .85; box-shadow: 0 2px 0 rgba(0,0,0,.3); }
.seen span[data-red="true"] { color: #c2303b; }
.slot { width: min(52vw, 210px); aspect-ratio: .714; max-height: 42svh; }
.flipper { position: relative; width: 100%; height: 100%; transform-style: preserve-3d; filter: drop-shadow(0 18px 18px rgba(0,0,0,.45)); }
.fc { position: absolute; inset: 0; backface-visibility: hidden; -webkit-backface-visibility: hidden; }
.fc.back { transform: rotateY(180deg); border-radius: 12px; border: 4px solid #8a6a16; background:
  radial-gradient(circle at 50% 50%, #8a2a36 0 16%, transparent 17%), repeating-linear-gradient(45deg, #f0c95a 0 8px, #fbe39a 8px 16px); }
.play-card { display: block; width: 100%; height: 100%; }
.left { margin: 0; color: rgba(234,245,235,.8); font-size: .8rem; font-weight: 700; }
.card-calls { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.card-calls .board-action { min-height: 64px; font-size: 1.2rem; }
.card-calls .lower { background: #fbf8ef; box-shadow: 0 4px 0 #b8ad8a; }
.dealt[data-result="good"] .flipper { filter: drop-shadow(0 0 22px rgba(120,230,130,.85)) drop-shadow(0 18px 18px rgba(0,0,0,.45)); }
.dealt[data-result="bad"] .flipper { filter: drop-shadow(0 0 22px rgba(255,90,90,.9)) drop-shadow(0 18px 18px rgba(0,0,0,.45)); }
@media (prefers-reduced-motion: no-preference) {
  .flipper { animation: deal .62s cubic-bezier(.2, .85, .3, 1.08) both; }
  .dealt[data-result="bad"] .slot { animation: nope .4s .5s both; }
  .lives i[data-on="false"] { animation: drop .35s; }
}
@keyframes deal { from { transform: translateX(120px) translateY(-30px) rotateY(180deg) rotateZ(10deg); } to { transform: none; } }
@keyframes nope { 20%, 60% { transform: translateX(-8px); } 40%, 80% { transform: translateX(8px); } }
@keyframes drop { from { transform: scale(1.3); } }
@media (min-width: 900px) { .tabletop .stage > * { max-width: 520px; } }
`;

export const higherOrLower = createGame({
  id: "higher-or-lower", day: 20, mode: "board", style: "turns",
  name: "Call the Card", tagline: "Read the deck at the hostel games table.",
  place: "Hostel games table", subject: {
    label: "Deck name", value: "Common room deck", prompt: "Set SUBJECT to a short name for the deck. Preserve ranks, odds and tie handling.",
  },
  how: ["Guess whether the next card outranks the face-up card. Ace is high.",
    "Tap Higher or Lower, or press Up or Down. A tie is a push. The cards already dealt are shown above, so you can count.",
    "Wrong calls cost a chip, then two after card eight. Later cards are worth more, and a streak adds a bonus."],
  art: {
    colors: ["#0f3b34", "#eaf5eb", "#10322f", "#3d6154", "#f5d776"],
    font: '"Baskerville", "Palatino Linotype", Georgia, serif',
    title: TITLE,
    css: CSS,
  },
  engine: ENGINE,
});
