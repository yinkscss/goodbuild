import { studio, studioNft } from "./contracts";
import { studioApp } from "./studio-app";

const lightsOff = studioApp({
  day: 43, id: "lights-off", quest: "play", level: 3, name: "Lights Off",
  heading: "Turn every light off.", tagline: "One board a day. Fewest taps takes the pot, and Celo checks every answer.",
  mission: "Ship a brain game where the smartest answer wins the pot.",
  icon: "Lightbulb", contractName: "LightsOff", imports: 'import { useState } from "react";',
  how: ["Tapping a light flips it and the ones beside it. Practise for free.", "Pay 20 G$ to enter today’s board. All of it goes in the pot.", "Send your answer. Celo plays it back and checks every light is off.", "Fewest taps wins the whole pot. If two people tie, the first one to send it wins.", "If nobody solves a board, everyone gets their 20 G$ back."],
  css: `.lights { width: min(360px, 100%); padding: 16px; border-radius: 24px; background: #17132b; display: grid; gap: 12px; } .lights > div { display: grid; grid-template-columns: repeat(5, 1fr); gap: 9px; }
.lights .bulb { aspect-ratio: 1; padding: 0; min-width: 0; border-radius: 14px; background: #2d2650; border: 0; transition: background .15s, box-shadow .15s, transform .1s; } .lights .bulb.lit { background: var(--spark); box-shadow: 0 0 22px #ffe14d99; } .lights .bulb:active { transform: scale(.92); }
.lights p { color: #fff; display: flex; justify-content: space-between; align-items: center; min-height: 40px; }`,
  solidity: studio("LightsOff", `
    error SomeLightsAreStillOn();
    error YouDidBetterBefore();

    struct Board { uint256 day; uint256 pot; uint256 players; uint256 best; address winner; bool paid; bool entered; }
    struct Look { uint256 time; uint256 pages; uint256 lights; bool entered; uint256 myBest; uint256 solved; Board[7] week; }

    uint256 public constant ENTRY = 20 ether;
    uint256 public solved;
    /// The day this app opened.
    uint256 public first;
    mapping(uint256 => Board) private boards;
    mapping(uint256 => mapping(address => bool)) public entered;
    mapping(uint256 => mapping(address => uint256)) public myBest;

    function _begin() internal override { first = today(); }

    function today() public view returns (uint256) { return block.timestamp / 1 days; }

    /// Made by tapping a dark board at random, so every board can be solved by tapping the same lights again.
    function lightsOn(uint256 day) public view returns (uint256 lights) {
        lights = press(uint256(keccak256(abi.encode(day, address(this)))) & 0x1ffffff);
        if (lights == 0) lights = press(1);
    }

    /// What a set of taps flips. Tapping a light twice does nothing, and the order never matters.
    function press(uint256 taps) public pure returns (uint256 flipped) {
        for (uint256 i; i < 25; ++i) {
            if (taps >> i & 1 == 0) continue;
            flipped ^= 1 << i;
            if (i % 5 > 0) flipped ^= 1 << (i - 1);
            if (i % 5 < 4) flipped ^= 1 << (i + 1);
            if (i > 4) flipped ^= 1 << (i - 5);
            if (i < 20) flipped ^= 1 << (i + 5);
        }
    }

    function enter() external nonReentrant {
        uint256 day = today();
        if (entered[day][_msgSender()]) revert AlreadyDone();
        entered[day][_msgSender()] = true;
        ++boards[day].players;
        boards[day].pot += ENTRY;
        _take(ENTRY);
    }

    function solve(uint256 taps) external {
        uint256 day = today();
        address me = _msgSender();
        if (!entered[day][me]) revert NotForThisWallet();
        if (taps >> 25 != 0 || press(taps) != lightsOn(day)) revert SomeLightsAreStillOn();
        uint256 count;
        for (uint256 left = taps; left != 0; left &= left - 1) ++count;
        if (myBest[day][me] != 0 && count >= myBest[day][me]) revert YouDidBetterBefore();
        myBest[day][me] = count;
        ++solved;
        Board storage board = boards[day];
        if (board.best == 0 || count < board.best) (board.best, board.winner) = (count, me);
    }

    function collect(uint256 day) external nonReentrant {
        address me = _msgSender();
        Board storage board = boards[day];
        if (day >= today()) revert NotOpenRightNow();
        if (board.winner == address(0)) {
            if (!entered[day][me]) revert NothingToCollect();
            entered[day][me] = false;
            _give(me, ENTRY);
            return;
        }
        if (board.winner != me || board.paid) revert NothingToCollect();
        board.paid = true;
        _give(me, board.pot);
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        uint256 day = today();
        v.time = block.timestamp;
        v.lights = lightsOn(day);
        v.entered = entered[day][user];
        v.myBest = myBest[day][user];
        v.solved = solved;
        v.pages = (day - first) / 7 + 1;
        day -= _min(back, v.pages - 1) * 7;
        for (uint256 i; i < 7; ++i) {
            v.week[i] = boards[day - i];
            v.week[i].day = day - i;
            v.week[i].entered = entered[day - i][user];
        }
    }
`),
  code: `
const empty = { day: 20833n, pot: 0n, players: 0n, best: 0n, winner: P(2), paid: true, entered: false };
const sample: Data = { time: T, pages: 1n, lights: 0b0010001110110110111000100n, entered: true, myBest: 9n, solved: 214n, week: [{ ...empty, pot: G(460), players: 23n, best: 7n, paid: false }, { ...empty, day: 20832n, pot: G(380), players: 19n, best: 6n, winner: P(1), paid: false }, empty, empty, empty, empty, empty] };
const flip = (lights: number, i: number) => {
  let out = lights ^ (1 << i);
  if (i % 5 > 0) out ^= 1 << (i - 1);
  if (i % 5 < 4) out ^= 1 << (i + 1);
  if (i > 4) out ^= 1 << (i - 5);
  if (i < 20) out ^= 1 << (i + 5);
  return out;
};

function Board({ start, send }: { start: number; send?: (taps: number) => void }) {
  const [taps, setTaps] = useState(0);
  let lights = start, count = 0;
  for (let i = 0; i < 25; i++) if ((taps >> i) & 1) { lights = flip(lights, i); count++; }
  return <div className="lights"><div>{Array.from({ length: 25 }, (_, i) => <button key={i} type="button" className={"bulb" + ((lights >> i) & 1 ? " lit" : "")} aria-label={"Light " + (i + 1) + ((lights >> i) & 1 ? ", on" : ", off")} onClick={() => setTaps(taps ^ (1 << i))} />)}</div>
    <p role="status"><span>{lights ? many(count, "tap") : "All off in " + many(count, "tap") + "!"}</span>{!lights && send ? <button type="button" className="chip" onClick={() => send(taps)}>Send my answer</button> : count > 0 && <button type="button" className="chip" onClick={() => setTaps(0)}>Start again</button>}</p></div>;
}

function view({ d, me, now, back, go }: Ctx<Data>): View {
  const today = d.week[0], ends = (Number(today.day) + 1) * DAY;
  return {
    scene: <Board key={String(d.lights)} start={Number(d.lights)} send={d.entered ? (taps) => go({ label: "Send my answer", done: "Celo checked it: all off", method: "solve", args: () => [BigInt(taps)], say: "Celo will play your taps back and check every light." }) : undefined} />,
    stats: [["Today’s pot", gd(today.pot)], ["To beat", today.best ? many(today.best, "tap") : "No one yet"], ["New board in", left(ends, now)]],
    title: !d.entered ? "Think you can do it?" : d.myBest ? "Your best is " + many(d.myBest, "tap") : "You’re in. Solve it",
    text: !d.entered ? "Practise for free, then enter before you send your answer." : same(today.winner, me) && today.best ? "You’re winning. Can anyone beat you before the day ends?" : "Tap the board until it’s dark, then send your answer. You can improve it all day.",
    acts: [!d.entered && { label: "Enter today’s board", done: "You’re in the pot", method: "enter", spend: G(20) }],
    list: { title: back ? "Earlier boards" : "This week", empty: "", cards: d.week.filter((b, i) => (!back && !i) || b.players > 0n).map((b) => ({ b, i: back > 0 || b.day < today.day })).map(({ b, i }) => ({ id: String(b.day), title: i ? day(Number(b.day) * DAY) : "Today", value: gd(b.pot), tag: b.best ? "Best: " + many(b.best, "tap") : "Not solved", tone: b.best ? "good" : undefined, note: b.best ? who(b.winner, me) : many(b.players, "player"),
      acts: [i && b.best > 0n && same(b.winner, me) && !b.paid && { label: "Collect the pot", done: "The pot is yours", method: "collect", args: () => [b.day] }, i && !b.best && b.entered && { label: "Take my entry back", done: "Entry returned", method: "collect", args: () => [b.day] }] })) },
  };
}`,
  safety: {
    access: `app.enter();
        expectRevert(guest, address(app), abi.encodeCall(app.solve, (1)), "you must enter before you answer");
        expectRevert(guest, address(app), abi.encodeCall(app.collect, (block.timestamp / 1 days)), "nobody collects before the day ends");
        assertEq(app.held(), 20 ether, "the pot stays put");`,
    action: "app.enter();", nested: "app.enter()", state: 'assertEq(app.held(), 20 ether, "entered once");',
  },
  main: { act: "Enter today’s board", done: "You’re in the pot" },
});

const fiveToGo = studioApp({
  day: 44, id: "five-to-go", quest: "play", level: 2, name: "Five To Go",
  heading: "Five tiles. One total.", tagline: "A new number puzzle just for you every day. Free to play, and sponsors fill the prize.",
  mission: "Ship a daily puzzle that sponsors pay people to solve.",
  icon: "Calculator", contractName: "FiveToGo", imports: 'import { useState } from "react";',
  how: ["You get 16 tiles and a target. Pick exactly five that add up to it.", "Your tiles are different from everyone else’s, so nobody can copy.", "Playing is free. Celo checks your five.", "Anyone can sponsor today’s prize. When the day ends it’s shared equally between everyone who solved.", "If a day has no solvers, its prize moves to the next one."],
  css: `.sum { width: min(360px, 100%); display: grid; gap: 12px; } .sum .goal { display: flex; justify-content: space-between; align-items: baseline; background: var(--accent); color: var(--on); border-radius: 18px; padding: 10px 18px; } .sum .goal b { font: 800 2.4rem var(--display); }
.sum .tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 9px; } .sum .tiles button { min-width: 0; padding: 0; aspect-ratio: 1.25; border-radius: 16px; background: var(--panel); color: #17151c; font: 800 1.35rem var(--display); box-shadow: 0 4px 0 #0002; transition: transform .12s; } .sum .tiles .up { background: var(--spark); transform: translateY(4px); box-shadow: none; }`,
  solidity: studio("FiveToGo", `
    error PickExactlyFive();
    error ThatIsNotTheTotal();

    struct Past { uint256 day; uint256 prize; uint256 solvers; bool canCollect; }
    struct Look { uint256 time; uint256 pages; uint256[16] tiles; uint256 target; bool solvedToday; uint256 streak; uint256 solves; uint256 sponsored; Past[7] week; }

    uint256 public solves;
    /// The day this app opened.
    uint256 public first;
    uint256 public sponsored;
    mapping(uint256 => uint256) public prizeOf;
    mapping(uint256 => uint256) public solversOf;
    mapping(uint256 => mapping(address => bool)) public solved;
    mapping(uint256 => mapping(address => bool)) public collected;
    mapping(address => uint256) public streakOf;

    function _begin() internal override { first = today(); }

    function today() public view returns (uint256) { return block.timestamp / 1 days; }

    /// Each person's own puzzle for a day. The target is made from five of their tiles, so it can always be solved.
    function puzzle(address player, uint256 day) public view returns (uint256[16] memory tiles, uint256 target) {
        uint256 seed = uint256(keccak256(abi.encode(address(this), player, day)));
        for (uint256 i; i < 16; ++i) tiles[i] = 3 + (seed >> (i * 8) & 0xff) % 47;
        uint256 at = (seed >> 200) % 16;
        uint256 step = 1 + 2 * ((seed >> 210) % 8);
        for (uint256 i; i < 5; ++i) target += tiles[(at + i * step) % 16];
    }

    function solve(uint256 picks) external {
        address me = _msgSender();
        uint256 day = today();
        if (solved[day][me]) revert AlreadyDone();
        (uint256[16] memory tiles, uint256 target) = puzzle(me, day);
        uint256 total;
        uint256 count;
        for (uint256 i; i < 16; ++i) if (picks >> i & 1 == 1) { total += tiles[i]; ++count; }
        if (count != 5 || picks >> 16 != 0) revert PickExactlyFive();
        if (total != target) revert ThatIsNotTheTotal();
        solved[day][me] = true;
        streakOf[me] = solved[day - 1][me] ? streakOf[me] + 1 : 1;
        ++solversOf[day];
        ++solves;
    }

    function sponsor(uint256 amount) external nonReentrant {
        prizeOf[today()] += amount;
        sponsored += amount;
        _take(amount);
    }

    function collect(uint256 day) external nonReentrant {
        if (day >= today() || !_owed(day, _msgSender())) revert NothingToCollect();
        collected[day][_msgSender()] = true;
        _give(_msgSender(), prizeOf[day] / solversOf[day]);
    }

    function moveOn(uint256 day) external {
        if (day >= today() || solversOf[day] != 0 || prizeOf[day] == 0) revert NotOpenRightNow();
        prizeOf[today()] += prizeOf[day];
        prizeOf[day] = 0;
    }

    function _owed(uint256 day, address who) private view returns (bool) { return solved[day][who] && !collected[day][who] && prizeOf[day] != 0; }

    function look(address user, uint256 back) external view returns (Look memory v) {
        uint256 day = today();
        v.time = block.timestamp;
        (v.tiles, v.target) = puzzle(user, day);
        v.solvedToday = solved[day][user];
        v.streak = solved[day][user] || solved[day - 1][user] ? streakOf[user] : 0;
        v.solves = solves;
        v.sponsored = sponsored;
        v.pages = (day - first) / 7 + 1;
        day -= _min(back, v.pages - 1) * 7;
        for (uint256 i; i < 7; ++i) v.week[i] = Past(day - i, prizeOf[day - i], solversOf[day - i], day - i != today() && _owed(day - i, user));
    }
`),
  code: `
const quiet = { day: 20830n, prize: 0n, solvers: 0n, canCollect: false };
const sample: Data = { time: T, pages: 1n, tiles: [12n, 7n, 31n, 44n, 9n, 23n, 18n, 5n, 36n, 14n, 27n, 41n, 8n, 19n, 33n, 22n], target: 113n, solvedToday: false, streak: 4n, solves: 366n, sponsored: G(9400), week: [{ day: 20833n, prize: G(1500), solvers: 31n, canCollect: false }, { day: 20832n, prize: G(1200), solvers: 40n, canCollect: true }, quiet, quiet, quiet, quiet, quiet] };

function Tiles({ tiles, target, done, send }: { tiles: readonly bigint[]; target: number; done: boolean; send: (picks: number) => void }) {
  const [picks, setPicks] = useState(0);
  const chosen = tiles.filter((_, i) => (picks >> i) & 1).map(Number), total = chosen.reduce((a, b) => a + b, 0), hit = chosen.length === 5 && total === target;
  return <div className="sum"><div className="goal"><span>Make</span><b>{target}</b><span role="status">{chosen.length} of 5 · {total}</span></div>
    <div className="tiles">{tiles.map((tile, i) => <button key={i} type="button" className={(picks >> i) & 1 ? "up" : ""} aria-pressed={Boolean((picks >> i) & 1)} disabled={done || (chosen.length === 5 && !((picks >> i) & 1))} onClick={() => setPicks(picks ^ (1 << i))}>{String(tile)}</button>)}</div>
    {hit && !done && <button type="button" className="first" onClick={() => send(picks)}>That’s it. Send my five</button>}</div>;
}

function view({ d, back, now, go }: Ctx<Data>): View {
  const ends = (Number(d.week[0].day) + 1) * DAY;
  return {
    scene: <Tiles key={d.tiles.join()} tiles={d.tiles} target={Number(d.target)} done={d.solvedToday} send={(picks) => go({ label: "Send my five", done: "Solved", method: "solve", args: () => [BigInt(picks)] })} />,
    stats: [["Today’s prize", gd(d.week[0].prize)], ["Solved today", String(d.week[0].solvers)], ["Days in a row", String(d.streak)]],
    title: d.solvedToday ? "Solved. See you tomorrow" : "Your puzzle for today", text: d.solvedToday ? "Your share is ready when the day ends, in " + left(ends, now) + "." : "Pick five tiles that add up to the target. New tiles in " + left(ends, now) + ".",
    acts: [{ label: "Sponsor today’s prize", done: "Thank you, sponsor", method: "sponsor", fields: [{ key: "amount", label: "Amount (G$)", kind: "gd", hint: "500" }], args: (f) => [f.gd("amount")], spend: (f) => f.gd("amount"), say: "It’s shared equally between everyone who solves today." }],
    list: { title: back ? "Earlier prizes" : "Prizes this week", empty: "No prizes yet. Sponsor the first one.", cards: d.week.filter((p, i) => p.prize > 0n && (back > 0 || i > 0)).map((p) => ({ id: String(p.day), title: day(Number(p.day) * DAY), value: gd(p.prize), note: many(p.solvers, "solver") + (p.solvers ? ", " + gd(p.prize / p.solvers) + " each" : ""),
      acts: [p.canCollect && { label: "Collect my share", done: "Share collected", method: "collect", args: () => [p.day] }, !p.solvers && { label: "Move it to today", done: "Prize moved to today", method: "moveOn", args: () => [p.day] }] })) },
  };
}`,
  safety: {
    access: `app.sponsor(100 ether);
        expectRevert(guest, address(app), abi.encodeCall(app.solve, (31)), "a wrong answer is refused");
        expectRevert(guest, address(app), abi.encodeCall(app.collect, (block.timestamp / 1 days)), "nobody collects today's prize early");
        assertEq(app.held(), 100 ether, "the prize stays put");`,
    action: "app.sponsor(100 ether);", nested: "app.sponsor(100 ether)", state: 'assertEq(app.sponsored(), 100 ether, "sponsored once");',
  },
  main: { act: "Sponsor today’s prize", done: "Thank you, sponsor", fields: [["Amount (G$)", "500"]] },
});

const fourUp = studioApp({
  day: 45, id: "four-up", quest: "play", level: 3, name: "Four Up",
  heading: "Drop. Block. Win.", tagline: "Four in a row for two. Both put in the same, and the winner takes both.",
  mission: "Ship a two player game with a real referee.",
  icon: "CircleDot", scenes: ["Cells"], contractName: "FourUp",
  how: ["Start a game and choose what each player puts in.", "Whoever joins puts in the same and plays first.", "Tap a column to drop a disc. Four in a line wins, any direction.", "You have a day for each move. Run out of time and the other player can claim the win.", "A full board with no winner gives both players their G$ back."],
  css: `.scene .cells.round { background: var(--accent); padding: 12px; border-radius: 22px; max-width: 400px !important; } .cells.round button { background: #0e2470; } .cells.round .on { background: #ff6b6b; } .cells.round .spark { background: var(--spark); }`,
  solidity: studio("FourUp", `
    error ColumnIsFull();
    error NotYourTurn();
    error FinishAGameFirst();

    struct Game { uint256 id; address one; address two; uint256 stake; uint256 a; uint256 b; uint256 moves; uint256 deadline; address winner; uint8 state; }
    struct Look { uint256 time; uint256 pages; uint256 games; uint256 played; uint256 wins; uint256 atStake; Game[] yours; Game[] list; }

    uint256 public played;
    Game[] private games;
    mapping(address => uint256) public winsOf;
    /// The games a person is still in, six at most.
    mapping(address => uint256[]) private playing;

    function startGame(uint256 stake) external nonReentrant {
        _sit(_msgSender(), games.length);
        games.push(Game(games.length, _msgSender(), address(0), stake, 0, 0, 0, 0, address(0), 0));
        _take(stake);
    }

    function cancelGame(uint256 id) external nonReentrant {
        Game storage game = _game(id, 0);
        if (game.one != _msgSender()) revert NotForThisWallet();
        game.state = 3;
        _stand(game.one, id);
        _give(game.one, game.stake);
    }

    function joinGame(uint256 id, uint256 stake) external nonReentrant {
        Game storage game = _game(id, 0);
        if (game.one == _msgSender() || stake != game.stake) revert CheckTheDetails();
        _sit(_msgSender(), id);
        (game.two, game.state, game.deadline) = (_msgSender(), 1, block.timestamp + 1 days);
        _take(stake);
    }

    /// Each column is seven bits: six for discs and one always empty, so lines never wrap round the edge.
    function drop(uint256 id, uint256 column) external nonReentrant {
        Game storage game = _game(id, 1);
        bool second = game.moves % 2 == 0;
        if (_msgSender() != (second ? game.two : game.one)) revert NotYourTurn();
        if (column > 6) revert CheckTheDetails();
        uint256 bit = 1 << (column * 7);
        uint256 row;
        while (row < 6 && (game.a | game.b) & bit != 0) { bit <<= 1; ++row; }
        if (row == 6) revert ColumnIsFull();
        uint256 mine = (second ? game.b : game.a) | bit;
        if (second) game.b = mine; else game.a = mine;
        ++game.moves;
        game.deadline = block.timestamp + 1 days;
        if (_line(mine)) _finish(game, _msgSender());
        else if (game.moves == 42) {
            game.state = 2;
            ++played;
            _stand(game.one, id);
            _stand(game.two, id);
            _give(game.one, game.stake);
            _give(game.two, game.stake);
        }
    }

    /// Either player can end it once the clock runs out. The one who was waiting wins.
    function claimTime(uint256 id) external nonReentrant {
        Game storage game = _game(id, 1);
        if (_msgSender() != game.one && _msgSender() != game.two) revert NotForThisWallet();
        if (block.timestamp <= game.deadline) revert NotOpenRightNow();
        _finish(game, game.moves % 2 == 0 ? game.one : game.two);
    }

    function _game(uint256 id, uint8 state) private view returns (Game storage game) {
        if (id >= games.length || games[id].state != state) revert NotOpenRightNow();
        return games[id];
    }

    function _finish(Game storage game, address winner) private {
        (game.winner, game.state) = (winner, 2);
        _stand(game.one, game.id);
        _stand(game.two, game.id);
        ++winsOf[winner];
        ++played;
        _give(winner, game.stake * 2);
    }

    function _sit(address who, uint256 id) private {
        if (playing[who].length == 6) revert FinishAGameFirst();
        playing[who].push(id);
    }

    function _stand(address who, uint256 id) private {
        uint256[] storage ids = playing[who];
        for (uint256 i; i < ids.length; ++i) if (ids[i] == id) { ids[i] = ids[ids.length - 1]; ids.pop(); return; }
    }

    function _line(uint256 discs) private pure returns (bool) {
        uint256 pairs = discs & (discs >> 1);
        if (pairs & (pairs >> 2) != 0) return true;
        for (uint256 step = 6; step < 9; ++step) {
            pairs = discs & (discs >> step);
            if (pairs & (pairs >> (step * 2)) != 0) return true;
        }
        return false;
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        (uint256 top, uint256 size) = _page(games.length, back, 12);
        v = Look(block.timestamp, _pages(games.length, 12), games.length, played, winsOf[user], held, new Game[](playing[user].length), new Game[](size));
        for (uint256 i; i < v.yours.length; ++i) v.yours[i] = games[playing[user][i]];
        for (uint256 i; i < size; ++i) v.list[i] = games[top - 1 - i];
    }
`),
  code: `
const sample: Data = { time: T, pages: 1n, games: 58n, played: 51n, wins: 6n, atStake: G(1400), yours: [
  { id: 57n, one: P(2), two: P(1), stake: G(100), a: (1n << 21n) | (1n << 22n) | (1n << 14n) | (1n << 29n), b: (1n << 28n) | (1n << 23n) | (1n << 15n) | (1n << 35n), moves: 8n, deadline: T + 60000n, winner: P(1), state: 1 }], list: [
  { id: 56n, one: P(3), two: P(3), stake: G(250), a: 0n, b: 0n, moves: 0n, deadline: 0n, winner: P(3), state: 0 }, { id: 55n, one: P(4), two: P(5), stake: G(50), a: 0n, b: 0n, moves: 19n, deadline: 0n, winner: P(5), state: 2 }] };

function view({ d, me, now, go }: Ctx<Data>): View {
  const moves = (g: Data["list"][number]) => g.state === 1 && (same(g.moves % 2n === 0n ? g.two : g.one, me) || now > Number(g.deadline));
  const game = d.yours.find(moves) ?? d.yours.find((g) => g.state === 1) ?? d.yours[0] ?? d.list.find((g) => g.state === 1);
  const mover = game && (game.moves % 2n === 0n ? game.two : game.one), playing = game?.state === 1, inIt = game && (same(game.one, me) || same(game.two, me)), turn = playing && same(mover, me), late = playing && now > Number(game.deadline);
  return {
    scene: <Cells round cols={7} onPick={turn && !late ? (i) => go({ label: "Drop in column " + (i % 7 + 1), done: "Dropped", method: "drop", args: () => [game.id, BigInt(i % 7)], quick: true }) : undefined}
      cells={Array.from({ length: 42 }, (_, i) => { const bit = 1n << BigInt((i % 7) * 7 + 5 - Math.floor(i / 7)), one = game && game.a & bit, two = game && game.b & bit; return { name: "Column " + (i % 7 + 1) + (one ? ", red" : two ? ", yellow" : ", empty"), tone: one ? "on" as const : two ? "spark" as const : undefined }; })} />,
    stats: [["In play", gd(d.atStake)], ["Games played", String(d.played)], ["You’ve won", String(d.wins)]],
    title: !game || !inIt ? "Start a game" : !playing ? "Waiting for a player" : late ? (turn ? "Your time ran out" : "They ran out of time") : turn ? "Your move" : "Their move",
    text: !game || !inIt ? (game ? "Watching a live game above. Start your own or join one below." : "Pick what each player puts in. Winner takes both.") : !playing ? "Send the link to someone you can beat." : late ? "The other player can claim the win." : (same(game.one, me) ? "You’re red. " : "You’re yellow. ") + left(game.deadline, now) + (turn ? " to drop your disc." : " for them to play."),
    acts: [playing && inIt && late && { label: turn ? "Give them the win" : "Claim the win", done: turn ? "Game over" : "You win", method: "claimTime", args: () => [game.id] }, d.yours.length < 6 && !(turn && !late) && { label: "Start a game", done: "Game open. Send the link", method: "startGame", fields: [{ key: "stake", label: "Each player puts in (G$)", kind: "gd", hint: "50" }], args: (f) => [f.gd("stake")], spend: (f) => f.gd("stake") }, inIt && game.state === 0 && { label: "Cancel and get my G$ back", done: "Game cancelled", method: "cancelGame", args: () => [game.id] }],
    extra: d.yours.length > 1 && <p className="small">You’re in {d.yours.length} games. The one that needs you shows first.</p>,
    list: { title: "Games", empty: "No games yet. Start the first one.", cards: d.list.filter((g) => g.state !== 3).map((g) => ({ id: String(g.id), title: g.state === 0 ? who(g.one, me) + " wants to play" : who(g.one, me) + " v " + who(g.two, me), value: gd(g.stake * 2n), tag: ["Open", "Playing", "Finished"][g.state], tone: g.state === 0 ? "good" : undefined, note: g.state === 2 ? (none(g.winner) ? "Draw" : who(g.winner, me) + " won") : many(g.moves, "move"),
      acts: [g.state === 0 && !same(g.one, me) && d.yours.length < 6 && { label: "Join for " + gd(g.stake), done: "You’re in. You go first", method: "joinGame", args: () => [g.id, g.stake], spend: g.stake }, g.state === 0 && same(g.one, me) && g.id !== game?.id && { label: "Cancel", done: "Game cancelled", method: "cancelGame", args: () => [g.id] }] })) },
  };
}`,
  safety: {
    access: `app.startGame(100 ether);
        expectRevert(guest, address(app), abi.encodeCall(app.cancelGame, (0)), "only the starter cancels");
        expectRevert(guest, address(app), abi.encodeCall(app.drop, (0, 3)), "no moves before someone joins");
        expectRevert(guest, address(app), abi.encodeCall(app.claimTime, (0)), "nothing to claim");`,
    action: "app.startGame(100 ether);", nested: "app.startGame(100 ether)", state: 'assertEq(app.held(), 100 ether, "one stake held");',
  },
  main: { act: "Start a game", done: "Game open. Send the link", fields: [["Each player puts in (G$)", "50"]] },
});

const noughtsCup = studioApp({
  day: 46, id: "noughts-cup", quest: "play", level: 3, name: "Noughts Cup",
  heading: "Four enter. One lifts it.", tagline: "Two semi finals and a final of noughts and crosses, with a prize for first and second.",
  mission: "Ship a knockout cup that runs itself.",
  icon: "Trophy", scenes: ["Cells"], contractName: "NoughtsCup",
  how: ["Open a cup and choose the entry. Four players fill it.", "The first and second to join play one semi final, the third and fourth play the other.", "A draw sends O through, because X gets to start.", "You have a day for each move, or your opponent goes through.", "The champion takes 70% of the entries and the runner-up takes 30%."],
  css: `.cup { width: min(420px, 100%); display: grid; gap: 14px; justify-items: center; } .cup .tree { width: 100%; display: grid; grid-template-columns: 1fr 1fr; gap: 8px; } .cup .tree > :last-child { grid-column: 1 / -1; width: 62%; justify-self: center; background: var(--accent); color: var(--on); }
.cup .tie { background: var(--panel); border-radius: 14px; padding: 9px 12px; font-size: .86rem; display: grid; gap: 2px; } .cup .tie b { font: 700 .95rem var(--display); } .cup .tie .out { opacity: .45; text-decoration: line-through; } .cup .cells { max-width: 210px !important; } .cup .cells button { font: 800 2rem var(--display); }`,
  solidity: studio("NoughtsCup", `
    error NotYourTurn();
    error SquareIsTaken();

    struct Tie { address x; address o; uint256 xs; uint256 os; uint256 moves; uint256 deadline; address winner; }
    struct Champion { address who; uint256 won; }
    struct Look { uint256 time; uint256 cups; uint256 entry; bool running; uint256 joined; address[4] players; Tie[3] ties; uint256 titles; Champion[] champions; }

    uint256 public cups;
    uint256 public entry;
    uint256 public joined;
    bool public running;
    address[4] private players;
    Tie[3] private ties;
    Champion[] private champions;
    mapping(address => uint256) public titlesOf;

    function openCup(uint256 entry_) external nonReentrant {
        if (running) revert NotOpenRightNow();
        if (entry_ == 0) revert CheckTheDetails();
        ++cups;
        (entry, running, joined) = (entry_, true, 0);
        delete players;
        delete ties;
        _enter();
    }

    function joinCup(uint256 entry_) external nonReentrant {
        if (!running || joined == 4) revert NotOpenRightNow();
        if (entry_ != entry) revert CheckTheDetails();
        for (uint256 i; i < joined; ++i) if (players[i] == _msgSender()) revert AlreadyDone();
        _enter();
    }

    function _enter() private {
        players[joined++] = _msgSender();
        if (joined == 4) {
            _start(ties[0], players[0], players[1]);
            _start(ties[1], players[2], players[3]);
        }
        _take(entry);
    }

    function leaveCup() external nonReentrant {
        if (!running || joined == 4) revert NotOpenRightNow();
        for (uint256 i; i < joined; ++i) {
            if (players[i] != _msgSender()) continue;
            players[i] = players[--joined];
            players[joined] = address(0);
            if (joined == 0) running = false;
            return _give(_msgSender(), entry);
        }
        revert NotForThisWallet();
    }

    function _start(Tie storage tie, address x, address o) private { (tie.x, tie.o, tie.deadline) = (x, o, block.timestamp + 1 days); }

    function place(uint256 at, uint256 square) external nonReentrant {
        Tie storage tie = _tie(at);
        bool isX = tie.moves % 2 == 0;
        if (_msgSender() != (isX ? tie.x : tie.o)) revert NotYourTurn();
        if (square > 8) revert CheckTheDetails();
        if ((tie.xs | tie.os) >> square & 1 == 1) revert SquareIsTaken();
        uint256 mine = (isX ? tie.xs : tie.os) | 1 << square;
        if (isX) tie.xs = mine; else tie.os = mine;
        ++tie.moves;
        tie.deadline = block.timestamp + 1 days;
        if (_line(mine)) _through(at, _msgSender());
        else if (tie.moves == 9) _through(at, tie.o);
    }

    /// Anyone may call time, so one player going quiet never freezes the cup.
    function callTime(uint256 at) external nonReentrant {
        Tie storage tie = _tie(at);
        if (block.timestamp <= tie.deadline) revert NotOpenRightNow();
        _through(at, tie.moves % 2 == 0 ? tie.o : tie.x);
    }

    function _tie(uint256 at) private view returns (Tie storage tie) {
        if (!running || at > 2 || ties[at].deadline == 0 || ties[at].winner != address(0)) revert NotOpenRightNow();
        return ties[at];
    }

    function _through(uint256 at, address winner) private {
        ties[at].winner = winner;
        if (at < 2) {
            if (ties[0].winner != address(0) && ties[1].winner != address(0)) _start(ties[2], ties[0].winner, ties[1].winner);
            return;
        }
        running = false;
        uint256 first = entry * 4 * 70 / 100;
        ++titlesOf[winner];
        champions.push(Champion(winner, first));
        _give(winner, first);
        _give(winner == ties[2].x ? ties[2].o : ties[2].x, entry * 4 - first);
    }

    function _line(uint256 b) private pure returns (bool) {
        return b & 7 == 7 || b & 56 == 56 || b & 448 == 448 || b & 73 == 73 || b & 146 == 146 || b & 292 == 292 || b & 273 == 273 || b & 84 == 84;
    }

    function look(address user) external view returns (Look memory v) {
        uint256 size = _min(champions.length, 8);
        v = Look(block.timestamp, cups, entry, running, joined, players, ties, titlesOf[user], new Champion[](size));
        for (uint256 i; i < size; ++i) v.champions[i] = champions[champions.length - 1 - i];
    }
`),
  code: `
const NOBODY = "0x" + "0".repeat(40) as Address;
const sample: Data = { time: T, cups: 12n, entry: G(100), running: true, joined: 4n, players: [P(1), P(2), P(3), P(4)], titles: 2n, ties: [
  { x: P(1), o: P(2), xs: 17n, os: 6n, moves: 4n, deadline: T + 50000n, winner: NOBODY }, { x: P(3), o: P(4), xs: 7n, os: 24n, moves: 5n, deadline: T, winner: P(3) }, { x: NOBODY, o: NOBODY, xs: 0n, os: 0n, moves: 0n, deadline: 0n, winner: NOBODY }], champions: [{ who: P(3), won: G(280) }, { who: P(1), won: G(560) }] };

function view({ d, me, now, go }: Ctx<Data>): View {
  const live = (i: number) => d.ties[i].deadline > 0n && none(d.ties[i].winner), mineIn = (i: number) => same(d.ties[i].x, me) || same(d.ties[i].o, me);
  const at = [2, 0, 1].find((i) => live(i) && mineIn(i)) ?? [2, 0, 1].find((i) => live(i)) ?? 2, tie = d.ties[at], full = d.joined === 4n, inCup = d.running && d.players.some((p) => same(p, me));
  const mover = tie.moves % 2n === 0n ? tie.x : tie.o, turn = d.running && live(at) && same(mover, me), late = d.running && live(at) && now > Number(tie.deadline), pot = d.entry * 4n;
  const seat = (p: string, i: number) => { const name = none(p) ? (i === 2 ? "Winner" : "Open seat") : who(p, me); return <span key={name + p} className={!none(d.ties[i].winner) && !same(d.ties[i].winner, p) ? "out" : ""}>{name}</span>; };
  const open: Act = { label: "Open a cup", done: "Cup open. Bring three more", method: "openCup", fields: [{ key: "entry", label: "Entry for each player (G$)", kind: "gd", hint: "100" }], args: (f) => [f.gd("entry")], spend: (f) => f.gd("entry") };
  return {
    scene: <div className="cup"><div className="tree">{["Semi final 1", "Semi final 2", "Final"].map((name, i) => <div className="tie" key={name}><b>{name}</b>{seat(full ? d.ties[i].x : i < 2 ? d.players[i * 2] : NOBODY, i)}{seat(full ? d.ties[i].o : i < 2 ? d.players[i * 2 + 1] : NOBODY, i)}</div>)}</div>
      <Cells cols={3} onPick={turn && !late ? (i) => go({ label: "Play this square", done: "Played", method: "place", args: () => [BigInt(at), BigInt(i)], quick: true }) : undefined} cells={Array.from({ length: 9 }, (_, i) => { const x = (tie.xs >> BigInt(i)) & 1n, o = (tie.os >> BigInt(i)) & 1n; return { name: "Square " + (i + 1) + (x ? ", X" : o ? ", O" : ", empty"), show: x ? "X" : o ? "O" : "", tone: x ? "on" as const : o ? "spark" as const : undefined, off: Boolean(x || o) }; })} /></div>,
    stats: [["Winner gets", gd(pot * 7n / 10n)], ["Players in", d.running ? d.joined + " of 4" : "0 of 4"], ["Your titles", String(d.titles)]],
    title: !d.running ? "Start the next cup" : !full ? (inCup ? "Waiting for players" : "A seat is open") : late ? "Time is up" : turn ? "Your move" : live(at) ? who(mover, me) + " to play" : "Next round soon",
    text: !d.running ? "Set the entry and take the first seat." : !full ? (4n - d.joined) + " more and the semi finals begin." : late ? "Anyone can call time and send the other player through." : live(at) ? "You are watching " + ["semi final 1", "semi final 2", "the final"][at] + ". " + left(tie.deadline, now) + " left on the clock." : "The other semi final is still being played.",
    acts: [!d.running && open, d.running && !full && !inCup && { label: "Take a seat for " + gd(d.entry), done: "You’re in the cup", method: "joinCup", args: () => [d.entry], spend: d.entry }, d.running && !full && inCup && { label: "Leave and get my G$ back", done: "Entry returned", method: "leaveCup" }, late && { label: "Call time", done: "Time called", method: "callTime", args: () => [BigInt(at)] }],
    list: { title: "Champions", empty: "No champion yet.", cards: d.champions.map((c, i) => ({ id: String(i), title: who(c.who, me), value: gd(c.won), tag: "Champion", tone: "good" })) },
  };
}`,
  safety: {
    access: `app.openCup(100 ether);
        expectRevert(guest, address(app), abi.encodeCall(app.leaveCup, ()), "a stranger has no seat to leave");
        expectRevert(guest, address(app), abi.encodeCall(app.place, (0, 4)), "no moves before four join");
        expectRevert(guest, address(app), abi.encodeCall(app.callTime, (0)), "no clock before four join");`,
    action: "app.openCup(100 ether);", nested: "app.joinCup(100 ether)", state: 'assertEq(app.joined(), 1, "one seat taken");',
  },
  main: { act: "Open a cup", done: "Cup open. Bring three more", fields: [["Entry for each player (G$)", "100"]] },
});

const threeLanes = studioApp({
  day: 47, id: "three-lanes", quest: "play", level: 3, name: "Three Lanes",
  heading: "Any NFT can fight.", tagline: "Bring the NFT you made last week, split ten power over three lanes, and outguess someone.",
  mission: "Ship an arena where people’s NFTs from other apps can fight.",
  icon: "Swords", contractName: "ThreeLanes", imports: 'import { encodePacked, keccak256, toHex, type Hex } from "viem";',
  how: ["Take a free fighter, or bring any NFT you own on Celo.", "Split 10 power over left, middle and right. Your split is sealed until the fight is on.", "Someone answers with their own split. Then you open yours.", "Win two lanes to win. If it’s level, the one who answered wins.", "Every fighter has one strong lane, worth one extra power.", "Open your split on the same phone, within a day, or the other side wins. No G$ is ever at stake."],
  css: `.arena { width: min(420px, 100%); display: grid; grid-template-columns: 1fr auto 1fr; gap: 8px; align-items: center; justify-items: center; } .arena .vs { font: 800 1.6rem var(--display); color: var(--link); } .fighter { width: 100%; max-width: 150px; } .art .fighter { width: 52px; }
.arena .lanes { grid-column: 1 / -1; width: 100%; display: grid; gap: 7px; } .arena .lane { display: grid; grid-template-columns: 1fr 74px 1fr; align-items: center; gap: 8px; text-align: center; font-weight: 700; } .arena .lane i { height: 16px; border-radius: 9px; background: var(--accent); justify-self: end; } .arena .lane i:last-child { justify-self: start; background: var(--spark); }`,
  solidity: studioNft("ThreeLanes", "Three Lanes Fighter", "LANES", `
    error SplitTenPower();
    error ThatIsNotWhatYouSealed();

    struct Fighter { address nft; uint256 id; }
    struct Fight { uint256 id; address one; Fighter red; bytes32 seal; address two; Fighter gold; uint8[3] redPower; uint8[3] goldPower; uint256 deadline; uint8 state; address winner; }
    struct Look { uint256 time; uint256 pages; uint256 fights; uint256 fighters; Fighter mine; bool ready; uint256 strong; uint256 wins; Fight[] list; }

    uint256 public bouts;
    Fight[] private fights;
    mapping(address => Fighter) private chosen;
    mapping(address => uint256) public winsOf;
    mapping(address => bool) public tookFree;

    function getFighter() external {
        if (tookFree[_msgSender()]) revert AlreadyDone();
        tookFree[_msgSender()] = true;
        _mint(_msgSender(), ++minted);
        chosen[_msgSender()] = Fighter(address(this), minted);
    }

    function bringFighter(address nft, uint256 id) external {
        chosen[_msgSender()] = Fighter(nft, id);
        _ready(_msgSender());
    }

    /// The NFT must still belong to the person fighting with it, every time.
    function _ready(address who) private view returns (Fighter memory mine) {
        mine = chosen[who];
        if (mine.nft == address(0) || ERC721(mine.nft).ownerOf(mine.id) != who) revert NotForThisWallet();
    }

    function strongLane(address nft, uint256 id) public pure returns (uint256) { return uint256(keccak256(abi.encode(nft, id))) % 3; }

    function sealFight(bytes32 seal) external {
        if (seal == 0) revert CheckTheDetails();
        Fight storage fight = fights.push();
        (fight.id, fight.one, fight.red, fight.seal) = (fights.length - 1, _msgSender(), _ready(_msgSender()), seal);
    }

    function answerFight(uint256 id, uint8[3] calldata power) external {
        if (id >= fights.length || fights[id].state != 0) revert NotOpenRightNow();
        Fight storage fight = fights[id];
        if (fight.one == _msgSender()) revert NotForThisWallet();
        _checkPower(power);
        fight.gold = _ready(_msgSender());
        (fight.two, fight.goldPower, fight.deadline, fight.state) = (_msgSender(), power, block.timestamp + 1 days, 1);
    }

    function openSeal(uint256 id, uint8[3] calldata power, bytes32 salt) external {
        if (id >= fights.length || fights[id].state != 1) revert NotOpenRightNow();
        Fight storage fight = fights[id];
        if (keccak256(abi.encodePacked(power[0], power[1], power[2], salt, fight.one)) != fight.seal) revert ThatIsNotWhatYouSealed();
        _checkPower(power);
        fight.redPower = power;
        uint256 red;
        uint256 gold;
        for (uint256 i; i < 3; ++i) {
            uint256 a = power[i] + (strongLane(fight.red.nft, fight.red.id) == i ? 1 : 0);
            uint256 b = fight.goldPower[i] + (strongLane(fight.gold.nft, fight.gold.id) == i ? 1 : 0);
            if (a > b) ++red; else if (b > a) ++gold;
        }
        _finish(fight, red > gold ? fight.one : fight.two);
    }

    /// Also how a person takes back a fight nobody answered.
    function callTime(uint256 id) external {
        if (id >= fights.length) revert NotOpenRightNow();
        Fight storage fight = fights[id];
        if (fight.state == 0 && fight.one == _msgSender()) { fight.state = 3; return; }
        if (fight.state != 1 || block.timestamp <= fight.deadline) revert NotOpenRightNow();
        _finish(fight, fight.two);
    }

    function _checkPower(uint8[3] calldata power) private pure { if (uint256(power[0]) + power[1] + power[2] != 10) revert SplitTenPower(); }

    function _finish(Fight storage fight, address winner) private {
        (fight.state, fight.winner) = (2, winner);
        ++winsOf[winner];
        ++bouts;
    }

    function tokenURI(uint256 id) public view override returns (string memory) {
        _requireOwned(id);
        return _art("Three Lanes", string.concat("Fighter ", id.toString()), "#7c2410", id);
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        (uint256 top, uint256 size) = _page(fights.length, back, 12);
        Fighter memory mine = chosen[user];
        bool ready;
        if (mine.nft != address(0)) try ERC721(mine.nft).ownerOf(mine.id) returns (address owner) { ready = owner == user; } catch {}
        v = Look(block.timestamp, _pages(fights.length, 12), bouts, minted, mine, ready, strongLane(mine.nft, mine.id), winsOf[user], new Fight[](size));
        for (uint256 i; i < size; ++i) v.list[i] = fights[top - 1 - i];
    }
`),
  code: `
const NOBODY = "0x" + "0".repeat(40) as Address, SEAL = "0x" + "1".repeat(64) as Hex;
const LANES = ["Left", "Middle", "Right"];
const sample: Data = { time: T, pages: 1n, fights: 73n, fighters: 41n, mine: { nft: P(7), id: 12n }, ready: true, strong: 1n, wins: 9n, list: [
  { id: 72n, one: P(1), red: { nft: P(7), id: 12n }, seal: SEAL, two: P(2), gold: { nft: P(8), id: 5n }, redPower: [3, 6, 1], goldPower: [4, 4, 2], deadline: T, state: 2, winner: P(2) }, { id: 71n, one: P(3), red: { nft: P(7), id: 31n }, seal: SEAL, two: NOBODY, gold: { nft: NOBODY, id: 0n }, redPower: [0, 0, 0], goldPower: [0, 0, 0], deadline: 0n, state: 0, winner: NOBODY }] };
const seedOf = (f: { nft: string; id: bigint }) => (parseInt(f.nft.slice(2, 8), 16) + Number(f.id % 1000n) * 7919) % 9973;
/** The sealed split stays on this phone until its owner opens it. */
const spot = (me: string, seal: string) => "three-lanes:" + address + ":" + me.toLowerCase() + ":" + seal;
const saved = (me: string, seal: string): { power: [number, number, number]; salt: Hex } | undefined => { try { return JSON.parse(localStorage.getItem(spot(me, seal)) ?? "") as never; } catch { return undefined; } };

/** Every NFT gets its own fighter, drawn from where it lives and its number. */
function Fighter({ seed, back }: { seed: number; back?: boolean }) {
  const hue = seed * 47 % 360, main = "hsl(" + hue + " 62% 46%)", dark = "hsl(" + hue + " 62% 26%)", kind = seed % 3;
  return <svg className="fighter" viewBox="0 0 150 170" role="img" aria-label="Fighter" style={{ transform: back ? "scaleX(-1)" : undefined }}><ellipse cx="75" cy="160" rx="46" ry="8" fill="#0002" />
    <path d="M50 118l-8 38h20l8-32zM100 118l8 38H88l-8-32z" fill={dark} /><path d="M42 74q33-20 66 0l-6 56H48z" fill={main} /><path d="M56 76h38l-8 22H64z" fill="var(--spark)" />
    <path d={kind === 1 ? "M108 80l30-26 6 8-28 34z" : "M108 78l24 22-6 12-24-16z"} fill={main} /><path d="M42 78l-20 26 10 8 18-20z" fill={main} />
    {kind === 0 && <path d="M124 104l16-68 7 2-13 70z" fill="#cfd6e4" stroke={dark} strokeWidth="2" />}{kind === 1 && <circle cx="140" cy="54" r="13" fill="var(--spark)" stroke={dark} strokeWidth="3" />}{kind === 2 && <path d="M112 88h30v26q-15 16-30 0z" fill="var(--spark)" stroke={dark} strokeWidth="3" />}
    <rect x="50" y="20" width="50" height="48" rx={8 + seed % 16} fill={main} stroke={dark} strokeWidth="4" /><path d="M56 42h38v11H56z" fill={dark} /><circle cx="67" cy="47" r="3.5" fill="#fff" /><circle cx="84" cy="47" r="3.5" fill="#fff" />
    {seed % 2 ? <path d="M54 24L42 4l22 16M96 24l12-20-22 16" fill="var(--spark)" stroke={dark} strokeWidth="2" /> : <path d="M75 20V4q20-4 24 12Q86 10 75 20" fill="var(--spark)" stroke={dark} strokeWidth="2" />}</svg>;
}

function view({ d, me, now }: Ctx<Data>): View {
  const mineSealed = d.list.find((f) => f.state === 1 && same(f.one, me)), last = mineSealed ?? d.list.find((f) => f.state === 2) ?? d.list[0], shown = last?.state === 2;
  const lanes = (f: { int: (k: string) => bigint }) => { const power = [0, 1, 2].map((i) => Number(f.int("lane" + i))) as [number, number, number]; if (power[0] + power[1] + power[2] !== 10) throw new Error("Your three numbers need to add up to 10."); return power; };
  const fields = LANES.map((label, i) => ({ key: "lane" + i, label: label + (Number(d.strong) === i ? " (your strong lane, +1)" : ""), kind: "number" as const, start: ["3", "4", "3"][i] }));
  const reveal = (f: Data["list"][number]): Act => ({ label: "Open my split", done: "The lanes are open", method: "openSeal", args: () => { const mine = saved(me, f.seal); if (!mine) throw new Error("You sealed this on another phone. Open it there."); return [f.id, mine.power, mine.salt]; } });
  const bring: Act = { label: "Bring another NFT", done: "Your NFT is ready to fight", method: "bringFighter", say: "On the NFT’s page, copy the address it lives at and its number.", fields: [{ key: "nft", label: "Where it lives (starts with 0x)", kind: "address" }, { key: "id", label: "Its number", kind: "number", hint: "1" }], args: (f) => [f.address("nft"), f.int("id")] };
  return {
    scene: <div className="arena"><Fighter seed={seedOf(last?.red ?? { nft: P(3), id: 1n })} /><span className="vs">VS</span><Fighter back seed={last && !none(last.two) ? seedOf(last.gold) : 4} />
      <div className="lanes">{LANES.map((name, i) => <div className="lane" key={name}><i style={{ width: (shown ? last.redPower[i] * 10 : 34) + "%", opacity: shown ? 1 : .25 }} /><span>{name}</span><i style={{ width: (last && last.state > 0 ? last.goldPower[i] * 10 : 34) + "%", opacity: last && last.state > 0 ? 1 : .25 }} /></div>)}</div></div>,
    stats: [["Fights", String(d.fights)], ["Free fighters", String(d.fighters)], ["You’ve won", String(d.wins)]],
    title: !d.ready ? "Get your fighter" : mineSealed ? "Open your split" : "You’re ready", text: !d.ready ? "Take a free one, or bring an NFT you made in another app." : mineSealed ? "They answered. Open yours before " + left(mineSealed.deadline, now) + " runs out." : "Seal a split and wait for an answer, or answer someone below. Your strong lane is " + LANES[Number(d.strong)].toLowerCase() + ".",
    acts: [!d.ready && { label: "Get a free fighter", done: "Your fighter is ready", method: "getFighter" },
      mineSealed && reveal(mineSealed),
      d.ready && !mineSealed && { label: "Seal a fight", done: "Sealed. Send the link", method: "sealFight", say: "Split 10 power. Nobody sees it until you open it on this phone.", fields, args: (f) => { const power = lanes(f), salt = toHex(crypto.getRandomValues(new Uint8Array(32))), seal = keccak256(encodePacked(["uint8", "uint8", "uint8", "bytes32", "address"], [...power, salt, me])); localStorage.setItem(spot(me, seal), JSON.stringify({ power, salt })); return [seal]; } }, bring],
    list: { title: "Fights", empty: "The arena is quiet. Seal the first fight.", cards: d.list.filter((f) => f.state !== 3).map((f) => ({ id: String(f.id), title: f.state ? who(f.one, me) + " v " + who(f.two, me) : who(f.one, me) + " is waiting", art: <Fighter seed={seedOf(f.red)} />, tag: ["Open", "Opening", "Done"][f.state], tone: f.state === 0 ? "good" : undefined, note: f.state === 2 ? who(f.winner, me) + " won" : f.state === 1 ? left(f.deadline, now) + " left" : "Split sealed",
      acts: [f.state === 0 && !same(f.one, me) && d.ready && { label: "Answer", done: "Answered. They open next", method: "answerFight", fields, args: (form) => [f.id, lanes(form)] }, f.state === 0 && same(f.one, me) && { label: "Take it back", done: "Fight taken back", method: "callTime", args: () => [f.id] }, f.state === 1 && same(f.one, me) && f.id !== mineSealed?.id && reveal(f), f.state === 1 && now > Number(f.deadline) && { label: "Call time", done: "Time called", method: "callTime", args: () => [f.id] }] })) },
  };
}`,
  safety: {
    setup: "app.getFighter();",
    access: `expectRevert(guest, address(app), abi.encodeCall(app.bringFighter, (address(app), 1)), "a stranger cannot fight with your NFT");
        expectRevert(guest, address(app), abi.encodeCall(app.sealFight, (bytes32(uint256(1)))), "no fighter, no fight");
        app.sealFight(bytes32(uint256(1)));
        expectRevert(guest, address(app), abi.encodeCall(app.callTime, (0)), "a stranger cannot stop a fight");`,
    action: "", nested: "", state: "app.sealFight(bytes32(uint256(1)));",
  },
  main: { act: "Get a free fighter", done: "Your fighter is ready" },
});

const quickFire = studioApp({
  day: 48, id: "quick-fire", quest: "play", level: 3, name: "Quick Fire",
  heading: "Know it? Tap it.", tagline: "Host a live quiz. Put up a prize, and everyone who gets it right shares it.",
  mission: "Ship a live quiz where the host can’t change the answer.",
  icon: "Zap", contractName: "QuickFire", imports: 'import { encodePacked, keccak256, toHex, type Hex } from "viem";',
  how: ["Anyone can host. Write a question, four answers and a prize.", "The right answer is sealed before anyone plays, so the host can’t change it.", "Everyone taps one answer before the clock runs out.", "The host opens the answer, and everyone who was right shares the prize.", "If the host doesn’t open it within a day, everyone who answered shares the prize."],
  css: `.quiz { width: min(420px, 100%); display: grid; gap: 12px; } .quiz .ask { background: var(--accent); color: var(--on); border-radius: 22px; padding: 20px; min-height: 104px; display: grid; align-content: center; font: 800 1.35rem/1.2 var(--display); overflow-wrap: anywhere; } .quiz .answers { display: grid; grid-template-columns: 1fr 1fr; gap: 9px; }
.quiz button { min-width: 0; min-height: 74px; border-radius: 18px; color: #17151c; font-weight: 750; padding: 10px; display: grid; align-content: center; overflow-wrap: anywhere; white-space: normal; } .quiz button small { font-weight: 600; } .quiz button:disabled { opacity: 1; cursor: default; } .quiz .c0 { background: #ffb3ba; } .quiz .c1 { background: #ffe08a; } .quiz .c2 { background: #a7e8bd; } .quiz .c3 { background: #a9d3ff; } .quiz .picked { outline: 4px solid var(--accent); outline-offset: -4px; } .quiz .wrong { opacity: .35 !important; }`,
  solidity: studio("QuickFire", `
    error ThatIsNotWhatYouSealed();

    struct Question { uint256 id; address host; string text; string[4] options; bytes32 seal; uint256 closes; uint256 prize; uint256[4] counts; uint256 answers; uint8 right; uint8 mine; bool collected; }
    struct Look { uint256 time; uint256 pages; uint256 asked; uint256 paid; uint256 points; Question[] list; }

    /// right: 0 to 3 once opened, 4 while sealed, 5 when the prize went back. mine: 0 for no answer, else the answer plus one.
    uint256 public paid;
    Question[] private questions;
    mapping(uint256 => mapping(address => uint8)) public picked;
    mapping(uint256 => mapping(address => bool)) public collected;
    mapping(address => uint256) public pointsOf;

    /// words: the question, then its four answers.
    function ask(string[5] calldata words, bytes32 seal, uint256 minutes_, uint256 prize) external nonReentrant {
        for (uint256 i; i < 5; ++i) _words(words[i]);
        if (seal == 0 || minutes_ == 0 || minutes_ > 10080) revert CheckTheDetails();
        Question storage q = questions.push();
        q.id = questions.length - 1;
        q.host = _msgSender();
        q.text = words[0];
        for (uint256 i; i < 4; ++i) q.options[i] = words[i + 1];
        (q.seal, q.closes, q.prize, q.right) = (seal, block.timestamp + minutes_ * 1 minutes, prize, 4);
        _take(prize);
    }

    function answer(uint256 id, uint8 choice) external {
        address me = _msgSender();
        if (id >= questions.length || block.timestamp >= questions[id].closes) revert NotOpenRightNow();
        if (choice > 3 || questions[id].host == me) revert CheckTheDetails();
        if (picked[id][me] != 0) revert AlreadyDone();
        picked[id][me] = choice + 1;
        ++questions[id].counts[choice];
        ++questions[id].answers;
    }

    function openAnswer(uint256 id, uint8 right, bytes32 salt) external {
        if (id >= questions.length || questions[id].right != 4) revert NotOpenRightNow();
        Question storage q = questions[id];
        if (block.timestamp < q.closes || block.timestamp >= q.closes + 1 days) revert NotOpenRightNow();
        if (right > 3 || keccak256(abi.encodePacked(right, salt, q.host)) != q.seal) revert ThatIsNotWhatYouSealed();
        q.right = right;
    }

    function collect(uint256 id) external nonReentrant {
        address me = _msgSender();
        uint256 out = shareOf(id, me);
        if (out == 0) revert NothingToCollect();
        collected[id][me] = true;
        ++pointsOf[me];
        paid += out;
        _give(me, out);
    }

    /// What a player can collect: a share for being right, or for playing when the host went quiet.
    function shareOf(uint256 id, address who) public view returns (uint256) {
        if (id >= questions.length || picked[id][who] == 0 || collected[id][who]) return 0;
        Question storage q = questions[id];
        if (q.right < 4) return picked[id][who] == q.right + 1 ? q.prize / q.counts[q.right] : 0;
        return q.right == 4 && block.timestamp >= q.closes + 1 days ? q.prize / q.answers : 0;
    }

    /// The host gets the prize back only when nobody can win it.
    function takeBack(uint256 id) external nonReentrant {
        if (id >= questions.length || questions[id].host != _msgSender()) revert NotForThisWallet();
        Question storage q = questions[id];
        bool nobody = q.right < 4 ? q.counts[q.right] == 0 : q.right == 4 && q.answers == 0 && block.timestamp >= q.closes;
        if (!nobody) revert NotOpenRightNow();
        q.right = 5;
        _give(q.host, q.prize);
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        (uint256 top, uint256 size) = _page(questions.length, back, 8);
        v = Look(block.timestamp, _pages(questions.length, 8), questions.length, paid, pointsOf[user], new Question[](size));
        for (uint256 i; i < size; ++i) {
            uint256 id = top - 1 - i;
            v.list[i] = questions[id];
            v.list[i].mine = picked[id][user];
            v.list[i].collected = collected[id][user];
        }
    }
`),
  code: `
const SEAL = "0x" + "1".repeat(64) as Hex;
const sample: Data = { time: T, pages: 1n, asked: 37n, paid: G(18200), points: 5n, list: [{ id: 36n, host: P(2), text: "Which city is called the Coal City?", options: ["Enugu", "Jos", "Kano", "Ibadan"], seal: SEAL, closes: T + 95n, prize: G(1000), counts: [6n, 2n, 0n, 1n], answers: 9n, right: 4, mine: 0, collected: false },
  { id: 35n, host: P(3), text: "What does CPU stand for?", options: ["Central processing unit", "Core power unit", "Computer pass unit", "Control print unit"], seal: SEAL, closes: T - 900n, prize: G(500), counts: [7n, 1n, 1n, 0n], answers: 9n, right: 0, mine: 1, collected: false }] };
/** The host's sealed answer stays on this phone until they open it. */
const spot = (me: string, seal: string) => "quick-fire:" + address + ":" + me.toLowerCase() + ":" + seal;
const saved = (me: string, seal: string): { right: number; salt: Hex } | undefined => { try { return JSON.parse(localStorage.getItem(spot(me, seal)) ?? "") as never; } catch { return undefined; } };

function view({ d, me, now, back, go }: Ctx<Data>): View {
  const q = d.list[0], open = q && now < Number(q.closes), host = q && same(q.host, me), opened = q && q.right < 4, quiet = q && q.right === 4 && now >= Number(q.closes) + DAY;
  const share = (x: Data["list"][number]) => x.collected || !x.mine ? 0n : x.right < 4 ? (x.mine === x.right + 1 ? x.prize / x.counts[x.right] : 0n) : x.right === 4 && now >= Number(x.closes) + DAY ? x.prize / x.answers : 0n;
  const ask: Act = { label: "Host a question", done: "It’s live. Send the link", method: "ask", say: "Your answer is sealed now and opened by you, on this phone, when the clock runs out.", fields: [{ key: "text", label: "What’s your question?", kind: "text", hint: "Which city is called the Coal City?" }, ...["A", "B", "C", "D"].map((x) => ({ key: x, label: "Answer " + x, kind: "text" as const })), { key: "right", label: "The right one is", kind: "pick", start: "0", options: [["0", "A"], ["1", "B"], ["2", "C"], ["3", "D"]] }, { key: "minutes", label: "Time to answer", kind: "pick", start: "10", options: [["2", "2 minutes"], ["10", "10 minutes"], ["60", "1 hour"], ["1440", "1 day"]] }, { key: "prize", label: "Prize (G$)", kind: "gd", hint: "500" }],
    args: (f) => { const right = Number(f.int("right")), salt = toHex(crypto.getRandomValues(new Uint8Array(32))), seal = keccak256(encodePacked(["uint8", "bytes32", "address"], [right, salt, me])); const out = [[f.text("text"), f.text("A"), f.text("B"), f.text("C"), f.text("D")], seal, f.int("minutes"), f.gd("prize")]; localStorage.setItem(spot(me, seal), JSON.stringify({ right, salt })); return out; }, spend: (f) => f.gd("prize") };
  const reveal = (x: Data["list"][number]): Act => ({ label: "Open the answer", done: "The answer is out", method: "openAnswer", args: () => { const mine = saved(me, x.seal); if (!mine) throw new Error("You sealed this on another phone. Open it there."); return [x.id, mine.right, mine.salt]; } });
  return {
    scene: <div className="quiz"><div className="ask">{q?.text ?? "Your question goes here"}</div><div className="answers">{(q?.options ?? ["Answer A", "Answer B", "Answer C", "Answer D"]).map((option, i) => <button key={i} type="button" className={"c" + i + (q?.mine === i + 1 ? " picked" : "") + (opened && q.right !== i ? " wrong" : "")} disabled={!open || host || Boolean(q?.mine)}
      onClick={() => go({ label: "Answer: " + option, done: "Locked in", method: "answer", args: () => [q.id, i], say: "You can’t change it after this." })}>{option}{opened && <small>{many(q.counts[i], "person", "people")}</small>}</button>)}</div></div>,
    stats: [["Prize", gd(q?.prize ?? 0n)], open ? ["Time left", left(q.closes, now)] : ["Answered", String(q?.answers ?? 0n)], ["Your wins", String(d.points)]],
    title: !q ? "Host the first question" : open ? (host ? "Your question is live" : q.mine ? "Locked in" : "Tap your answer") : opened ? "It was " + q.options[q.right] : q.right === 5 ? "Next question, please" : quiet ? "The host went quiet" : host ? "Time’s up. Open it" : "Waiting for the host",
    text: !q ? "Put up a prize and see who knows it." : open ? (host ? "Share the link while the clock runs." : many(q.answers, "person has", "people have") + " answered.") : opened ? many(q.counts[q.right], "person", "people") + " got it right." : quiet ? "Everyone who answered can collect a share." : "The answer opens any moment now.",
    acts: [q && share(q) > 0n && { label: "Collect " + gd(share(q)), done: "Prize collected", method: "collect", args: () => [q.id] }, q && host && !open && !opened && q.right === 4 && q.answers > 0n && !quiet && reveal(q), (!q || !open) && ask],
    list: { title: "Earlier questions", empty: "Questions you miss will show here.", cards: d.list.slice(back ? 0 : 1).map((x) => ({ id: String(x.id), title: x.text, value: gd(x.prize), tag: x.right < 4 ? x.options[x.right] : x.right === 5 ? "No winner" : "Sealed", tone: x.right < 4 ? "good" : undefined, note: many(x.answers, "answer"),
      acts: [share(x) > 0n && { label: "Collect " + gd(share(x)), done: "Prize collected", method: "collect", args: () => [x.id] }, same(x.host, me) && x.right === 4 && x.answers > 0n && now >= Number(x.closes) && now < Number(x.closes) + DAY && reveal(x), same(x.host, me) && now >= Number(x.closes) && ((x.right < 4 && !x.counts[x.right]) || (x.right === 4 && !x.answers)) && { label: "Take the prize back", done: "Prize returned", method: "takeBack", args: () => [x.id] }] })) },
    extra: q && host && !open && ((opened && !q.counts[q.right]) || (q.right === 4 && !q.answers)) && <section className="panel"><h2>Nobody won this one</h2><button type="button" className="second" onClick={() => go({ label: "Take the prize back", done: "Prize returned", method: "takeBack", args: () => [q.id] })}>Take the prize back</button></section>,
  };
}`,
  safety: {
    access: `app.ask(["Q", "A", "B", "C", "D"], bytes32(uint256(1)), 10, 100 ether);
        expectRevert(guest, address(app), abi.encodeCall(app.takeBack, (0)), "only the host takes a prize back");
        expectRevert(guest, address(app), abi.encodeCall(app.collect, (0)), "no share without an answer");
        expectRevert(guest, address(app), abi.encodeCall(app.openAnswer, (0, 1, bytes32(0))), "nobody opens it early");`,
    action: 'app.ask(["Q", "A", "B", "C", "D"], bytes32(uint256(1)), 10, 100 ether);', nested: 'app.ask(["Q", "A", "B", "C", "D"], bytes32(uint256(1)), 10, 100 ether)', state: 'assertEq(app.held(), 100 ether, "one prize held");',
  },
  main: { act: "Host a question", done: "It’s live. Send the link", fields: [["What’s your question?", "Which city is called the Coal City?"], ["Answer A", "Enugu"], ["Answer B", "Jos"], ["Answer C", "Kano"], ["Answer D", "Ibadan"], ["Prize (G$)", "500"]] },
});

const danfoDash = studioApp({
  day: 49, id: "danfo-dash", quest: "play", level: 2, name: "Danfo Dash",
  heading: "Jump the potholes.", tagline: "One tap to jump. Save your best run on Celo and buy shields to go further.",
  mission: "Ship an arcade game with a scoreboard that lasts.",
  icon: "BusFront", contractName: "DanfoDash", imports: 'import { useEffect, useRef, useState } from "react";',
  how: ["Tap, click or press space to jump. Tap again in the air for a second jump.", "It gets faster the further you go.", "Save your score to Celo. Only your best counts on the board.", "A shield gets you past one hit. Three cost 15 G$, and that goes to whoever runs this game.", "There’s no cash prize, so play for the name on the board."],
  css: `.road { width: 100%; max-width: 560px; position: relative; border-radius: 20px; overflow: hidden; background: #87ceeb; touch-action: manipulation; user-select: none; } .road canvas { width: 100%; display: block; aspect-ratio: 16/10; } .road .over { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 10px; background: #17151c99; color: #fff; text-align: center; padding: 12px; } .road .over b { font: 800 2rem/1 var(--display); } .road .over div { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }`,
  solidity: studio("DanfoDash", `
    error NotEnoughShields();

    struct Score { address who; uint256 best; }
    struct Look { uint256 time; uint256 runs; uint256 best; uint256 shields; uint256 takings; Score[] board; }

    uint256 public constant PACK = 15 ether;
    uint256 public runs;
    uint256 public takings;
    Score[] private board;
    /// Other apps may read this: anyone's best run in this game.
    mapping(address => uint256) public bestOf;
    mapping(address => uint256) public shieldsOf;

    function buyShields() external nonReentrant {
        shieldsOf[_msgSender()] += 3;
        takings += PACK;
        _take(PACK);
    }

    /// A score comes from the player's own phone, so it's for fun: nothing is ever paid out on it.
    function saveRun(uint256 score, uint256 used) external {
        address me = _msgSender();
        if (score == 0 || score > 100000) revert CheckTheDetails();
        if (used > shieldsOf[me]) revert NotEnoughShields();
        shieldsOf[me] -= used;
        ++runs;
        if (score <= bestOf[me]) return;
        bestOf[me] = score;
        uint256 at = board.length;
        for (uint256 i; i < board.length; ++i) if (board[i].who == me) at = i;
        if (at == board.length) {
            if (at < 10) board.push(Score(me, score));
            else if (score > board[9].best) at = 9;
            else return;
        }
        while (at != 0 && board[at - 1].best < score) { board[at] = board[at - 1]; --at; }
        board[at] = Score(me, score);
    }

    function collect() external onlyPublisher nonReentrant {
        uint256 out = takings;
        if (out == 0) revert NothingToCollect();
        takings = 0;
        _give(publisher, out);
    }

    function look(address user) external view returns (Look memory) {
        return Look(block.timestamp, runs, bestOf[user], shieldsOf[user], takings, board);
    }
`),
  code: `
const sample: Data = { time: T, runs: 640n, best: 482n, shields: 2n, takings: G(300), board: [{ who: P(2), best: 1240n }, { who: P(3), best: 910n }, { who: P(1), best: 482n }] };

function Road({ shields, save }: { shields: number; save: (score: number, used: number, after: () => void) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null), jump = useRef(() => {}), have = useRef(shields);
  const [run, setRun] = useState(0), [over, setOver] = useState<{ score: number; used: number }>();
  useEffect(() => { have.current = shields; }, [shields]);
  useEffect(() => {
    const el = canvas.current, g = el?.getContext("2d");
    if (!el || !g) return;
    const scale = Math.min(2, devicePixelRatio || 1);
    el.width = 640 * scale; el.height = 400 * scale; g.scale(scale, scale);
    let y = 0, up = 0, jumps = 0, far = 0, last = 0, used = 0, safe = 0, frame = 0, next = 520;
    let holes: { x: number; w: number; cone: boolean }[] = [];
    jump.current = () => { if (jumps < 2) { up = 640; jumps++; } };
    const box = (x: number, top: number, w: number, h: number, colour: string, r = 0) => { g.fillStyle = colour; g.beginPath(); g.roundRect(x, top, w, h, r); g.fill(); };
    const draw = () => {
      const sky = g.createLinearGradient(0, 0, 0, 290); sky.addColorStop(0, "#ffd9a0"); sky.addColorStop(1, "#ffefd2"); g.fillStyle = sky; g.fillRect(0, 0, 640, 400);
      g.fillStyle = "#ff9f43"; g.beginPath(); g.arc(500, 90, 38, 0, 7); g.fill();
      for (let i = 0; i < 12; i++) { const x = ((i * 90 - far * .25) % 1080 + 1080) % 1080 - 100; box(x, 290 - 70 - (i * 53) % 110, 72, 200, i % 2 ? "#e2a86b" : "#d4935a"); for (let k = 0; k < 3; k++) box(x + 12 + k * 18, 250 - (i * 7) % 20, 9, 12, "#fff2d8"); }
      box(0, 290, 640, 110, "#3a3540"); box(0, 290, 640, 8, "#8f8797");
      for (let i = 0; i < 9; i++) box(((i * 90 - far) % 810 + 810) % 810 - 90, 346, 46, 6, "#ffe9a8");
      for (const h of holes) h.cone ? (g.fillStyle = "#ff5a36", g.beginPath(), g.moveTo(h.x, 318), g.lineTo(h.x + h.w / 2, 268), g.lineTo(h.x + h.w, 318), g.fill(), box(h.x + h.w * .3, 294, h.w * .4, 7, "#fff")) : (g.fillStyle = "#17131b", g.beginPath(), g.ellipse(h.x + h.w / 2, 318, h.w / 2, 11, 0, 0, 7), g.fill());
      const top = 246 - y; if (safe > 0) { g.strokeStyle = "#36c5f0"; g.lineWidth = 5; g.beginPath(); g.ellipse(125, top + 32, 72, 52, 0, 0, 7); g.stroke(); }
      box(70, top, 112, 58, "#ffc800", 13); box(70, top + 34, 112, 6, "#17151c"); box(80, top + 9, 24, 19, "#dff4ff", 4); box(109, top + 9, 24, 19, "#dff4ff", 4); box(143, top + 9, 30, 19, "#dff4ff", 6); box(174, top + 42, 10, 8, "#fff", 3);
      for (const x of [94, 158]) { g.fillStyle = "#17151c"; g.beginPath(); g.arc(x, top + 60, 13, 0, 7); g.fill(); g.fillStyle = "#cfc8d6"; g.beginPath(); g.arc(x, top + 60, 5, 0, 7); g.fill(); }
      g.fillStyle = "#17151c"; g.font = "800 26px system-ui"; g.fillText(String(Math.floor(far / 20)), 20, 40); g.font = "600 15px system-ui"; g.fillText("Shields " + (have.current - used), 20, 62);
    };
    if (!run) { holes = [{ x: 330, w: 60, cone: false }, { x: 500, w: 34, cone: true }]; draw(); return; }
    const step = (at: number) => {
      const dt = Math.min(.034, (at - (last || at)) / 1000); last = at;
      const speed = 270 + Math.min(330, far / 45); far += speed * dt; safe -= dt;
      up -= 1750 * dt; y += up * dt; if (y <= 0) { y = 0; up = 0; jumps = 0; }
      next -= speed * dt; if (next < 0) { const cone = Math.random() > .55; holes.push({ x: 660, w: cone ? 34 : 50 + Math.random() * 40, cone }); next = 260 + Math.random() * 300; }
      holes = holes.filter((h) => (h.x -= speed * dt) > -100);
      const hit = safe <= 0 && holes.some((h) => h.x < (h.cone ? 172 : 160) && h.x + h.w > (h.cone ? 80 : 96) && y < (h.cone ? 42 : 7));
      if (hit && used < have.current) { used++; safe = 1.4; }
      draw();
      if (hit && safe <= 0) return setOver({ score: Math.max(1, Math.floor(far / 20)), used });
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    const key = (e: KeyboardEvent) => { if (e.code === "Space" && !(e.target as HTMLElement).closest("button,input,dialog,summary")) { e.preventDefault(); jump.current(); } };
    addEventListener("keydown", key);
    return () => { cancelAnimationFrame(frame); removeEventListener("keydown", key); };
  }, [run]);
  const play = () => { setOver(undefined); setRun((n) => n + 1); };
  return <div className="road" onPointerDown={() => run && !over && jump.current()}><canvas ref={canvas} role="img" aria-label="A yellow danfo on a road with potholes" />
    {(!run || over) && <div className="over"><b>{over ? over.score : "Ready?"}</b><span>{over ? "That’s how far you got." : "Tap anywhere to jump."}</span><div>{over && <button type="button" className="chip" onClick={() => save(over.score, over.used, () => { setOver(undefined); setRun(0); })}>Save my score</button>}<button type="button" className="chip" onClick={play}>{over ? "Go again" : "Play"}</button></div></div>}</div>;
}

function view({ d, me, boss, go }: Ctx<Data>): View {
  const place = d.board.findIndex((s) => same(s.who, me)) + 1;
  return {
    scene: <Road shields={Number(d.shields)} save={(score, used, after) => go({ label: "Save my score", done: score + " is on Celo", method: "saveRun", args: () => [BigInt(score), BigInt(used)], after })} />,
    stats: [["Your best", String(d.best)], ["Shields", String(d.shields)], ["Runs", String(d.runs)]],
    title: place ? "You’re number " + place : "Get on the board", text: place === 1 ? "Nobody has gone further. Yet." : d.board.length ? "The one to beat is " + d.board[0].best + "." : "The board is empty, so any score gets you to the top.",
    acts: [{ label: "Buy 3 shields", done: "Shields ready", method: "buyShields", spend: G(15) }, boss && d.takings > 0n && { label: "Collect " + gd(d.takings), done: "Takings collected", method: "collect" }],
    list: { title: "Best runs", empty: "Play and save a score to be first.", cards: d.board.map((s, i) => ({ id: s.who, title: i + 1 + ". " + who(s.who, me), value: String(s.best), bar: Number(s.best) / Number(d.board[0].best) })) },
  };
}`,
  safety: {
    access: `app.buyShields();
        expectRevert(guest, address(app), abi.encodeCall(app.collect, ()), "only the owner collects");
        expectRevert(guest, address(app), abi.encodeCall(app.saveRun, (10, 1)), "you cannot use shields you don't have");
        assertEq(app.shieldsOf(address(this)), 3, "three shields");`,
    action: "app.buyShields();", nested: "app.buyShields()", state: 'assertEq(app.takings(), 15 ether, "paid once");',
  },
  main: { act: "Buy 3 shields", done: "Shields ready" },
});

export const PLAY = [lightsOff, fiveToGo, fourUp, noughtsCup, threeLanes, quickFire, danfoDash];
