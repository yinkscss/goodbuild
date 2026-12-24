import { studio } from "./contracts";
import { studioApp } from "./studio-app";

const launchNight = studioApp({
  day: 50, id: "launch-night", quest: "move", level: 2, name: "Launch Night",
  heading: "Light a star. Wait for it.", tagline: "Friends fill the sky with sealed wishes, then everyone watches them open at the same moment.",
  mission: "Ship a launch page people want to come back to.",
  icon: "Sparkles", contractName: "LaunchNight",
  how: ["You name the launch and pick the night.", "Everyone gets one star and one wish.", "Wishes stay covered in the app until the clock hits zero.", "Send a spark to any star, sealed or open. 5 G$ goes straight to whoever lit it."],
  css: `.sky { width: min(440px, 100%); position: relative; border-radius: 22px; overflow: hidden; background: linear-gradient(#070a24, #232a6b 62%, #6a4a86); } .sky svg { display: block; width: 100%; } .sky .clock { position: absolute; inset: auto 0 14px; text-align: center; color: #fff; } .sky .clock b { display: block; font: 700 1.9rem var(--display); } .sky .star { animation: twinkle 3s ease-in-out infinite; }
@keyframes twinkle { 50% { opacity: .45; } }`,
  solidity: studio("LaunchNight", `
    struct Star { uint256 id; address who; string wish; uint8 colour; uint256 sparks; }
    struct Look { uint256 time; string title; uint256 opens; uint256 lit; uint256 sparks; uint256 mine; Star[] stars; }

    uint256 public constant SPARK = 5 ether;
    string public title;
    uint256 public opens;
    uint256 public sparks;
    Star[] private stars;
    mapping(address => uint256) public starOf;

    function setNight(string calldata title_, uint256 opens_) external onlyPublisher {
        _words(title_);
        if (opens != 0 && (block.timestamp >= opens || stars.length != 0)) revert AlreadyDone();
        if (opens_ <= block.timestamp || opens_ > block.timestamp + 90 days) revert CheckTheDetails();
        (title, opens) = (title_, opens_);
    }

    function lightStar(string calldata wish, uint8 colour) external {
        if (opens == 0 || block.timestamp >= opens) revert NotOpenRightNow();
        if (starOf[_msgSender()] != 0) revert AlreadyDone();
        if (colour > 4) revert CheckTheDetails();
        _words(wish);
        stars.push(Star(stars.length + 1, _msgSender(), wish, colour, 0));
        starOf[_msgSender()] = stars.length;
    }

    function sendSpark(uint256 id) external nonReentrant {
        if (id == 0 || id > stars.length || stars[id - 1].who == _msgSender()) revert CheckTheDetails();
        ++stars[id - 1].sparks;
        ++sparks;
        _take(SPARK);
        _give(stars[id - 1].who, SPARK);
    }

    function look(address user) external view returns (Look memory v) {
        uint256 size = _min(stars.length, 40);
        v = Look(block.timestamp, title, opens, stars.length, sparks, starOf[user], new Star[](size));
        for (uint256 i; i < size; ++i) v.stars[i] = stars[stars.length - 1 - i];
    }
`),
  code: `
const COLOURS = ["#ffe38f", "#ff9ec4", "#8fd8ff", "#b6f2b0", "#ffffff"];
const sample: Data = { time: T, title: "Our album drops", opens: T + 97000n, lit: 38n, sparks: 0n, mine: 0n, stars: Array.from({ length: 26 }, (_, i) => ({ id: BigInt(38 - i), who: P(i + 2), wish: "I hope it’s loud", colour: i % 5, sparks: 0n })) };

function view({ d, me, boss, now }: Ctx<Data>): View {
  const set = d.opens > 0n, open = set && now >= Number(d.opens);
  const plan: Act = { label: set ? "Change the night" : "Set the night", done: "The countdown is on", method: "setNight", fields: [{ key: "title", label: "What are you launching?", kind: "text", hint: "Our album drops" }, { key: "hours", label: "When", kind: "pick", start: "72", options: [["1", "In an hour"], ["24", "Tomorrow, this time"], ["72", "In 3 days"], ["168", "In a week"], ["720", "In 30 days"]] }], args: (f) => [f.text("title"), BigInt(now) + f.int("hours") * 3600n] };
  return {
    scene: <div className="sky"><svg viewBox="0 0 440 330" role="img" aria-label={d.lit + " stars in the sky"}>{Array.from({ length: 50 }, (_, i) => <circle key={"b" + i} cx={i * 97 % 440} cy={i * 61 % 230} r=".9" fill="#fff" opacity=".5" />)}
      {d.stars.map((s) => { const n = Number(s.id), x = 24 + n * 211 % 389, y = 22 + n * 101 % 173, r = 6 + Math.min(6, Number(s.sparks)); return <g className="star" key={n} style={{ animationDelay: n % 7 * .4 + "s" }} transform={"translate(" + x + " " + y + ")"}><circle r={r * 1.9} fill={COLOURS[s.colour]} opacity=".18" /><path d={"M0-" + r + "L" + r * .28 + "-" + r * .28 + " " + r + " 0 " + r * .28 + " " + r * .28 + " 0 " + r + "-" + r * .28 + " " + r * .28 + "-" + r + " 0-" + r * .28 + "-" + r * .28 + "z"} fill={COLOURS[s.colour]} />{d.mine === s.id && <circle r={r * 2.2} fill="none" stroke="#fff" strokeWidth="1.5" />}</g>; })}
      <path d="M0 262q60-40 120-14t110-10 90 12 120-20v100H0z" fill="#0b0e2b" />{open && [90, 220, 350].map((x, i) => <g key={x} stroke={COLOURS[i]} strokeWidth="3" strokeLinecap="round">{Array.from({ length: 10 }, (_, k) => { const a = k * Math.PI / 5; return <path key={k} d={"M" + (x + Math.cos(a) * 12) + " " + (86 + i * 22 + Math.sin(a) * 12) + "L" + (x + Math.cos(a) * 30) + " " + (86 + i * 22 + Math.sin(a) * 30)}><animate attributeName="opacity" values="0;1;0" dur="1.8s" begin={i * .5 + "s"} repeatCount="indefinite" /></path>; })}</g>)}</svg>
      <div className="clock"><b>{!set ? "Pick a night" : open ? "It’s live" : left(d.opens, now)}</b>{d.title || "The sky is waiting"}</div></div>,
    stats: [["Stars lit", String(d.lit)], ["Sparks sent", String(d.sparks)], ["Opens", set ? day(d.opens) : "Not set"]],
    title: !set ? (boss ? "Set your launch night" : "The night isn’t set yet") : open ? "Every wish is open" : d.mine ? "Your star is up there" : "Light your star",
    text: !set ? "Name it and pick when the wishes open." : open ? "Read them below, and send a spark to the ones you love." : d.mine ? "Bring a friend before the clock runs out. The one with a ring is yours." : "One star and one wish each. Nobody reads it here until the clock hits zero.",
    acts: [!set && boss && plan, set && !open && !d.mine && { label: "Light my star", done: "Your star is up", method: "lightStar", fields: [{ key: "wish", label: "Your wish", kind: "text", hint: "I hope it’s loud" }, { key: "colour", label: "Star colour", kind: "pick", start: "0", options: [["0", "Gold"], ["1", "Pink"], ["2", "Blue"], ["3", "Green"], ["4", "White"]] }], args: (f) => [f.text("wish"), Number(f.int("colour"))] }, set && !open && boss && d.lit === 0n && plan],
    list: { title: open ? "The wishes" : "In the sky", empty: "No stars yet. Light the first one.", cards: d.stars.slice(0, 20).map((s) => ({ id: String(s.id), title: open || d.mine === s.id ? s.wish : "Sealed wish", note: who(s.who, me), value: s.sparks ? many(s.sparks, "spark") : undefined, tag: open ? undefined : "Star " + s.id,
      acts: [!same(s.who, me) && { label: "Send a spark", done: "Spark sent", method: "sendSpark", args: () => [s.id], spend: G(5), say: "5 G$ goes straight to the person who lit this star." }] })) },
  };
}`,
  safety: {
    setup: `app.setNight("Album", block.timestamp + 1 hours);
        guest.exec(address(app), abi.encodeCall(app.lightStar, ("Loud", 1)));`,
    access: `expectRevert(guest, address(app), abi.encodeCall(app.setNight, ("Mine", block.timestamp + 1 days)), "only the host sets the night");
        expectRevert(guest, address(app), abi.encodeCall(app.sendSpark, (1)), "no sparks to yourself");
        assertEq(app.held(), 0, "nothing is kept here");`,
    action: "app.sendSpark(1);", nested: "app.sendSpark(1)", state: `assertEq(app.sparks(), 1, "one spark");
        assertEq(gd.balanceOf(address(guest)), 10005 ether, "the writer got it");`,
  },
  main: { act: "Set the night", done: "The countdown is on", fields: [["What are you launching?", "Our album drops"]] },
});

const beatBank = studioApp({
  day: 51, id: "beat-bank", quest: "move", level: 3, name: "Beat Bank",
  heading: "Four hands. One beat.", tagline: "Lay one track each on a shared drum machine, then earn together when people love it.",
  mission: "Ship a beat maker friends finish together.",
  icon: "Music", contractName: "BeatBank", imports: 'import { useEffect, useRef, useState } from "react";',
  how: ["Every beat has four tracks of 16 steps: kick, clap, hat and keys.", "Fill an open track, listen, then lay it down. You can lay two at most.", "When all four are in, the beat is finished and saved for good.", "Anyone can support a finished beat. The G$ is split equally between the four tracks."],
  css: `.pad { width: min(470px, 100%); background: #1b1024; border-radius: 22px; padding: 14px; display: grid; gap: 9px; color: #fff; } .pad .row { display: grid; grid-template-columns: 44px 1fr; gap: 7px; align-items: center; font-size: .8rem; } .pad .steps { display: grid; grid-template-columns: repeat(16, 1fr); gap: 3px; }
.pad .steps button { min-width: 0; min-height: 34px; padding: 0; border: 0; border-radius: 5px; background: #3b2a49; } .pad .steps button:nth-child(4n+1) { background: #4d3a5d; } .pad .steps .hit { background: var(--c) !important; } .pad .steps .at { outline: 2px solid #fff; } .pad .steps button:disabled { opacity: 1; cursor: default; } .pad .bar2 { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; } .pad .bar2 b { overflow-wrap: anywhere; }
@media (max-width: 480px) { .pad { padding: 10px; } .pad .row { grid-template-columns: 1fr; gap: 3px; } }`,
  solidity: studio("BeatBank", `
    error ThatTrackIsTaken();
    error LeaveSomeForOthers();

    struct Song { uint256 id; string name; uint16[4] tracks; address[4] makers; uint256 laid; uint256 loved; }
    struct Look { uint256 time; uint256 pages; uint256 songs; uint256 finished; uint256 loved; uint256 earned; Song[] list; }

    Song[] private songs;
    uint256 public finished;
    uint256 public loved;
    mapping(address => uint256) public earned;

    function startBeat(string calldata name, uint8 track, uint16 pattern) external {
        _words(name);
        if (songs.length != 0 && songs[songs.length - 1].laid < 4) revert NotOpenRightNow();
        Song storage song = songs.push();
        (song.id, song.name) = (songs.length - 1, name);
        _lay(song, track, pattern);
    }

    function layTrack(uint256 id, uint8 track, uint16 pattern) external {
        if (id >= songs.length) revert CheckTheDetails();
        _lay(songs[id], track, pattern);
    }

    function _lay(Song storage song, uint8 track, uint16 pattern) private {
        if (track > 3 || pattern == 0) revert CheckTheDetails();
        if (song.makers[track] != address(0)) revert ThatTrackIsTaken();
        uint256 mine;
        for (uint256 i; i < 4; ++i) if (song.makers[i] == _msgSender()) ++mine;
        if (mine == 2) revert LeaveSomeForOthers();
        song.makers[track] = _msgSender();
        song.tracks[track] = pattern;
        if (++song.laid == 4) ++finished;
    }

    function support(uint256 id, uint256 amount) external nonReentrant {
        if (id >= songs.length || songs[id].laid < 4) revert NotOpenRightNow();
        if (amount < 1 ether) revert CheckTheDetails();
        for (uint256 i; i < 4; ++i) earned[songs[id].makers[i]] += amount / 4;
        earned[songs[id].makers[0]] += amount % 4;
        songs[id].loved += amount;
        loved += amount;
        _take(amount);
    }

    function collect() external nonReentrant {
        uint256 out = earned[_msgSender()];
        if (out == 0) revert NothingToCollect();
        earned[_msgSender()] = 0;
        _give(_msgSender(), out);
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        (uint256 top, uint256 size) = _page(songs.length, back, 8);
        v = Look(block.timestamp, _pages(songs.length, 8), songs.length, finished, loved, earned[user], new Song[](size));
        for (uint256 i; i < size; ++i) v.list[i] = songs[top - 1 - i];
    }
`),
  code: `
const NOBODY = "0x" + "0".repeat(40) as Address, TRACKS = ["Kick", "Clap", "Hat", "Keys"], COLOURS = ["#ff6b8b", "#ffd166", "#4ff0d0", "#8fa8ff"];
const sample: Data = { time: T, pages: 1n, songs: 14n, finished: 13n, loved: G(2600), earned: G(45), list: [
  { id: 13n, name: "Third floor bounce", tracks: [0x1111, 0x1010, 0, 0x2492], makers: [P(1), P(2), NOBODY, P(3)], laid: 3n, loved: 0n }, { id: 12n, name: "Exam week", tracks: [0x0911, 0x1010, 0x5555, 0x8124], makers: [P(1), P(4), P(5), P(6)], laid: 4n, loved: G(420) }] };
type Song = Data["list"][number];

let sound: AudioContext | undefined;
/** One hit, made in the browser: no sound files to download. */
function hit(track: number, step: number, at: number) {
  if (!sound) return;
  const gain = sound.createGain(); gain.connect(sound.destination);
  if (track === 1 || track === 2) {
    const long = track === 1 ? .16 : .05, buffer = sound.createBuffer(1, sound.sampleRate * long, sound.sampleRate), data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = sound.createBufferSource(), filter = sound.createBiquadFilter(); noise.buffer = buffer; filter.type = track === 1 ? "bandpass" : "highpass"; filter.frequency.value = track === 1 ? 1700 : 7500;
    gain.gain.setValueAtTime(track === 1 ? .5 : .22, at); gain.gain.exponentialRampToValueAtTime(.001, at + long); noise.connect(filter).connect(gain); noise.start(at); return;
  }
  const osc = sound.createOscillator(), long = track ? .24 : .3; osc.type = track ? "triangle" : "sine";
  osc.frequency.setValueAtTime(track ? [220, 261.6, 329.6, 392, 440, 392, 329.6, 261.6][step % 8] : 150, at); if (!track) osc.frequency.exponentialRampToValueAtTime(42, at + .16);
  gain.gain.setValueAtTime(track ? .22 : .8, at); gain.gain.exponentialRampToValueAtTime(.001, at + long); osc.connect(gain); osc.start(at); osc.stop(at + long);
}

/** Plays four patterns on a loop until it's stopped, and says which step it's on. */
function useBeat(tracks: number[]) {
  const [at, setAt] = useState(-1), [on, setOn] = useState(false), live = useRef(tracks);
  useEffect(() => { live.current = tracks; });
  useEffect(() => {
    if (!on || !sound) return;
    let step = 0, next = sound.currentTime + .08;
    const timer = setInterval(() => { while (sound && next < sound.currentTime + .15) { for (let t = 0; t < 4; t++) if ((live.current[t] >> step) & 1) hit(t, step, next); setAt(step); step = (step + 1) % 16; next += .125; } }, 40);
    return () => { clearInterval(timer); setAt(-1); };
  }, [on]);
  return { at, on, toggle: () => { sound ??= new AudioContext(); void sound.resume(); setOn(!on); } };
}
const Listen = ({ song }: { song: Song }) => { const { on, toggle } = useBeat([...song.tracks]); return <button type="button" className="chip" aria-label={(on ? "Stop " : "Play ") + song.name} onClick={toggle}>{on ? "Stop" : "Play"}</button>; };

function Pad({ song, lay }: { song?: Song; lay: (track: number, pattern: number) => void }) {
  const [mine, setMine] = useState<{ track: number; pattern: number }>();
  const pattern = (t: number) => song && !none(song.makers[t]) ? song.tracks[t] : mine?.track === t ? mine.pattern : 0;
  const { at, on, toggle } = useBeat([0, 1, 2, 3].map(pattern));
  return <div className="pad"><div className="bar2"><b>{song?.name ?? "A new beat"}</b><button type="button" className="chip" onClick={toggle}>{on ? "Stop" : "Play"}</button></div>
    {TRACKS.map((name, t) => { const taken = song && !none(song.makers[t]); return <div className="row" key={name} style={{ "--c": COLOURS[t] } as React.CSSProperties}><span>{name}{taken ? "" : " (open)"}</span><div className="steps">{Array.from({ length: 16 }, (_, i) => <button key={i} type="button" disabled={taken} aria-pressed={Boolean((pattern(t) >> i) & 1)} aria-label={name + " step " + (i + 1)} className={((pattern(t) >> i) & 1 ? "hit" : "") + (at === i ? " at" : "")}
      onClick={() => setMine({ track: t, pattern: (mine?.track === t ? mine.pattern : 0) ^ (1 << i) })} />)}</div></div>; })}
    {mine && mine.pattern > 0 && (!song || none(song.makers[mine.track])) && <button type="button" className="first" onClick={() => lay(mine.track, mine.pattern)}>Lay down my {TRACKS[mine.track].toLowerCase()}</button>}</div>;
}

function view({ d, me, go }: Ctx<Data>): View {
  const now = d.list[0], building = now && now.laid < 4n ? now : undefined, mine = building?.makers.filter((m) => same(m, me)).length ?? 0;
  const lay = (track: number, pattern: number) => go(building ? { label: "Lay down my " + TRACKS[track].toLowerCase(), done: "It’s in the beat", method: "layTrack", args: () => [building.id, track, pattern] }
    : { label: "Start this beat", done: "Beat started. Pass it on", method: "startBeat", fields: [{ key: "name", label: "Name the beat", kind: "text", hint: "Third floor bounce" }], args: (f) => [f.text("name"), track, pattern] });
  return {
    scene: <Pad key={String(building?.id ?? "new" + d.songs)} song={building} lay={lay} />,
    stats: [["Beats finished", String(d.finished)], ["Support", gd(d.loved)], ["Yours to collect", gd(d.earned)]],
    title: !building ? "Start a new beat" : mine === 2 ? "You’ve laid two. Pass it on" : many(4n - building.laid, "track") + " to go",
    text: !building ? "Tap some steps on any track, press play, then lay it down. Or start with a classic kick." : mine === 2 ? "Send the link so friends can finish it." : "Fill an open track and press play to hear it with the others.",
    acts: [d.earned > 0n && { label: "Collect " + gd(d.earned), done: "Your share is in your wallet", method: "collect" }, !building && { label: "Start with a kick", done: "Beat started. Pass it on", method: "startBeat", fields: [{ key: "name", label: "Name the beat", kind: "text", hint: "Third floor bounce" }], args: (f) => [f.text("name"), 0, 0x1111] }],
    list: { title: "Finished beats", empty: "No finished beats yet. Yours could be first.", cards: d.list.filter((s) => s.laid === 4n).map((s) => ({ id: String(s.id), title: s.name, value: gd(s.loved), more: <Listen song={s} />, note: "by " + [...new Set(s.makers.map((m) => who(m, me)))].join(", "),
      acts: [{ label: "Support it", done: "Split between the makers", method: "support", fields: [{ key: "amount", label: "Amount (G$)", kind: "gd", hint: "20" }], args: (f) => [s.id, f.gd("amount")], spend: (f) => f.gd("amount") }] })) },
  };
}`,
  safety: {
    setup: `app.startBeat("Bounce", 0, 1);
        app.layTrack(0, 1, 1);
        guest.exec(address(app), abi.encodeCall(app.layTrack, (0, 2, 1)));
        guest.exec(address(app), abi.encodeCall(app.layTrack, (0, 3, 1)));`,
    access: `app.support(0, 100 ether);
        expectRevert(another, address(app), abi.encodeCall(app.collect, ()), "a stranger has no share");
        expectRevert(another, address(app), abi.encodeCall(app.layTrack, (0, 0, 7)), "nobody changes a laid track");
        assertEq(app.earned(address(guest)), 50 ether, "two tracks, half the support");`,
    action: "app.support(0, 100 ether);", nested: "app.support(0, 100 ether)", state: 'assertEq(app.loved(), 100 ether, "supported once");',
  },
  main: { act: "Start with a kick", done: "Beat started. Pass it on", fields: [["Name the beat", "Third floor bounce"]] },
});

const bossBash = studioApp({
  day: 52, id: "boss-bash", quest: "move", level: 3, name: "Boss Bash",
  heading: "Hit it. Together.", tagline: "Two teams, one monster. Bring it down before time runs out and share the loot.",
  mission: "Ship a team fight that feels great to tap.",
  icon: "Hammer", contractName: "BossBash",
  how: ["Wake a boss and choose how tough it is.", "Join Red or Gold. A normal hit is free, one every hour.", "A heavy hit does ten times the damage. It adds 5 G$ to the loot.", "Beat it in time and the loot is shared: 60% to the team that hit hardest, 40% to the other, by how much each person hit.", "If the boss survives, everyone who put G$ in gets it back."],
  css: `.boss { width: min(400px, 100%); display: grid; gap: 10px; justify-items: center; } .boss svg { width: 260px; max-width: 100%; animation: hurt .5s; } .boss .hp { width: 100%; height: 22px; border-radius: 99px; background: var(--panel); overflow: hidden; position: relative; } .boss .hp i { position: absolute; inset: 0 auto 0 0; background: var(--accent); transition: width .5s; }
.boss .teams { width: 100%; display: grid; grid-template-columns: 1fr 1fr; gap: 8px; } .boss .teams span { border-radius: 13px; padding: 8px 12px; font-weight: 750; display: flex; justify-content: space-between; } .boss .teams > :first-child { background: #ff6b6b; color: #17151c; } .boss .teams > :last-child { background: var(--spark); color: #17151c; }
@keyframes hurt { 15% { transform: translateX(-12px) rotate(-5deg) scale(.96); filter: brightness(1.7); } 45% { transform: translateX(10px) rotate(4deg); } 70% { transform: translateX(-5px); } }`,
  solidity: studio("BossBash", `
    error CatchYourBreath();
    error StayOnYourTeam();

    struct Boss { uint256 id; string name; uint256 health; uint256 damage; uint256 loot; uint256 ends; uint256[2] teams; }
    struct Look { uint256 time; uint256 pages; Boss boss; bool beaten; uint256 bosses; uint256 fallen; uint256 team; uint256 mine; uint256 rested; Old[] old; }
    struct Old { uint256 id; string name; bool beaten; uint256 loot; uint256 owed; }

    uint256 public constant HEAVY = 5 ether;
    uint256 public fallen;
    Boss[] private bosses;
    mapping(uint256 => mapping(address => uint256)) public teamOf;
    mapping(uint256 => mapping(address => uint256)) public damageOf;
    mapping(uint256 => mapping(address => uint256)) public paidIn;
    mapping(uint256 => mapping(address => bool)) public collected;
    mapping(address => uint256) public rested;

    function wakeBoss(string calldata name, uint256 health, uint256 days_) external {
        _words(name);
        if (bosses.length != 0 && _alive(bosses[bosses.length - 1])) revert NotOpenRightNow();
        if (health < 20 || health > 100000 || days_ == 0 || days_ > 30) revert CheckTheDetails();
        Boss storage boss = bosses.push();
        (boss.id, boss.name, boss.health, boss.ends) = (bosses.length - 1, name, health, block.timestamp + days_ * 1 days);
    }

    function _alive(Boss storage boss) private view returns (bool) { return boss.damage < boss.health && block.timestamp < boss.ends; }

    function _hit(uint256 id, uint256 team, uint256 power) private {
        if (id >= bosses.length || !_alive(bosses[id])) revert NotOpenRightNow();
        if (team != 1 && team != 2) revert CheckTheDetails();
        address me = _msgSender();
        if (teamOf[id][me] == 0) teamOf[id][me] = team;
        else if (teamOf[id][me] != team) revert StayOnYourTeam();
        Boss storage boss = bosses[id];
        power = _min(power, boss.health - boss.damage);
        boss.damage += power;
        boss.teams[team - 1] += power;
        damageOf[id][me] += power;
        if (boss.damage == boss.health) ++fallen;
    }

    function hit(uint256 id, uint256 team) external {
        if (block.timestamp < rested[_msgSender()]) revert CatchYourBreath();
        rested[_msgSender()] = block.timestamp + 1 hours;
        _hit(id, team, 1);
    }

    function heavyHit(uint256 id, uint256 team) external nonReentrant {
        _hit(id, team, 10);
        _addLoot(id, HEAVY);
    }

    function addLoot(uint256 id, uint256 amount) external nonReentrant {
        if (id >= bosses.length || !_alive(bosses[id])) revert NotOpenRightNow();
        _addLoot(id, amount);
    }

    function _addLoot(uint256 id, uint256 amount) private {
        bosses[id].loot += amount;
        paidIn[id][_msgSender()] += amount;
        _take(amount);
    }

    function owedTo(uint256 id, address who) public view returns (uint256) {
        if (id >= bosses.length || collected[id][who] || _alive(bosses[id])) return 0;
        Boss storage boss = bosses[id];
        if (boss.damage < boss.health) return paidIn[id][who];
        uint256 team = teamOf[id][who];
        if (team == 0) return 0;
        uint256 mine = boss.teams[team - 1];
        uint256 other = boss.teams[2 - team];
        uint256 share = other == 0 ? 100 : mine > other || (mine == other && team == 1) ? 60 : 40;
        return boss.loot * share * damageOf[id][who] / (100 * mine);
    }

    function collect(uint256 id) external nonReentrant {
        uint256 out = owedTo(id, _msgSender());
        if (out == 0) revert NothingToCollect();
        collected[id][_msgSender()] = true;
        _give(_msgSender(), out);
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        v.time = block.timestamp;
        v.bosses = bosses.length;
        v.fallen = fallen;
        v.rested = rested[user];
        (uint256 top, uint256 size) = _page(bosses.length, back, 8);
        v.pages = _pages(bosses.length, 8);
        v.old = new Old[](size);
        if (bosses.length == 0) return v;
        uint256 last = bosses.length - 1;
        v.boss = bosses[last];
        v.beaten = v.boss.damage == v.boss.health;
        v.team = teamOf[last][user];
        v.mine = damageOf[last][user];
        for (uint256 i; i < size; ++i) {
            Boss storage boss = bosses[top - 1 - i];
            v.old[i] = Old(boss.id, boss.name, boss.damage == boss.health, boss.loot, owedTo(boss.id, user));
        }
    }
`),
  code: `
const sample: Data = { time: T, pages: 1n, boss: { id: 6n, name: "Mr Deadline", health: 200n, damage: 131n, loot: G(850), ends: T + 98000n, teams: [74n, 57n] }, beaten: false, bosses: 7n, fallen: 5n, team: 1n, mine: 22n, rested: 0n, old: [{ id: 6n, name: "Mr Deadline", beaten: false, loot: G(850), owed: 0n }, { id: 5n, name: "The Generator", beaten: true, loot: G(1200), owed: G(96) }] };

/** Every boss is drawn from its number, and looks worse the harder it's been hit. */
function Monster({ id, hurt, down }: { id: number; hurt: number; down: boolean }) {
  const skin = ["#7ad17a", "#a78bfa", "#ff9f5a", "#5ec8e5", "#f27aa8"][id % 5], eyes = 1 + id % 3;
  return <svg viewBox="0 0 260 220" role="img" aria-label={down ? "The boss is down" : "The boss"}><ellipse cx="130" cy="206" rx="88" ry="11" fill="#0002" /><g transform={down ? "rotate(88 130 150)" : undefined}>
    <path d="M58 78L38 26l42 30zM202 78l20-52-42 30z" fill="#fff" stroke="#17151c" strokeWidth="4" strokeLinejoin="round" /><path d="M46 132Q42 44 130 44t84 88q4 66-22 72-14-22-30 0-16-24-32 0-16-24-32 0-16-22-30 0-26-6-22-72z" fill={skin} stroke="#17151c" strokeWidth="5" strokeLinejoin="round" />
    {Array.from({ length: eyes }, (_, i) => { const x = 130 + (i - (eyes - 1) / 2) * 44; return down ? <path key={i} d={"M" + (x - 11) + " 92l22 22m0-22l-22 22"} stroke="#17151c" strokeWidth="6" strokeLinecap="round" /> : <g key={i}><circle cx={x} cy="103" r="19" fill="#fff" stroke="#17151c" strokeWidth="4" /><circle cx={x} cy="107" r="8" fill="#17151c" /><path d={"M" + (x - 19) + " 84l38 9"} stroke="#17151c" strokeWidth="6" strokeLinecap="round" /></g>; })}
    <path d={hurt > .6 ? "M96 158q34-22 68 0" : "M88 142h84q-6 34-42 34t-42-34z"} fill={hurt > .6 ? "none" : "#17151c"} stroke="#17151c" strokeWidth="5" />{hurt <= .6 && <path d="M98 144l8 12 8-12zM146 144l8 12 8-12z" fill="#fff" />}
    {hurt > .3 && <g transform="rotate(28 182 72)"><rect x="162" y="66" width="42" height="13" rx="6" fill="#ffe3c2" stroke="#17151c" strokeWidth="2" /></g>}{hurt > .6 && <path d="M62 128l14 9-9 11 15 9" fill="none" stroke="#17151c" strokeWidth="4" />}</g></svg>;
}

function view({ d, now }: Ctx<Data>): View {
  const b = d.boss, some = d.bosses > 0n, alive = some && !d.beaten && now < Number(b.ends), part = some ? Number(b.damage) / Number(b.health) : 0, tired = now < Number(d.rested);
  const swing = (team: number, heavy: boolean, label: string): Act => ({ label, done: heavy ? "Boom. Ten damage" : "Nice hit", method: heavy ? "heavyHit" : "hit", args: () => [b.id, BigInt(team)], quick: !heavy, spend: heavy ? G(5) : undefined, say: heavy ? "Your 5 G$ goes in the loot. If the boss survives, you get it back." : undefined });
  const wake: Act = { label: "Wake a boss", done: "It’s awake. Call your team", method: "wakeBoss", fields: [{ key: "name", label: "Name the boss", kind: "text", hint: "Mr Deadline" }, { key: "health", label: "How tough", kind: "pick", start: "60", options: [["60", "Easy, 60 health"], ["200", "Hard, 200 health"], ["1000", "Whole campus, 1,000 health"]] }, { key: "days", label: "Time to beat it", kind: "pick", start: "3", options: [["1", "1 day"], ["3", "3 days"], ["7", "1 week"]] }], args: (f) => [f.text("name"), f.int("health"), f.int("days")] };
  const loot: Act = { label: "Add to the loot", done: "Loot added", method: "addLoot", fields: [{ key: "amount", label: "Amount (G$)", kind: "gd", hint: "100" }], args: (f) => [b.id, f.gd("amount")], spend: (f) => f.gd("amount") };
  return {
    scene: <div className="boss"><Monster key={String(b.damage)} id={Number(b.id)} hurt={part} down={d.beaten} /><div className="hp"><i style={{ width: some ? (1 - part) * 100 + "%" : "100%" }} /></div><b>{some ? (b.health - b.damage) + " of " + b.health + " health" : "Fast asleep"}</b><div className="teams"><span>Red <b>{String(b.teams[0])}</b></span><span>Gold <b>{String(b.teams[1])}</b></span></div></div>,
    stats: [["Loot", gd(b.loot)], ["Bosses beaten", String(d.fallen)], alive ? ["Time left", left(b.ends, now)] : ["Your damage", String(d.mine)]],
    title: !some ? "Wake the first boss" : alive ? (!d.team ? "Pick your team" : b.name) : d.beaten ? b.name + " is down" : b.name + " got away",
    text: !some ? "Name it, choose how tough it is, then call your friends." : alive ? (!d.team ? "Your first hit puts you on a team until this boss is done." : "You’ve done " + d.mine + " damage. " + (tired ? "Your next free hit is in " + left(d.rested, now) + "." : "Your free hit is ready.")) : d.beaten ? "Collect your share below, then wake the next one." : "Everyone who put G$ in can take it back below.",
    acts: !alive ? [wake] : !d.team ? [swing(1, false, "Hit for Red"), swing(2, false, "Hit for Gold")] : [!tired && swing(Number(d.team), false, "Hit it, free"), swing(Number(d.team), true, "Heavy hit, 5 G$"), loot],
    list: { title: "Boss book", empty: "No bosses yet.", cards: d.old.map((o) => ({ o, i: o.id !== b.id })).map(({ o, i }) => ({ id: String(o.id), title: o.name, value: gd(o.loot), tag: o.beaten ? "Beaten" : i || !alive ? "Got away" : "Fighting", tone: o.beaten ? "good" : i || !alive ? "warn" : undefined, acts: [o.owed > 0n && { label: "Collect " + gd(o.owed), done: "Loot collected", method: "collect", args: () => [o.id] }] })) },
  };
}`,
  safety: {
    setup: 'app.wakeBoss("Boss", 20, 3);',
    access: `app.heavyHit(0, 1);
        expectRevert(guest, address(app), abi.encodeCall(app.collect, (0)), "no loot while the boss stands");
        expectRevert(guest, address(app), abi.encodeCall(app.wakeBoss, ("Two", 20, 3)), "one boss at a time");
        assertEq(app.held(), 5 ether, "the loot stays put");`,
    action: "app.heavyHit(0, 1);", nested: "app.heavyHit(0, 1)", state: 'assertEq(app.damageOf(0, address(this)), 10, "one heavy hit");',
  },
  main: { act: "Wake a boss", done: "It’s awake. Call your team", fields: [["Name the boss", "Mr Deadline"]] },
});

const forkTales = studioApp({
  day: 53, id: "fork-tales", quest: "move", level: 2, name: "Fork Tales",
  heading: "Then what happened?", tagline: "A story that splits. Read down any path, and write the next page where it stops.",
  mission: "Ship a story anyone can take somewhere new.",
  icon: "BookOpen", contractName: "ForkTales", imports: 'import { useState } from "react";\nimport { flushSync } from "react-dom";',
  how: ["The first page sets the scene.", "Every page can lead to three more. Pick a path to read on.", "Where a path is open, write the next page. You can’t follow your own page, so the story always changes hands.", "Loved a page? Send G$ straight to its writer."],
  css: `.book { width: min(430px, 100%); min-height: 330px; background: #fffaf0; border-radius: 6px 20px 20px 6px; border-left: 12px solid var(--accent); padding: 22px 20px; display: grid; align-content: space-between; gap: 16px; box-shadow: 0 18px 34px -22px #000a, 5px 5px 0 -1px #f1e6d0, 10px 10px 0 -2px #e6d6b8; view-transition-name: page; }
.book p { font: 500 1.16rem/1.55 var(--display); overflow-wrap: anywhere; } .book small { color: var(--muted); } .book .paths { display: grid; gap: 7px; } .book .paths button { text-align: left; white-space: normal; } ::view-transition-old(page) { animation: turn-out .28s ease-in both; } ::view-transition-new(page) { animation: turn-in .32s ease-out both; }
@keyframes turn-out { to { transform: perspective(900px) rotateY(-70deg); transform-origin: left; opacity: 0; } } @keyframes turn-in { from { transform: translateX(26px); opacity: 0; } } @media (prefers-reduced-motion: reduce) { ::view-transition-old(page), ::view-transition-new(page) { animation: none; } }`,
  solidity: studio("ForkTales", `
    error ThisPageIsFull();
    error LetSomeoneElseGoNext();

    struct Page { uint256 id; uint256 from; address writer; string choice; string text; uint256 kids; uint256 loved; }
    struct Look { uint256 time; string title; uint256 count; uint256 loved; uint256 mine; Page[] pages; }

    string public title;
    uint256 public loved;
    Page[] private pages;
    mapping(address => uint256) public writtenBy;

    function openBook(string calldata title_, string calldata text) external onlyPublisher {
        if (pages.length != 0) revert AlreadyDone();
        _words(title_);
        title = title_;
        _write(0, title_, text);
    }

    function writePage(uint256 from, string calldata choice, string calldata text) external {
        if (from >= pages.length || pages.length >= 200) revert CheckTheDetails();
        if (pages[from].kids == 3) revert ThisPageIsFull();
        if (pages[from].writer == _msgSender()) revert LetSomeoneElseGoNext();
        ++pages[from].kids;
        _write(from, choice, text);
    }

    function _write(uint256 from, string calldata choice, string calldata text) private {
        _words(choice);
        _long(text);
        pages.push(Page(pages.length, from, _msgSender(), choice, text, 0, 0));
        ++writtenBy[_msgSender()];
    }

    function thank(uint256 id, uint256 amount) external nonReentrant {
        if (id >= pages.length || pages[id].writer == _msgSender()) revert CheckTheDetails();
        pages[id].loved += amount;
        loved += amount;
        _take(amount);
        _give(pages[id].writer, amount);
    }

    function look(address user) external view returns (Look memory) { return Look(block.timestamp, title, pages.length, loved, writtenBy[user], pages); }
`),
  code: `
const page = (id: number, from: number, writer: number, choice: string, text: string, kids: number, loved: number) => ({ id: BigInt(id), from: BigInt(from), writer: P(writer), choice, text, kids: BigInt(kids), loved: G(loved) });
const sample: Data = { time: T, title: "The Last Bus", count: 5n, loved: G(340), mine: 1n, pages: [page(0, 0, 2, "The Last Bus", "The last bus to campus never stops at the old gate. Tonight it did, and the driver called me by my mother’s name.", 2, 120), page(1, 0, 3, "Get on the bus", "Every seat was taken, but nobody had a face.", 1, 80), page(2, 0, 1, "Run home", "I ran until I heard the engine beside me, keeping pace.", 0, 60), page(3, 1, 4, "Sit down anyway", "The person next to me passed me a ticket. It had tomorrow’s date.", 0, 50), page(4, 1, 5, "Ask who they are", "They all answered at once, in my own voice.", 0, 30)] };

function Book({ d, me, go }: { d: Data; me: Address; go: Ctx<Data>["go"] }) {
  const [at, setAt] = useState(0), p = d.pages[at], next = d.pages.filter((x) => x.id !== 0n && Number(x.from) === at);
  const turn = (to: number) => { if ("startViewTransition" in document) document.startViewTransition(() => flushSync(() => setAt(to))); else setAt(to); };
  if (!p) return <div className="book"><p>Once upon a time…</p><small>The first page is still blank.</small></div>;
  return <div className="book"><small>{at ? "“" + p.choice + "”" : d.title} · by {who(p.writer, me)}</small><p>{p.text}</p><div className="paths">
    {next.map((x) => <button key={String(x.id)} type="button" className="second" onClick={() => turn(Number(x.id))}>{x.choice}</button>)}
    {p.kids < 3n && !same(p.writer, me) && <button type="button" className="chip" onClick={() => go({ label: "Write what happens next", done: "Your page is in the book", method: "writePage", fields: [{ key: "choice", label: "The choice that leads here", kind: "text", hint: "Get on the bus" }, { key: "text", label: "Your page", kind: "long" }], args: (f) => [p.id, f.text("choice"), f.long("text")] })}>Write what happens next</button>}
    <div className="acts row">{at > 0 && <button type="button" className="chip" onClick={() => turn(Number(p.from))}>Back a page</button>}{!same(p.writer, me) && <button type="button" className="chip" onClick={() => go({ label: "Thank the writer", done: "The writer got it", method: "thank", fields: [{ key: "amount", label: "Amount (G$)", kind: "gd", hint: "10" }], args: (f) => [p.id, f.gd("amount")], spend: (f) => f.gd("amount") })}>Thank the writer</button>}</div></div></div>;
}

function view({ d, me, boss, go }: Ctx<Data>): View {
  const best = [...d.pages].sort((a, b) => Number(b.loved - a.loved));
  return {
    scene: <Book d={d} me={me} go={go} />,
    stats: [["Pages", String(d.count)], ["Sent to writers", gd(d.loved)], ["You wrote", many(d.mine, "page")]],
    title: !d.pages.length ? (boss ? "Write the first page" : "The book is still blank") : "Read, then add a page", text: !d.pages.length ? "Give it a title and an opening nobody can ignore." : "Follow a path in the book. Where one is open, the next page is yours.",
    acts: [!d.pages.length && boss && { label: "Write the first page", done: "Your story has begun", method: "openBook", fields: [{ key: "title", label: "Title", kind: "text", hint: "The Last Bus" }, { key: "text", label: "How it opens", kind: "long", hint: "The last bus never stops here. Tonight it did." }], args: (f) => [f.text("title"), f.long("text")] }],
    list: { title: "Most loved pages", empty: "Pages people thank will show here.", cards: best.slice(0, 6).map((p) => ({ id: String(p.id), title: p.choice, note: "by " + who(p.writer, me), value: gd(p.loved), bar: Number(p.loved) / Math.max(1, Number(best[0].loved)) })) },
  };
}`,
  safety: {
    setup: `app.openBook("Bus", "It stopped.");
        guest.exec(address(app), abi.encodeCall(app.writePage, (0, "Get on", "I did.")));`,
    access: `expectRevert(guest, address(app), abi.encodeCall(app.openBook, ("Mine", "Mine")), "only the owner opens the book");
        expectRevert(guest, address(app), abi.encodeCall(app.writePage, (1, "More", "More")), "nobody follows their own page");
        expectRevert(guest, address(app), abi.encodeCall(app.thank, (1, 1 ether)), "nobody thanks themselves");`,
    action: "app.thank(1, 100 ether);", nested: "app.thank(1, 100 ether)", state: 'assertEq(app.loved(), 100 ether, "thanked once");',
  },
  main: { act: "Write the first page", done: "Your story has begun", fields: [["Title", "The Last Bus"], ["How it opens", "The last bus never stops here. Tonight it did."]] },
});

const popCard = studioApp({
  day: 54, id: "pop-card", quest: "move", level: 3, name: "Pop Card",
  heading: "A card with money inside.", tagline: "Make an animated card, tuck in some G$ and send the link. Whoever has the link opens it.",
  mission: "Ship a gift card that opens itself with a secret link.",
  icon: "Gift", contractName: "PopCard", imports: 'import { useEffect, useState } from "react";\nimport type { Hex } from "viem";\nimport { generatePrivateKey, privateKeyToAccount } from "viem/accounts";',
  how: ["Pick a design, write your message and put G$ inside.", "You get a private link. The secret in it never leaves your phone and theirs.", "Whoever opens the link first gets the G$. Send it to one person, not a group.", "Lost the link or nobody opened it? After 30 days you can take the G$ back."],
  css: `.pop { width: min(330px, 100%); aspect-ratio: 5/6; perspective: 1100px; position: relative; } .app .pop { display: block; padding: 0; background: none; border: 0; color: inherit; } .pop > div { position: absolute; inset: 0; border-radius: 20px; } .pop .inside { background: var(--panel); padding: 22px; display: grid; align-content: center; justify-items: center; gap: 10px; text-align: center; box-shadow: 0 18px 36px -20px #0009; } .pop .inside p { font: 700 1.2rem/1.35 var(--display); overflow-wrap: anywhere; } .pop .inside b { font: 800 1.7rem var(--display); color: var(--link); }
.pop .front { transform-origin: left; transition: transform 1s cubic-bezier(.3,.7,.2,1); overflow: hidden; backface-visibility: hidden; } .pop .front svg { width: 100%; height: 100%; display: block; } .pop.open .front { transform: rotateY(-118deg); } .pop .bob { animation: bob 2.4s ease-in-out infinite; } @keyframes bob { 50% { transform: translateY(-9px); } }`,
  solidity: studio("PopCard", `
    struct Card { uint256 id; address from; string name; string message; uint8 design; uint256 amount; address key; uint256 made; address openedBy; uint8 state; }
    struct Look { uint256 time; uint256 pages; uint256 made; uint256 opened; uint256 given; Card[] sent; }

    uint256 public opened;
    uint256 public given;
    Card[] private cards;
    mapping(address => uint256[]) private sentBy;

    /// key is made on the sender's phone for this one card. Its secret half travels only in the link.
    function makeCard(string calldata name, string calldata message, uint8 design, address key, uint256 amount) external nonReentrant {
        _words(name);
        _long(message);
        if (design > 3 || key == address(0)) revert CheckTheDetails();
        Card storage card = cards.push();
        card.id = cards.length - 1;
        card.from = _msgSender();
        (card.name, card.message, card.design, card.key) = (name, message, design, key);
        (card.amount, card.made) = (amount, block.timestamp);
        sentBy[_msgSender()].push(card.id);
        _take(amount);
    }

    /// What the link's secret signs. It names the person opening the card, so nobody can copy it and send the gift elsewhere.
    function openingHash(uint256 id, address who) public view returns (bytes32) { return keccak256(abi.encode(block.chainid, address(this), id, who)); }

    function openCard(uint256 id, bytes calldata signature) external nonReentrant {
        if (id >= cards.length || cards[id].state != 0) revert AlreadyDone();
        Card storage card = cards[id];
        if (ECDSA.recover(MessageHashUtils.toEthSignedMessageHash(openingHash(id, _msgSender())), signature) != card.key) revert NotForThisWallet();
        (card.state, card.openedBy) = (1, _msgSender());
        ++opened;
        given += card.amount;
        _give(_msgSender(), card.amount);
    }

    function takeBack(uint256 id) external nonReentrant {
        if (id >= cards.length || cards[id].from != _msgSender()) revert NotForThisWallet();
        Card storage card = cards[id];
        if (card.state != 0) revert AlreadyDone();
        if (block.timestamp < card.made + 30 days) revert NotOpenRightNow();
        card.state = 2;
        _give(card.from, card.amount);
    }

    function cardOf(uint256 id) external view returns (Card memory) { return cards[id]; }

    function look(address user, uint256 back) external view returns (Look memory v) {
        uint256[] storage mine = sentBy[user];
        (uint256 top, uint256 size) = _page(mine.length, back, 12);
        v = Look(block.timestamp, _pages(mine.length, 12), cards.length, opened, given, new Card[](size));
        for (uint256 i; i < size; ++i) v.sent[i] = cards[mine[top - 1 - i]];
    }
`, 'import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";\nimport {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";\n'),
  code: `
const NOBODY = "0x" + "0".repeat(40) as Address, DESIGNS = ["Birthday", "Thank you", "Good luck", "Love"];
type Gift = Data["sent"][number];
const sample: Data = { time: T, pages: 1n, made: 63n, opened: 51n, given: G(21400), sent: [{ id: 62n, from: P(1), name: "Ada", message: "Happy birthday Tobi! Buy yourself something silly.", design: 0, amount: G(500), key: P(9), made: T - 86400n, openedBy: NOBODY, state: 0 }, { id: 40n, from: P(1), name: "Ada", message: "Thank you for the notes.", design: 1, amount: G(200), key: P(8), made: T - 900000n, openedBy: P(4), state: 1 }] };

function Front({ design }: { design: number }) {
  const bg = ["#ff5d8f", "#ffb703", "#2a9d8f", "#d62839"][design] ?? "#ff5d8f";
  return <svg viewBox="0 0 300 360" role="img" aria-label={DESIGNS[design] + " card"}><rect width="300" height="360" fill={bg} />{Array.from({ length: 22 }, (_, i) => <circle key={i} cx={i * 83 % 300} cy={i * 57 % 360} r={3 + i % 4} fill="#fff" opacity=".45" />)}<g className="bob">
    {design === 0 && <><rect x="70" y="180" width="160" height="80" rx="14" fill="#fff" /><path d="M70 206q20 22 40 0t40 0 40 0 40 0v-12q0-14-14-14H84q-14 0-14 14z" fill="#ffd6e4" />{[100, 150, 200].map((x) => <g key={x}><rect x={x - 5} y="140" width="10" height="40" rx="4" fill="#ffe14d" /><path d={"M" + x + " 116q12 14 0 22-12-8 0-22z"} fill="#ff8c1a" /></g>)}</>}
    {design === 1 && <><path d="M150 232v70M150 270q-34-4-40-30 34 0 40 30zM150 284q34-4 40-30-34 0-40 30z" stroke="#176b3a" strokeWidth="7" fill="#3fae68" />{Array.from({ length: 8 }, (_, i) => <ellipse key={i} cx="150" cy="148" rx="19" ry="38" fill="#fff" transform={"rotate(" + i * 45 + " 150 190)"} />)}<circle cx="150" cy="190" r="22" fill="#ff7b54" /></>}
    {design === 2 && <><path d="M150 112l24 50 55 7-40 38 10 54-49-27-49 27 10-54-40-38 55-7z" fill="#ffe14d" stroke="#fff" strokeWidth="6" strokeLinejoin="round" /><circle cx="134" cy="190" r="6" /><circle cx="166" cy="190" r="6" /><path d="M134 208q16 14 32 0" fill="none" stroke="#17151c" strokeWidth="5" strokeLinecap="round" /></>}
    {design === 3 && <><path d="M150 276C60 214 84 130 126 138q18 4 24 24 6-20 24-24c42-8 66 76-24 138z" fill="#fff" /><path d="M150 244c-46-32-36-74-14-72 10 2 14 14 14 14s4-12 14-14c22-2 32 40-14 72z" fill="#ff8fab" /></>}</g>
    <text x="150" y="70" textAnchor="middle" fontSize="33" fontWeight="800" fill="#fff" style={{ fontFamily: "var(--display)" }}>{DESIGNS[design]}</text></svg>;
}

/** The page's own link, plus this card's secret. The part after # is never sent to any server. */
const linkTo = (id: bigint, secret: string) => location.href.split("#")[0] + "#card=" + id + "." + secret;
const spot = (key: string) => "pop-card:" + key.toLowerCase();
const saved = (key: string) => { try { return localStorage.getItem(spot(key)); } catch { return null; } };

/** Shows the card in the link if there is one, else your newest. */
function Pop({ mine, me, go }: { mine?: Gift; me: Address; go: Ctx<Data>["go"] }) {
  const [gift, setGift] = useState<{ card: Gift; secret: Hex }>(), [open, setOpen] = useState(false), [note, setNote] = useState("");
  useEffect(() => {
    const [, id, secret] = /^#card=([0-9]+)[.](0x[0-9a-f]{64})$/.exec(location.hash) ?? [];
    if (!id || !address) return;
    publicClient.readContract({ address, abi: PopCardAbi, functionName: "cardOf", args: [BigInt(id)], authorizationList: undefined }).then((card) => setGift({ card, secret: secret as Hex }), () => setNote("We couldn’t find that card. Check the link."));
  }, []);
  const card = gift?.card ?? mine;
  const unwrap = async () => {
    if (!gift || !address) return [];
    const hash = await publicClient.readContract({ address, abi: PopCardAbi, functionName: "openingHash", args: [gift.card.id, me], authorizationList: undefined });
    return [gift.card.id, await privateKeyToAccount(gift.secret).signMessage({ message: { raw: hash } })];
  };
  return <><button type="button" className={"pop" + (open ? " open" : "")} aria-label={open ? "Close the card" : "Look inside"} onClick={() => setOpen(!open)}><div className="inside"><p>{card?.message ?? "Your message goes here"}</p>{card && <b>{gd(card.amount)}</b>}<span>from {card?.name ?? "you"}</span></div><div className="front"><Front design={card?.design ?? 0} /></div></button>
    {gift && (gift.card.state ? <p>This gift has already been opened.</p> : <button type="button" className="first" onClick={() => go({ label: "Take my gift", done: "It’s yours. Enjoy", method: "openCard", args: unwrap, say: gd(gift.card.amount) + " goes to your wallet.", after: () => { setOpen(true); setGift({ ...gift, card: { ...gift.card, state: 1 } }); } })}>Take my gift</button>)}{note && <p className="bad" role="alert">{note}</p>}</>;
}

function view({ d, me, now, go }: Ctx<Data>): View {
  const newest = d.sent.find((c) => c.state === 0), secret = newest && saved(newest.key);
  return {
    scene: <Pop mine={d.sent[0]} me={me} go={go} />,
    stats: [["Cards made", String(d.made)], ["Opened", String(d.opened)], ["Given", gd(d.given)]],
    title: "Make someone’s day", text: "Tap the card to look inside. Yours takes a minute to make.",
    acts: [{ label: "Make a card", done: "Your card is ready", method: "makeCard", say: "Next, you’ll get a private link to send.", fields: [{ key: "name", label: "Your name", kind: "text", hint: "Ada" }, { key: "message", label: "Message", kind: "long", hint: "Happy birthday Tobi!" }, { key: "design", label: "Design", kind: "pick", start: "0", options: DESIGNS.map((name, i) => [String(i), name]) }, { key: "amount", label: "G$ inside", kind: "gd", hint: "200" }],
      args: (f) => { const made = generatePrivateKey(), key = privateKeyToAccount(made).address, out = [f.text("name"), f.long("message"), Number(f.int("design")), key, f.gd("amount")]; localStorage.setItem(spot(key), made); return out; }, spend: (f) => f.gd("amount") }],
    extra: newest && secret && <section className="panel"><h2>Your card is ready to send</h2><p>Only send this to the person it’s for. Whoever opens it first gets the G$.</p><SendLink label="Send the private link" text={newest.name + " made you a card."} url={linkTo(newest.id, secret)} /></section>,
    list: { title: "Cards you’ve sent", empty: "None yet. Who deserves one?", cards: d.sent.map((c) => { const key = saved(c.key); return { id: String(c.id), title: c.message, value: gd(c.amount), note: DESIGNS[c.design] + " · " + day(c.made), tag: ["Not opened", "Opened", "Taken back"][c.state], tone: c.state === 1 ? "good" as const : undefined,
      more: c.state === 0 && key ? <SendLink label="Send link again" text={c.name + " made you a card."} url={linkTo(c.id, key)} /> : undefined, acts: [c.state === 0 && now >= Number(c.made) + 30 * DAY && { label: "Take the G$ back", done: "G$ returned", method: "takeBack", args: () => [c.id] }] }; }) },
  };
}`,
  safety: {
    access: `app.makeCard("Ada", "Hi", 0, address(7), 100 ether);
        expectRevert(guest, address(app), abi.encodeCall(app.takeBack, (0)), "only the sender takes it back");
        expectRevert(guest, address(app), abi.encodeCall(app.openCard, (0, new bytes(65))), "no link, no gift");
        assertEq(app.held(), 100 ether, "the gift waits");`,
    action: 'app.makeCard("Ada", "Hi", 0, address(7), 100 ether);', nested: 'app.makeCard("Ada", "Hi", 0, address(7), 100 ether)', state: 'assertEq(app.held(), 100 ether, "one gift held");',
  },
  main: { act: "Make a card", done: "Your card is ready", fields: [["Your name", "Ada"], ["Message", "Happy birthday Tobi!"], ["G$ inside", "500"]] },
});

const nextUp = studioApp({
  day: 55, id: "next-up", quest: "move", level: 3, name: "Next Up",
  heading: "Join the line from bed.", tagline: "Take a number on your phone, watch the line move, and come when it’s your turn.",
  mission: "Ship a waiting line that respects people’s time.",
  icon: "Ticket", contractName: "NextUp",
  how: ["The shop opens the line and sets a small deposit.", "Join with your name. Your deposit holds your place.", "Leave any time before you’re called and get it all back.", "When you’re served, your deposit comes straight back.", "If you’re called and don’t show for 10 minutes, the shop keeps it."],
  css: `.board { width: min(420px, 100%); display: grid; gap: 14px; } .board .now { background: #17151c; color: var(--spark); border-radius: 22px; text-align: center; padding: 16px; } .board .now b { display: block; font: 800 4.6rem/1 ui-monospace, Menlo, monospace; animation: flip .5s; } .board .now span { color: #fff; }
.board .line { display: flex; gap: 0; list-style: none; padding: 0 0 0 4px; margin: 0; min-height: 78px; } .board .line li { flex: 0 1 56px; min-width: 24px; display: grid; justify-items: center; font-size: .74rem; font-weight: 700; animation: step .5s backwards; } .board .line svg { width: 46px; } .board .line .me svg { filter: drop-shadow(0 0 0 var(--accent)); } .board .line .me { color: var(--link); }
@keyframes flip { from { transform: rotateX(90deg); } } @keyframes step { from { transform: translateX(30px); opacity: 0; } }`,
  solidity: studio("NextUp", `
    struct Ticket { uint256 id; address who; string name; uint256 joined; uint256 called; uint8 state; }
    struct Look { uint256 time; string shop; uint256 deposit; uint256 pace; bool open; uint256 waiting; uint256 served; uint256 ahead; Ticket mine; Ticket[] called; Ticket[] line; }

    /// state: 0 waiting, 1 called, 2 served, 3 didn't show, 4 left.
    string public shop;
    uint256 public deposit;
    uint256 public pace;
    bool public open;
    uint256 public served;
    uint256 public waiting;
    uint256 private front;
    Ticket[] private tickets;
    mapping(address => uint256) private current;
    mapping(uint256 => uint256) private paid;

    function openLine(string calldata shop_, uint256 deposit_, uint256 pace_) external onlyPublisher {
        _words(shop_);
        if (deposit_ == 0 || pace_ == 0 || pace_ > 240) revert CheckTheDetails();
        (shop, deposit, pace, open) = (shop_, deposit_, pace_, true);
    }

    /// Stops new people joining. Everyone already in line keeps their place.
    function closeLine() external onlyPublisher { open = false; }

    function joinLine(string calldata name, uint256 deposit_) external nonReentrant {
        if (!open) revert NotOpenRightNow();
        if (deposit_ != deposit) revert CheckTheDetails();
        if (current[_msgSender()] != 0) revert AlreadyDone();
        _words(name);
        tickets.push(Ticket(tickets.length + 1, _msgSender(), name, block.timestamp, 0, 0));
        current[_msgSender()] = tickets.length;
        paid[tickets.length] = deposit;
        ++waiting;
        _take(deposit);
    }

    /// A person who was called can also leave after a day, so a shop that goes quiet can't keep a deposit.
    function leaveLine() external nonReentrant {
        uint256 id = current[_msgSender()];
        if (id == 0) revert NotForThisWallet();
        Ticket storage ticket = tickets[id - 1];
        if (ticket.state == 1 && block.timestamp < ticket.called + 1 days) revert NotOpenRightNow();
        if (ticket.state == 0) --waiting;
        _close(ticket, 4, _msgSender());
    }

    function callNext() external onlyPublisher {
        while (front < tickets.length && tickets[front].state != 0) ++front;
        if (front == tickets.length) revert NotOpenRightNow();
        (tickets[front].state, tickets[front].called) = (1, block.timestamp);
        --waiting;
        ++front;
    }

    function markServed(uint256 id) external onlyPublisher nonReentrant {
        Ticket storage ticket = _called(id);
        ++served;
        _close(ticket, 2, ticket.who);
    }

    function markMissed(uint256 id) external onlyPublisher nonReentrant {
        Ticket storage ticket = _called(id);
        if (block.timestamp < ticket.called + 10 minutes) revert NotOpenRightNow();
        _close(ticket, 3, publisher);
    }

    function _called(uint256 id) private view returns (Ticket storage) {
        if (id == 0 || id > tickets.length || tickets[id - 1].state != 1) revert NotOpenRightNow();
        return tickets[id - 1];
    }

    function _close(Ticket storage ticket, uint8 state, address to) private {
        ticket.state = state;
        current[ticket.who] = 0;
        _give(to, paid[ticket.id]);
    }

    function look(address user) external view returns (Look memory v) {
        v.time = block.timestamp;
        v.shop = shop;
        v.deposit = deposit;
        v.pace = pace;
        v.open = open;
        v.waiting = waiting;
        v.served = served;
        uint256 mine = current[user];
        if (mine != 0) v.mine = tickets[mine - 1];
        v.line = new Ticket[](_min(waiting, 20));
        uint256 at;
        for (uint256 i = front; i < tickets.length; ++i) {
            if (tickets[i].state != 0) continue;
            if (i + 1 < mine) ++v.ahead;
            if (at < v.line.length) v.line[at++] = tickets[i];
        }
        v.called = _calledNow();
    }

    function _calledNow() private view returns (Ticket[] memory out) {
        uint256 from = front > 60 ? front - 60 : 0;
        uint256 size;
        for (uint256 i = from; i < front; ++i) if (tickets[i].state == 1) ++size;
        out = new Ticket[](size);
        for (uint256 i = from; i < front; ++i) if (tickets[i].state == 1) out[--size] = tickets[i];
    }
`),
  code: `
const NOBODY = "0x" + "0".repeat(40) as Address;
const ticket = (id: number, n: number, name: string, state = 0) => ({ id: BigInt(id), who: P(n), name, joined: T - 900n, called: state ? T - 120n : 0n, state });
const sample: Data = { time: T, shop: "Mama Nkechi’s Salon", deposit: G(50), pace: 15n, open: true, waiting: 5n, served: 18n, ahead: 2n, mine: ticket(23, 1, "Ada"), called: [ticket(20, 3, "Bola", 1)], line: [ticket(21, 4, "Chidi"), ticket(22, 5, "Efe"), ticket(23, 1, "Ada"), ticket(24, 6, "Femi"), ticket(25, 7, "Gozie")] };

function view({ d, me, boss, now }: Ctx<Data>): View {
  const set = Boolean(d.shop), mine = !none(d.mine.who) && d.mine.who !== NOBODY ? d.mine : undefined, wait = Number(d.pace) * (Number(d.ahead) + 1), up = mine?.state === 1;
  const open: Act = { label: set ? "Change the line" : "Open the line", done: "Your line is open", method: "openLine", fields: [{ key: "shop", label: "What’s it for?", kind: "text", hint: "Mama Nkechi’s Salon", start: d.shop }, { key: "deposit", label: "Deposit (G$)", kind: "gd", hint: "50" }, { key: "pace", label: "Minutes for each person", kind: "number", hint: "15" }], args: (f) => [f.text("shop"), f.gd("deposit"), f.int("pace")] };
  return {
    scene: <div className="board"><div className="now"><span>{d.shop || "Your shop"}</span><b key={String(d.called[0]?.id ?? 0)}>{d.called[0] ? String(d.called[0].id).padStart(3, "0") : "– –"}</b><span>{d.called[0] ? "Now serving " + d.called[0].name : set ? "Nobody called yet" : "Opens soon"}</span></div>
      <ol className="line">{d.line.slice(0, 7).map((t, i) => <li key={String(t.id)} className={same(t.who, me) ? "me" : ""} style={{ animationDelay: i * 70 + "ms" }}><svg viewBox="0 0 46 60" aria-hidden><circle cx="23" cy="15" r="10" fill={same(t.who, me) ? "var(--spark)" : "var(--accent)"} opacity={same(t.who, me) ? 1 : .75} /><path d="M5 58q2-29 18-29t18 29z" fill={same(t.who, me) ? "var(--spark)" : "var(--accent)"} opacity={same(t.who, me) ? 1 : .75} /></svg>{same(t.who, me) ? "You" : t.name.slice(0, 7)}</li>)}</ol></div>,
    stats: [["In line", String(d.waiting)], ["Served", String(d.served)], ["Deposit", d.deposit ? gd(d.deposit) : "Not set"]],
    title: !set ? (boss ? "Open your line" : "This line opens soon") : up ? "It’s your turn, " + d.mine.name : mine ? (d.ahead ? many(d.ahead, "person", "people") + " ahead of you" : "You’re next") : boss ? (d.waiting ? d.line[0].name + " is next" : "The line is clear") : d.open ? "Take a number" : "The line is closed",
    text: !set ? "Say what it’s for, set a small deposit and how long each person takes." : up ? "Go now. You were called " + left(now, Number(d.mine.called)) + " ago." : mine ? "About " + (wait > 90 ? Math.round(wait / 60) + " hours" : wait + " minutes") + " to go. Your deposit is safe." : boss ? "Call people in, then mark them served so their deposit goes back." : d.open ? "Your " + gd(d.deposit) + " deposit comes back when you’re served or if you leave early." : "Check back when it opens again.",
    acts: [!set && boss && open, boss && set && d.waiting > 0n && { label: "Call the next person", done: "Called", method: "callNext" }, set && !boss && !mine && d.open && { label: "Join the line", done: "You’re in line", method: "joinLine", fields: [{ key: "name", label: "Your name", kind: "text", hint: "Ada" }], args: (f) => [f.text("name"), d.deposit], spend: d.deposit },
      mine && (!up || now >= Number(mine.called) + DAY) && { label: "Leave and get my deposit", done: "Deposit returned", method: "leaveLine" }, boss && set && (d.open ? { label: "Stop new people joining", done: "Line closed", method: "closeLine" } : open)],
    list: { title: boss ? "At the counter" : "The line", empty: boss ? "Call someone in and they’ll show here." : "No one is waiting. Walk right in.", cards: (boss ? d.called : [...d.called, ...d.line]).map((t) => ({ id: String(t.id), title: String(t.id).padStart(3, "0") + " · " + t.name, tag: t.state ? "Called" : undefined, tone: "good", note: t.state ? left(now, Number(t.called)) + " ago" : "waiting " + left(now, Number(t.joined)),
      acts: [boss && t.state === 1 && { label: "Served", done: "Deposit sent back", method: "markServed", args: () => [t.id] }, boss && t.state === 1 && now >= Number(t.called) + 600 && { label: "Didn’t show", done: "Deposit kept", method: "markMissed", args: () => [t.id] }] })) },
  };
}`,
  safety: {
    setup: `app.openLine("Salon", 50 ether, 15);
        guest.exec(address(gd), abi.encodeWithSignature("approve(address,uint256)", address(app), 50 ether));
        guest.exec(address(app), abi.encodeCall(app.joinLine, ("Ada", 50 ether)));`,
    access: `expectRevert(another, address(app), abi.encodeCall(app.leaveLine, ()), "a stranger has no place to leave");
        expectRevert(guest, address(app), abi.encodeCall(app.callNext, ()), "only the shop calls people");
        app.callNext();
        expectRevert(guest, address(app), abi.encodeCall(app.markServed, (1)), "only the shop marks people served");
        expectRevert(guest, address(app), abi.encodeCall(app.leaveLine, ()), "a called person can't dodge");`,
    action: 'app.joinLine("Bola", 50 ether);', nested: 'app.joinLine("Bola", 50 ether)', state: 'assertEq(app.held(), 100 ether, "two deposits held");',
  },
  main: { act: "Open the line", done: "Your line is open", fields: [["What’s it for?", "Mama Nkechi’s Salon"], ["Deposit (G$)", "50"], ["Minutes for each person", "15"]] },
});

const wallOfDots = studioApp({
  day: 56, id: "wall-of-dots", quest: "move", level: 3, name: "Wall of Dots",
  heading: "1,024 dots. One wall.", tagline: "Everyone paints the same picture, live. A new wall every week, and every old one is kept.",
  mission: "Ship a shared canvas that stays smooth on any phone.",
  icon: "Grid3x3", contractName: "WallOfDots", imports: 'import { useEffect, useRef, useState } from "react";',
  how: ["Pick a colour and tap up to 16 dots.", "Send them together in one go. It’s free.", "Then rest for five minutes while others paint.", "Every Thursday a blank wall starts and the old one goes in the gallery."],
  css: `.wall { width: min(420px, 100%); display: grid; gap: 10px; } .wall canvas { width: 100%; aspect-ratio: 1; border-radius: 16px; background: var(--panel); touch-action: manipulation; cursor: crosshair; image-rendering: pixelated; } .wall .paint { display: grid; grid-template-columns: repeat(8, 1fr); gap: 5px; } .wall .paint button { min-width: 0; min-height: 34px; padding: 0; border-radius: 9px; border: 2px solid #0002; } .wall .paint .on { outline: 3px solid var(--accent); outline-offset: 1px; }`,
  solidity: studio("WallOfDots", `
    error LetYourBrushDry();

    struct Wall { uint256 week; uint256 dots; uint256[16] rows; }
    struct Look { uint256 time; uint256 week; uint256 dots; uint256 painters; uint256 mine; uint256 dryAt; Wall[] walls; }

    /// Each wall is 32 by 32 dots, 16 colours, packed four bits a dot: two rows in each number.
    uint256 public painters;
    uint256 public dots;
    uint256[] private weeks_;
    mapping(uint256 => Wall) private walls;
    mapping(address => uint256) public paintedBy;
    mapping(address => uint256) public dryAt;

    /// Each spot is the dot's place (0 to 1023) times 16, plus its colour.
    function paint(uint256[] calldata spots) external {
        address me = _msgSender();
        if (spots.length == 0 || spots.length > 16) revert CheckTheDetails();
        if (block.timestamp < dryAt[me]) revert LetYourBrushDry();
        dryAt[me] = block.timestamp + 5 minutes;
        uint256 week = block.timestamp / 7 days;
        Wall storage wall = walls[week];
        if (wall.dots == 0) { wall.week = week; weeks_.push(week); }
        for (uint256 i; i < spots.length; ++i) {
            uint256 place = spots[i] / 16;
            if (place > 1023) revert CheckTheDetails();
            uint256 shift = place % 64 * 4;
            wall.rows[place / 64] = wall.rows[place / 64] & ~(uint256(15) << shift) | spots[i] % 16 << shift;
        }
        if (paintedBy[me] == 0) ++painters;
        paintedBy[me] += spots.length;
        wall.dots += spots.length;
        dots += spots.length;
    }

    function look(address user) external view returns (Look memory v) {
        uint256 size = _min(weeks_.length, 5);
        v = Look(block.timestamp, block.timestamp / 7 days, dots, painters, paintedBy[user], dryAt[user], new Wall[](size));
        for (uint256 i; i < size; ++i) v.walls[i] = walls[weeks_[weeks_.length - 1 - i]];
    }
`),
  code: `
const INK = ["#ffffff", "#17151c", "#7d7887", "#d62839", "#ff7b54", "#ffb703", "#ffe14d", "#7ed957", "#1f8a4c", "#2a9d8f", "#4cc9f0", "#3a5bd9", "#7b4fd6", "#f27aa8", "#8b5e3c", "#ffd9b8"], INKS = ["White", "Black", "Grey", "Red", "Orange", "Amber", "Yellow", "Lime", "Green", "Teal", "Sky", "Blue", "Purple", "Pink", "Brown", "Peach"];
type Rows = readonly bigint[];
const colourAt = (rows: Rows | undefined, i: number) => rows ? Number((rows[Math.floor(i / 64)] >> BigInt((i % 64) * 4)) & 15n) : 0;
const demo = (pick: (x: number, y: number) => number): Data["walls"][number]["rows"] => Array.from({ length: 16 }, (_, r) => { let out = 0n; for (let k = 0; k < 64; k++) out |= BigInt(pick(k % 32, r * 2 + Math.floor(k / 32))) << BigInt(k * 4); return out; }) as unknown as Data["walls"][number]["rows"];
const sample: Data = { time: T, week: 2976n, dots: 3180n, painters: 47n, mine: 64n, dryAt: 0n, walls: [
  { week: 2976n, dots: 760n, rows: demo((x, y) => { const s = Math.hypot(x - 22, y - 9); if (s < 5) return 6; if (y > 22) return (x + y) % 7 === 0 ? 10 : 11; if (y > 14 + 5 * Math.sin(x / 4)) return y > 19 ? 8 : 7; return s < 7 ? 15 : y > 10 ? 15 : 10; }) },
  { week: 2975n, dots: 1210n, rows: demo((x, y) => { const X = (x - 15.5) / 12, Y = (13 - y) / 12, h = (X * X + Y * Y - 1) ** 3 - X * X * Y ** 3; return h < 0 ? (h > -.12 ? 3 : 13) : 1; }) }] };

function draw(g: CanvasRenderingContext2D, rows: Rows | undefined, picks: Map<number, number>, pop: Map<number, number>, at: number) {
  const s = g.canvas.width / 32;
  for (let i = 0; i < 1024; i++) {
    const x = i % 32 * s, y = Math.floor(i / 32) * s, grown = Math.min(1, (at - (pop.get(i) ?? 0)) / 260);
    g.fillStyle = "#ffffff"; g.fillRect(x, y, s, s);
    g.fillStyle = INK[picks.get(i) ?? colourAt(rows, i)]; const size = s * grown; g.fillRect(x + (s - size) / 2, y + (s - size) / 2, size, size);
    if (picks.has(i)) { g.strokeStyle = "#17151c"; g.lineWidth = 2; g.strokeRect(x + 1, y + 1, s - 2, s - 2); }
  }
}
function Still({ rows }: { rows: Rows }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { const g = ref.current?.getContext("2d"); if (g) draw(g, rows, new Map(), new Map(), 1e9); }, [rows]);
  return <canvas ref={ref} width={64} height={64} style={{ width: 64, borderRadius: 8 }} role="img" aria-label="An older wall" />;
}

function Easel({ rows, dry, send }: { rows?: Rows; dry: boolean; send: (spots: bigint[], after: () => void) => void }) {
  const ref = useRef<HTMLCanvasElement>(null), [ink, setInk] = useState(3), [picks, setPicks] = useState(() => new Map<number, number>()), old = useRef<Rows | undefined>(undefined), pop = useRef(new Map<number, number>());
  useEffect(() => {
    const g = ref.current?.getContext("2d"); if (!g) return;
    const begun = performance.now(), fast = matchMedia("(prefers-reduced-motion: reduce)").matches; let frame = 0;
    if (old.current && !fast) for (let i = 0; i < 1024; i++) if (colourAt(rows, i) !== colourAt(old.current, i)) pop.current.set(i, begun + i % 90 * 4);
    old.current = rows;
    // Only draws while dots are popping in, so a still wall costs a phone nothing.
    const step = (at: number) => { draw(g, rows, picks, pop.current, at); if (at < begun + 700) frame = requestAnimationFrame(step); };
    step(begun); return () => cancelAnimationFrame(frame);
  }, [rows, picks]);
  const tap = (x: number, y: number) => { const i = y * 32 + x, next = new Map(picks); if (next.get(i) === ink) next.delete(i); else if (next.has(i) || next.size < 16) { next.set(i, ink); pop.current.set(i, performance.now()); } setPicks(next); };
  return <div className="wall"><canvas ref={ref} width={640} height={640} role="img" aria-label="The shared wall, 32 dots by 32" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); tap(Math.min(31, Math.floor((e.clientX - r.left) / r.width * 32)), Math.min(31, Math.floor((e.clientY - r.top) / r.height * 32))); }} />
    <div className="paint">{INK.map((colour, i) => <button key={colour} type="button" aria-label={INKS[i]} aria-pressed={ink === i} className={ink === i ? "on" : ""} style={{ background: colour }} onClick={() => setInk(i)} />)}</div>
    {picks.size > 0 && <button type="button" className="first" disabled={dry} onClick={() => send([...picks].map(([i, c]) => BigInt(i * 16 + c)), () => setPicks(new Map()))}>{dry ? "Your brush is still drying" : "Paint " + many(picks.size, "dot")}</button>}</div>;
}

function view({ d, now, go }: Ctx<Data>): View {
  const wall = d.walls.find((w) => w.week === d.week), older = d.walls.filter((w) => w.week !== d.week), dry = now < Number(d.dryAt);
  const send = (spots: bigint[], after: () => void) => go({ label: "Paint " + many(spots.length, "dot"), done: "On the wall", method: "paint", args: () => [spots], quick: true, after });
  return {
    scene: <Easel rows={wall?.rows} dry={dry} send={send} />,
    stats: [["Dots painted", String(d.dots)], ["Painters", String(d.painters)], ["New wall in", left((Number(d.week) + 1) * 7 * DAY, now)]],
    title: dry ? "Your brush is drying" : d.mine ? "You’ve painted " + many(d.mine, "dot") : "Add your first dots", text: dry ? "Ready again in " + left(d.dryAt, now) + "." : "Pick a colour, tap up to 16 dots, then send them together. Free.",
    acts: [!d.mine && !dry && { label: "Put one dot in the middle", done: "On the wall", method: "paint", args: () => [[BigInt(528 * 16 + 3)]] }],
    list: { title: "Gallery", empty: "Finished walls hang here.", cards: older.map((w) => ({ id: String(w.week), title: "Week of " + day(Number(w.week) * 7 * DAY), note: many(w.dots, "dot"), art: <Still rows={w.rows} /> })) },
  };
}`,
  safety: {
    access: `uint256[] memory spots = new uint256[](1);
        spots[0] = 1024 * 16;
        expectRevert(guest, address(app), abi.encodeCall(app.paint, (spots)), "nobody paints off the wall");
        expectRevert(guest, address(app), abi.encodeCall(app.paint, (new uint256[](17))), "sixteen dots at most");
        assertEq(app.dots(), 0, "the wall stays clean");`,
    action: "", nested: "", state: "app.paint(new uint256[](1));",
  },
  main: { act: "Put one dot in the middle", done: "On the wall" },
});

export const MOVE = [launchNight, beatBank, bossBash, forkTales, popCard, nextUp, wallOfDots];
