import { createGame } from "./game-runtime";

const TITLE = String.raw`export function TitleArt() {
  return <svg viewBox="0 0 320 260" role="img" aria-label="">
    <defs>
      <radialGradient id="lampglow" r="60%"><stop offset="0" stopColor="#ffe29a" stopOpacity=".6" /><stop offset="1" stopColor="#ffe29a" stopOpacity="0" /></radialGradient>
      <linearGradient id="manila" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f3d79c" /><stop offset="1" stopColor="#d6a65e" /></linearGradient>
    </defs>
    <circle cx="256" cy="92" r="70" fill="url(#lampglow)" />
    <path d="M256 20c-26 0-40 16-40 36h80c0-20-14-36-40-36z" fill="#1d6b50" stroke="#0e3a2b" strokeWidth="3" />
    <rect x="252" y="56" width="8" height="64" fill="#b08a3c" /><ellipse cx="256" cy="124" rx="26" ry="6" fill="#b08a3c" />
    <ellipse cx="160" cy="232" rx="140" ry="16" fill="#000" opacity=".3" />
    <g transform="translate(40 120) rotate(-12)"><rect width="74" height="96" rx="8" fill="#000" opacity=".25" transform="translate(4 6)" /><rect width="74" height="96" rx="8" fill="url(#manila)" stroke="#8a5a2a" strokeWidth="3" />
      <path d="M37 30l10 18-10 18-10-18z" fill="none" stroke="#8a5a2a" strokeWidth="3" /><circle cx="37" cy="48" r="4" fill="var(--signal)" /></g>
    <g transform="translate(124 96) rotate(6)"><rect width="84" height="108" rx="8" fill="#000" opacity=".25" transform="translate(4 6)" /><rect width="84" height="108" rx="8" fill="#fffaf0" stroke="#8a5a2a" strokeWidth="3" />
      <path d="M8 30h68M8 48h68M8 66h68M8 84h68" stroke="#9fc3e6" strokeWidth="1.6" /><path d="M8 18h68" stroke="#e08a8a" strokeWidth="2" />
      <g transform="translate(42 56) rotate(-9)"><rect x="-30" y="-14" width="60" height="28" rx="5" fill="none" stroke="#b8322a" strokeWidth="3.5" strokeDasharray="1 0" /><text textAnchor="middle" y="7" fontSize="19" fontWeight="900" fill="#b8322a" letterSpacing="2">LOAN</text></g></g>
    <g transform="translate(208 40) rotate(14)"><rect x="-4" y="40" width="64" height="34" rx="6" fill="#5b3a22" /><rect x="6" y="70" width="44" height="12" rx="3" fill="var(--signal)" />
      <path d="M20 40c0-20 4-26 8-26s8 6 8 26z" fill="#8a5a2a" /><rect x="14" y="2" width="28" height="14" rx="7" fill="#b08a3c" /></g>
  </svg>;
}
`;

const ENGINE = String.raw`import { useEffect } from "react";
import { buzz, sound, type Song } from "./fx";
import { shuffled } from "./random";
import { SUBJECT } from "./identity";

export const song: Song = {
  bpm: 96, root: 60, scale: [0, 2, 4, 5, 7, 9, 11],
  bass: [0, null, null, null, 4, null, null, null, 3, null, null, null, 4, null, 2, null],
  lead: [4, null, 7, null, 9, null, 7, null, 5, null, 4, null, 2, null, null, null, 4, null, 5, null, 7, null, 5, null, 4, null, 2, null, 0, null, null, null],
  drums: "k---h---s---h---", bassWave: "sine", leadWave: "triangle", volume: 0.7,
};

const stamps = ["LOAN", "REF", "ARTS", "SCI", "VOL", "MAP", "LAW", "MED", "ENG", "EDU"];
const INKS = ["#b8322a", "#1f4a8a", "#2b6b3f", "#7a3b8c", "#a35a10"];
const TRIES = [9, 12, 15];
function deck(level: number) {
  const chosen = stamps.slice(0, [4, 6, 8][level]);
  return shuffled([...chosen, ...chosen]);
}
export function fresh(level = 0, score = 0) {
  return { cards: deck(level), opened: [] as number[], paired: [] as number[], seen: [] as number[], level, score, streak: 0,
    tries: TRIES[level], over: "", detail: "Turn over a stamp.", clear: false };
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
  if (state.cards[first] !== state.cards[index]) return { ...revealed, tries, streak: 0, opened: [first, index],
    detail: "Different stamps. Remember their places." };
  const paired = [...state.paired, first, index];
  const clear = paired.length === state.cards.length;
  const streak = state.streak + 1;
  const points = 15 + Math.min(3, streak - 1) * 5;
  const score = revealed.score + points + (clear ? tries : 0);
  return { ...revealed, tries, paired, score, clear, streak, opened: [],
    over: clear && state.level === 2 ? "All three stamp sets filed." : !clear && tries === 0 ? "The loans desk has closed." : "",
    detail: clear ? "Set filed. Keep going!" : "Matched +" + points + (streak > 1 ? " · streak ×" + streak : "") };
}

export function Board({ state, update }: { state: State; update: Update; level?: number }) {
  useEffect(() => {
    if (state.opened.length !== 2) return;
    const timer = setTimeout(() => update({ ...state, opened: [],
      detail: "Try another pair.", over: state.tries ? "" : "The loans desk has closed." }, false), 660);
    return () => clearTimeout(timer);
  }, [state, update]);

  useEffect(() => {
    if (state.paired.length) { sound.thud(); buzz([14, 30, 10]); }
  }, [state.paired.length]);
  useEffect(() => {
    if (state.opened.length === 2) { sound.error(); buzz(30); }
  }, [state.opened.length]);
  useEffect(() => {
    if (state.clear) sound.win();
  }, [state.clear]);

  const total = TRIES[state.level];
  return <div className="desk board-shell" data-game-area>
    <svg width="0" height="0" aria-hidden className="defs"><filter id="rough"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4" result="n" />
      <feDisplacementMap in="SourceGraphic" in2="n" scale="2.2" /></filter></svg>
    <div className="desk-head">
      <h2>{SUBJECT} · Set {state.level + 1} of 3</h2>
      {state.streak > 1 && <b className="streak" key={state.streak}>Streak ×{state.streak}</b>}
    </div>
    <div className="tries" role="img" aria-label={state.tries + " tries left"}>
      {Array.from({ length: total }, (_, i) => <i key={i} data-on={i < state.tries} />)}
    </div>
    <p className="board-info" aria-live="polite">{state.detail} · {state.tries} tries left</p>
    <div className="stamp-grid" aria-label="Stamp cards">
      {state.cards.map((card, index) => {
        const matched = state.paired.includes(index);
        const shown = matched || state.opened.includes(index);
        const kind = stamps.indexOf(card);
        return <button key={index} type="button" className="card" data-match={matched} data-show={shown}
          style={{ ["--ink-c" as string]: INKS[kind % INKS.length], ["--tilt" as string]: (-9 + ((kind * 7 + index) % 5) * 4) + "deg" }}
          aria-label={shown ? "Card " + (index + 1) + ", " + card + (matched ? ", matched" : "") : "Turn card " + (index + 1)}
          disabled={shown || state.opened.length === 2} onClick={() => update(flip(state, index))}>
          <span className="flip" aria-hidden>
            <span className="face back"><span className="crest">✦</span></span>
            <span className="face front"><span className="no">No. {String(index + 1).padStart(2, "0")}</span><span className="stamp" style={{ filter: "url(#rough)" }}>{card}</span>{matched && <span className="filed">FILED</span>}</span>
          </span>
        </button>;
      })}
    </div>
    {state.clear && !state.over && <button type="button" className="board-action" onClick={() => update(fresh(state.level + 1, state.score))}>Next set</button>}
  </div>;
}
`;

const CSS = String.raw`
.backdrop { background:
  radial-gradient(ellipse at 80% 8%, rgba(255,214,120,.55), transparent 36%),
  linear-gradient(180deg, #24130d 0, #3a1f14 20%, #8a5430 20.3%, #a96a3a 100%); }
.backdrop::before { content: ""; position: absolute; inset: 0 0 auto 0; height: 20%; background:
  repeating-linear-gradient(90deg, #7a2e2e 0 13px, #1f3d5c 13px 28px, #8a6a2a 28px 38px, #2e5a45 38px 55px, #5a2d5a 55px 66px, #b8602a 66px 80px);
  mask-image: linear-gradient(#000 60%, transparent); -webkit-mask-image: linear-gradient(#000 60%, transparent); opacity: .85; }
.backdrop::after { content: ""; position: absolute; inset: 20% 0 0 0; background: repeating-linear-gradient(0deg, rgba(0,0,0,.07) 0 2px, transparent 2px 22px); }
.logo { color: #ffe9b8; text-shadow: 0 3px 0 #7a4a22, 0 8px 0 rgba(0,0,0,.35), 0 16px 26px rgba(0,0,0,.45); }
.kicker { color: #ffe9b8; }
.desk { gap: 10px; align-content: center; padding-top: 4px; }
.defs { position: absolute; }
.desk-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; color: #fff1d2; }
.desk-head h2 { font: 900 1.25rem/1.1 var(--heading); text-shadow: 0 2px 6px rgba(0,0,0,.5); }
.streak { padding: 4px 12px; border-radius: 999px; background: var(--signal); color: var(--ink); font: 900 .85rem/1.3 system-ui, sans-serif; }
.tries { display: flex; gap: 4px; padding: 6px 8px; border-radius: 12px; background: rgba(36,19,13,.6); }
.tries i { flex: 1; height: 10px; border-radius: 3px; background: rgba(255,241,210,.2); transition: background .3s, transform .3s; }
.tries i[data-on="true"] { background: var(--signal); box-shadow: 0 0 8px color-mix(in srgb, var(--signal) 60%, transparent); }
.desk .board-info { text-align: center; padding: 8px 12px; border-radius: 12px; background: var(--paper); color: var(--ink); font-weight: 800; font-size: .9rem; }
.stamp-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; width: 100%; max-width: 380px; margin: 4px auto 0; perspective: 900px; }
.card { position: relative; aspect-ratio: .78; min-height: 0; padding: 0; border: 0; border-radius: 10px; background: none; transform-style: preserve-3d; -webkit-tap-highlight-color: transparent; }
.card .flip { position: absolute; inset: 0; transform-style: preserve-3d; transition: transform .5s cubic-bezier(.3, 1.35, .5, 1); }
.card[data-show="true"] .flip { transform: rotateY(180deg); }
.card:not(:disabled):active .flip { transform: scale(.94); }
.face { position: absolute; inset: 0; display: grid; place-items: center; border-radius: 10px; backface-visibility: hidden; -webkit-backface-visibility: hidden; box-shadow: 0 6px 0 rgba(0,0,0,.28), 0 10px 16px rgba(0,0,0,.3); }
.face.back { background:
  radial-gradient(circle at 50% 50%, rgba(138,90,42,.3) 0 22%, transparent 23%),
  repeating-linear-gradient(45deg, rgba(138,90,42,.16) 0 6px, transparent 6px 12px), linear-gradient(135deg, #f3d79c, #d6a65e);
  border: 3px solid #8a5a2a; }
.crest { font-size: 1.6rem; color: #8a5a2a; text-shadow: 0 1px 0 rgba(255,255,255,.5); }
.face.front { transform: rotateY(180deg); align-content: center; background: repeating-linear-gradient(0deg, #fffaf0 0 17px, #cfe0ef 17px 18px); border: 3px solid #8a5a2a; overflow: hidden; }
.face.front::before { content: ""; position: absolute; left: 0; right: 0; top: 22%; height: 2px; background: #e08a8a; }
.no { position: absolute; top: 5px; left: 7px; font: 700 .55rem/1 ui-monospace, monospace; color: #7a6a58; }
.stamp { color: var(--ink-c); border: 3px double currentColor; border-radius: 6px; padding: 5px 6px; font: 900 clamp(.62rem, 3.4vw, .95rem)/1 var(--heading); letter-spacing: .08em; transform: rotate(var(--tilt)); mix-blend-mode: multiply; opacity: .94; }
.card[data-match="true"] .face.front { border-color: #2b6b3f; background: repeating-linear-gradient(0deg, #f1fbe9 0 17px, #cfe6d2 17px 18px); box-shadow: 0 0 0 3px rgba(43,107,63,.35), 0 6px 0 rgba(0,0,0,.28), 0 10px 16px rgba(0,0,0,.3); }
.filed { position: absolute; bottom: 5px; right: 4px; font: 900 .5rem/1 system-ui, sans-serif; letter-spacing: .12em; color: #2b6b3f; border: 1.5px solid currentColor; border-radius: 3px; padding: 2px 3px; transform: rotate(-8deg); }
.card:focus-visible { outline: 3px solid var(--signal); outline-offset: 3px; }
@media (prefers-reduced-motion: no-preference) {
  .card[data-match="true"] .stamp { animation: thunk .45s cubic-bezier(.3, 1.4, .5, 1); }
  .streak { animation: bump .35s cubic-bezier(.3, 1.6, .5, 1); }
}
@keyframes thunk { 0% { transform: rotate(var(--tilt)) scale(1.9); opacity: 0; } 55% { transform: rotate(var(--tilt)) scale(.9); opacity: 1; } 100% { transform: rotate(var(--tilt)) scale(1); } }
@media (prefers-reduced-motion: reduce) { .card .flip { transition: none; } }
`;

export const memoryPairs = createGame({
  id: "memory-pairs", day: 10, mode: "board", style: "puzzle",
  name: "Match the Stamp", tagline: "Pair the checkout stamps before the library desk closes.",
  place: "Library loans desk", subject: {
    label: "Collection name", value: "Faculty loans", prompt: "Change SUBJECT to a short collection name. It labels the active stamp set.",
  },
  how: ["Turn over two cards. Use touch, or Tab and Enter.",
    "First reveals earn one point. Matching stamps stay face up and earn fifteen, plus five more for each match in a row, up to twenty-five.",
    "You have a limited number of tries per set. Later sets have more pairs."],
  art: {
    colors: ["#3a1f14", "#fff1d2", "#492c20", "#714438", "#f6ba85"],
    font: '"Palatino Linotype", Palatino, "Book Antiqua", serif',
    title: TITLE,
    css: CSS,
  },
  engine: ENGINE,
});
