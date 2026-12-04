import { createGame } from "./game-runtime";

const GOOD = "https://docs.gooddollar.org/user-guides/frequently-asked-questions/using-gooddollar";
const TOKEN = "https://docs.gooddollar.org/for-developers/developer-guides/how-to-integrate-the-gusd-token";
const CELO = "https://docs.celo.org/learn/index";
const MIGRATION = "https://celo.org/blog/celo-s-first-year-as-an-l2-scaling-the-programmable-rails-for-global-finance";
const IBADAN = "https://library.ui.edu.ng/library-guide";
const OAU = "https://holibrary.oauife.edu.ng/";
const LAGOS = "https://unilag.edu.ng/campus/";

const QUESTIONS = [
  { topic: "GoodDollar", ask: "Which token powers GoodDollar’s basic income?", choices: ["G$", "CELO", "ETH"],
    fact: "G$ is the token used for GoodDollar’s universal basic income.", source: TOKEN },
  { topic: "Celo", ask: "Celo is a Layer 2 for which blockchain?", choices: ["Ethereum", "Bitcoin", "Solana"],
    fact: "Celo is an Ethereum Layer 2.", source: CELO },
  { topic: "Campus life", ask: "Which is the University of Ibadan’s main library?", choices: ["Kenneth Dike Library", "Latunde Odeku Medical Library", "Hezekiah Oluwasanmi Library"],
    fact: "The University of Ibadan identifies Kenneth Dike Library as the central library in its network.", source: IBADAN },
  { topic: "GoodDollar", ask: "Which app can you open to claim GoodDollar basic income?", choices: ["GoodWallet", "Calendar", "Calculator", "Photos"],
    fact: "GoodDollar’s guide names GoodWallet and GoodDapp as places to claim.", source: GOOD },
  { topic: "Celo", ask: "What is the native currency of Celo?", choices: ["CELO", "ETH", "G$", "BTC"],
    fact: "CELO is Celo’s native currency and can also be transferred as an ERC-20 token.", source: CELO },
  { topic: "Campus life", ask: "In which Lagos area does UNILAG list its Akoka campus?", choices: ["Yaba", "Ikeja", "Ikorodu", "Badagry"],
    fact: "UNILAG describes its campuses as two campuses in Yaba, Lagos: Akoka and Main Campus.", source: LAGOS },
  { topic: "GoodDollar", ask: "What does UBI stand for in the GoodDollar documentation?", choices: ["Universal basic income", "Unified borrowing index", "Universal balance integration", "User bank identification"],
    fact: "GoodDollar’s developer documentation expands UBI as universal basic income.", source: TOKEN },
  { topic: "Celo", ask: "In which year did Celo become an Ethereum Layer 2?", choices: ["2025", "2022", "2023", "2024"],
    fact: "Celo migrated to Ethereum Layer 2 on 26 March 2025.", source: MIGRATION },
  { topic: "Campus life", ask: "Which university’s library is named for Hezekiah Oluwasanmi?", choices: ["Obafemi Awolowo University", "University of Ibadan", "University of Lagos", "University of Nigeria"],
    fact: "Obafemi Awolowo University’s main library carries the name of Hezekiah Oluwasanmi, who was its vice-chancellor from 1966 to 1975.", source: OAU },
];

const TITLE = String.raw`export function TitleArt() {
  return <svg viewBox="0 0 320 260" role="img" aria-label="">
    <defs>
      <radialGradient id="onair" r="60%"><stop offset="0" stopColor="#ff4d5a" stopOpacity=".7" /><stop offset="1" stopColor="#ff4d5a" stopOpacity="0" /></radialGradient>
      <linearGradient id="mic" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#8e8aa6" /><stop offset=".5" stopColor="#e6e3f2" /><stop offset="1" stopColor="#7a7694" /></linearGradient>
    </defs>
    <circle cx="160" cy="48" r="90" fill="url(#onair)" />
    <rect x="96" y="22" width="128" height="52" rx="12" fill="#2a0d14" stroke="#ff4d5a" strokeWidth="4" />
    <text x="160" y="58" textAnchor="middle" fontSize="30" fontWeight="900" fill="#ff6b76" letterSpacing="3">ON AIR</text>
    <g transform="translate(160 150)">
      <path d="M-44 20c0 36 88 36 88 0" fill="none" stroke="#b9b5d0" strokeWidth="6" strokeLinecap="round" />
      <rect x="-30" y="-52" width="60" height="96" rx="30" fill="url(#mic)" stroke="#4b4770" strokeWidth="4" />
      <path d="M-30 -22h60M-30 -4h60M-30 14h60" stroke="#4b4770" strokeWidth="3" opacity=".6" />
      <path d="M0 50v34M-26 86h52" stroke="#b9b5d0" strokeWidth="7" strokeLinecap="round" />
    </g>
    {[0, 1, 2, 3, 4, 5, 6].map((i) => <rect key={i} x={30 + i * 9} y={190 - [20, 36, 52, 30, 44, 24, 14][i]} width="6" height={[20, 36, 52, 30, 44, 24, 14][i]} rx="2" fill={i > 4 ? "#ff4d5a" : "var(--signal)"} />)}
    {[0, 1, 2, 3, 4, 5, 6].map((i) => <rect key={i} x={227 + i * 9} y={190 - [14, 30, 20, 50, 36, 44, 22][i]} width="6" height={[14, 30, 20, 50, 36, 44, 22][i]} rx="2" fill={i === 3 ? "#ff4d5a" : "var(--signal)"} />)}
    <text x="160" y="248" textAnchor="middle" fontSize="22" fontWeight="900" fill="#fff2e8">A · B · C · D</text>
  </svg>;
}
`;

const ENGINE = String.raw`import { useEffect, useRef, useState } from "react";
import { buzz, sound, type Song } from "./fx";
import { shuffled } from "./random";
import { SUBJECT } from "./identity";
import { questions } from "./questions";

export const song: Song = {
  bpm: 118, root: 62, scale: [0, 2, 4, 7, 9],
  bass: [0, null, 0, null, 2, null, 2, null, 3, null, 3, null, 2, null, 4, null],
  lead: [null, 4, null, 3, null, 4, 5, null, 3, null, 2, null, 4, null, null, null, null, 5, null, 4, null, 3, 4, null, 2, null, 3, null, 0, null, null, null],
  drums: "k-h-s-h-k-hks-h-", bassWave: "sawtooth", leadWave: "square", volume: 0.55,
};

const LIMIT = 15;
const PADS = ["#e2475a", "#3b7de0", "#2fa35a", "#f0b429"];

export function fresh() {
  const deck = [0, 3, 6].flatMap((i) => shuffled(questions.slice(i, i + 3)))
    .map((q) => ({ ...q, correct: q.choices[0], choices: shuffled(q.choices) }));
  return { deck, index: 0, score: 0, streak: 0, right: 0, pick: -1, detail: "Choose one answer.", over: "" };
}

export type State = ReturnType<typeof fresh>;
type Update = (next: State, input?: boolean) => void;
function answer(g: State, i: number, left = 0): State {
  const question = g.deck[g.index];
  if (g.pick !== -1 || i < -2 || i >= question.choices.length) return g;
  if (i === -2) return { ...g, pick: -2, streak: 0, detail: "Time is up" };
  const right = question.choices[i] === question.correct;
  const streak = right ? g.streak + 1 : 0;
  const points = right ? 10 * (1 + Math.floor(g.index / 3)) + Math.min(20, (streak - 1) * 5) + Math.round((left / LIMIT) * 5) : 0;
  return { ...g, pick: i, streak, right: g.right + Number(right), score: g.score + points,
    detail: right ? "Correct +" + points : "Answer missed" };
}

function next(g: State): State {
  if (g.index === g.deck.length - 1) return { ...g, over: g.right + " of " + g.deck.length + " correct on " + SUBJECT + "." };
  return { ...g, index: g.index + 1, pick: -1, detail: "Choose one answer." };
}

export function Board({ state, update }: { state: State; update: Update; level?: number }) {
  const q = state.deck[state.index];
  const [elapsed, setElapsed] = useState(0);
  const clock = useRef(0);
  const live = useRef(state);
  live.current = state;

  useEffect(() => {
    clock.current = 0;
    setElapsed(0);
  }, [state.index]);

  // The clock only runs while the round is on screen, so pausing never helps.
  useEffect(() => {
    const timer = setInterval(() => {
      const g = live.current;
      if (g.pick !== -1 || g.over) return;
      if (document.querySelector("[data-screen]")?.getAttribute("data-screen") !== "playing") return;
      clock.current += 0.1;
      setElapsed(clock.current);
      if (clock.current >= LIMIT) update(answer(g, -2), false);
    }, 100);
    return () => clearInterval(timer);
  }, [update]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      if (/^[1-4]$/.test(event.key)) update(answer(state, Number(event.key) - 1, LIMIT - clock.current));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [state, update]);

  useEffect(() => {
    if (state.pick === -1) return;
    if (state.detail.startsWith("Correct")) { sound.win(); buzz([15, 30, 15]); } else { sound.error(); buzz(60); }
  }, [state.pick]);

  const left = Math.max(0, LIMIT - elapsed);
  const circle = 2 * Math.PI * 22;
  const answered = state.pick !== -1;
  return <div className="studio board-shell quiz-sheet" data-game-area>
    <div className="studio-top">
      <div className="air" aria-hidden>ON AIR</div>
      <div className="vu" aria-hidden>{Array.from({ length: 10 }, (_, i) => <i key={i} style={{ animationDelay: (i * 0.13) + "s" }} />)}</div>
      <div className="ring" role="img" aria-label={Math.ceil(left) + " seconds left"} data-low={left < 5 && !answered}>
        <svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="22" className="track" /><circle cx="26" cy="26" r="22" className="run" strokeDasharray={circle} strokeDashoffset={circle * Math.min(1, elapsed / LIMIT)} transform="rotate(-90 26 26)" /></svg>
        <b>{Math.ceil(left)}</b>
      </div>
    </div>
    <p className="board-info">{q.topic} · {state.index + 1} / {state.deck.length} · streak {state.streak}</p>
    <h2 className="ask">{q.ask}</h2>
    <div className="board-options">
      {q.choices.map((choice, index) => <button type="button" key={choice} disabled={answered}
        style={{ ["--pad" as string]: PADS[index % PADS.length] }}
        data-correct={answered && choice === q.correct} data-picked={state.pick === index}
        onClick={() => update(answer(state, index, LIMIT - clock.current))}>
        <span aria-hidden>{String.fromCharCode(65 + index)}</span>{choice}
      </button>)}
    </div>
    {answered && <>
      <div className="quiz-feedback" aria-live="polite" data-ok={state.detail.startsWith("Correct")}><strong>{state.detail}</strong><p>{q.fact}</p>
        <a href={q.source} target="_blank" rel="noreferrer">Read the source</a>
      </div>
      <button type="button" className="board-action" onClick={() => update(next(state))}>
        {state.index + 1 === state.deck.length ? "See result" : "Next question"}
      </button>
    </>}
  </div>;
}
`;

const CSS = String.raw`
.backdrop { background:
  radial-gradient(ellipse 60% 30% at 50% 0, rgba(255,77,90,.28), transparent 70%),
  repeating-linear-gradient(115deg, rgba(255,255,255,.035) 0 22px, transparent 22px 44px),
  linear-gradient(180deg, #2a0f3a, #3e164c 60%, #1d0a2a); }
.logo { color: #fff2e8; text-shadow: 0 0 22px rgba(255,77,90,.6), 0 4px 0 #8a1f3a, 0 10px 24px rgba(0,0,0,.55); text-transform: uppercase; letter-spacing: .01em; }
.kicker { color: #ffc68b; }
.studio { gap: 10px; align-content: center; }
.studio-top { display: flex; align-items: center; gap: 12px; }
.air { padding: 6px 14px; border-radius: 10px; border: 3px solid #ff4d5a; background: #2a0d14; color: #ff6b76; font: 900 1rem/1 var(--heading); letter-spacing: .14em; box-shadow: 0 0 18px rgba(255,77,90,.6), inset 0 0 10px rgba(255,77,90,.3); }
.vu { flex: 1; display: flex; align-items: flex-end; gap: 3px; height: 34px; }
.vu i { flex: 1; height: 100%; border-radius: 2px; background: linear-gradient(to top, #6ee07a 0 55%, #ffd24a 55% 80%, #ff4d5a 80%); transform-origin: bottom; transform: scaleY(.25); }
.ring { position: relative; width: 52px; height: 52px; flex: none; }
.ring svg { width: 100%; height: 100%; }
.ring .track { fill: rgba(0,0,0,.35); stroke: rgba(255,255,255,.18); stroke-width: 5; }
.ring .run { fill: none; stroke: var(--signal); stroke-width: 5; stroke-linecap: round; transition: stroke-dashoffset .1s linear; }
.ring[data-low="true"] .run { stroke: #ff4d5a; }
.ring b { position: absolute; inset: 0; display: grid; place-items: center; color: #fff2e8; font: 900 1.1rem/1 var(--heading); }
.studio .board-info { text-align: center; padding: 6px 12px; border-radius: 12px; background: rgba(0,0,0,.35); color: #fff2e8; font-weight: 800; font-size: .85rem; }
.ask { margin: 2px 0 4px; padding: 14px 16px; border-radius: 16px; background: var(--paper); color: var(--ink); font: 900 1.25rem/1.25 var(--heading); box-shadow: 0 6px 0 #c7a58f, 0 16px 28px rgba(0,0,0,.4); }
.board-options { display: grid; gap: 8px; }
.board-options button { display: grid; grid-template-columns: 2.2rem 1fr; align-items: center; gap: 10px; min-height: 56px; padding: 6px 12px 6px 8px; border: 0; border-radius: 14px; background: #fff2e8; color: var(--ink); font: 800 1rem/1.25 system-ui, sans-serif; text-align: left; box-shadow: 0 4px 0 #b99a86, 0 10px 16px rgba(0,0,0,.3); }
.board-options button span { display: grid; place-items: center; width: 2.2rem; height: 2.2rem; border-radius: 10px; background: var(--pad); color: #fff; font: 900 1.1rem/1 var(--heading); text-shadow: 0 1px 2px rgba(0,0,0,.4); }
.board-options button:not(:disabled):active { transform: translateY(3px); box-shadow: 0 1px 0 #b99a86; }
.board-options button:disabled { opacity: .55; }
.board-options button[data-correct="true"] { opacity: 1; background: #c8f2cb; box-shadow: 0 0 0 3px #2fa35a, 0 0 22px rgba(80,220,120,.7); }
.board-options button[data-picked="true"]:not([data-correct="true"]) { opacity: 1; background: #ffd0d0; box-shadow: 0 0 0 3px #e2475a; }
.quiz-feedback { padding: 10px 12px; border-radius: 14px; background: #f6dfd7; color: #341736; font-size: .88rem; }
.quiz-feedback p { margin: 4px 0 0; }
.quiz-feedback[data-ok="true"] { background: #d4f2d6; }
.quiz-feedback a { color: #62294d; text-decoration: underline; display: inline-block; padding: 10px 0 4px; font-weight: 800; }
@media (prefers-reduced-motion: no-preference) {
  .vu i { animation: vu .9s ease-in-out infinite alternate; }
  .air { animation: onair 2s ease-in-out infinite; }
  .ring[data-low="true"] { animation: tick .5s ease-in-out infinite; }
  .board-options button[data-correct="true"] { animation: lit .5s; }
}
@keyframes vu { 0% { transform: scaleY(.2); } 40% { transform: scaleY(.9); } 100% { transform: scaleY(.45); } }
@keyframes onair { 50% { box-shadow: 0 0 28px rgba(255,77,90,.9), inset 0 0 14px rgba(255,77,90,.5); } }
@keyframes tick { 50% { transform: scale(1.12); } }
@keyframes lit { from { transform: scale(.96); } 60% { transform: scale(1.03); } }
@media (min-width: 900px) { .tabletop .stage > * { max-width: 520px; } }
`;

export const quickQuiz = createGame({
  id: "quick-quiz", day: 26, mode: "board", style: "turns",
  name: "Beat the Pop Quiz", tagline: "Nine questions from campus, GoodDollar and Celo.",
  place: "Campus radio · Quiz desk", subject: {
    label: "Quiz desk name", value: "Campus radio",
    prompt: "Edit only SUBJECT to change the fictional host or quiz desk. Preserve the verified question bank and source links.",
  },
  how: ["Pick an answer with touch or keys 1–4. Every question has one correct choice and fifteen seconds on the clock.",
    "Read the explanation or open its source, then go to the next question.",
    "Later questions are worth more. Consecutive correct answers add a streak bonus, and quick answers earn a few extra points."],
  art: {
    colors: ["#2a0f3a", "#fff2e8", "#341736", "#724463", "#ffc68b"],
    font: '"Arial Narrow", "Franklin Gothic Medium", "Trebuchet MS", sans-serif',
    title: TITLE,
    css: CSS,
  },
  extraFiles: { "src/play/questions.ts": "export const questions = " + JSON.stringify(QUESTIONS, null, 2) + ";\n" },
  engine: ENGINE,
});
