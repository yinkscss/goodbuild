import { studio } from "./contracts";
import { studioApp } from "./studio-app";

const LINK_CHECK = `const safeLink = (link: string) => /^https:[/][/][^ ]+[.][^ ]+$/.test(link);`;

const clapWall = studioApp({
  day: 71, id: "clap-wall", quest: "show", level: 2, name: "Clap Wall",
  heading: "Your work. Real applause.", tagline: "Put your best work on the wall. Everyone gets ten claps a day, so every clap means something.",
  mission: "Ship a portfolio wall where applause is scarce.",
  icon: "GalleryVerticalEnd", contractName: "ClapWall",
  how: ["Hang up to six pieces: a title, a line about it and a link.", "Everyone gets ten free claps a day to give out.", "Give one clap or all ten, to one piece or many.", "You can’t clap for yourself.", "The pieces with the most claps this week hang at the top."],
  css: `.wall { width: min(430px, 100%); display: grid; grid-template-columns: 1.25fr 1fr; gap: 10px; background: #e9dfce; padding: 14px; border-radius: 16px; } .wall div { background: var(--panel); border: 5px solid #2a2140; padding: 10px; display: grid; align-content: space-between; min-height: 92px; font-weight: 700; font-size: .84rem; overflow-wrap: anywhere; } .wall div:first-child { grid-row: span 2; font: 700 1.2rem/1.2 var(--display); background: var(--spark); } .wall small { color: var(--muted); font: 700 .78rem ui-sans-serif, system-ui, sans-serif; } .hands { display: flex; gap: 5px; justify-content: center; } .hands i { width: 20px; height: 20px; border-radius: 50%; background: var(--accent); } .hands .gone { background: var(--panel); box-shadow: inset 0 0 0 2px var(--accent); }`,
  solidity: studio("ClapWall", `
    struct Piece { uint256 id; address maker; string title; string line; string link; uint256 claps; uint256 week; uint256 hung; bool down; }
    struct Look { uint256 time; uint256 pages; uint256 pieces; uint256 claps; uint256 left; uint256 received; uint256 mine; Piece[] best; Piece[] wall; }

    uint256 public claps;
    Piece[] private pieces;
    mapping(address => uint256) public piecesBy;
    mapping(address => uint256) public received;
    mapping(address => mapping(uint256 => uint256)) private given;
    mapping(uint256 => mapping(uint256 => uint256)) private weekly;

    function hang(string calldata title, string calldata line, string calldata link) external {
        if (piecesBy[_msgSender()] == 6 || pieces.length == 300) revert AlreadyDone();
        _words(title);
        _words(line);
        _words(link);
        Piece storage piece = pieces.push();
        (piece.id, piece.maker, piece.title) = (pieces.length - 1, _msgSender(), title);
        (piece.line, piece.link, piece.hung) = (line, link, block.timestamp);
        ++piecesBy[_msgSender()];
    }

    function clapFor(uint256 id, uint256 count) external {
        if (id >= pieces.length || pieces[id].down || pieces[id].maker == _msgSender()) revert CheckTheDetails();
        uint256 today = block.timestamp / 1 days;
        if (count == 0 || given[_msgSender()][today] + count > 10) revert CheckTheDetails();
        given[_msgSender()][today] += count;
        pieces[id].claps += count;
        weekly[id][block.timestamp / 7 days] += count;
        received[pieces[id].maker] += count;
        claps += count;
    }

    /// The maker can take a piece down, and so can the wall's owner.
    function takeDown(uint256 id) external {
        if (id >= pieces.length || pieces[id].down) revert AlreadyDone();
        if (pieces[id].maker != _msgSender() && publisher != _msgSender()) revert NotForThisWallet();
        pieces[id].down = true;
        --piecesBy[pieces[id].maker];
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        (uint256 top, uint256 size) = _page(pieces.length, back, 20);
        v = Look(block.timestamp, _pages(pieces.length, 20), pieces.length, claps, 10 - given[user][block.timestamp / 1 days], received[user], piecesBy[user], _best(), new Piece[](size));
        for (uint256 i; i < size; ++i) v.wall[i] = _piece(top - 1 - i);
    }

    function _piece(uint256 id) private view returns (Piece memory piece) {
        piece = pieces[id];
        piece.week = weekly[id][block.timestamp / 7 days];
    }

    /// The three most clapped this week, out of every piece on the wall.
    function _best() private view returns (Piece[] memory out) {
        uint256 week = block.timestamp / 7 days;
        uint256[3] memory ids;
        uint256 found;
        for (uint256 i = pieces.length; i != 0; --i) {
            if (pieces[i - 1].down) continue;
            uint256 at = found;
            while (at != 0 && weekly[ids[at - 1]][week] < weekly[i - 1][week]) --at;
            if (at == 3) continue;
            if (found < 3) ++found;
            for (uint256 k = found - 1; k > at; --k) ids[k] = ids[k - 1];
            ids[at] = i - 1;
        }
        out = new Piece[](found);
        for (uint256 i; i < found; ++i) out[i] = _piece(ids[i]);
    }
`),
  code: `
const piece = (id: number, n: number, title: string, line: string, claps: number, week: number) => ({ id: BigInt(id), maker: P(n), title, line, link: "https://goodbuildit.xyz", claps: BigInt(claps), week: BigInt(week), hung: T - BigInt(id * 9000), down: false });
const top3 = [piece(1, 2, "Lagos in one line", "A whole skyline, never lifting the pen", 210, 64), piece(2, 1, "Kiosk rebrand", "New sign, menu and colours for Iya Basira", 88, 41), piece(3, 3, "Night market, photos", "Twelve frames, one lamp", 140, 33)];
const sample: Data = { time: T, pages: 1n, pieces: 34n, claps: 1260n, left: 6n, received: 88n, mine: 2n, best: top3, wall: [...top3, piece(4, 4, "Campus map app", "Finds the nearest open lecture hall", 97, 20)] };
${LINK_CHECK}

function view({ d, me, boss }: Ctx<Data>): View {
  const wall = d.wall.filter((p) => !p.down).sort((a, b) => Number(b.week - a.week) || Number(b.claps - a.claps));
  return {
    scene: <><div className="wall">{[0, 1, 2].map((i) => d.best[i] ? <div key={i}><span>{d.best[i].title}</span><small>{many(d.best[i].week, "clap")} this week</small></div> : <div key={i}><span>Space for you</span><small>Nothing yet</small></div>)}</div><div className="hands" role="img" aria-label={many(d.left, "clap") + " left today"}>{Array.from({ length: 10 }, (_, i) => <i key={i} className={i < Number(d.left) ? "" : "gone"} />)}</div></>,
    stats: [["Claps left today", String(d.left)], ["You’ve received", String(d.received)], ["Pieces hung", String(d.pieces)]],
    title: d.mine ? (d.left ? "Give today’s claps away" : "All claps given") : "Hang your best work", text: d.mine ? (d.left ? "They don’t roll over. Find something you love below." : "Ten more tomorrow.") : "One strong piece beats ten average ones.",
    acts: [d.mine < 6n && { label: "Hang a piece", done: "It’s on the wall", method: "hang", fields: [{ key: "title", label: "Title", kind: "text", hint: "Kiosk rebrand" }, { key: "line", label: "One line about it", kind: "text", hint: "New sign, menu and colours" }, { key: "link", label: "Where to see it", kind: "text", hint: "https://…" }], args: (f) => { if (!safeLink(f.text("link"))) throw new Error("The link needs to start with https://"); return [f.text("title"), f.text("line"), f.text("link")]; } }],
    list: { title: "The wall", empty: "Bare walls. Yours could be first.", cards: wall.map((p) => ({ id: String(p.id), title: p.title, value: many(p.claps, "clap"), note: p.line + " · by " + who(p.maker, me), more: safeLink(p.link) ? <a href={p.link} target="_blank" rel="noreferrer nofollow">See the work</a> : undefined,
      acts: [!same(p.maker, me) && d.left > 0n && { label: "Clap", done: "They’ll feel that", method: "clapFor", fields: [{ key: "count", label: "How many of your " + d.left + "?", kind: "number", start: "1" }], args: (f) => [p.id, f.int("count")] }, (same(p.maker, me) || boss) && { label: "Take it down", done: "Taken down", method: "takeDown", args: () => [p.id] }] })) },
  };
}`,
  safety: {
    setup: `app.hang("One", "Line", "https://a.b");
        guest.exec(address(app), abi.encodeCall(app.hang, ("Two", "Line", "https://a.b")));`,
    access: `expectRevert(guest, address(app), abi.encodeCall(app.takeDown, (0)), "a stranger cannot take work down");
        expectRevert(guest, address(app), abi.encodeCall(app.clapFor, (1, 1)), "nobody claps for themselves");
        expectRevert(guest, address(app), abi.encodeCall(app.clapFor, (0, 11)), "ten claps a day");`,
    action: "", nested: "", state: "app.clapFor(1, 3);",
  },
  main: { act: "Hang a piece", done: "It’s on the wall", fields: [["Title", "Kiosk rebrand"], ["One line about it", "New sign"], ["Where to see it", "https://goodbuildit.xyz"]] },
});

const pitchThirty = studioApp({
  day: 72, id: "pitch-thirty", quest: "show", level: 3, name: "Pitch Thirty",
  heading: "Thirty seconds. Go.", tagline: "Write it, rehearse it with a scrolling script, then let judges score every part.",
  mission: "Ship a pitch stage with a teleprompter and judges.",
  icon: "Mic", contractName: "PitchThirty", imports: 'import { useEffect, useState } from "react";',
  how: ["Write your pitch in three parts: the problem, your fix, and what you need.", "Rehearse it with the scrolling script until it fits in 30 seconds.", "Put it on stage. The owner picks the judges by tapping people who asked to judge.", "Judges score how clear, how useful and how convincing it is, out of ten.", "The best average, with at least two judges, takes the top spot."],
  css: `.prompter { width: min(400px, 100%); height: 236px; overflow: hidden; position: relative; background: #17151c; color: #fff; border-radius: 22px; } .prompter .words { position: absolute; inset: auto 22px; top: 96px; font: 800 1.42rem/1.4 var(--display); overflow-wrap: anywhere; } .prompter .words b { color: var(--spark); display: block; font-size: .92rem; } .prompter .clock { position: absolute; z-index: 1; right: 12px; top: 12px; background: var(--spark); color: #17151c; border-radius: 99px; padding: 5px 13px; font: 800 1.1rem var(--display); } .prompter:after { content: ""; position: absolute; inset: 0; background: linear-gradient(#17151c 4%, #0000 32% 68%, #17151c); }
.scores { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px; font-size: .8rem; margin-top: 6px; } .scores span { background: var(--tint); border-radius: 9px; padding: 6px 8px; font-weight: 700; }`,
  solidity: studio("PitchThirty", `
    struct Pitch { uint256 id; address who; string name; string problem; string fix; string need; uint256[3] sums; uint256 judged; uint256 score; bool mineDone; }
    struct Look { uint256 time; uint256 count; uint256 scores; uint8 me; bool pitched; Pitch[] pitches; address[] asked; address[] judges; }

    uint256 public scores;
    Pitch[] private pitches;
    address[] private asked;
    address[] private judges;
    /// 0 nobody, 1 asked to judge, 2 judge.
    mapping(address => uint8) public roleOf;
    mapping(address => bool) private pitched;
    mapping(uint256 => mapping(address => bool)) private scored;

    function takeStage(string calldata name, string calldata problem, string calldata fix, string calldata need) external {
        if (pitched[_msgSender()] || pitches.length == 60) revert AlreadyDone();
        _words(name);
        _long(problem);
        _long(fix);
        _long(need);
        pitched[_msgSender()] = true;
        Pitch storage pitch = pitches.push();
        (pitch.id, pitch.who, pitch.name) = (pitches.length - 1, _msgSender(), name);
        (pitch.problem, pitch.fix, pitch.need) = (problem, fix, need);
    }

    function askToJudge() external {
        if (roleOf[_msgSender()] != 0 || asked.length == 60) revert AlreadyDone();
        roleOf[_msgSender()] = 1;
        asked.push(_msgSender());
    }

    function pickJudge(address who) external onlyPublisher {
        if (roleOf[who] != 1 || judges.length == 9) revert CheckTheDetails();
        roleOf[who] = 2;
        judges.push(who);
        for (uint256 i; i < asked.length; ++i) if (asked[i] == who) { asked[i] = asked[asked.length - 1]; asked.pop(); break; }
    }

    function score(uint256 id, uint256[3] calldata marks) external {
        if (roleOf[_msgSender()] != 2) revert NotForThisWallet();
        if (id >= pitches.length || pitches[id].who == _msgSender()) revert CheckTheDetails();
        if (scored[id][_msgSender()]) revert AlreadyDone();
        scored[id][_msgSender()] = true;
        for (uint256 i; i < 3; ++i) {
            if (marks[i] == 0 || marks[i] > 10) revert CheckTheDetails();
            pitches[id].sums[i] += marks[i];
        }
        ++pitches[id].judged;
        ++scores;
    }

    /// Scores are out of 100, once two judges have marked a pitch.
    function look(address user) external view returns (Look memory v) {
        v.time = block.timestamp;
        v.count = pitches.length;
        v.scores = scores;
        v.me = roleOf[user];
        v.pitched = pitched[user];
        v.pitches = pitches;
        v.asked = asked;
        v.judges = judges;
        for (uint256 i; i < v.pitches.length; ++i) {
            Pitch memory pitch = v.pitches[i];
            if (pitch.judged > 1) pitch.score = (pitch.sums[0] + pitch.sums[1] + pitch.sums[2]) * 10 / (3 * pitch.judged);
            pitch.mineDone = scored[i][user];
        }
    }
`),
  code: `
const pitch = (id: number, n: number, name: string, problem: string, fix: string, need: string, sums: number[], judged: number, score: number) => ({ id: BigInt(id), who: P(n), name, problem, fix, need, sums: sums.map(BigInt), judged: BigInt(judged), score: BigInt(score), mineDone: false });
const sample = { time: T, count: 11n, scores: 38n, me: 2, pitched: true, pitches: [pitch(0, 1, "QueueLess", "Students lose an hour a day in queues.", "Join any queue from your phone and get a call when you’re next.", "Two kiosks to try it with this week.", [26, 27, 24], 3, 85), pitch(1, 2, "NoteDrop", "Good lecture notes never leave the group chat.", "Sell yours for the price of a snack.", "Ten first class note takers.", [24, 22, 23], 3, 76), pitch(2, 3, "SolarShare", "One panel, ten rooms, zero sharing.", "Book an hour of charge.", "A landlord who says yes.", [7, 9, 8], 1, 0)], asked: [P(6)], judges: [P(4), P(5)] } as unknown as Data;

function Prompter({ pitch: p }: { pitch?: Data["pitches"][number] }) {
  const [at, setAt] = useState(0), [on, setOn] = useState(false);
  useEffect(() => { if (!on) return; const from = performance.now() - at * 1000, timer = setInterval(() => { const next = (performance.now() - from) / 1000; if (next >= 30) { setAt(0); setOn(false); } else setAt(next); }, 100); return () => clearInterval(timer); }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  return <><div className="prompter"><span className="clock">{Math.ceil(30 - at)}s</span><div className="words" style={{ transform: "translateY(-" + at / 30 * 86 + "%)" }}><b>The problem</b>{p?.problem ?? "What’s broken?"}<b>The fix</b>{p?.fix ?? "How do you fix it?"}<b>The ask</b>{p?.need ?? "What do you need?"}</div></div><button type="button" className="second" onClick={() => { setOn(!on); if (on) setAt(0); }}>{on ? "Stop" : "Rehearse it"}</button></>;
}

function view({ d, me, boss }: Ctx<Data>): View {
  const mine = d.pitches.find((p) => same(p.who, me)), ranked = [...d.pitches].sort((a, b) => Number(b.score - a.score) || Number(a.id - b.id)), best = ranked[0]?.score ? ranked[0] : undefined, next = d.me === 2 && d.pitches.find((p) => !p.mineDone && !same(p.who, me));
  const mark = (p: Data["pitches"][number]): Act => ({ label: "Score it", done: "Score in", method: "score", fields: ["How clear?", "How useful?", "How convincing?"].map((label, i) => ({ key: "m" + i, label, kind: "pick" as const, start: "7", options: Array.from({ length: 10 }, (_, k) => [String(k + 1), k + 1 + " out of 10"] as [string, string]) })), args: (f) => [p.id, [f.int("m0"), f.int("m1"), f.int("m2")]] });
  return {
    scene: <Prompter pitch={mine ?? best ?? d.pitches[0]} />,
    stats: [["Pitches", String(d.count)], ["Judges", String(d.judges.length)], ["Best score", best ? best.score + "/100" : "Open"]],
    title: next ? next.name + " needs your score" : mine ? (mine.score ? "You scored " + mine.score : "You’re on stage") : "Take the stage", text: next ? "Read it below, then give three honest marks." : mine ? (mine.score ? (best?.id === mine.id ? "That’s the best in the room." : best?.name + " leads with " + best?.score + ".") : "Your score shows once two judges have marked it.") : "Three short parts. About 70 words fits in 30 seconds.",
    acts: [next && { ...mark(next), label: "Score " + next.name }, !d.pitched && { label: "Pitch it", done: "You’re on stage", method: "takeStage", fields: [{ key: "name", label: "What’s it called?", kind: "text", hint: "QueueLess" }, { key: "problem", label: "The problem", kind: "long", hint: "Students lose an hour a day in queues" }, { key: "fix", label: "Your fix", kind: "long", hint: "Join any queue from your phone" }, { key: "need", label: "What you need", kind: "long", hint: "Two kiosks to try it with" }], args: (f) => [f.text("name"), f.long("problem"), f.long("fix"), f.long("need")] }, !d.me && { label: "Ask to judge", done: "The owner will see it", method: "askToJudge" }],
    list: { title: "On stage", empty: "The stage is empty.", cards: [...(boss ? d.asked.map((a) => ({ id: "a" + a, title: who(a, me), note: "wants to judge", acts: [{ label: "Make them a judge", done: "They can score now", method: "pickJudge", args: () => [a] }] })) : []), ...ranked.map((p) => ({ id: String(p.id), title: p.name, value: p.score ? p.score + "/100" : undefined, note: p.problem + " " + p.fix + " " + p.need, tag: p.score ? undefined : many(p.judged, "score"), more: p.score > 0n ? <div className="scores">{["Clear", "Useful", "Convincing"].map((l, i) => <span key={l}>{l} {(Number(p.sums[i]) / Number(p.judged)).toFixed(1)}</span>)}</div> : undefined, acts: [d.me === 2 && !p.mineDone && !same(p.who, me) && mark(p)] }))] },
  };
}`,
  safety: {
    setup: `app.takeStage("One", "A", "B", "C");
        guest.exec(address(app), abi.encodeCall(app.askToJudge, ()));`,
    access: `expectRevert(guest, address(app), abi.encodeCall(app.score, (0, [uint256(9), 9, 9])), "asking isn't judging");
        expectRevert(guest, address(app), abi.encodeCall(app.pickJudge, (address(guest))), "only the owner picks judges");`,
    action: "", nested: "", state: "app.pickJudge(address(guest));",
  },
  main: { act: "Pitch it", done: "You’re on stage", fields: [["What’s it called?", "QueueLess"], ["The problem", "Queues"], ["Your fix", "A phone line"], ["What you need", "Two kiosks"]] },
});

const threadMill = studioApp({
  day: 73, id: "thread-mill", quest: "show", level: 2, name: "Thread Mill",
  heading: "Write it here. Post it there.", tagline: "Draft a thread that fits, date it on Celo, and send it to X one post at a time.",
  mission: "Ship a thread writer that proves you said it first.",
  icon: "ListOrdered", contractName: "ThreadMill", imports: 'import { useState } from "react";',
  how: ["Write up to eight posts. The counter shows what fits.", "Save it and it gets a date and number nobody can change.", "Open each post in X, already filled in.", "Readers save the threads they love. Ten saves makes it a keeper.", "Only save what you’re happy for everyone to read. It can’t be deleted."],
  css: `.thread { width: min(420px, 100%); display: grid; gap: 8px; } .thread .post { display: grid; grid-template-columns: 30px 1fr; gap: 9px; } .thread .post > b { width: 30px; height: 30px; border-radius: 50%; background: var(--accent); color: var(--on); display: grid; place-items: center; font-size: .86rem; position: relative; } .thread .post:not(.last) > b:after { content: ""; position: absolute; top: 34px; width: 3px; height: 70px; background: var(--accent); opacity: .3; } .thread .box { background: var(--panel); border-radius: 15px; padding: 10px 12px; font-weight: 600; overflow-wrap: anywhere; min-width: 0; } .thread textarea { width: 100%; border: 0; resize: vertical; min-height: 78px; font: inherit; font-size: 1rem; background: none; color: inherit; } .thread .left { display: flex; justify-content: space-between; align-items: center; font-size: .8rem; color: var(--muted); gap: 8px; } .thread .left button { min-height: 34px; padding: 0 10px; } .thread .row { display: flex; gap: 8px; flex-wrap: wrap; } .posts { display: grid; gap: 7px; margin-top: 7px; } .posts p { margin: 0; background: var(--tint); border-radius: 11px; padding: 9px; overflow-wrap: anywhere; } .posts a { display: inline-block; margin-top: 5px; }`,
  solidity: studio("ThreadMill", `
    struct Thread { uint256 id; address author; string title; string[] posts; uint256 at; uint256 saves; bool saved; }
    struct Look { uint256 time; uint256 pages; uint256 count; uint256 mine; uint256 savesForMe; Thread[] threads; }

    Thread[] private threads;
    mapping(address => uint256) public threadsBy;
    mapping(address => uint256) public savesFor;
    mapping(uint256 => mapping(address => bool)) public savedBy;

    function saveThread(string calldata title, string[] calldata posts) external {
        if (posts.length == 0 || posts.length > 8) revert CheckTheDetails();
        _words(title);
        Thread storage thread = threads.push();
        (thread.id, thread.author, thread.title, thread.at) = (threads.length - 1, _msgSender(), title, block.timestamp);
        for (uint256 i; i < posts.length; ++i) {
            _long(posts[i]);
            thread.posts.push(posts[i]);
        }
        ++threadsBy[_msgSender()];
    }

    function keep(uint256 id) external {
        if (id >= threads.length || threads[id].author == _msgSender()) revert CheckTheDetails();
        if (savedBy[id][_msgSender()]) revert AlreadyDone();
        savedBy[id][_msgSender()] = true;
        ++threads[id].saves;
        ++savesFor[threads[id].author];
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        (uint256 top, uint256 size) = _page(threads.length, back, 12);
        v = Look(block.timestamp, _pages(threads.length, 12), threads.length, threadsBy[user], savesFor[user], new Thread[](size));
        for (uint256 i; i < size; ++i) {
            v.threads[i] = threads[top - 1 - i];
            v.threads[i].saved = savedBy[v.threads[i].id][user];
        }
    }
`),
  code: `
const sample: Data = { time: T, pages: 1n, count: 19n, mine: 3n, savesForMe: 27n, threads: [{ id: 18n, author: P(2), title: "How I sold 40 bags of puff puff", posts: ["I sold 40 bags of puff puff in one weekend with no shop. Here’s how.", "First I asked 20 people what time they get hungry. 14 said 4pm.", "So I took orders at noon and delivered at 4. Nothing was left over."], at: T - 7200n, saves: 14n, saved: false }, { id: 17n, author: P(1), title: "Three lessons from my first app", posts: ["I shipped my first app this week.", "Lesson one: the smallest version is still too big."], at: T - 90000n, saves: 6n, saved: false }] };
/** X counts most emoji and non-Latin letters as two, so this counts by the byte, which never runs over. */
const size = (text: string) => new TextEncoder().encode(text).length;
const onX = (text: string) => "https://x.com/intent/post?text=" + encodeURIComponent(text);

function Editor({ save }: { save: (posts: string[], after: () => void) => void }) {
  const [posts, setPosts] = useState(["", ""]), good = posts.map((p) => p.trim()).filter(Boolean), over = posts.some((p) => size(p.trim()) > 270);
  return <div className="thread">{posts.map((p, i) => <div key={i} className={"post" + (i === posts.length - 1 ? " last" : "")}><b>{i + 1}</b><div className="box"><textarea aria-label={"Post " + (i + 1)} value={p} placeholder={i ? "Then what happened?" : "Open with the most surprising thing."} onChange={(e) => setPosts(posts.map((x, k) => k === i ? e.target.value : x))} /><div className="left"><span>{size(p.trim()) > 270 ? "Too long by " + (size(p.trim()) - 270) : 270 - size(p.trim()) + " left"}</span>{posts.length > 1 && <button type="button" onClick={() => setPosts(posts.filter((_, k) => k !== i))}>Remove</button>}</div></div></div>)}
    <div className="row">{posts.length < 8 && <button type="button" className="second" onClick={() => setPosts([...posts, ""])}>Add another post</button>}<button type="button" className="first" disabled={!good.length || over} onClick={() => save(good, () => setPosts(["", ""]))}>Save this thread</button></div></div>;
}

function view({ d, me, go }: Ctx<Data>): View {
  return {
    scene: <Editor save={(posts, after) => go({ label: "Save my thread", done: "Dated and saved", method: "saveThread", fields: [{ key: "title", label: "What’s it about?", kind: "text", hint: "How I sold 40 bags of puff puff" }], args: (f) => [f.text("title"), posts], say: "Everyone can read it, and it can’t be deleted.", after })} />,
    stats: [["Threads", String(d.count)], ["Yours", String(d.mine)], ["Saves you got", String(d.savesForMe)]],
    title: d.mine ? "What did you learn today?" : "Write your first thread", text: "Tell what happened, in order. Save it, then open each post in X.",
    list: { title: "Fresh threads", empty: "No threads yet. Yours could be number one.", cards: d.threads.map((t) => ({ id: String(t.id), title: t.title, tag: t.saves > 9n ? "Keeper" : undefined, tone: "good", value: many(t.saves, "save"), note: "No. " + (t.id + 1n) + " · " + who(t.author, me) + " · " + day(t.at), more: <details><summary>Read {many(t.posts.length, "post")}</summary><div className="posts">{t.posts.map((p, i) => <p key={i}>{p}{same(t.author, me) && <><br /><a href={onX(p)} target="_blank" rel="noreferrer">Post number {i + 1} on X</a></>}</p>)}</div></details>, acts: [!same(t.author, me) && !t.saved && { label: "Save it", done: "Saved", method: "keep", args: () => [t.id] }] })) },
  };
}`,
  safety: {
    setup: `string[] memory posts = new string[](1);
        posts[0] = "Hello";
        app.saveThread("One", posts);`,
    access: `expectRevert(guest, address(app), abi.encodeCall(app.saveThread, ("Two", new string[](9))), "eight posts at most");
        try app.keep(0) { assertTrue(false, "nobody saves their own thread"); } catch {}`,
    action: "", nested: "", state: "guest.exec(address(app), abi.encodeCall(app.keep, (0)));",
  },
  main: { first: ["Post 1", "I shipped my first app this week."], act: "Save this thread", done: "Dated and saved", fields: [["What’s it about?", "My first app"]] },
});

const liveQuestions = studioApp({
  day: 74, id: "live-questions", quest: "show", level: 3, name: "Live Questions",
  heading: "The best question goes first.", tagline: "Run a live Q&A where the room decides what gets asked, and a boost comes back if it’s skipped.",
  mission: "Ship a live Q&A for your next talk.",
  icon: "MessagesSquare", contractName: "LiveQuestions",
  how: ["The host opens a session and puts the link on the screen.", "Anyone can ask. Everyone taps the questions they want answered.", "Add G$ to boost a question. The host only gets it by answering.", "When the session ends, boosts on unanswered questions go back to whoever sent them.", "If the host forgets to end it, it ends by itself after a day."],
  css: `.stage-q { width: min(430px, 100%); background: var(--accent); color: var(--on); border-radius: 24px; padding: 22px 20px; display: grid; gap: 14px; min-height: 178px; align-content: space-between; } .stage-q small { font-weight: 800; color: var(--spark); } .stage-q p { margin: 0; font: 800 1.45rem/1.25 var(--display); overflow-wrap: anywhere; } .stage-q .up { display: flex; gap: 9px; align-items: center; font-weight: 700; } .stage-q .up i { height: 9px; border-radius: 9px; background: var(--spark); } .live { display: inline-flex; gap: 6px; align-items: center; } .live:before { content: ""; width: 9px; height: 9px; border-radius: 50%; background: #ff4d6d; animation: live 1.1s infinite; } @keyframes live { 50% { opacity: .25; } }`,
  solidity: studio("LiveQuestions", `
    struct Session { uint256 id; address host; string title; uint256 started; uint256 answered; uint256 earned; bool ended; }
    struct Question { uint256 id; uint256 session; address by; string text; uint256 ups; uint256 boost; uint8 state; bool upped; uint256 mine; }
    struct Look { uint256 time; uint256 sessions; uint256 answered; Session session; Question[] questions; Question[] owed; }

    uint256 public answered;
    Session[] private sessions;
    Question[] private questions;
    mapping(uint256 => uint256[]) private asked;
    mapping(uint256 => mapping(address => bool)) private upped;
    mapping(uint256 => mapping(address => uint256)) public boostOf;
    mapping(address => uint256[]) private boostedBy;

    function openSession(string calldata title) external {
        if (sessions.length != 0 && _live(sessions.length - 1)) revert NotOpenRightNow();
        _words(title);
        sessions.push(Session(sessions.length, _msgSender(), title, block.timestamp, 0, 0, false));
    }

    function _live(uint256 id) private view returns (bool) { return !sessions[id].ended && block.timestamp < sessions[id].started + 1 days; }

    function _now() private view returns (Session storage) {
        if (sessions.length == 0 || !_live(sessions.length - 1)) revert NotOpenRightNow();
        return sessions[sessions.length - 1];
    }

    function ask(string calldata text) external {
        Session storage session = _now();
        if (asked[session.id].length == 60) revert NotOpenRightNow();
        _long(text);
        Question storage question = questions.push();
        (question.id, question.session, question.by, question.text) = (questions.length - 1, session.id, _msgSender(), text);
        (question.ups, upped[question.id][_msgSender()]) = (1, true);
        asked[session.id].push(question.id);
    }

    function _open(uint256 id) private view returns (Question storage) {
        if (id >= questions.length || questions[id].state != 0 || questions[id].session != _now().id) revert NotOpenRightNow();
        return questions[id];
    }

    function up(uint256 id) external {
        Question storage question = _open(id);
        if (upped[id][_msgSender()]) revert AlreadyDone();
        upped[id][_msgSender()] = true;
        ++question.ups;
    }

    function boost(uint256 id, uint256 amount) external nonReentrant {
        Question storage question = _open(id);
        if (boostOf[id][_msgSender()] == 0) boostedBy[_msgSender()].push(id);
        boostOf[id][_msgSender()] += amount;
        question.boost += amount;
        _take(amount);
    }

    function markAnswered(uint256 id) external nonReentrant {
        Question storage question = _open(id);
        Session storage session = sessions[question.session];
        if (session.host != _msgSender()) revert NotForThisWallet();
        question.state = 1;
        ++session.answered;
        ++answered;
        session.earned += question.boost;
        _give(session.host, question.boost);
    }

    function endSession() external {
        Session storage session = _now();
        if (session.host != _msgSender()) revert NotForThisWallet();
        session.ended = true;
    }

    function takeBack(uint256 id) external nonReentrant {
        if (id >= questions.length || questions[id].state != 0 || _live(questions[id].session)) revert NotOpenRightNow();
        uint256 out = boostOf[id][_msgSender()];
        if (out == 0) revert NothingToCollect();
        boostOf[id][_msgSender()] = 0;
        questions[id].boost -= out;
        _give(_msgSender(), out);
    }

    function look(address user) external view returns (Look memory v) {
        v.time = block.timestamp;
        v.sessions = sessions.length;
        v.answered = answered;
        if (sessions.length == 0) return v;
        uint256 last = sessions.length - 1;
        v.session = sessions[last];
        v.session.ended = !_live(last);
        v.questions = _list(asked[last], user);
        uint256[] storage mine = boostedBy[user];
        uint256 size;
        for (uint256 i; i < mine.length; ++i) if (_owed(mine[i], user)) ++size;
        uint256[] memory ids = new uint256[](size);
        for (uint256 i; i < mine.length; ++i) if (_owed(mine[i], user)) ids[--size] = mine[i];
        v.owed = _list(ids, user);
    }

    function _owed(uint256 id, address user) private view returns (bool) { return questions[id].state == 0 && boostOf[id][user] != 0 && !_live(questions[id].session); }

    function _list(uint256[] memory ids, address user) private view returns (Question[] memory list) {
        list = new Question[](ids.length);
        for (uint256 i; i < ids.length; ++i) {
            list[i] = questions[ids[i]];
            list[i].upped = upped[ids[i]][user];
            list[i].mine = boostOf[ids[i]][user];
        }
    }
`),
  code: `
const question = (id: number, n: number, text: string, ups: number, boost: number, state = 0) => ({ id: BigInt(id), session: 4n, by: P(n), text, ups: BigInt(ups), boost: G(boost), state, upped: false, mine: 0n });
const sample: Data = { time: T, sessions: 5n, answered: 41n, session: { id: 4n, host: P(9), title: "Building in public, with Tolu", started: T - 1500n, answered: 6n, earned: G(420), ended: false }, questions: [question(40, 2, "How did you find your first ten users?", 34, 150), question(41, 1, "What would you do differently?", 21, 0), question(42, 3, "When did you know it was working?", 18, 60), question(39, 4, "How long did version one take?", 29, 40, 1)], owed: [] };

function view({ d, me, now }: Ctx<Data>): View {
  const s = d.session, live = d.sessions > 0n && !s.ended, host = live && same(s.host, me), open = d.questions.filter((q) => q.state === 0).sort((a, b) => Number(b.ups - a.ups) || Number(b.boost - a.boost)), top = open[0], most = Math.max(1, Number(top?.ups ?? 1)), owed = d.owed[0];
  return {
    scene: <div className="stage-q"><small className={live ? "live" : ""}>{live ? "Live: " + s.title : d.sessions ? "Session over" : "Not live yet"}</small><p>{live && top ? top.text : live ? "Ask the first question" : "What does the room want to know?"}</p><div className="up"><i style={{ width: (live && top ? 40 + Number(top.ups) / most * 90 : 30) + "px" }} />{live && top ? many(top.ups, "person wants", "people want") + " this" : "The top question shows here"}</div></div>,
    stats: [["Waiting", String(open.length)], ["Answered", String(s.answered)], [host ? "You’ve earned" : "Boosts", gd(host ? s.earned : open.reduce((n, q) => n + q.boost, 0n))]],
    title: owed ? "A boost is yours again" : !live ? "Open the floor" : host ? (top ? "Up next" : "Waiting for questions") : "Ask something real", text: owed ? "“" + owed.text + "” wasn’t answered, so your G$ comes back." : !live ? "Start a session, then put the link where everyone can see it." : host ? (top ? "Answer out loud, then mark it done to collect its boost." : "Share the link with the room.") : "Tap the questions you want answered. The top one goes first.",
    acts: [owed && { label: "Take back " + gd(owed.mine), done: "Back in your wallet", method: "takeBack", args: () => [owed.id] }, !live && { label: "Go live", done: "The floor is open", method: "openSession", fields: [{ key: "title", label: "What’s the session?", kind: "text", hint: "Building in public, with Tolu" }], args: (f) => [f.text("title")] }, host && top && { label: "Mark the top one answered", done: "Answered", method: "markAnswered", args: () => [top.id] }, live && !host && { label: "Ask a question", done: "It’s in the room", method: "ask", fields: [{ key: "text", label: "What do you want to know?", kind: "long", hint: "How did you find your first ten users?" }], args: (f) => [f.long("text")] }, host && { label: "End the session", done: "That’s a wrap", method: "endSession", say: "Boosts on unanswered questions go back to their senders." }],
    extra: host && <section className="panel"><h2>Fill the room</h2><p>Ends by itself in {left(s.started + 86400n, now)}.</p><SendLink label="Send the link" text={"Ask me anything: " + s.title} url={location.href.split("#")[0]} /></section>,
    list: { title: "Questions", empty: "Nothing yet. Someone has to go first.", cards: [...open, ...d.questions.filter((q) => q.state)].map((q) => ({ id: String(q.id), title: q.text, value: many(q.ups, "vote"), tag: q.state ? "Answered" : q.boost ? gd(q.boost) + " boost" : undefined, tone: q.state ? "good" : undefined, note: "from " + who(q.by, me), acts: live && !q.state ? [host && { label: "Answered", done: "Answered", method: "markAnswered", args: () => [q.id] }, !q.upped && { label: "I want this too", done: "Counted", method: "up", args: () => [q.id] }, !host && { label: "Boost it", done: "Boosted", method: "boost", say: "The host only gets this by answering. Otherwise it comes back to you.", fields: [{ key: "amount", label: "Amount (G$)", kind: "gd", hint: "20" }], args: (f) => [q.id, f.gd("amount")], spend: (f) => f.gd("amount") }] : [] })) },
  };
}`,
  safety: {
    setup: `guest.exec(address(app), abi.encodeCall(app.openSession, ("Talk")));
        app.ask("Why?");`,
    access: `app.boost(0, 100 ether);
        expectRevert(another, address(app), abi.encodeCall(app.markAnswered, (0)), "only the host answers");
        expectRevert(another, address(app), abi.encodeCall(app.takeBack, (0)), "nothing to take while it's live");
        expectRevert(another, address(app), abi.encodeCall(app.endSession, ()), "only the host ends it");`,
    action: "app.boost(0, 100 ether);", nested: "app.boost(0, 100 ether)", state: 'assertEq(app.boostOf(0, address(this)), 100 ether, "boosted once");',
  },
  main: { act: "Go live", done: "The floor is open", fields: [["What’s the session?", "Building in public"]] },
});

const beforeAfter = studioApp({
  day: 75, id: "before-after", quest: "show", level: 2, name: "Before After",
  heading: "Show the change.", tagline: "Log where you started, update it as you go, and let people who saw it back you up.",
  mission: "Ship a progress tracker that others can vouch for.",
  icon: "TrendingUp", contractName: "BeforeAfter",
  how: ["Pick something you can count, like followers, pages or kilos.", "Set where you are now and where you want to be.", "Add an update whenever the number changes. Old ones stay, so nobody can rewrite the story.", "People who’ve seen it can vouch for an update.", "Reach your number with three people vouching and it’s marked proven."],
  css: `.climb { width: min(420px, 100%); } .ends { width: min(420px, 100%); display: grid; grid-template-columns: 1fr 1fr; gap: 10px; } .ends div { background: var(--panel); border-radius: 15px; padding: 11px 14px; font-weight: 700; font-size: .84rem; } .ends div:last-child { background: var(--accent); color: var(--on); } .ends b { display: block; font: 800 1.6rem/1.1 var(--display); overflow-wrap: anywhere; }`,
  solidity: studio("BeforeAfter", `
    struct Step { uint256 value; string note; uint256 at; uint256 vouches; }
    struct Story { uint256 id; address who; string goal; string unit; uint256 start; uint256 target; uint256 at; bool proven; bool vouched; Step[] steps; }
    struct Look { uint256 time; uint256 pages; uint256 stories; uint256 proven; uint256 vouches; Story[] list; }

    uint256 public proven;
    uint256 private count;
    mapping(uint256 => Story) private stories;
    mapping(address => uint256) public storiesBy;
    mapping(address => uint256) public vouchesBy;
    mapping(uint256 => mapping(uint256 => mapping(address => bool))) private vouched;

    function begin(string calldata goal, string calldata unit, uint256 start, uint256 target) external {
        if (start == target || start > 1e12 || target > 1e12 || storiesBy[_msgSender()] == 10) revert CheckTheDetails();
        _words(goal);
        _words(unit);
        Story storage story = stories[count];
        (story.id, story.who, story.goal, story.unit) = (count++, _msgSender(), goal, unit);
        (story.start, story.target, story.at) = (start, target, block.timestamp);
        ++storiesBy[_msgSender()];
    }

    function update(uint256 id, uint256 value, string calldata note) external {
        Story storage story = stories[id];
        if (story.who != _msgSender()) revert NotForThisWallet();
        if (story.proven || story.steps.length == 60 || value > 1e12) revert NotOpenRightNow();
        _words(note);
        story.steps.push(Step(value, note, block.timestamp, 0));
    }

    /// People vouch for the newest update, so a vouch always names the number they saw.
    function vouch(uint256 id, uint256 step) external {
        Story storage story = stories[id];
        if (story.steps.length == 0 || step != story.steps.length - 1 || story.who == _msgSender()) revert CheckTheDetails();
        if (vouched[id][step][_msgSender()]) revert AlreadyDone();
        vouched[id][step][_msgSender()] = true;
        ++vouchesBy[_msgSender()];
        Step storage last = story.steps[step];
        ++last.vouches;
        bool there = story.target > story.start ? last.value >= story.target : last.value <= story.target;
        if (there && last.vouches == 3 && !story.proven) {
            story.proven = true;
            ++proven;
        }
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        (uint256 top, uint256 size) = _page(count, back, 12);
        v = Look(block.timestamp, _pages(count, 12), count, proven, vouchesBy[user], new Story[](size));
        for (uint256 i; i < size; ++i) {
            v.list[i] = stories[top - 1 - i];
            uint256 steps = v.list[i].steps.length;
            v.list[i].vouched = steps != 0 && vouched[top - 1 - i][steps - 1][user];
        }
    }
`),
  code: `
const step = (value: number, note: string, ago: number, vouches: number) => ({ value: BigInt(value), note, at: T - BigInt(ago * DAY), vouches: BigInt(vouches) });
const sample: Data = { time: T, pages: 1n, stories: 14n, proven: 5n, vouches: 8n, list: [{ id: 13n, who: P(1), goal: "Grow my braids page", unit: "followers", start: 120n, target: 1000n, at: T - 1900000n, proven: false, vouched: false, steps: [step(180, "Posted every day", 18, 2), step(310, "First reel did numbers", 12, 4), step(520, "Two reposts", 6, 3), step(790, "The braid challenge", 1, 2)] }, { id: 12n, who: P(2), goal: "Finish my first novel", unit: "pages", start: 0n, target: 200n, at: T - 900000n, proven: true, vouched: true, steps: [step(204, "The end", 2, 3)] }] };
const last = (s: Data["list"][number]) => s.steps.length ? s.steps[s.steps.length - 1].value : s.start;
const share = (s: Data["list"][number]) => Math.max(0, Math.min(1, (Number(last(s)) - Number(s.start)) / (Number(s.target) - Number(s.start))));

function Climb({ s }: { s?: Data["list"][number] }) {
  const points = s ? [s.start, ...s.steps.map((x) => x.value)].map(Number) : [2, 3, 5], goal = s ? Number(s.target) : 9, low = Math.min(...points, goal), high = Math.max(...points, goal, low + 1);
  const x = (i: number) => 22 + i / Math.max(1, points.length - 1) * 296, y = (v: number) => 148 - (v - low) / (high - low) * 118;
  return <svg className="climb" viewBox="0 0 340 172" role="img" aria-label={s ? s.goal + ", now at " + last(s) + " " + s.unit : "An empty chart"}><path d={"M0 " + y(goal) + "H340"} stroke="var(--accent)" strokeWidth="2.5" strokeDasharray="7 7" /><text x="4" y={y(goal) + (y(goal) < 24 ? 18 : -7)} fontSize="13" fontWeight="800" fill="var(--accent)">Goal</text><path d={"M" + points.map((v, i) => x(i) + " " + y(v)).join("L") + "L" + x(points.length - 1) + " 172L22 172z"} fill="var(--spark)" opacity={s ? .55 : .25} /><path d={"M" + points.map((v, i) => x(i) + " " + y(v)).join("L")} fill="none" stroke="var(--accent)" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" opacity={s ? 1 : .3} />{s && points.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={i === points.length - 1 ? 9 : 5} fill={i === points.length - 1 ? "var(--spark)" : "#fff"} stroke="var(--accent)" strokeWidth="4" />)}</svg>;
}

function view({ d, me }: Ctx<Data>): View {
  const mine = d.list.find((s) => same(s.who, me) && !s.proven), s = mine ?? d.list[0], newest = s?.steps[s.steps.length - 1];
  const update = (x: Data["list"][number]): Act => ({ label: "Add an update", done: "Progress saved", method: "update", fields: [{ key: "value", label: "Number now (" + x.unit + ")", kind: "number" }, { key: "note", label: "What did it?", kind: "text", hint: "Posted every day" }], args: (f) => [x.id, f.int("value"), f.text("note")] });
  const begin: Act = { label: "Start a story", done: "Before, saved", method: "begin", fields: [{ key: "goal", label: "What are you changing?", kind: "text", hint: "Grow my braids page" }, { key: "unit", label: "Counted in…", kind: "text", hint: "followers" }, { key: "start", label: "Where you are now", kind: "number", hint: "120" }, { key: "target", label: "Where you want to be", kind: "number", hint: "1000" }], args: (f) => [f.text("goal"), f.text("unit"), f.int("start"), f.int("target")] };
  return {
    scene: <><Climb s={s} /><div className="ends"><div>Before<b>{s ? s.start.toLocaleString() : "0"}</b>{s?.unit ?? "Your start"}</div><div>Now<b>{s ? last(s).toLocaleString() : "?"}</b>{s ? Math.round(share(s) * 100) + "% of the way" : "Your progress"}</div></div></>,
    stats: [["Stories", String(d.stories)], ["Proven", String(d.proven)], ["You vouched", String(d.vouches)]],
    title: !mine ? "Pick your next change" : !newest ? "Before is saved" : share(mine) === 1 ? "You got there" : mine.goal, text: !mine ? "Set your before today. The after is the fun part." : !newest ? "Come back with your first update." : share(mine) === 1 ? many(3n - (newest.vouches > 3n ? 3n : newest.vouches), "more person", "more people") + " vouching makes it proven." : many(newest.vouches, "person has", "people have") + " vouched for your last update.",
    acts: [mine && update(mine), begin],
    list: { title: "Everyone’s stories", empty: "No stories yet.", cards: d.list.map((x) => { const n = x.steps.length, latest = x.steps[n - 1]; return { id: String(x.id), title: x.goal, value: x.start.toLocaleString() + " to " + last(x).toLocaleString(), bar: share(x), tag: x.proven ? "Proven" : latest ? many(latest.vouches, "vouch", "vouches") : "Just started", tone: x.proven ? "good" as const : undefined, note: who(x.who, me) + (latest ? ": “" + latest.note + "”" : ""), acts: [same(x.who, me) && !x.proven && x.id !== mine?.id && update(x), n > 0 && !x.vouched && !x.proven && !same(x.who, me) && { label: "I’ve seen it", done: "Vouched", method: "vouch", say: "Only vouch for what you’ve really seen.", args: () => [x.id, BigInt(n - 1)] }] }; }) },
  };
}`,
  safety: {
    setup: `app.begin("Read", "pages", 0, 10);
        app.update(0, 10, "Done");`,
    access: `expectRevert(guest, address(app), abi.encodeCall(app.update, (0, 99, "Mine")), "only the owner updates a story");
        try app.vouch(0, 0) { assertTrue(false, "nobody vouches for themselves"); } catch {}`,
    action: "", nested: "", state: "guest.exec(address(app), abi.encodeCall(app.vouch, (0, 0)));",
  },
  main: { act: "Start a story", done: "Before, saved", fields: [["What are you changing?", "Grow my page"], ["Counted in…", "followers"], ["Where you are now", "120"], ["Where you want to be", "1000"]] },
});

const mentorMatch = studioApp({
  day: 76, id: "mentor-match", quest: "show", level: 3, name: "Mentor Match",
  heading: "Learn from someone real.", tagline: "Book an hour with someone who knows it. They get paid once you’ve had your lesson.",
  mission: "Ship a lesson board that holds the money safely.",
  icon: "GraduationCap", contractName: "MentorMatch",
  how: ["Teach something: say what, your price for an hour and how to reach you.", "Book a lesson and your G$ is held here, not by the mentor.", "The mentor accepts, and you agree a time together.", "After the lesson, tap to release the money and leave stars.", "Changed your mind? Cancel any time before the mentor accepts.", "If a mentor accepts but you never release or object within seven days, the mentor can collect. If you object, the money stays put until one of you gives way: you release it, or they refund it."],
  css: `.lesson { width: min(400px, 100%); } .stars { color: var(--link); letter-spacing: 1px; }`,
  solidity: studio("MentorMatch", `
    struct Mentor { address who; string name; string teaches; string reach; uint256 price; uint256 lessons; uint256 stars; bool away; }
    struct Lesson { uint256 id; address mentor; address student; string wants; uint256 paid; uint256 at; uint8 state; }
    struct Look { uint256 time; uint256 pages; uint256 done; uint256 safe; bool teaching; Mentor[] mentors; Lesson[] lessons; }

    /// Lesson state: 0 asked, 1 accepted, 2 done, 3 refunded, 4 the student objected.
    uint256 public done;
    Mentor[] private mentors;
    Lesson[] private lessons;
    mapping(address => uint256) private spot;
    /// Lessons a person is in, taught or taken.
    mapping(address => uint256[]) private lessonsOf;

    function teach(string calldata name, string calldata teaches, string calldata reach, uint256 price) external {
        if (spot[_msgSender()] != 0 || mentors.length == 60) revert AlreadyDone();
        if (price == 0) revert CheckTheDetails();
        _words(name);
        _words(teaches);
        _words(reach);
        mentors.push(Mentor(_msgSender(), name, teaches, reach, price, 0, 0, false));
        spot[_msgSender()] = mentors.length;
    }

    function setAway(bool away) external {
        if (spot[_msgSender()] == 0) revert NotForThisWallet();
        mentors[spot[_msgSender()] - 1].away = away;
    }

    function book(address mentor, string calldata wants, uint256 price) external nonReentrant {
        if (spot[mentor] == 0 || mentor == _msgSender()) revert CheckTheDetails();
        Mentor storage pick = mentors[spot[mentor] - 1];
        if (pick.away) revert NotOpenRightNow();
        if (price != pick.price) revert CheckTheDetails();
        _words(wants);
        lessonsOf[mentor].push(lessons.length);
        lessonsOf[_msgSender()].push(lessons.length);
        lessons.push(Lesson(lessons.length, mentor, _msgSender(), wants, price, block.timestamp, 0));
        _take(price);
    }

    function accept(uint256 id) external {
        Lesson storage lesson = _mine(id, false);
        if (lesson.state != 0) revert AlreadyDone();
        (lesson.state, lesson.at) = (1, block.timestamp);
    }

    /// The student ends it before it's accepted, or the mentor hands the money back at any point.
    function refund(uint256 id) external nonReentrant {
        if (id >= lessons.length) revert CheckTheDetails();
        Lesson storage lesson = lessons[id];
        if (lesson.state == 2 || lesson.state == 3) revert AlreadyDone();
        if (_msgSender() != lesson.mentor && (_msgSender() != lesson.student || lesson.state != 0)) revert NotForThisWallet();
        lesson.state = 3;
        _give(lesson.student, lesson.paid);
    }

    function release(uint256 id, uint256 stars) external nonReentrant {
        Lesson storage lesson = _mine(id, true);
        if (lesson.state != 1 && lesson.state != 4) revert NotOpenRightNow();
        if (stars == 0 || stars > 5) revert CheckTheDetails();
        _finish(lesson, stars);
    }

    function object(uint256 id) external {
        Lesson storage lesson = _mine(id, true);
        if (lesson.state != 1) revert NotOpenRightNow();
        lesson.state = 4;
    }

    /// A quiet student can't hold a mentor's pay forever. No stars are added.
    function collectLate(uint256 id) external nonReentrant {
        Lesson storage lesson = _mine(id, false);
        if (lesson.state != 1 || block.timestamp < lesson.at + 7 days) revert NotOpenRightNow();
        _finish(lesson, 0);
    }

    function _finish(Lesson storage lesson, uint256 stars) private {
        lesson.state = 2;
        ++done;
        if (stars != 0) {
            Mentor storage mentor = mentors[spot[lesson.mentor] - 1];
            ++mentor.lessons;
            mentor.stars += stars;
        }
        _give(lesson.mentor, lesson.paid);
    }

    function _mine(uint256 id, bool student) private view returns (Lesson storage) {
        if (id >= lessons.length || (student ? lessons[id].student : lessons[id].mentor) != _msgSender()) revert NotForThisWallet();
        return lessons[id];
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        v.time = block.timestamp;
        v.done = done;
        v.safe = held;
        v.teaching = spot[user] != 0;
        v.mentors = mentors;
        uint256[] storage mine = lessonsOf[user];
        v.pages = _pages(mine.length, 12);
        (uint256 top, uint256 size) = _page(mine.length, back, 12);
        v.lessons = new Lesson[](size);
        for (uint256 i; i < size; ++i) v.lessons[i] = lessons[mine[top - 1 - i]];
    }
`),
  code: `
const mentor = (n: number, name: string, teaches: string, price: number, lessons: number, stars: number) => ({ who: P(n), name, teaches, reach: "WhatsApp 0800 000 0000", price: G(price), lessons: BigInt(lessons), stars: BigInt(stars), away: false });
const sample: Data = { time: T, pages: 1n, done: 63n, safe: G(2400), teaching: false, mentors: [mentor(2, "Bola", "Canva posters that sell", 300, 22, 107), mentor(3, "Chidi", "Excel, from zero", 250, 17, 80), mentor(4, "Efe", "Speaking to a crowd", 400, 9, 45)], lessons: [{ id: 70n, mentor: P(2), student: P(1), wants: "Fix my event poster", paid: G(300), at: T - 4000n, state: 1 }] };
const stars = (m: Data["mentors"][number]) => m.lessons ? (Number(m.stars) / Number(m.lessons)).toFixed(1) : "";

function view({ d, me, now, back }: Ctx<Data>): View {
  const mine = d.lessons.find((l) => same(l.student, me) && l.state === 1), asked = d.lessons.find((l) => same(l.mentor, me) && l.state === 0), name = (a: Address) => d.mentors.find((m) => same(m.who, a))?.name ?? who(a, me), self = d.mentors.find((m) => same(m.who, me)), best = [...d.mentors].filter((m) => !m.away).sort((a, b) => Number(stars(b)) - Number(stars(a)) || Number(b.lessons - a.lessons)), pick = d.mentors.find((m) => same(m.who, mine?.mentor ?? best[0]?.who));
  const release = (l: Data["lessons"][number]): Act => ({ label: "Release the money", done: "Paid. Thank you", method: "release", fields: [{ key: "stars", label: "How was it?", kind: "pick", start: "5", options: [["5", "5 stars"], ["4", "4 stars"], ["3", "3 stars"], ["2", "2 stars"], ["1", "1 star"]] }], args: (f) => [l.id, f.int("stars")] });
  return {
    scene: <svg className="lesson" viewBox="0 0 400 210" role="img" aria-label={pick ? pick.name + " teaches " + pick.teaches : "An empty classroom"}><rect x="70" y="8" width="318" height="138" rx="14" fill="#1d3b34" stroke="#b98048" strokeWidth="8" /><text x="96" y="48" fontSize="15" fontWeight="700" fill="var(--spark)">{pick?.name ?? "Your name here"}</text><foreignObject x="94" y="54" width="276" height="62"><div style={{ color: "#fff", font: "800 22px/1.2 var(--display)", overflowWrap: "anywhere" }}>{(pick?.teaches ?? "What could you teach?").slice(0, 46)}</div></foreignObject><text x="178" y="132" fontSize="15" fontWeight="700" fill="#fff">{pick ? gd(pick.price) + " an hour" : ""}</text><circle cx="48" cy="104" r="25" fill="#8a5a3c" /><path d="M24 98q2-28 26-26 22 0 22 24-22-10-48 2z" fill="#17151c" /><path d="M6 210q2-74 42-74t44 74z" fill="var(--accent)" /><path d="M76 152l34-26" stroke="#8a5a3c" strokeWidth="13" strokeLinecap="round" /><path d="M108 128l18-14" stroke="var(--spark)" strokeWidth="6" strokeLinecap="round" /><path d="M168 210q0-34 30-34t30 34zM276 210q0-34 30-34t30 34z" fill="var(--spark)" /><circle cx="198" cy="164" r="16" fill="#6e4530" /><circle cx="306" cy="164" r="16" fill="#a06b48" /></svg>,
    stats: [["Lessons done", String(d.done)], ["Held safely", gd(d.safe)], ["Mentors", String(d.mentors.length)]],
    title: asked ? "Someone wants to learn" : mine ? "Had your lesson?" : self ? "You’re on the board" : d.mentors.length ? "Pick your mentor" : "Teach something", text: asked ? "“" + asked.wants + "”. Accept, then agree a time." : mine ? "Reach " + name(mine.mentor) + ": " + (pick?.reach ?? "") + ". Release the money once you’ve learned it." : self ? "Bookings show up here. Your pay is held safely until the lesson is done." : "Your G$ waits here until your lesson is done.",
    acts: [asked && { label: "Accept the lesson", done: "Accepted", method: "accept", args: () => [asked.id] }, mine && release(mine), !d.teaching && { label: "Teach something", done: "You’re on the board", method: "teach", say: "Everyone can see how to reach you, so use a contact you’re happy to share.", fields: [{ key: "name", label: "Your name", kind: "text", hint: "Bola" }, { key: "teaches", label: "What you’ll teach", kind: "text", hint: "Canva posters that sell" }, { key: "reach", label: "How they reach you", kind: "text", hint: "@bola on Telegram" }, { key: "price", label: "Price for an hour (G$)", kind: "gd", hint: "300" }], args: (f) => [f.text("name"), f.text("teaches"), f.text("reach"), f.gd("price")] }, self && { label: self.away ? "Take bookings again" : "Take a break", done: "Updated", method: "setAway", args: () => [!self.away] }],
    list: { title: "Lessons and mentors", empty: "No mentors yet. Be the first.", cards: [...d.lessons.map((l) => { const student = same(l.student, me); return { id: "l" + l.id, title: l.wants, value: gd(l.paid), note: student ? "with " + name(l.mentor) : "for " + who(l.student, me), tag: ["Asked", "On", "Done", "Refunded", "On hold"][l.state], tone: l.state === 2 ? "good" as const : l.state > 2 ? "warn" as const : undefined,
      acts: [student && (l.state === 1 || l.state === 4) && release(l), student && l.state === 0 && { label: "Cancel it", done: "Your G$ is back", method: "refund", args: () => [l.id] }, student && l.state === 1 && { label: "It didn’t happen", done: "The money is on hold", method: "object", say: "The money stays here until the mentor refunds you or you release it.", args: () => [l.id] }, !student && l.state === 0 && { label: "Accept", done: "Accepted", method: "accept", args: () => [l.id] }, !student && l.state !== 2 && l.state !== 3 && { label: "Refund them", done: "Refunded", method: "refund", args: () => [l.id] }, !student && l.state === 1 && now >= Number(l.at) + 7 * DAY && { label: "Collect my pay", done: "Paid", method: "collectLate", args: () => [l.id] }] }; }),
      ...(back ? [] : best).map((m) => ({ id: m.who, title: m.name + ": " + m.teaches, value: gd(m.price), tag: m.lessons ? stars(m) + " of 5" : "New", tone: "good" as const, note: many(m.lessons, "lesson") + " rated", acts: [!same(m.who, me) && { label: "Book an hour", done: "Booked. They’ll reply soon", method: "book", fields: [{ key: "wants", label: "What do you want to learn?", kind: "text" as const, hint: "Fix my event poster" }], args: (f: Form) => [m.who, f.text("wants"), m.price], spend: m.price, say: "Held safely until you’ve had your lesson." }] }))] },
  };
}`,
  safety: {
    setup: 'guest.exec(address(app), abi.encodeCall(app.teach, ("Bola", "Canva", "@bola", 100 ether)));',
    access: `app.book(address(guest), "Poster", 100 ether);
        expectRevert(guest, address(app), abi.encodeCall(app.release, (0, 5)), "a mentor cannot release their own pay");
        expectRevert(another, address(app), abi.encodeCall(app.refund, (0)), "a stranger cannot refund");
        guest.exec(address(app), abi.encodeCall(app.accept, (0)));
        expectRevert(guest, address(app), abi.encodeCall(app.collectLate, (0)), "seven days first");
        try app.refund(0) { assertTrue(false, "no pulling out after it's accepted"); } catch {}
        assertEq(app.held(), 100 ether, "the money stays put");`,
    action: 'app.book(address(guest), "Poster", 100 ether);', nested: 'app.book(address(guest), "Poster", 100 ether)', state: 'assertEq(app.held(), 100 ether, "one lesson paid");',
  },
  main: { act: "Teach something", done: "You’re on the board", fields: [["Your name", "Bola"], ["What you’ll teach", "Canva posters"], ["How they reach you", "@bola"], ["Price for an hour (G$)", "300"]] },
});

const demoDay = studioApp({
  day: 77, id: "demo-day", quest: "show", level: 3, name: "Demo Day",
  heading: "Show up. Show off.", tagline: "Teams demo, the room spreads its votes, and the top three share the prize.",
  mission: "Ship a demo day that runs itself.",
  icon: "Presentation", contractName: "DemoDay",
  how: ["The owner names the day and sets when voting ends. Anyone can add to the prize.", "Teams enter with a name, a line and a link.", "Everyone gets 25 points. One vote costs 1 point, two cost 4, three cost 9, four cost 16, five cost 25.", "So spreading your votes counts for more than piling them on one team.", "When voting ends, the top three share the prize 50, 30 and 20. If two teams tie, the one that entered first goes ahead.", "If fewer than three teams get votes, what’s left goes back to the people who put it in."],
  css: `.podium { width: min(420px, 100%); display: grid; grid-template-columns: 1fr 1.1fr 1fr; align-items: end; gap: 7px; text-align: center; font-weight: 800; font-size: .84rem; } .podium div { display: grid; gap: 6px; min-width: 0; overflow-wrap: anywhere; } .podium i { font: 800 2.2rem/1 var(--display); color: var(--on); background: var(--accent); display: grid; place-items: center; border-radius: 13px 13px 0 0; height: 78px; } .podium .p0 i { height: 124px; background: var(--spark); color: #17151c; } .podium .p2 i { height: 54px; } .podium small { font-weight: 700; color: var(--muted); }`,
  solidity: studio("DemoDay", `
    struct Team { uint256 id; address owner; string name; string line; string link; uint256 votes; uint256 mine; uint256 prize; bool paid; }
    struct Look { uint256 time; string title; uint256 ends; uint256 pool; uint256 voters; uint256 spent; uint256 back; bool entered; Team[] teams; }

    string public title;
    uint256 public ends;
    uint256 public pool;
    uint256 public voters;
    Team[] private teams;
    mapping(address => bool) private entered;
    mapping(address => uint256) public spentBy;
    mapping(address => uint256) public putIn;
    mapping(uint256 => mapping(address => uint256)) public votesOf;

    function openDay(string calldata title_, uint256 days_) external onlyPublisher {
        if (ends != 0) revert AlreadyDone();
        if (days_ == 0 || days_ > 30) revert CheckTheDetails();
        _words(title_);
        (title, ends) = (title_, block.timestamp + days_ * 1 days);
    }

    modifier voting() {
        if (block.timestamp >= ends) revert NotOpenRightNow();
        _;
    }

    function addPrize(uint256 amount) external voting nonReentrant {
        pool += amount;
        putIn[_msgSender()] += amount;
        _take(amount);
    }

    function enter(string calldata name, string calldata line, string calldata link) external voting {
        if (entered[_msgSender()] || teams.length == 40) revert AlreadyDone();
        _words(name);
        _words(line);
        _words(link);
        entered[_msgSender()] = true;
        Team storage team = teams.push();
        (team.id, team.owner, team.name) = (teams.length - 1, _msgSender(), name);
        (team.line, team.link) = (line, link);
    }

    /// Votes cost their square, and someone can move them until voting ends.
    function vote(uint256 id, uint256 votes) external voting {
        address me = _msgSender();
        if (id >= teams.length || teams[id].owner == me) revert CheckTheDetails();
        uint256 before = votesOf[id][me];
        if (votes > 5) revert CheckTheDetails();
        uint256 spent = spentBy[me] - before * before + votes * votes;
        if (spent > 25) revert CheckTheDetails();
        if (spentBy[me] == 0 && spent != 0) ++voters;
        if (spentBy[me] != 0 && spent == 0) --voters;
        (spentBy[me], votesOf[id][me]) = (spent, votes);
        teams[id].votes = teams[id].votes - before + votes;
    }

    /// The top three with at least one vote. Ties go to whoever entered first.
    function placeOf(uint256 id) public view returns (uint256 place) {
        if (id >= teams.length || teams[id].votes == 0) return 0;
        place = 1;
        for (uint256 i; i < teams.length; ++i) if (teams[i].votes > teams[id].votes || (teams[i].votes == teams[id].votes && i < id)) ++place;
        if (place > 3) place = 0;
    }

    function prizeOf(uint256 id) public view returns (uint256) {
        uint256 place = placeOf(id);
        return place == 0 ? 0 : pool * (place == 1 ? 50 : place == 2 ? 30 : 20) / 100;
    }

    function claimPrize(uint256 id) external nonReentrant {
        if (ends == 0 || block.timestamp < ends) revert NotOpenRightNow();
        if (id >= teams.length || teams[id].owner != _msgSender()) revert NotForThisWallet();
        uint256 out = prizeOf(id);
        if (out == 0 || teams[id].paid) revert NothingToCollect();
        teams[id].paid = true;
        _give(_msgSender(), out);
    }

    function backFor(address who) public view returns (uint256) {
        if (ends == 0 || block.timestamp < ends || putIn[who] == 0) return 0;
        uint256 placed;
        for (uint256 i; i < teams.length; ++i) if (teams[i].votes != 0) ++placed;
        return placed > 2 ? 0 : putIn[who] * (placed == 0 ? 100 : placed == 1 ? 50 : 20) / 100;
    }

    function takeBack() external nonReentrant {
        uint256 out = backFor(_msgSender());
        if (out == 0) revert NothingToCollect();
        putIn[_msgSender()] = 0;
        _give(_msgSender(), out);
    }

    function look(address user) external view returns (Look memory v) {
        v.time = block.timestamp;
        v.title = title;
        v.ends = ends;
        v.pool = pool;
        v.voters = voters;
        v.spent = spentBy[user];
        v.back = backFor(user);
        v.entered = entered[user];
        v.teams = teams;
        for (uint256 i; i < teams.length; ++i) {
            v.teams[i].mine = votesOf[i][user];
            v.teams[i].prize = prizeOf(i);
        }
    }
`),
  code: `
const team = (id: number, n: number, name: string, line: string, votes: number, mine: number, prize: number) => ({ id: BigInt(id), owner: P(n), name, line, link: "https://goodbuildit.xyz", votes: BigInt(votes), mine: BigInt(mine), prize: G(prize), paid: false });
const sample: Data = { time: T, title: "GoodBuild UNILAG demo day", ends: T + 93000n, pool: G(20000), voters: 88n, spent: 17n, back: 0n, entered: true, teams: [team(0, 2, "QueueLess", "Wait anywhere, not in line", 121, 4, 10000), team(1, 1, "NoteDrop", "Sell your lecture notes", 104, 0, 6000), team(2, 3, "SolarShare", "Book an hour of charge", 77, 1, 4000), team(3, 4, "FitFam", "Seven day challenges", 51, 0, 0)] };
${LINK_CHECK}

function view({ d, me, boss, now }: Ctx<Data>): View {
  const open = d.ends > 0n && now < Number(d.ends), ended = d.ends > 0n && !open, ranked = [...d.teams].sort((a, b) => Number(b.votes - a.votes) || Number(a.id - b.id)), won = ended && d.teams.find((t) => same(t.owner, me) && t.prize > 0n && !t.paid), free = 25 - Number(d.spent);
  return {
    scene: <div className="podium">{[1, 0, 2].map((i) => <div key={i} className={"p" + i}><span>{ranked[i]?.name ?? "Open"}</span><small>{ranked[i] ? many(ranked[i].votes, "vote") : "No team yet"}</small><i>{i + 1}</i></div>)}</div>,
    stats: [["Prize", gd(d.pool)], ["Teams", String(d.teams.length)], open ? ["Voting ends", left(d.ends, now)] : ["Voters", String(d.voters)]],
    title: won ? "You won " + gd(won.prize) : d.back > 0n ? "Some of the prize wasn’t won" : !d.ends ? (boss ? "Set the date" : "Opening soon") : ended ? (ranked[0]?.votes ? ranked[0].name + " takes it" : "That’s a wrap") : !d.entered && !d.spent ? "Demo or vote" : free > 0 ? "You have " + many(free, "point") + " left" : "All points used", text: won ? "Collect it below." : d.back > 0n ? "Your share comes back to you." : !d.ends ? "Name the day and choose how long voting runs." : ended ? "Winners can collect now." : "One vote costs 1 point, two cost 4, three cost 9. Spread them out.",
    acts: [won && { label: "Collect " + gd(won.prize), done: "Congratulations", method: "claimPrize", args: () => [won.id] }, d.back > 0n && { label: "Take back " + gd(d.back), done: "Back in your wallet", method: "takeBack" }, boss && !d.ends && { label: "Open demo day", done: "Doors open", method: "openDay", fields: [{ key: "title", label: "What’s it called?", kind: "text", hint: "UNILAG demo day" }, { key: "days", label: "Voting runs for", kind: "pick", start: "3", options: [["1", "1 day"], ["3", "3 days"], ["7", "1 week"], ["14", "2 weeks"]] }], args: (f) => [f.text("title"), f.int("days")] },
      open && !d.entered && { label: "Enter your team", done: "You’re in", method: "enter", fields: [{ key: "name", label: "Team name", kind: "text", hint: "QueueLess" }, { key: "line", label: "What it does, in one line", kind: "text", hint: "Wait anywhere, not in line" }, { key: "link", label: "Where to try it", kind: "text", hint: "https://…" }], args: (f) => { if (!safeLink(f.text("link"))) throw new Error("The link needs to start with https://"); return [f.text("name"), f.text("line"), f.text("link")]; } }, open && { label: "Add to the prize", done: "The prize just grew", method: "addPrize", fields: [{ key: "amount", label: "Amount (G$)", kind: "gd", hint: "500" }], args: (f) => [f.gd("amount")], spend: (f) => f.gd("amount") }],
    list: { title: "Teams", empty: "No teams yet.", cards: ranked.map((t) => { const most = [5, 4, 3, 2, 1].find((n) => n * n <= free + Number(t.mine) ** 2) ?? 0; return { id: String(t.id), title: t.name, value: many(t.votes, "vote"), note: t.line, tag: t.prize ? (ended ? "Won " : "On for ") + gd(t.prize) : t.mine ? "You gave " + t.mine : undefined, tone: "good" as const, more: safeLink(t.link) ? <a href={t.link} target="_blank" rel="noreferrer nofollow">Try the demo</a> : undefined, acts: [open && !same(t.owner, me) && most > 0 && { label: t.mine ? "Change my votes" : "Vote", done: "Votes in", method: "vote", fields: [{ key: "votes", label: "How many votes?", kind: "pick", start: String(t.mine || 1n), options: Array.from({ length: most + (t.mine ? 1 : 0) }, (_, i) => { const n = t.mine ? i : i + 1; return [String(n), n ? many(n, "vote") + ", " + many(n * n, "point") : "Take them back"] as [string, string]; }) }], args: (f) => [t.id, f.int("votes")] }] }; }) },
  };
}`,
  safety: {
    setup: `app.openDay("Demo", 3);
        app.enter("One", "Line", "https://a.b");`,
    access: `app.addPrize(100 ether);
        expectRevert(guest, address(app), abi.encodeCall(app.claimPrize, (0)), "no prizes before the end");
        expectRevert(guest, address(app), abi.encodeCall(app.takeBack, ()), "a stranger put nothing in");
        expectRevert(guest, address(app), abi.encodeCall(app.vote, (0, 6)), "five votes at most");
        assertEq(app.held(), 100 ether, "the prize stays put");`,
    action: "app.addPrize(100 ether);", nested: "app.addPrize(100 ether)", state: 'assertEq(app.pool(), 100 ether, "one prize");',
  },
  main: { act: "Open demo day", done: "Doors open", fields: [["What’s it called?", "UNILAG demo day"]] },
});

const launchVows = studioApp({
  day: 78, id: "launch-vows", quest: "launch", level: 3, name: "Launch Vows",
  heading: "Say it. Stake it. Ship it.", tagline: "Promise what you’ll launch and by when, put G$ behind it, and let your supporters judge.",
  mission: "Ship the page that makes you finish your real product.",
  icon: "Rocket", contractName: "LaunchVows",
  how: ["Write what you’ll launch, choose the day and put your own G$ behind it.", "People who believe you join as supporters, free, until launch day.", "Launch, then add the link that proves it.", "Supporters have three days after the date to say kept or broken.", "Kept, a tie or nobody voted: you get it all back. Broken: it goes into the bonus pot.", "Keep a vow that at least one supporter confirmed and you get up to a tenth extra from the bonus pot.", "Supporters are never paid, so nobody gains by voting against you."],
  css: `.pad { width: min(380px, 100%); } .pad .flame { animation: burn .35s infinite alternate; transform-origin: 160px 176px; } @keyframes burn { to { transform: scaleY(1.22); } } .pad .ship { transition: transform 1s; }`,
  solidity: studio("LaunchVows", `
    struct Vow { uint256 id; address maker; string what; uint256 stake; uint256 due; string proof; uint256 supporters; uint256 kept; uint256 broken; uint8 state; uint8 me; }
    struct Look { uint256 time; uint256 pages; uint256 vows; uint256 launched; uint256 bonus; Vow[] list; }

    /// Vow state: 0 on, 1 kept, 2 broken. A person: 0 nothing, 1 supporter, 2 said kept, 3 said broken.
    uint256 public launched;
    uint256 public bonus;
    Vow[] private vows;
    mapping(uint256 => mapping(address => uint8)) public roleOf;

    function makeVow(string calldata what, uint256 stake, uint256 days_) external nonReentrant {
        if (days_ == 0 || days_ > 90) revert CheckTheDetails();
        _words(what);
        Vow storage vow = vows.push();
        (vow.id, vow.maker, vow.what) = (vows.length - 1, _msgSender(), what);
        (vow.stake, vow.due) = (stake, block.timestamp + days_ * 1 days);
        _take(stake);
    }

    function _vow(uint256 id) private view returns (Vow storage) {
        if (id >= vows.length || vows[id].state != 0) revert NotOpenRightNow();
        return vows[id];
    }

    function support(uint256 id) external {
        Vow storage vow = _vow(id);
        if (block.timestamp >= vow.due) revert NotOpenRightNow();
        if (vow.maker == _msgSender()) revert NotForThisWallet();
        if (roleOf[id][_msgSender()] != 0) revert AlreadyDone();
        roleOf[id][_msgSender()] = 1;
        ++vow.supporters;
    }

    function prove(uint256 id, string calldata link) external {
        Vow storage vow = _vow(id);
        if (vow.maker != _msgSender()) revert NotForThisWallet();
        if (block.timestamp >= vow.due) revert NotOpenRightNow();
        _words(link);
        vow.proof = link;
    }

    function judge(uint256 id, bool kept) external {
        Vow storage vow = _vow(id);
        if (block.timestamp < vow.due || block.timestamp >= vow.due + 3 days) revert NotOpenRightNow();
        if (roleOf[id][_msgSender()] == 0) revert NotForThisWallet();
        if (roleOf[id][_msgSender()] != 1) revert AlreadyDone();
        roleOf[id][_msgSender()] = kept ? 2 : 3;
        if (kept) ++vow.kept; else ++vow.broken;
    }

    /// Anyone can close it once judging is over.
    function settle(uint256 id) external nonReentrant {
        Vow storage vow = _vow(id);
        if (block.timestamp < vow.due + 3 days) revert NotOpenRightNow();
        if (vow.broken > vow.kept) {
            vow.state = 2;
            bonus += vow.stake;
            return;
        }
        vow.state = 1;
        uint256 extra;
        if (bytes(vow.proof).length != 0 && vow.kept != 0) {
            ++launched;
            extra = _min(bonus, vow.stake / 10);
            bonus -= extra;
        }
        _give(vow.maker, vow.stake + extra);
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        (uint256 top, uint256 size) = _page(vows.length, back, 12);
        v = Look(block.timestamp, _pages(vows.length, 12), vows.length, launched, bonus, new Vow[](size));
        for (uint256 i; i < size; ++i) {
            uint256 id = top - 1 - i;
            v.list[i] = vows[id];
            v.list[i].me = roleOf[id][user];
        }
    }
`),
  code: `
const vow = (id: number, n: number, what: string, stake: number, due: bigint, supporters: number, proof = "", state = 0) => ({ id: BigInt(id), maker: P(n), what, stake: G(stake), due, proof, supporters: BigInt(supporters), kept: 0n, broken: 0n, state, me: 0 });
const sample: Data = { time: T, pages: 1n, vows: 12n, launched: 7n, bonus: G(1850), list: [vow(11, 1, "QueueLess, live at two campus kiosks", 1000, T + 500000n, 26), vow(10, 2, "My first five track EP", 2500, T + 1200000n, 41), vow(9, 3, "A shop for my crochet", 800, T - 90000n, 12, "https://goodbuildit.xyz")] };
${LINK_CHECK}

function view({ d, me, now }: Ctx<Data>): View {
  const mine = d.list.find((v) => same(v.maker, me) && v.state === 0), v = mine ?? d.list.find((x) => x.state === 0) ?? d.list[0], due = (x: Data["list"][number]) => now >= Number(x.due), over = (x: Data["list"][number]) => now >= Number(x.due) + 3 * DAY, toJudge = d.list.find((x) => x.state === 0 && x.me === 1 && due(x) && !over(x));
  const prove = (x: Data["list"][number]): Act => ({ label: x.proof ? "Change the proof" : "I launched it", done: "Proof added", method: "prove", fields: [{ key: "link", label: "Where can people see it?", kind: "text", hint: "https://…" }], args: (f) => { if (!safeLink(f.text("link"))) throw new Error("The link needs to start with https://"); return [x.id, f.text("link")]; } });
  const judge = (x: Data["list"][number]): Act[] => [{ label: "Yes, they kept it", done: "Your word is in", method: "judge", args: () => [x.id, true] }, { label: "No, it’s broken", done: "Your word is in", method: "judge", args: () => [x.id, false] }];
  const up = v && (v.proof || v.state === 1) ? -34 : 0, make: Act = { label: "Make my vow", done: "It’s out there now", method: "makeVow", fields: [{ key: "what", label: "I’ll launch…", kind: "text", hint: "QueueLess, live at two kiosks" }, { key: "stake", label: "G$ behind it", kind: "gd", hint: "500" }, { key: "days", label: "Launch day", kind: "pick", start: "7", options: [["3", "In 3 days"], ["7", "In a week"], ["14", "In 2 weeks"], ["30", "In a month"]] }], args: (f) => [f.text("what"), f.gd("stake"), f.int("days")], spend: (f) => f.gd("stake") };
  return {
    scene: <svg className="pad" viewBox="0 0 320 250" role="img" aria-label={v ? v.what : "A rocket waiting for a vow"}><rect width="320" height="250" rx="22" fill="var(--accent)" />{[[30, 40], [70, 90], [260, 34], [292, 110], [230, 78], [44, 150], [276, 170]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="2.4" fill="#fff" />)}<path d="M0 226h320v2a22 22 0 0 1-22 22H22a22 22 0 0 1-22-22z" fill="#4b3a86" /><g className="ship" transform={"translate(0 " + up + ")"}>{up !== 0 && <path className="flame" d="M144 178q-4 32 16 54 20-22 16-54z" fill="var(--spark)" />}<path d="M160 26q38 40 34 122l-10 30h-48l-10-30q-4-82 34-122z" fill="#fff" /><path d="M126 128l-28 44 32 2zM194 128l28 44-32 2z" fill="var(--spark)" /><circle cx="160" cy="92" r="16" fill="#8be0ff" stroke="var(--accent)" strokeWidth="5" /><path d="M160 26q17 18 25 42h-50q8-24 25-42z" fill="var(--spark)" /></g><text x="160" y="243" textAnchor="middle" fontSize="13" fontWeight="800" fill="#fff">{v ? (v.state ? (v.state === 1 ? "Vow kept" : "Vow broken") : due(v) ? "Being judged" : "Launches in " + left(v.due, now)) : "Ready when you are"}</text></svg>,
    stats: [["Bonus pot", gd(d.bonus)], ["Vows made", String(d.vows)], ["Launched", String(d.launched)]],
    title: toJudge ? "Did they launch?" : mine ? (due(mine) ? (over(mine) ? "Judging is over" : "Your supporters are deciding") : mine.proof ? "Proof is in" : mine.what) : "What are you launching?", text: toJudge ? "“" + toJudge.what + "”. " + (toJudge.proof ? "Open their link below, then decide." : "They never added proof.") : mine ? (due(mine) ? (over(mine) ? "Close it to finish." : "They have three days from launch day.") : mine.proof ? "You can change the link until launch day." : many(mine.supporters, "supporter") + " watching. Launch, then add your link.") : "Say it where people can see it, and you’ll finish it.",
    acts: [...(toJudge ? judge(toJudge) : []), mine && over(mine) && { label: "Close it", done: "Settled", method: "settle", args: () => [mine.id] }, mine && !due(mine) && prove(mine), !mine && make],
    extra: mine && !due(mine) && <section className="panel"><h2>Get people watching</h2><SendLink label="Send my vow" text={"I promised to launch this: " + mine.what + ". Hold me to it:"} url={location.href.split("#")[0]} /></section>,
    list: { title: "Every vow", empty: "No vows yet. Be brave.", cards: d.list.map((x) => ({ id: String(x.id), title: x.what, value: gd(x.stake), tag: x.state ? (x.state === 1 ? "Kept" : "Broken") : due(x) ? "Being judged" : left(x.due, now) + " to go", tone: x.state === 1 ? "good" : x.state ? "warn" : undefined, note: who(x.maker, me) + " · " + many(x.supporters, "supporter"), more: x.proof && safeLink(x.proof) ? <a href={x.proof} target="_blank" rel="noreferrer nofollow">See the launch</a> : undefined,
      acts: [x.state === 0 && !due(x) && !x.me && !same(x.maker, me) && { label: "I believe you", done: "You’re a supporter", method: "support", args: () => [x.id] }, x.state === 0 && !due(x) && same(x.maker, me) && x.id !== mine?.id && prove(x), ...(x.state === 0 && x.me === 1 && due(x) && !over(x) && x.id !== toJudge?.id ? judge(x) : []), x.state === 0 && over(x) && { label: "Close it", done: "Settled", method: "settle", args: () => [x.id] }] })) },
  };
}`,
  safety: {
    setup: `guest.exec(address(gd), abi.encodeWithSignature("approve(address,uint256)", address(app), 100 ether));
        guest.exec(address(app), abi.encodeCall(app.makeVow, ("Shop", 100 ether, 3)));`,
    access: `expectRevert(guest, address(app), abi.encodeCall(app.support, (0)), "nobody supports their own vow");
        expectRevert(another, address(app), abi.encodeCall(app.prove, (0, "https://a.b")), "only the maker adds proof");
        expectRevert(guest, address(app), abi.encodeCall(app.settle, (0)), "nothing to settle before the date");
        expectRevert(another, address(app), abi.encodeCall(app.judge, (0, false)), "only supporters judge");`,
    action: 'app.makeVow("EP", 100 ether, 3);', nested: 'app.makeVow("EP", 100 ether, 3)', state: 'assertEq(app.held(), 200 ether, "two vows");',
  },
  main: { act: "Make my vow", done: "It’s out there now", fields: [["I’ll launch…", "QueueLess"], ["G$ behind it", "500"]] },
});

export const SHOW = [clapWall, pitchThirty, threadMill, liveQuestions, beforeAfter, mentorMatch, demoDay];
export const LAUNCH = [launchVows];
