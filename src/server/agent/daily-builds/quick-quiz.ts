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
    fact: "The University of Lagos places Akoka in Yaba, Lagos.", source: LAGOS },
  { topic: "GoodDollar", ask: "What does UBI stand for in the GoodDollar documentation?", choices: ["Universal basic income", "Unified borrowing index", "Universal balance integration", "User bank identification"],
    fact: "GoodDollar’s developer documentation expands UBI as universal basic income.", source: TOKEN },
  { topic: "Celo", ask: "In which year did Celo become an Ethereum Layer 2?", choices: ["2025", "2022", "2023", "2024"],
    fact: "Celo migrated to Ethereum Layer 2 on 26 March 2025.", source: MIGRATION },
  { topic: "Campus life", ask: "Which university’s library is named for Hezekiah Oluwasanmi?", choices: ["Obafemi Awolowo University", "University of Ibadan", "University of Lagos", "University of Nigeria"],
    fact: "Obafemi Awolowo University named its library for its second vice-chancellor, Hezekiah Oluwasanmi.", source: OAU },
];

export const quickQuiz = createGame({
  id: "quick-quiz", day: 26, mode: "board", style: "turns",
  name: "Beat the Pop Quiz", tagline: "Nine questions from campus, GoodDollar and Celo.",
  place: "Campus radio · Quiz desk", subject: {
    label: "Quiz desk name", value: "Campus radio",
    prompt: "Edit only SUBJECT to change the fictional host or quiz desk. Preserve the verified question bank and source links.",
  },
  cover: ["ON", "AIR", "?"],
  how: ["Pick an answer with touch or keys 1–4. Every question has one correct choice.",
    "Read the explanation or open its source, then go to the next question.",
    "Later questions are worth more. Consecutive correct answers add a streak bonus."],
  art: {
    colors: ["#3e164c", "#fff2e8", "#341736", "#724463", "#ffc68b"],
    font: '"Arial Narrow", "Franklin Gothic Medium", sans-serif', shape: "4px", layout: "wide",
    css: `.daily { background: repeating-linear-gradient(115deg,#421852 0 26px,#4b1f5a 26px 49px); }
.identity { background: #ffd5ab; border-bottom: 6px solid #bf585f; }
.cover { background: repeating-linear-gradient(0deg,#512153 0 8px,#683568 9px 10px); align-items: flex-start; }
.cover span { width: clamp(62px,20vw,118px); aspect-ratio: 1.45; border: 2px solid #693741; box-shadow: inset 0 0 0 5px #ffe6cf; }
.cover span:nth-child(2), .cover span:nth-child(3) { margin-top: 0; }
.quiz-sheet { border-top: 5px solid #bf585f; }
.quiz-feedback { padding: 8px; background: #f6dfd7; color: #341736; font-size: .85rem; }
.quiz-feedback a { color: #62294d; text-decoration: underline; display: inline-block; padding: 10px 0; }
.quiz-sheet .board-options button { display: grid; grid-template-columns: 1.4rem 1fr; align-items: center; }`,
  },
  extraFiles: { "src/play/questions.ts": "export const questions = " + JSON.stringify(QUESTIONS, null, 2) + ";\n" },
  engine: String.raw`import { useEffect } from "react";
import { shuffled } from "./random";
import { SUBJECT } from "./identity";
import { questions } from "./questions";

export function fresh() {
  const deck = [0, 3, 6].flatMap((i) => shuffled(questions.slice(i, i + 3)))
    .map((q) => ({ ...q, correct: q.choices[0], choices: shuffled(q.choices) }));
  return { deck, index: 0, score: 0, streak: 0, right: 0, pick: -1, detail: "Choose one answer.", over: "" };
}

export type State = ReturnType<typeof fresh>;
type Update = (next: State, input?: boolean) => void;
function answer(g: State, i: number): State {
  const question = g.deck[g.index];
  if (g.pick !== -1 || i < 0 || i >= question.choices.length) return g;
  const right = question.choices[i] === question.correct;
  const streak = right ? g.streak + 1 : 0;
  const points = right ? 10 * (1 + Math.floor(g.index / 3)) + Math.min(20, (streak - 1) * 5) : 0;
  return { ...g, pick: i, streak, right: g.right + Number(right), score: g.score + points,
    detail: right ? "Correct +" + points : "Answer missed" };
}

function next(g: State): State {
  if (g.index === g.deck.length - 1) return { ...g, over: g.right + " of " + g.deck.length + " correct on " + SUBJECT + "." };
  return { ...g, index: g.index + 1, pick: -1, detail: "Choose one answer." };
}

export function Board({ state, update }: { state: State; update: Update }) {
  const q = state.deck[state.index];
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      if (/^[1-4]$/.test(event.key)) update(answer(state, Number(event.key) - 1));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [state, update]);
  return <div className="board-shell quiz-sheet" data-game-area>
    <p className="board-info">{q.topic} · {state.index + 1} / {state.deck.length} · streak {state.streak}</p>
    <h2>{q.ask}</h2>
    <div className="board-options">
      {q.choices.map((choice, index) => <button type="button" key={choice} disabled={state.pick !== -1}
        data-correct={state.pick !== -1 && choice === q.correct} onClick={() => update(answer(state, index))}>
        <span aria-hidden>{index + 1}</span>{choice}
      </button>)}
    </div>
    {state.pick !== -1 && <>
      <div className="quiz-feedback" aria-live="polite"><strong>{state.detail}</strong><p>{q.fact}</p>
        <a href={q.source} target="_blank" rel="noreferrer">Read the source</a>
      </div>
      <button type="button" className="board-action" onClick={() => update(next(state))}>
        {state.index + 1 === state.deck.length ? "See result" : "Next question"}
      </button>
    </>}
  </div>;
}
`,
});
