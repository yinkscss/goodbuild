import { studio } from "./contracts";
import { QR } from "./qr";
import { studioApp } from "./studio-app";

const showUp = studioApp({
  day: 64, id: "show-up", quest: "grow", level: 3, name: "Show Up",
  heading: "Say you’ll come. Then come.", tagline: "Everyone puts down a small deposit. Turn up and get it back, plus a share from those who didn’t.",
  mission: "Ship an RSVP that people actually keep.",
  icon: "CalendarCheck", contractName: "ShowUp",
  how: ["The host sets the time, the places and a deposit.", "Say you’re coming and your deposit holds your place.", "Can’t make it? Cancel before it starts and get it all back.", "At the door, the host marks you as here.", "A day after it starts, everyone who came gets their deposit back and shares what the no-shows left, up to double their own. Anything over that goes back to the no-shows.", "If the host marks nobody, everyone gets their deposit back.", "The host decides who came, so only join events run by someone you know."],
  css: `.invite { width: min(400px, 100%); background: var(--panel); border-radius: 20px; overflow: hidden; } .invite .top { background: var(--accent); color: var(--on); padding: 18px; display: grid; grid-template-columns: auto 1fr; gap: 14px; align-items: center; } .invite .date { background: var(--panel); color: #17151c; border-radius: 12px; text-align: center; min-width: 62px; padding: 7px; font-weight: 700; } .invite .date b { display: block; font: 800 1.8rem/1 var(--display); color: var(--link); }
.invite h3 { margin: 0; font: 800 1.3rem/1.15 var(--display); overflow-wrap: anywhere; } .invite .faces { padding: 14px 18px; display: flex; flex-wrap: wrap; gap: 6px; } .invite .faces span { width: 34px; height: 34px; border-radius: 50%; background: var(--tint); color: var(--link); display: grid; place-items: center; font-weight: 800; } .invite .faces .in { background: var(--spark); color: #17151c; }`,
  solidity: studio("ShowUp", `
    error ThePlacesAreGone();

    struct Event_ { uint256 id; address host; string name; uint256 starts; uint256 deposit; uint256 places; uint256 coming; uint256 came; uint256 owed; uint8 me; }
    struct Guest { address who; string name; bool came; }
    struct Look { uint256 time; uint256 pages; uint256 events; uint256 turnedUp; Event_[] list; Guest[] guests; }

    uint256 public turnedUp;
    Event_[] private events;
    mapping(uint256 => Guest[]) private guests;
    /// 0 not coming, 1 coming, 2 came, 3 collected.
    mapping(uint256 => mapping(address => uint8)) public stateOf;

    function makeEvent(string calldata name, uint256 starts, uint256 deposit, uint256 places) external {
        _words(name);
        if (starts <= block.timestamp || starts > block.timestamp + 180 days || deposit == 0 || places == 0 || places > 200) revert CheckTheDetails();
        events.push(Event_(events.length, _msgSender(), name, starts, deposit, places, 0, 0, 0, 0));
    }

    function sayYes(uint256 id, string calldata name, uint256 deposit) external nonReentrant {
        if (id >= events.length || block.timestamp >= events[id].starts) revert NotOpenRightNow();
        Event_ storage event_ = events[id];
        if (deposit != event_.deposit) revert CheckTheDetails();
        if (stateOf[id][_msgSender()] != 0) revert AlreadyDone();
        if (event_.coming == event_.places) revert ThePlacesAreGone();
        _words(name);
        ++event_.coming;
        stateOf[id][_msgSender()] = 1;
        guests[id].push(Guest(_msgSender(), name, false));
        _take(deposit);
    }

    function cancelMine(uint256 id) external nonReentrant {
        if (id >= events.length || block.timestamp >= events[id].starts) revert NotOpenRightNow();
        if (stateOf[id][_msgSender()] != 1) revert NotForThisWallet();
        Guest[] storage list = guests[id];
        for (uint256 i; i < list.length; ++i) if (list[i].who == _msgSender()) { list[i] = list[list.length - 1]; list.pop(); break; }
        --events[id].coming;
        stateOf[id][_msgSender()] = 0;
        _give(_msgSender(), events[id].deposit);
    }

    function markHere(uint256 id, address who) external {
        if (id >= events.length || events[id].host != _msgSender()) revert NotForThisWallet();
        if (block.timestamp + 1 hours < events[id].starts || block.timestamp >= events[id].starts + 1 days) revert NotOpenRightNow();
        if (stateOf[id][who] != 1) revert CheckTheDetails();
        stateOf[id][who] = 2;
        ++events[id].came;
        ++turnedUp;
        Guest[] storage list = guests[id];
        for (uint256 i; i < list.length; ++i) if (list[i].who == who) list[i].came = true;
    }

    function owedTo(uint256 id, address who) public view returns (uint256) {
        if (id >= events.length || block.timestamp < events[id].starts + 1 days) return 0;
        Event_ storage event_ = events[id];
        uint8 state = stateOf[id][who];
        if (event_.came == 0) return state == 1 ? event_.deposit : 0;
        // Someone who came can at most double their deposit, so a host can't mark one friend and empty the rest.
        uint256 missed = event_.coming - event_.came;
        uint256 extra = _min(event_.deposit, event_.deposit * missed / event_.came);
        if (state == 2) return event_.deposit + extra;
        return state == 1 ? (event_.deposit * missed - extra * event_.came) / missed : 0;
    }

    function collect(uint256 id) external nonReentrant {
        uint256 out = owedTo(id, _msgSender());
        if (out == 0) revert NothingToCollect();
        stateOf[id][_msgSender()] = 3;
        _give(_msgSender(), out);
    }

    function look(address user, uint256 pick) external view returns (Look memory v) {
        // pick is an event's number, counting from 1. 0 is the newest.
        uint256 at = pick == 0 || pick > events.length ? events.length : pick;
        uint256 size = _min(at, 8);
        v = Look(block.timestamp, events.length, events.length, turnedUp, new Event_[](size), at == 0 ? new Guest[](0) : guests[at - 1]);
        for (uint256 i; i < size; ++i) {
            uint256 id = at - 1 - i;
            v.list[i] = events[id];
            v.list[i].owed = owedTo(id, user);
            v.list[i].me = stateOf[id][user];
        }
    }
`),
  code: `
const names = ["Ada", "Bola", "Chidi", "Efe", "Femi", "Gozie", "Hauwa", "Ife", "Jide"];
const sample: Data = { time: T, pages: 1n, events: 6n, turnedUp: 94n, list: [{ id: 5n, host: P(3), name: "Sunday football, main pitch", starts: T + 180000n, deposit: G(100), places: 14n, coming: 9n, came: 0n, owed: 0n, me: 1 }, { id: 4n, host: P(3), name: "Study night, week 8", starts: T - 300000n, deposit: G(50), places: 20n, coming: 16n, came: 13n, owed: G(61.5), me: 2 }], guests: names.map((name, i) => ({ who: P(i + 1), name, came: false })) };

function view({ d, me, now }: Ctx<Data>): View {
  const e = d.list[0], host = e && same(e.host, me), before = e && now < Number(e.starts), door = e && now >= Number(e.starts) - 3600 && now < Number(e.starts) + DAY, over = !e || now >= Number(e.starts) + DAY, date = new Date(Number(e?.starts ?? d.time) * 1000);
  const lagos = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-NG", { ...o, timeZone: "Africa/Lagos" }).format(date), paid = d.list.find((x) => x.owed > 0n);
  const make: Act = { label: "Plan something", done: "It’s on. Send the invite", method: "makeEvent", fresh: true, fields: [{ key: "name", label: "What’s happening?", kind: "text", hint: "Sunday football, main pitch" }, { key: "hours", label: "When", kind: "pick", start: "48", options: [["6", "In 6 hours"], ["24", "Tomorrow, this time"], ["48", "In 2 days"], ["96", "In 4 days"], ["168", "In a week"], ["336", "In 2 weeks"]] }, { key: "deposit", label: "Deposit (G$)", kind: "gd", hint: "100" }, { key: "places", label: "How many places", kind: "number", hint: "14" }], args: (f) => [f.text("name"), BigInt(now) + f.int("hours") * 3600n, f.gd("deposit"), f.int("places")] };
  return {
    scene: <div className="invite"><div className="top"><div className="date">{lagos({ month: "short" })}<b>{lagos({ day: "numeric" })}</b>{lagos({ weekday: "short" })}</div><div><h3>{e?.name ?? "Your event"}</h3>{e ? lagos({ hour: "numeric", minute: "2-digit" }) + " · " + gd(e.deposit) + " deposit" : "Pick a day and a deposit"}</div></div><div className="faces">{d.guests.slice(0, 24).map((g) => <span key={g.who} className={g.came ? "in" : ""} title={g.name}>{g.name.slice(0, 1).toUpperCase()}</span>)}{!d.guests.length && "Nobody yet. Send the invite."}</div></div>,
    stats: [["Coming", e ? e.coming + " of " + e.places : "0"], ["Turned up, all time", String(d.turnedUp)], before ? ["Starts in", left(e.starts, now)] : ["Came", String(e?.came ?? 0n)]],
    title: !e ? "Plan the first one" : over ? "Plan the next one" : host ? (door ? "Mark people as they arrive" : "Get people to say yes") : e.me === 1 ? "See you there" : e.me === 2 ? "You showed up" : before ? "Are you in?" : "It’s happening now",
    text: !e ? "Set a small deposit and see who really comes." : over ? "The last one is done. Anyone who came can collect below." : host ? (door ? "Tap each person below. Only people you mark get their share." : "Send the invite. Deposits are held here, never by you.") : e.me ? "Your deposit is safe. Collect it a day after it starts." : before ? "Your " + gd(e.deposit) + " comes back when you turn up." : "Places closed when it started.",
    acts: [paid && { label: "Collect " + gd(paid.owed), done: "Deposit back, and then some", method: "collect", args: () => [paid.id] }, before && !host && !e.me && e.coming < e.places && { label: "I’m coming", done: "You’re on the list", method: "sayYes", fields: [{ key: "name", label: "Your name", kind: "text", hint: "Ada" }], args: (f) => [e.id, f.text("name"), e.deposit], spend: e.deposit }, before && e.me === 1 && { label: "I can’t make it", done: "Deposit returned", method: "cancelMine", args: () => [e.id] }, over && make],
    extra: before && <section className="panel"><h2>Bring people</h2><p>{many(e.places - e.coming, "place") + " left."}</p><SendLink label="Send the invite" text={e.name + ", " + lagos({ weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }) + ". Say you’re coming:"} url={location.href.split("#")[0] + "#no=" + (e.id + 1n)} /></section>,
    list: { title: e ? "Who’s coming" : "Guests", empty: "Be the first to say yes.", cards: [...d.guests.map((g) => ({ id: g.who, title: g.name, tag: g.came ? "Here" : undefined, tone: "good" as const, note: who(g.who, me), acts: [host && door && !g.came && { label: "They’re here", done: g.name + " is in", method: "markHere", args: () => [e.id, g.who] }] })), ...d.list.slice(1).map((x) => ({ id: "e" + x.id, title: x.name, tag: x.came + " of " + x.coming + " came", note: day(x.starts), acts: [x.owed > 0n && { label: "Collect " + gd(x.owed), done: "Collected", method: "collect", args: () => [x.id] }] }))] },
  };
}`,
  safety: {
    setup: `app.makeEvent("Football", block.timestamp + 1 days, 100 ether, 5);
        guest.exec(address(gd), abi.encodeWithSignature("approve(address,uint256)", address(app), 100 ether));
        guest.exec(address(app), abi.encodeCall(app.sayYes, (0, "Ada", 100 ether)));`,
    access: `expectRevert(guest, address(app), abi.encodeCall(app.markHere, (0, address(guest))), "guests cannot mark themselves");
        expectRevert(guest, address(app), abi.encodeCall(app.collect, (0)), "nothing before the event");
        expectRevert(another, address(app), abi.encodeCall(app.cancelMine, (0)), "a stranger has no deposit");`,
    action: 'app.sayYes(0, "Bola", 100 ether);', nested: 'app.sayYes(0, "Bola", 100 ether)', state: 'assertEq(app.held(), 200 ether, "two deposits");',
  },
  main: { act: "Plan something", done: "It’s on. Send the invite", fields: [["What’s happening?", "Sunday football"], ["Deposit (G$)", "100"], ["How many places", "14"]] },
});

const splitIt = studioApp({
  day: 65, id: "split-it", quest: "grow", level: 2, name: "Split It",
  heading: "Pay for what you ate.", tagline: "Put the receipt up. Everyone taps their own items and pays you back in one go.",
  mission: "Ship a bill splitter that ends the group chat maths.",
  icon: "ReceiptText", contractName: "SplitIt", imports: 'import { useState } from "react";',
  how: ["Whoever paid starts a bill and adds each item.", "For something you shared, say how many people had it.", "Everyone taps the parts they had and pays once.", "The G$ goes straight to the person who paid. Nothing is held here.", "The receipt shows what’s still missing, so nobody has to ask."],
  css: `.receipt { width: min(370px, 100%); background: var(--panel); padding: 20px 16px 26px; font-family: ui-monospace, Menlo, monospace; display: grid; gap: 10px; clip-path: polygon(0 0, 100% 0, 100% calc(100% - 10px), 95% 100%, 90% calc(100% - 10px), 85% 100%, 80% calc(100% - 10px), 75% 100%, 70% calc(100% - 10px), 65% 100%, 60% calc(100% - 10px), 55% 100%, 50% calc(100% - 10px), 45% 100%, 40% calc(100% - 10px), 35% 100%, 30% calc(100% - 10px), 25% 100%, 20% calc(100% - 10px), 15% 100%, 10% calc(100% - 10px), 5% 100%, 0 calc(100% - 10px)); }
.receipt h3 { margin: 0; text-align: center; overflow-wrap: anywhere; } .receipt .item { display: grid; gap: 5px; border-top: 1px dashed #0004; padding-top: 9px; } .receipt .item > div:first-child { display: flex; justify-content: space-between; gap: 10px; font-weight: 700; } .receipt .item span { overflow-wrap: anywhere; } .receipt .parts { display: flex; flex-wrap: wrap; gap: 5px; } .receipt .parts button { min-height: 36px; padding: 0 11px; border-radius: 9px; background: var(--tint); color: var(--link); font-size: .84rem; } .receipt .parts .mine { background: var(--spark); color: #17151c; } .receipt .parts .paid { background: var(--accent); color: var(--on); opacity: 1; }`,
  solidity: studio("SplitIt", `
    error SomeoneGotThereFirst();
    error BillChanged();

    struct Item { string name; uint256 price; uint256 parts; uint256 paid; }
    struct Bill { uint256 id; address host; string name; uint256 total; uint256 paid; uint256 payers; Item[] items; }
    struct Payment { address who; uint256 amount; uint256 at; }
    struct Look { uint256 time; uint256 pages; uint256 bills; uint256 settled; Bill bill; Payment[] payments; Bill[] earlier; }

    uint256 public settled;
    uint256 private count;
    mapping(uint256 => Bill) private bills;
    mapping(uint256 => Payment[]) private payments;

    function startBill(string calldata name) external {
        _words(name);
        ++count;
        (bills[count].id, bills[count].host, bills[count].name) = (count, _msgSender(), name);
    }

    /// The price must split evenly, so the parts always add up to the item.
    function addItem(uint256 id, string calldata name, uint256 price, uint256 parts) external {
        if (id == 0 || id > count || bills[id].host != _msgSender()) revert NotForThisWallet();
        if (price == 0 || parts == 0 || parts > 20 || bills[id].items.length == 20) revert CheckTheDetails();
        _words(name);
        uint256 even = (price + parts - 1) / parts * parts;
        bills[id].items.push(Item(name, even, parts, 0));
        bills[id].total += even;
    }

    /// counts says how many parts of each item this person is paying for.
    function payMine(uint256 id, uint256[] calldata counts, uint256 amount) external nonReentrant {
        if (id == 0 || id > count || counts.length > bills[id].items.length) revert BillChanged();
        Bill storage bill = bills[id];
        if (bill.host == _msgSender()) revert NotForThisWallet();
        uint256 due;
        for (uint256 i; i < counts.length; ++i) {
            if (counts[i] == 0) continue;
            Item storage item = bill.items[i];
            if (counts[i] > item.parts - item.paid) revert SomeoneGotThereFirst();
            item.paid += counts[i];
            due += item.price / item.parts * counts[i];
        }
        if (due != amount) revert BillChanged();
        bill.paid += due;
        ++bill.payers;
        settled += due;
        payments[id].push(Payment(_msgSender(), due, block.timestamp));
        _take(due);
        _give(bill.host, due);
    }

    function look(address, uint256 pick) external view returns (Look memory v) {
        v.time = block.timestamp;
        v.bills = count;
        v.settled = settled;
        if (count == 0) return v;
        // pick is a bill's number. 0 is the newest.
        uint256 at = pick == 0 || pick > count ? count : pick;
        v.pages = count;
        v.bill = bills[at];
        v.payments = payments[at];
        v.earlier = new Bill[](_min(at - 1, 6));
        for (uint256 i; i < v.earlier.length; ++i) v.earlier[i] = bills[at - 1 - i];
    }
`),
  code: `
const item = (name: string, price: number, parts: number, paid: number) => ({ name, price: G(price), parts: BigInt(parts), paid: BigInt(paid) });
const sample: Data = { time: T, pages: 1n, bills: 12n, settled: G(38400), bill: { id: 12n, host: P(2), name: "Tobi’s birthday at Yellow Chilli", total: G(7200), paid: G(3600), payers: 3n, items: [item("Jollof and turkey", 1600, 1, 1), item("Seafood okro", 2000, 1, 0), item("Big suya platter", 2400, 4, 2), item("Zobo jug", 1200, 3, 2)] }, payments: [{ who: P(3), amount: G(2200), at: T - 600n }, { who: P(4), amount: G(1000), at: T - 300n }, { who: P(5), amount: G(400), at: T - 100n }], earlier: [] };

function Receipt({ d, locked, pay }: { d: Data; locked: boolean; pay: (counts: bigint[], due: bigint, after: () => void) => void }) {
  const [mine, setMine] = useState<number[]>([]), b = d.bill, due = b.items.reduce((n, it, i) => n + it.price / it.parts * BigInt(mine[i] ?? 0), 0n);
  const set = (i: number, n: number) => setMine(b.items.map((_, k) => k === i ? n : mine[k] ?? 0));
  return <div className="receipt"><h3>{b.name || "Your receipt"}</h3>{b.items.map((it, i) => <div className="item" key={i}><div><span>{it.name}</span><b>{gd(it.price)}</b></div><div className="parts">{Array.from({ length: Number(it.parts) }, (_, k) => { const paid = k < Number(it.paid), on = !paid && k < Number(it.paid) + (mine[i] ?? 0); return <button key={k} type="button" disabled={paid || locked} className={paid ? "paid" : on ? "mine" : ""} aria-pressed={on} onClick={() => set(i, on ? k - Number(it.paid) : k - Number(it.paid) + 1)}>{paid ? "Paid" : it.parts > 1n ? gd(it.price / it.parts) : on ? "Mine" : "I had this"}</button>; })}</div></div>)}
    {!b.items.length && <p>Items show here as they’re added.</p>}{b.items.length > 0 && <div className="item"><div><span>Total</span><b>{gd(b.total)}</b></div></div>}
    {due > 0n && <button type="button" className="first" onClick={() => pay(b.items.map((_, i) => BigInt(mine[i] ?? 0)), due, () => setMine([]))}>Pay my part, {gd(due)}</button>}</div>;
}

function view({ d, me, go }: Ctx<Data>): View {
  const b = d.bill, some = d.bills > 0n, host = some && same(b.host, me), done = some && b.total > 0n && b.paid === b.total;
  const start: Act = { label: "Start a bill", done: "Now add what you had", method: "startBill", fresh: true, fields: [{ key: "name", label: "What was it?", kind: "text", hint: "Tobi’s birthday" }], args: (f) => [f.text("name")] };
  return {
    scene: <Receipt key={b.id + "-" + b.items.map((i) => i.paid).join()} d={d} locked={host} pay={(counts, due, after) => go({ label: "Pay my part", done: "All square", method: "payMine", args: () => [b.id, counts, due], spend: due, after })} />,
    stats: [["Still to pay", gd(b.total - b.paid)], ["People paid", String(b.payers)], ["Settled, all time", gd(d.settled)]],
    title: !some ? "Got a receipt?" : done ? "Everyone’s square" : host ? (b.items.length ? "Send it round" : "Add the first item") : "Which ones were yours?", text: !some ? "If you paid for the table, start here." : done ? "That’s the whole bill. Start another any time." : host ? "You get each person’s part the moment they pay." : "Tap what you had on the receipt, then pay once.",
    acts: [host && !done && { label: "Add an item", done: "On the receipt", method: "addItem", fields: [{ key: "name", label: "Item", kind: "text", hint: "Suya platter" }, { key: "price", label: "Price (G$)", kind: "gd", hint: "1200" }, { key: "parts", label: "How many people shared it?", kind: "number", start: "1" }], args: (f) => [b.id, f.text("name"), f.gd("price"), f.int("parts")] }, (!some || done || !host || b.items.length > 0) && start],
    extra: host && b.items.length > 0 && !done && <section className="panel"><h2>Get paid back</h2><SendLink label="Send the receipt" text={b.name + ": tap what you had and pay your part."} url={location.href.split("#")[0] + "#no=" + b.id} /></section>,
    list: { title: "Who has paid", empty: "Nobody yet.", cards: [...d.payments.map((p, i) => ({ id: "p" + i, title: who(p.who, me), value: gd(p.amount), tag: "Paid", tone: "good" as const })), ...d.earlier.map((e) => ({ id: "e" + e.id, title: e.name, note: many(e.payers, "person", "people") + " paid", value: gd(e.total), bar: e.total ? Number(e.paid) / Number(e.total) : 0 }))] },
  };
}`,
  safety: {
    setup: `guest.exec(address(app), abi.encodeCall(app.startBill, ("Dinner")));
        guest.exec(address(app), abi.encodeCall(app.addItem, (1, "Suya", 100 ether, 2)));`,
    access: `expectRevert(another, address(app), abi.encodeCall(app.addItem, (1, "Extra", 5 ether, 1)), "only the payer adds items");
        uint256[] memory three = new uint256[](1);
        three[0] = 3;
        expectRevert(another, address(app), abi.encodeCall(app.payMine, (1, three, 150 ether)), "nobody pays for parts that aren't there");`,
    action: `uint256[] memory one = new uint256[](1);
        one[0] = 1;
        app.payMine(1, one, 50 ether);`, nested: "app.payMine(1, new uint256[](1), 0)", state: `assertEq(app.settled(), 50 ether, "paid once");
        assertEq(gd.balanceOf(address(guest)), 10050 ether, "straight to the person who paid");`,
  },
  main: { act: "Start a bill", done: "Now add what you had", fields: [["What was it?", "Tobi’s birthday"]] },
});

const skipAhead = studioApp({
  day: 66, id: "skip-ahead", quest: "grow", level: 2, name: "Skip Ahead",
  heading: "Bring a friend. Move up.", tagline: "A waiting list where every person you bring takes you closer to the door.",
  mission: "Ship a waiting list that fills itself.",
  icon: "ArrowUpNarrowWide", contractName: "SkipAhead",
  how: ["Join free with your name. You get a place in line and your own link.", "Every friend who joins from your link moves you up.", "The host opens the door for a few people at a time, always from the front.", "Celo picks who’s in front: most friends first, then whoever joined first."],
  css: `.ladder { width: min(400px, 100%); position: relative; display: grid; gap: 6px; } .ladder .door { background: #17151c; color: #fff; border-radius: 18px 18px 6px 6px; text-align: center; padding: 14px; font: 800 1.1rem var(--display); overflow-wrap: anywhere; } .ladder .rung { display: grid; grid-template-columns: 34px 1fr auto; align-items: center; gap: 10px; background: var(--panel); border-radius: 13px; padding: 9px 13px; font-weight: 700; animation: climb .5s backwards; } .ladder .rung.me { background: var(--spark); transform: scale(1.03); } .ladder .rung small { font-weight: 600; } @keyframes climb { from { transform: translateY(22px); opacity: 0; } }`,
  solidity: studio("SkipAhead", `
    struct Person { uint256 id; address who; string name; uint256 from; uint256 friends; bool inside; }
    struct Look { uint256 time; string title; uint256 count; uint256 inside; uint256 mine; Person[] people; }

    string public title;
    uint256 public inside;
    Person[] private people;
    mapping(address => uint256) public idOf;

    function openList(string calldata title_) external onlyPublisher {
        _words(title_);
        title = title_;
    }

    /// from is the number in a friend's link, or 0.
    function join(string calldata name, uint256 from) external {
        if (bytes(title).length == 0 || people.length == 500) revert NotOpenRightNow();
        if (idOf[_msgSender()] != 0) revert AlreadyDone();
        if (from > people.length) from = 0;
        _words(name);
        people.push(Person(people.length + 1, _msgSender(), name, from, 0, false));
        idOf[_msgSender()] = people.length;
        if (from != 0) ++people[from - 1].friends;
    }

    function letIn(uint256 count) external onlyPublisher {
        if (count == 0 || count > 10 || inside + count > people.length) revert CheckTheDetails();
        for (uint256 k; k < count; ++k) {
            uint256 best = people.length;
            for (uint256 i; i < people.length; ++i) {
                if (people[i].inside) continue;
                if (best == people.length || people[i].friends > people[best].friends) best = i;
            }
            people[best].inside = true;
        }
        inside += count;
    }

    function look(address user) external view returns (Look memory) { return Look(block.timestamp, title, people.length, inside, idOf[user], people); }
`),
  code: `
const sample: Data = { time: T, title: "Campus thrift market, early entry", count: 48n, inside: 10n, mine: 21n, people: [["Bola", 9], ["Chidi", 7], ["Efe", 6], ["Ada", 4], ["Femi", 3], ["Gozie", 2]].map(([name, friends], i) => ({ id: name === "Ada" ? 21n : BigInt(i + 11), who: P(name === "Ada" ? 1 : i + 2), name: String(name), from: 0n, friends: BigInt(friends), inside: false })) };
/** The number of the friend whose link brought this person. */
const invitedBy = () => BigInt(/^#from=([0-9]{1,6})$/.exec(location.hash)?.[1] ?? 0);

function view({ d, me, boss }: Ctx<Data>): View {
  const line = d.people.filter((p) => !p.inside).sort((a, b) => Number(b.friends - a.friends) || Number(a.id - b.id)), mine = d.people.find((p) => p.id === d.mine), place = line.findIndex((p) => p.id === d.mine) + 1, ahead = place > 1 ? line[place - 2] : undefined, open = Boolean(d.title);
  const host = d.people.find((p) => p.id === invitedBy());
  return {
    scene: <div className="ladder"><div className="door">{d.title || "What’s behind the door?"}</div>{(line.length ? line.slice(0, place > 5 ? 4 : 5) : []).concat(place > 5 && mine ? [mine] : []).map((p, i) => <div key={String(p.id)} className={"rung" + (p.id === d.mine ? " me" : "")} style={{ animationDelay: i * 60 + "ms" }}><b>{line.indexOf(p) + 1}</b><span>{p.id === d.mine ? "You" : p.name}</span><small>{many(p.friends, "friend")}</small></div>)}{!line.length && <div className="rung"><b>1</b><span>This could be you</span><small /></div>}</div>,
    stats: [["In line", String(line.length)], ["Already in", String(d.inside)], ["Your friends", String(mine?.friends ?? 0n)]],
    title: !open ? (boss ? "What are they waiting for?" : "Opening soon") : mine?.inside ? "You’re in" : mine ? "You’re number " + place : "Get in line", text: !open ? "Say what’s behind the door and start the list." : mine?.inside ? "The door is open for you." : mine ? (ahead ? many(ahead.friends - mine.friends + (ahead.id < mine.id ? 1n : 0n), "more friend", "more friends") + " takes you past " + ahead.name + "." : "Nobody is ahead of you. Keep it that way.") : host ? host.name + " brought you. Joining moves them up too." : "It’s free, and you can move up right after.",
    acts: [!open && boss && { label: "Open the list", done: "The list is open", method: "openList", fields: [{ key: "title", label: "What’s it for?", kind: "text", hint: "Early entry, thrift market" }], args: (f) => [f.text("title")] }, open && !mine && !boss && { label: "Join the list", done: "You’re in line", method: "join", fields: [{ key: "name", label: "Your name", kind: "text", hint: "Ada" }], args: (f) => [f.text("name"), invitedBy()] },
      boss && line.length > 0 && { label: "Let people in", done: "The door is open", method: "letIn", fields: [{ key: "count", label: "How many from the front?", kind: "number", start: String(Math.min(5, line.length)) }], args: (f) => [f.int("count")] }],
    extra: mine && !mine.inside && <section className="panel"><h2>Your link</h2><p>Everyone who joins from it moves you up.</p><SendLink label="Send my link" text={"Join me on the list for " + d.title + ":"} url={location.href.split("#")[0] + "#from=" + mine.id} /></section>,
    list: { title: "The line", empty: "Nobody yet. First in line starts at the front.", cards: line.slice(0, 20).map((p, i) => ({ id: String(p.id), title: i + 1 + ". " + p.name, note: many(p.friends, "friend") + " brought", tag: same(p.who, me) ? "You" : undefined, tone: "good" })) },
  };
}`,
  safety: {
    setup: 'app.openList("Market"); app.join("Ada", 0);',
    access: `expectRevert(guest, address(app), abi.encodeCall(app.letIn, (1)), "only the host opens the door");
        expectRevert(guest, address(app), abi.encodeCall(app.openList, ("Mine")), "only the host names the list");
        try app.join("Again", 1) { assertTrue(false, "one place each"); } catch {}`,
    action: "", nested: "", state: "app.letIn(1);",
  },
  main: { act: "Open the list", done: "The list is open", fields: [["What’s it for?", "Early entry, thrift market"]] },
});

const sevenStraight = studioApp({
  day: 67, id: "seven-straight", quest: "grow", level: 2, name: "Seven Straight",
  heading: "Seven days. No excuses.", tagline: "Put G$ behind a habit, tick it off every day, and get it all back.",
  mission: "Ship a habit tracker with something on the line.",
  icon: "Flame", contractName: "SevenStraight",
  how: ["Say what you’ll do every day for seven days and put G$ behind it.", "Tick it off once a day with a line about how it went.", "Every day you tick saves a seventh of your G$.", "What you miss goes into the bonus pot.", "Do all seven and you get everything back, plus a tenth of the bonus pot, up to a fifth of what you put in."],
  css: `.flames { width: min(420px, 100%); display: grid; grid-template-columns: repeat(7, 1fr); gap: 5px; } .flames div { display: grid; justify-items: center; gap: 4px; font-size: .76rem; font-weight: 800; } .flames svg { width: 100%; } .flames .lit .f { animation: lick 1.3s ease-in-out infinite; transform-origin: 50% 90%; } .flames .off { opacity: .35; } .flames .today { background: var(--panel); border-radius: 12px; } .goal { font: 800 1.4rem/1.2 var(--display); color: var(--link); overflow-wrap: anywhere; text-align: center; } @keyframes lick { 50% { transform: scale(1.06, .93) skewX(3deg); } }`,
  solidity: studio("SevenStraight", `
    struct Run { uint256 id; address who; string goal; uint256 stake; uint256 first; uint256 done; uint256 count; uint256 cheers; string note; bool closed; }
    struct Look { uint256 time; uint256 pages; uint256 bonus; uint256 perfect; uint256 today; uint256 mine; Run my; Run[] runs; }

    uint256 public bonus;
    uint256 public perfect;
    Run[] private runs;
    mapping(address => uint256) public runOf;
    mapping(uint256 => mapping(address => uint256)) private lastCheer;

    function begin(string calldata goal, uint256 stake) external nonReentrant {
        if (runOf[_msgSender()] != 0) revert AlreadyDone();
        if (stake < 7 ether) revert CheckTheDetails();
        _words(goal);
        Run storage run = runs.push();
        (run.id, run.who, run.goal) = (runs.length, _msgSender(), goal);
        (run.stake, run.first) = (stake, block.timestamp / 1 days);
        runOf[_msgSender()] = run.id;
        _take(stake);
    }

    /// done has one bit for each day, so a day can only be ticked once and only on that day.
    function tick(string calldata note) external {
        if (runOf[_msgSender()] == 0) revert NotForThisWallet();
        Run storage run = runs[runOf[_msgSender()] - 1];
        uint256 at = block.timestamp / 1 days - run.first;
        if (at > 6) revert NotOpenRightNow();
        if (run.done >> at & 1 == 1) revert AlreadyDone();
        _words(note);
        run.done |= 1 << at;
        ++run.count;
        run.note = note;
    }

    function finish() external nonReentrant {
        if (runOf[_msgSender()] == 0) revert NotForThisWallet();
        Run storage run = runs[runOf[_msgSender()] - 1];
        if (run.count != 7 && block.timestamp / 1 days < run.first + 7) revert NotOpenRightNow();
        runOf[_msgSender()] = 0;
        run.closed = true;
        uint256 out = run.stake;
        if (run.count == 7) {
            uint256 extra = _min(bonus / 10, run.stake / 5);
            bonus -= extra;
            ++perfect;
            out += extra;
        } else {
            out = run.stake * run.count / 7;
            bonus += run.stake - out;
        }
        _give(_msgSender(), out);
    }

    function cheer(uint256 id) external {
        uint256 today = block.timestamp / 1 days;
        if (id == 0 || id > runs.length || runs[id - 1].closed || runs[id - 1].who == _msgSender()) revert CheckTheDetails();
        if (lastCheer[id][_msgSender()] == today) revert AlreadyDone();
        lastCheer[id][_msgSender()] = today;
        ++runs[id - 1].cheers;
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        (uint256 top, uint256 size) = _page(runs.length, back, 12);
        v = Look(block.timestamp, _pages(runs.length, 12), bonus, perfect, block.timestamp / 1 days, runOf[user], runOf[user] == 0 ? v.my : runs[runOf[user] - 1], new Run[](size));
        for (uint256 i; i < size; ++i) v.runs[i] = runs[top - 1 - i];
    }
`),
  code: `
const run = (id: number, n: number, goal: string, stake: number, done: number, count: number, note: string, cheers: number) => ({ id: BigInt(id), who: P(n), goal, stake: G(stake), first: 20829n, done: BigInt(done), count: BigInt(count), cheers: BigInt(cheers), note, closed: false });
const sample: Data = { time: T, pages: 1n, bonus: G(940), perfect: 31n, today: 20833n, mine: 44n, my: run(44, 1, "Read ten pages before bed", 700, 0b1011, 3, "Finished the chapter", 6), runs: [run(44, 1, "Read ten pages before bed", 700, 0b1011, 3, "Finished the chapter", 6), run(43, 2, "Run round the pitch", 350, 0b11111, 5, "Legs gone, still did it", 11), run(42, 3, "Post one design", 1400, 0b10111, 4, "Poster number four", 3)] };

function view({ d, me, now }: Ctx<Data>): View {
  const mine = d.mine ? d.my : undefined, at = mine ? Number(d.today - mine.first) : 0, over = mine && (at > 6 || mine.count === 7n), ticked = mine && at < 7 && (mine.done >> BigInt(at)) & 1n, back = mine ? (mine.count === 7n ? mine.stake + (d.bonus / 10n < mine.stake / 5n ? d.bonus / 10n : mine.stake / 5n) : mine.stake * mine.count / 7n) : 0n;
  return {
    scene: <><p className="goal">{mine?.goal ?? "What will you do every day?"}</p><div className="flames" role="img" aria-label={mine ? many(mine.count, "day") + " of 7 done" : "Seven days waiting"}>{Array.from({ length: 7 }, (_, i) => { const lit = mine && (mine.done >> BigInt(i)) & 1n, missed = mine && !lit && i < at; return <div key={i} className={(lit ? "lit" : missed ? "off" : "") + (mine && i === at ? " today" : "")}><svg viewBox="0 0 50 66"><path className="f" d="M25 4q4 14 14 24 8 10 5 21-4 13-19 13T6 49q-3-10 5-19 3 5 6 6-2-18 8-32z" fill={lit ? "var(--accent)" : "#fff"} stroke="var(--accent)" strokeWidth="2.5" strokeDasharray={lit ? undefined : "4 4"} />{lit ? <path className="f" d="M25 30q3 9 8 14 3 12-8 13-11-1-8-13 5-4 8-14z" fill="var(--spark)" /> : null}{missed ? <path d="M17 38l16 14m0-14L17 52" stroke="var(--accent)" strokeWidth="3" /> : null}</svg>{i + 1}</div>; })}</div></>,
    stats: [["Bonus pot", gd(d.bonus)], ["Perfect weeks", String(d.perfect)], mine ? ["Saved so far", gd(mine.stake * mine.count / 7n)] : ["Running now", String(d.runs.filter((r) => !r.closed).length)]],
    title: !mine ? "Start your seven" : over ? (mine.count === 7n ? "All seven. Unreal" : "Your week is over") : ticked ? "Done for today" : "Day " + (at + 1) + ". Did you do it?", text: !mine ? "Pick one small thing and put a little G$ behind it." : over ? (mine.count === 7n ? "Everything back, plus your share of the bonus pot." : "You did " + mine.count + " of 7. Collect what you saved and go again.") : ticked ? "Next tick opens in " + left((Number(d.today) + 1) * DAY, now) + "." : "Tick it before 1am Lagos time to save " + gd(mine.stake / 7n) + ".",
    acts: [!mine && { label: "Start my seven days", done: "Day one starts now", method: "begin", fields: [{ key: "goal", label: "Every day I’ll…", kind: "text", hint: "Read ten pages" }, { key: "stake", label: "G$ behind it (7 or more)", kind: "gd", hint: "70" }], args: (f) => [f.text("goal"), f.gd("stake")], spend: (f) => f.gd("stake") }, mine && !over && !ticked && { label: "Tick today", done: "Another flame lit", method: "tick", fields: [{ key: "note", label: "How did it go?", kind: "text", hint: "Finished the chapter" }], args: (f) => [f.text("note")] }, over && { label: "Collect " + gd(back), done: "Week closed", method: "finish" }],
    list: { title: "Everyone’s runs", empty: "Nobody’s running yet.", cards: d.runs.map((r) => ({ id: String(r.id), title: r.goal, value: gd(r.stake), bar: Number(r.count) / 7, note: who(r.who, me) + (r.note ? ": “" + r.note + "”" : ""), tag: r.closed ? (r.count === 7n ? "Perfect" : "Finished") : many(r.cheers, "cheer"), tone: r.closed && r.count === 7n ? "good" : undefined, acts: [!r.closed && !same(r.who, me) && { label: "Cheer them on", done: "They’ll see it", method: "cheer", args: () => [r.id] }] })) },
  };
}`,
  safety: {
    access: `app.begin("Read", 70 ether);
        expectRevert(guest, address(app), abi.encodeCall(app.finish, ()), "a stranger has no run");
        expectRevert(guest, address(app), abi.encodeCall(app.tick, ("Done")), "a stranger can't tick");
        try app.finish() { assertTrue(false, "no early exit"); } catch {}
        assertEq(app.held(), 70 ether, "the stake stays put");`,
    action: 'app.begin("Read", 70 ether);', nested: 'app.begin("Read", 70 ether)', state: 'assertEq(app.held(), 70 ether, "one stake");',
  },
  main: { act: "Start my seven days", done: "Day one starts now", fields: [["Every day I’ll…", "Read ten pages"], ["G$ behind it (7 or more)", "70"]] },
});

const kioskTill = studioApp({
  day: 68, id: "kiosk-till", quest: "grow", level: 3, name: "Kiosk Till",
  heading: "Buy nine. The tenth is free.", tagline: "A real till for a small shop, with a stamp card that fills itself.",
  mission: "Ship a shop till that brings customers back.",
  icon: "Store", contractName: "KioskTill",
  how: ["The shop puts its products up with prices.", "Tap to buy. You get an order number to show at the counter.", "You get a stamp when the shop hands over what you paid for. Nine stamps and your next one is free, up to the average you’ve been paying.", "The shop taps when it hands your order over, and collects its takings any time.", "If an order isn’t handed over in a day, take your G$ back, or your stamps if it was a free one."],
  css: `.stamps { width: min(390px, 100%); background: var(--panel); border-radius: 20px; padding: 16px; display: grid; gap: 12px; box-shadow: 0 14px 30px -22px #0009; } .stamps h3 { margin: 0; font: 800 1.15rem var(--display); display: flex; justify-content: space-between; gap: 8px; } .stamps .grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; } .stamps .grid span { aspect-ratio: 1; border-radius: 50%; border: 2.5px dashed var(--accent); display: grid; place-items: center; font-weight: 800; color: var(--link); } .stamps .grid .on { background: var(--accent); border-style: solid; color: var(--on); rotate: -9deg; } .stamps .grid .free { background: var(--spark); color: #17151c; border-color: #17151c; font-size: .74rem; }
.week { width: 100%; display: flex; align-items: end; gap: 6px; height: 88px; } .week div { flex: 1; display: grid; align-content: end; justify-items: center; font-size: .7rem; font-weight: 700; height: 100%; } .week i { width: 100%; background: var(--accent); border-radius: 6px 6px 0 0; min-height: 3px; }`,
  solidity: studio("KioskTill", `
    error PriceChanged();
    error NineStampsFirst();

    struct Product { uint256 id; string name; uint256 price; uint256 sold; bool off; }
    struct Order { uint256 id; address who; uint256 product; uint256 paid; uint256 at; uint8 state; }
    struct Look { uint256 time; uint256 pages; string shop; uint256 takings; uint256 stamps; uint256 average; uint256 today; uint256 waiting; uint256[7] week; Product[] products; Order[] orders; }

    /// Order state: 0 waiting, 1 handed over, 2 refunded.
    string public shop;
    uint256 public takings;
    Product[] private products;
    Order[] private orders;
    mapping(address => uint256[]) private ordersBy;
    uint256 public waiting;
    mapping(address => uint256) public stampsOf;
    mapping(address => uint256) private spentOn;
    /// What a free order used up, so a refund can give it back.
    struct Card { uint256 stamps; uint256 spent; }
    mapping(uint256 => Card) private usedFor;
    mapping(uint256 => uint256) private sales;

    function addProduct(string calldata shop_, string calldata name, uint256 price) external onlyPublisher {
        if (bytes(shop).length == 0) { _words(shop_); shop = shop_; }
        _words(name);
        if (price == 0 || products.length == 30) revert CheckTheDetails();
        products.push(Product(products.length, name, price, 0, false));
    }

    function setProduct(uint256 id, uint256 price, bool off) external onlyPublisher {
        if (id >= products.length || price == 0) revert CheckTheDetails();
        (products[id].price, products[id].off) = (price, off);
    }

    function buy(uint256 id, uint256 price) external nonReentrant {
        Product storage product = _open(id);
        if (price != product.price) revert PriceChanged();
        ++product.sold;
        _order(id, price);
        _take(price);
    }

    function buyFree(uint256 id) external {
        Product storage product = _open(id);
        address me = _msgSender();
        if (stampsOf[me] < 9) revert NineStampsFirst();
        if (product.price > spentOn[me] / stampsOf[me]) revert CheckTheDetails();
        usedFor[orders.length + 1] = Card(stampsOf[me], spentOn[me]);
        (stampsOf[me], spentOn[me]) = (0, 0);
        ++product.sold;
        _order(id, 0);
    }

    function _open(uint256 id) private view returns (Product storage) {
        if (id >= products.length || products[id].off) revert NotOpenRightNow();
        return products[id];
    }

    function _order(uint256 id, uint256 paid) private {
        orders.push(Order(orders.length + 1, _msgSender(), id, paid, block.timestamp, 0));
        ordersBy[_msgSender()].push(orders.length);
        ++waiting;
    }

    /// The stamp comes with the goods, so an order that's refunded never earns one.
    function handOver(uint256 id) external onlyPublisher {
        Order storage order = _waiting(id);
        order.state = 1;
        takings += order.paid;
        sales[block.timestamp / 1 days] += order.paid;
        --waiting;
        if (order.paid == 0) return;
        ++stampsOf[order.who];
        spentOn[order.who] += order.paid;
    }

    function refund(uint256 id) external nonReentrant {
        Order storage order = _waiting(id);
        if (_msgSender() != publisher && (_msgSender() != order.who || block.timestamp < order.at + 1 days)) revert NotOpenRightNow();
        order.state = 2;
        --waiting;
        stampsOf[order.who] += usedFor[id].stamps;
        spentOn[order.who] += usedFor[id].spent;
        _give(order.who, order.paid);
    }

    function _waiting(uint256 id) private view returns (Order storage) {
        if (id == 0 || id > orders.length || orders[id - 1].state != 0) revert AlreadyDone();
        return orders[id - 1];
    }

    function collect() external onlyPublisher nonReentrant {
        uint256 out = takings;
        if (out == 0) revert NothingToCollect();
        takings = 0;
        _give(publisher, out);
    }

    /// The shop sees everyone's orders. A customer sees their own.
    function look(address user, uint256 back) external view returns (Look memory v) {
        v.time = block.timestamp;
        v.shop = shop;
        v.takings = takings;
        v.stamps = stampsOf[user];
        v.average = v.stamps == 0 ? 0 : spentOn[user] / v.stamps;
        v.today = block.timestamp / 1 days;
        for (uint256 i; i < 7; ++i) v.week[i] = sales[v.today - 6 + i];
        v.products = products;
        v.waiting = waiting;
        bool all = user == publisher;
        uint256[] storage mine = ordersBy[user];
        v.pages = _pages(all ? orders.length : mine.length, 15);
        (uint256 top, uint256 size) = _page(all ? orders.length : mine.length, back, 15);
        v.orders = new Order[](size);
        for (uint256 i; i < size; ++i) v.orders[i] = orders[(all ? top - i : mine[top - 1 - i]) - 1];
    }
`),
  code: `
const sample: Data = { time: T, pages: 1n, shop: "Iya Basira’s Kiosk", takings: G(6200), stamps: 6n, average: G(180), today: 20833n, waiting: 1n, week: [G(900), G(1400), G(700), G(2100), G(1800), G(2600), G(1500)], products: [["Puff puff, bag of 10", 150, 64], ["Cold zobo", 200, 41], ["Indomie and egg", 600, 23]].map(([name, price, sold], id) => ({ id: BigInt(id), name: String(name), price: G(Number(price)), sold: BigInt(sold), off: false })), orders: [{ id: 128n, who: P(1), product: 0n, paid: G(150), at: T - 200n, state: 0 }] };

function view({ d, me, boss, now, back }: Ctx<Data>): View {
  const free = d.stamps >= 9n, top = Math.max(1, ...d.week.map(Number)), waiting = d.orders.filter((o) => o.state === 0), sold = d.products.reduce((n, p) => n + p.sold, 0n);
  const add: Act = { label: "Add a product", done: "On the shelf", method: "addProduct", fields: [...(d.shop ? [] : [{ key: "shop", label: "Shop name", kind: "text" as const, hint: "Iya Basira’s Kiosk" }]), { key: "name", label: "What do you sell?", kind: "text", hint: "Puff puff, bag of 10" }, { key: "price", label: "Price (G$)", kind: "gd", hint: "150" }], args: (f) => [d.shop || f.text("shop"), f.text("name"), f.gd("price")] };
  return {
    scene: boss ? <div className="stamps"><h3><span>{d.shop || "Your shop"}</span><span>{gd(d.week.reduce((a, b) => a + b, 0n))}</span></h3><div className="week" role="img" aria-label="Sales this week">{d.week.map((v, i) => <div key={i}><i style={{ height: Number(v) / top * 60 + "px" }} />{new Date((Number(d.today) - 6 + i) * DAY * 1000).toLocaleDateString("en-NG", { weekday: "short", timeZone: "UTC" })}</div>)}</div></div>
      : <div className="stamps"><h3><span>{d.shop || "The shop"}</span><span>{d.stamps > 9n ? 9 : String(d.stamps)}/9</span></h3><div className="grid" role="img" aria-label={many(d.stamps, "stamp")}>{Array.from({ length: 10 }, (_, i) => <span key={i} className={i === 9 ? "free" : i < Number(d.stamps) ? "on" : ""}>{i === 9 ? "FREE" : i < Number(d.stamps) ? <svg viewBox="0 0 24 24" width="60%"><path d="M4 13l5 5L20 6" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></svg> : i + 1}</span>)}</div></div>,
    stats: [["Things sold", String(sold)], [boss ? "To hand over" : "Your orders", String(boss ? d.waiting : d.orders.length)], boss ? ["Takings", gd(d.takings)] : ["Stamps", String(d.stamps)]],
    title: !d.shop ? (boss ? "Open your shop" : "Opening soon") : boss ? (d.waiting ? many(d.waiting, "order") + " waiting" : "All handed over") : waiting.length ? "Show number " + waiting[0].id : free ? "Your next one is free" : "What’ll it be?", text: !d.shop ? "Name it and add the first thing you sell." : boss ? "Tap an order below when you hand it over." : waiting.length ? "Show this at the counter to collect your " + (d.products[Number(waiting[0].product)]?.name ?? "order") + "." : free ? "Anything up to " + gd(d.average) + " is on the house." : many(9n - d.stamps, "stamp") + " to a free one.",
    acts: [boss && d.takings > 0n && { label: "Collect " + gd(d.takings), done: "Takings collected", method: "collect" }, boss && add],
    list: { title: boss ? "Orders and shelf" : "On the shelf", empty: "The shelf is empty.", cards: [...d.orders.map((o) => ({ id: "o" + o.id, title: "No. " + o.id + " · " + (d.products[Number(o.product)]?.name ?? ""), value: o.paid ? gd(o.paid) : "Free", tag: ["Waiting", "Collected", "Refunded"][o.state], tone: o.state ? "good" as const : "warn" as const, note: boss ? who(o.who, me) : undefined,
      acts: [boss && !o.state && { label: "Handed over", done: "Sold", method: "handOver", args: () => [o.id] }, !o.state && (boss || now >= Number(o.at) + DAY) && { label: "Refund", done: "Refunded", method: "refund", args: () => [o.id] }] })),
      ...d.products.filter((p) => !back && (boss || !p.off)).map((p) => ({ id: "p" + p.id, title: p.name, value: gd(p.price), note: p.sold + " sold", tag: p.off ? "Hidden" : undefined, acts: boss ? [{ label: p.off ? "Put it back" : "Take it off", done: "Shelf updated", method: "setProduct", args: () => [p.id, p.price, !p.off] }] : [free && p.price <= d.average ? { label: "Get it free", done: "On the house", method: "buyFree", args: () => [p.id] } : { label: "Buy", done: "Order in. Show your number", method: "buy", args: () => [p.id, p.price], spend: p.price }] }))] },
  };
}`,
  safety: {
    setup: 'app.addProduct("Kiosk", "Puff puff", 100 ether);',
    access: `app.buy(0, 100 ether);
        expectRevert(guest, address(app), abi.encodeCall(app.refund, (1)), "a stranger cannot refund an order");
        expectRevert(guest, address(app), abi.encodeCall(app.collect, ()), "only the shop collects");
        expectRevert(guest, address(app), abi.encodeCall(app.buyFree, (0)), "nine stamps first");
        assertEq(app.takings(), 0, "nothing is earned before it's handed over");`,
    action: "app.buy(0, 100 ether);", nested: "app.buy(0, 100 ether)", state: 'assertEq(app.held(), 100 ether, "paid once");',
  },
  main: { act: "Add a product", done: "On the shelf", fields: [["Shop name", "Iya Basira’s Kiosk"], ["What do you sell?", "Puff puff"], ["Price (G$)", "150"]] },
});

const treasureTrail = studioApp({
  day: 69, id: "treasure-trail", quest: "grow", level: 3, name: "Treasure Trail",
  heading: "Scan. Solve. Run.", tagline: "Hide four codes around town. The first people to find them all share the prize.",
  mission: "Ship a real life treasure hunt with codes to print.",
  icon: "Map", contractName: "TreasureTrail", imports: 'import type { Hex } from "viem";\nimport { generatePrivateKey, privateKeyToAccount } from "viem/accounts";',
  how: ["Write four clues and choose the prize. You get a code to print for each spot.", "Hide the codes. Clue 1 leads to spot 1, and so on.", "Hunters scan each code with their phone camera and claim the spot, in order.", "Each find opens the next clue.", "The first to finish share the prize. After 14 days the maker can take back what’s left.", "Your codes stay on the phone you made them on, so print or save them that day."],
  css: `.map { width: min(400px, 100%); } .codes { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; } .codes figure { margin: 0; background: var(--panel); border-radius: 14px; padding: 10px; text-align: center; font-weight: 700; } .codes svg { width: 100%; display: block; }
@media print { body * { visibility: hidden; } .codes, .codes * { visibility: visible; } .codes { position: absolute; inset: 0; } }`,
  solidity: studio("TreasureTrail", `
    error FindTheOnesBeforeIt();

    struct Trail { uint256 id; address maker; string name; string[4] clues; address[4] keys; uint256 prize; uint256 winners; uint256 finished; uint256 made; bool closed; }
    struct Look { uint256 time; uint256 trails; uint256 finds; uint256 found; Trail trail; address[] finishers; }

    uint256 public finds;
    Trail[] private trails;
    mapping(uint256 => address[]) private finishers;
    mapping(uint256 => mapping(address => uint256)) public foundBy;

    /// words: the trail's name, then its four clues. Each key belongs to one printed code.
    function makeTrail(string[5] calldata words, address[4] calldata keys, uint256 prize, uint256 winners) external nonReentrant {
        if (trails.length != 0 && !trails[trails.length - 1].closed) revert NotOpenRightNow();
        if (winners == 0 || winners > 50) revert CheckTheDetails();
        for (uint256 i; i < 5; ++i) _words(words[i]);
        Trail storage trail = trails.push();
        trail.id = trails.length - 1;
        trail.name = words[0];
        for (uint256 i; i < 4; ++i) {
            if (keys[i] == address(0)) revert CheckTheDetails();
            trail.clues[i] = words[i + 1];
            trail.keys[i] = keys[i];
        }
        (trail.maker, trail.prize, trail.winners, trail.made) = (_msgSender(), prize, winners, block.timestamp);
        _take(prize);
    }

    /// What a printed code signs: it names the finder, so a find can't be copied from Celo.
    function findHash(uint256 id, uint256 spot, address who) public view returns (bytes32) { return keccak256(abi.encode(block.chainid, address(this), id, spot, who)); }

    function claimSpot(uint256 id, uint256 spot, bytes calldata signature) external nonReentrant {
        address me = _msgSender();
        if (id >= trails.length || trails[id].closed) revert NotOpenRightNow();
        Trail storage trail = trails[id];
        if (trail.maker == me || spot > 3) revert NotForThisWallet();
        if (foundBy[id][me] > spot) revert AlreadyDone();
        if (foundBy[id][me] < spot) revert FindTheOnesBeforeIt();
        if (ECDSA.recover(MessageHashUtils.toEthSignedMessageHash(findHash(id, spot, me)), signature) != trail.keys[spot]) revert CheckTheDetails();
        foundBy[id][me] = spot + 1;
        ++finds;
        if (spot != 3) return;
        ++trail.finished;
        finishers[id].push(me);
        if (trail.finished == trail.winners) trail.closed = true;
        _give(me, trail.prize / trail.winners);
    }

    function closeTrail(uint256 id) external nonReentrant {
        if (id >= trails.length || trails[id].maker != _msgSender()) revert NotForThisWallet();
        Trail storage trail = trails[id];
        if (trail.closed) revert AlreadyDone();
        if (block.timestamp < trail.made + 14 days) revert NotOpenRightNow();
        trail.closed = true;
        _give(trail.maker, trail.prize - trail.prize / trail.winners * trail.finished);
    }

    function look(address user) external view returns (Look memory v) {
        v.time = block.timestamp;
        v.trails = trails.length;
        v.finds = finds;
        if (trails.length == 0) return v;
        uint256 last = trails.length - 1;
        v.found = foundBy[last][user];
        v.trail = trails[last];
        v.finishers = finishers[last];
    }
`, 'import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";\nimport {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";\n'),
  code: `
const NOBODY = "0x" + "0".repeat(40) as Address;
const sample: Data = { time: T, trails: 3n, finds: 57n, found: 2n, trail: { id: 2n, maker: P(3), name: "Freshers’ treasure run", clues: ["Where the morning buses stop", "Under the clock that’s always late", "The loudest corner of the library", "Where every match is won"], keys: [NOBODY, NOBODY, NOBODY, NOBODY], prize: G(3000), winners: 10n, finished: 4n, made: T - 200000n, closed: false }, finishers: [P(4), P(5), P(6), P(7)] };
/** Each spot's secret is made on the maker's phone and travels only inside its printed code. */
const spotKey = (key: string) => "treasure-trail:" + key.toLowerCase();
const saved = (key: string) => { try { return localStorage.getItem(spotKey(key)); } catch { return null; } };
const scanned = () => { const [, id, spot, secret] = /^#find=([0-9]+)[.]([0-3])[.](0x[0-9a-f]{64})$/.exec(location.hash) ?? []; return secret ? { id: BigInt(id), spot: BigInt(spot), secret: secret as Hex } : undefined; };
const codeLink = (id: bigint, spot: number, secret: string) => location.href.split("#")[0] + "#find=" + id + "." + spot + "." + secret;
` + QR + `

function view({ d, me, now }: Ctx<Data>): View {
  const t = d.trail, live = d.trails > 0n && !t.closed, maker = live && same(t.maker, me), found = Number(d.found), code = scanned(), here = live && code && code.id === t.id ? code : undefined, each = t.winners ? t.prize / t.winners : 0n, codes = maker ? t.keys.map(saved) : [], spots = [[62, 196], [142, 120], [236, 176], [318, 74]];
  const make: Act = { label: "Make a trail", done: "Now print your codes", method: "makeTrail", fields: [{ key: "name", label: "Trail name", kind: "text", hint: "Freshers’ treasure run" }, ...[1, 2, 3, 4].map((i) => ({ key: "c" + i, label: "Clue " + i, kind: "text" as const, hint: ["Where the morning buses stop", "Under the clock that’s always late", "The loudest corner of the library", "Where every match is won"][i - 1] })), { key: "prize", label: "Total prize (G$)", kind: "gd", hint: "1000" }, { key: "winners", label: "Shared by the first…", kind: "pick", start: "5", options: [["1", "1 person"], ["3", "3 people"], ["5", "5 people"], ["10", "10 people"], ["20", "20 people"]] }],
    args: (f) => { const words = [f.text("name"), f.text("c1"), f.text("c2"), f.text("c3"), f.text("c4")], prize = f.gd("prize"), secrets = [0, 1, 2, 3].map(() => generatePrivateKey()), keys = secrets.map((s) => privateKeyToAccount(s).address); keys.forEach((key, i) => localStorage.setItem(spotKey(key), secrets[i])); return [words, keys, prize, f.int("winners")]; }, spend: (f) => f.gd("prize") };
  const claim: Act | false = here !== undefined && !maker && Number(here.spot) === found && { label: "Claim spot " + (found + 1), done: found === 3 ? "You finished the trail" : "Found it. Next clue is open", method: "claimSpot", args: async () => { const hash = await publicClient.readContract({ address: address!, abi: TreasureTrailAbi, functionName: "findHash", args: [here.id, here.spot, me], authorizationList: undefined }); return [here.id, here.spot, await privateKeyToAccount(here.secret).signMessage({ message: { raw: hash } })]; } };
  return {
    scene: <svg className="map" viewBox="0 0 380 260" role="img" aria-label={found + " of 4 spots found"}><path d="M8 20l90-12 92 14 92-14 90 12v226l-90 10-92-12-92 12-90-10z" fill="#f6e3b8" stroke="var(--accent)" strokeWidth="4" strokeLinejoin="round" /><path d="M98 8v238M190 22v222M282 8v240" stroke="var(--accent)" strokeOpacity=".16" strokeWidth="2" /><path d="M20 70q40-20 70 6t70-8M210 226q40-22 80 2t80-10" stroke="#7bb7c9" strokeWidth="7" fill="none" opacity=".6" /><path d="M62 196Q80 130 142 120T236 176 318 74" fill="none" stroke="var(--accent)" strokeWidth="5" strokeDasharray="3 13" strokeLinecap="round" />
      {spots.map(([x, y], i) => i === 3 && found < 4 ? <path key={i} d={"M" + (x - 15) + " " + (y - 15) + "l30 30m0-30l-30 30"} stroke="#c1121f" strokeWidth="9" strokeLinecap="round" /> : <g key={i}><path d={"M" + x + " " + (y + 6) + "c-26-28-18-48 0-48s26 20 0 48z"} fill={i < found ? "var(--spark)" : i === found ? "#c1121f" : "#fff"} stroke="#17151c" strokeWidth="3" /><text x={x} y={y - 17} textAnchor="middle" fontSize="15" fontWeight="800" fill={i === found ? "#fff" : "#17151c"}>{i + 1}</text></g>)}</svg>,
    stats: [["Prize each", gd(each)], ["Prizes left", live ? String(t.winners - t.finished) : "0"], ["Spots found, all time", String(d.finds)]],
    title: !live ? "Hide something" : maker ? "Print and hide your codes" : claim ? "You found spot " + (found + 1) : found === 4 ? "You finished" : "Clue " + (found + 1), text: !live ? "Four clues, four codes, one prize. Send your friends running." : maker ? "Each code belongs to one spot. Hunters scan them in order." : here && Number(here.spot) > found ? "This is spot " + (Number(here.spot) + 1) + ", but you still need spot " + (found + 1) + "." : claim ? "Claim it to open the next clue." : found === 4 ? "The prize went to your wallet." : "“" + t.clues[found] + "”",
    acts: [claim, !live && make, maker && now >= Number(t.made) + 14 * DAY && { label: "Close and take back the rest", done: "Trail closed", method: "closeTrail", args: () => [t.id] }],
    extra: maker && (codes.every(Boolean) ? <section className="panel"><h2>Your four codes</h2><div className="codes">{codes.map((secret, i) => <figure key={i}><Qr text={codeLink(t.id, i, secret!)} />Spot {i + 1}</figure>)}</div><button type="button" className="second" onClick={() => print()}>Print them</button></section> : <section className="panel"><p>The codes are on the phone you made this trail with. Open the app there to print them.</p></section>),
    list: { title: "First to finish", empty: "Nobody has finished yet.", cards: d.finishers.map((f, i) => ({ id: f, title: i + 1 + ". " + who(f, me), value: gd(each), tag: "Finished", tone: "good" })) },
  };
}`,
  safety: {
    access: `app.makeTrail(["Run", "A", "B", "C", "D"], [address(5), address(6), address(7), address(8)], 100 ether, 2);
        expectRevert(guest, address(app), abi.encodeCall(app.claimSpot, (0, 0, new bytes(65))), "no code, no find");
        expectRevert(guest, address(app), abi.encodeCall(app.claimSpot, (0, 3, new bytes(65))), "spots go in order");
        expectRevert(guest, address(app), abi.encodeCall(app.closeTrail, (0)), "only the maker closes it");
        assertEq(app.held(), 100 ether, "the prize stays put");`,
    action: 'app.makeTrail(["Run", "A", "B", "C", "D"], [address(5), address(6), address(7), address(8)], 100 ether, 2);', nested: 'app.makeTrail(["Run", "A", "B", "C", "D"], [address(5), address(6), address(7), address(8)], 100 ether, 2)', state: 'assertEq(app.held(), 100 ether, "one prize");',
  },
  main: { act: "Make a trail", done: "Now print your codes", fields: [["Trail name", "Freshers run"], ["Clue 1", "Buses"], ["Clue 2", "Clock"], ["Clue 3", "Library"], ["Clue 4", "Pitch"], ["Total prize (G$)", "1000"]] },
});

const shoutSwap = studioApp({
  day: 70, id: "shout-swap", quest: "grow", level: 3, name: "Shout Swap",
  heading: "You shout me. I shout you.", tagline: "Two people promise each other a post, and both put down a deposit to prove they mean it.",
  mission: "Ship a promo swap where flaking costs you.",
  icon: "Megaphone", contractName: "ShoutSwap",
  how: ["Say what you’ll post for them and what you want in return.", "Someone takes the swap, and you both put down the same deposit.", "Post, then paste the link to prove it.", "Each of you checks the other’s post. When both say it’s good, both deposits go back.", "If only one of you posts in time, that person gets both deposits. If you both posted, or neither did, everyone gets their own back."],
  css: `.swap { width: min(420px, 100%); display: grid; grid-template-columns: 1fr 54px 1fr; align-items: center; gap: 4px; } .swap .side { background: var(--panel); border-radius: 18px; padding: 14px; min-height: 150px; display: grid; align-content: space-between; gap: 8px; font-weight: 650; overflow-wrap: anywhere; position: relative; } .swap .side small { font-weight: 800; color: var(--link); } .swap .side:last-child { background: var(--accent); color: var(--on); } .swap .side:last-child small { color: var(--spark); } .swap .arrows { width: 54px; animation: nudge 1.8s ease-in-out infinite; } @keyframes nudge { 50% { transform: rotate(180deg); } } @media (max-width: 400px) { .swap .side { padding: 11px; font-size: .9rem; } }`,
  solidity: studio("ShoutSwap", `
    struct Swap { uint256 id; address one; address two; string oneDoes; string twoDoes; string oneProof; string twoProof; bool oneGood; bool twoGood; uint256 deposit; uint256 length; uint256 ends; uint8 state; }
    struct Look { uint256 time; uint256 pages; uint256 swaps; uint256 finished; uint256 done; uint256 safe; Swap[] list; }

    /// state: 0 open, 1 on, 2 finished, 3 taken down. oneGood means person one is happy with two's post.
    uint256 public finished;
    Swap[] private swaps;
    mapping(address => uint256) public doneBy;

    function offer(string calldata iDo, string calldata youDo, uint256 deposit, uint256 days_) external nonReentrant {
        _words(iDo);
        _words(youDo);
        if (days_ == 0 || days_ > 30) revert CheckTheDetails();
        Swap storage swap = swaps.push();
        (swap.id, swap.one, swap.oneDoes, swap.twoDoes) = (swaps.length - 1, _msgSender(), iDo, youDo);
        (swap.deposit, swap.length) = (deposit, days_ * 1 days);
        _take(deposit);
    }

    function takeDown(uint256 id) external nonReentrant {
        Swap storage swap = _swap(id, 0);
        if (swap.one != _msgSender()) revert NotForThisWallet();
        swap.state = 3;
        _give(swap.one, swap.deposit);
    }

    function accept(uint256 id, uint256 deposit) external nonReentrant {
        Swap storage swap = _swap(id, 0);
        if (swap.one == _msgSender() || deposit != swap.deposit) revert CheckTheDetails();
        (swap.two, swap.state, swap.ends) = (_msgSender(), 1, block.timestamp + swap.length);
        _take(deposit);
    }

    function posted(uint256 id, string calldata link) external {
        Swap storage swap = _swap(id, 1);
        if (block.timestamp >= swap.ends) revert NotOpenRightNow();
        _words(link);
        if (_msgSender() == swap.one) swap.oneProof = link;
        else if (_msgSender() == swap.two) swap.twoProof = link;
        else revert NotForThisWallet();
    }

    function looksGood(uint256 id) external nonReentrant {
        Swap storage swap = _swap(id, 1);
        if (_msgSender() == swap.one && bytes(swap.twoProof).length != 0) swap.oneGood = true;
        else if (_msgSender() == swap.two && bytes(swap.oneProof).length != 0) swap.twoGood = true;
        else revert NotOpenRightNow();
        if (swap.oneGood && swap.twoGood) _finish(swap, swap.deposit, swap.deposit);
    }

    /// After the last day anyone can settle it, by who posted.
    function settle(uint256 id) external nonReentrant {
        Swap storage swap = _swap(id, 1);
        if (block.timestamp < swap.ends) revert NotOpenRightNow();
        bool one = bytes(swap.oneProof).length != 0;
        bool two = bytes(swap.twoProof).length != 0;
        uint256 all = swap.deposit * 2;
        if (one == two) _finish(swap, swap.deposit, swap.deposit);
        else _finish(swap, one ? all : 0, two ? all : 0);
    }

    function _finish(Swap storage swap, uint256 toOne, uint256 toTwo) private {
        swap.state = 2;
        ++finished;
        if (toOne != 0) ++doneBy[swap.one];
        if (toTwo != 0) ++doneBy[swap.two];
        _give(swap.one, toOne);
        _give(swap.two, toTwo);
    }

    function _swap(uint256 id, uint8 state) private view returns (Swap storage) {
        if (id >= swaps.length || swaps[id].state != state) revert NotOpenRightNow();
        return swaps[id];
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        (uint256 top, uint256 size) = _page(swaps.length, back, 12);
        v = Look(block.timestamp, _pages(swaps.length, 12), swaps.length, finished, doneBy[user], held, new Swap[](size));
        for (uint256 i; i < size; ++i) v.list[i] = swaps[top - 1 - i];
    }
`),
  code: `
const NOBODY = "0x" + "0".repeat(40) as Address;
const blank = { oneProof: "", twoProof: "", oneGood: false, twoGood: false, length: 259200n };
const sample: Data = { time: T, pages: 1n, swaps: 22n, finished: 17n, done: 3n, safe: G(1800), list: [{ ...blank, id: 21n, one: P(1), two: P(2), oneDoes: "A story about your braids page", twoDoes: "A reel using my beat", twoProof: "https://instagram.com/reel/abc", deposit: G(300), ends: T + 120000n, state: 1 }, { ...blank, id: 20n, one: P(3), two: NOBODY, oneDoes: "Pin your event for a week", twoDoes: "Shout out our bake sale", deposit: G(150), ends: 0n, state: 0 }] };
const safeLink = (link: string) => /^https:[/][/][^ ]+[.][^ ]+$/.test(link);

function view({ d, me, now }: Ctx<Data>): View {
  const s = d.list.find((x) => x.state === 1 && (same(x.one, me) || same(x.two, me))) ?? d.list.find((x) => x.state < 2), mine = s && s.state === 1 && (same(s.one, me) || same(s.two, me)), one = s && same(s.one, me), over = mine && now >= Number(s.ends);
  const iPosted = mine && Boolean(one ? s.oneProof : s.twoProof), theyPosted = mine && (one ? s.twoProof : s.oneProof), iSaid = mine && (one ? s.oneGood : s.twoGood);
  type Swap = Data["list"][number];
  const post = (x: Swap): Act => ({ label: "I’ve posted it", done: "They’ll check it now", method: "posted", fields: [{ key: "link", label: "Link to your post", kind: "text", hint: "https://…" }], args: (f) => { if (!safeLink(f.text("link"))) throw new Error("The link needs to start with https://"); return [x.id, f.text("link")]; } });
  const good = (x: Swap): Act => ({ label: "Looks good", done: "Thanks for checking", method: "looksGood", args: () => [x.id] });
  /** What a swap that isn't the one up top still needs from this person. */
  const mineToDo = (x: Swap): (Act | false)[] => { const a = same(x.one, me), b = same(x.two, me); return x.id === s?.id || x.state !== 1 || now >= Number(x.ends) || (!a && !b) ? [] : [!(a ? x.oneProof : x.twoProof) && post(x), Boolean(a ? x.twoProof : x.oneProof) && !(a ? x.oneGood : x.twoGood) && good(x)]; };
  const offer: Act = { label: "Offer a swap", done: "Your offer is up", method: "offer", fields: [{ key: "i", label: "I’ll post…", kind: "text", hint: "A story about your page" }, { key: "you", label: "You’ll post…", kind: "text", hint: "A reel using my beat" }, { key: "deposit", label: "Deposit each (G$)", kind: "gd", hint: "100" }, { key: "days", label: "Time to do it", kind: "pick", start: "3", options: [["1", "1 day"], ["3", "3 days"], ["7", "1 week"]] }], args: (f) => [f.text("i"), f.text("you"), f.gd("deposit"), f.int("days")], spend: (f) => f.gd("deposit") };
  return {
    scene: <div className="swap"><div className="side"><small>{s ? who(s.one, me) : "You"}</small>{s?.oneDoes ?? "What you’ll post"}<small>{s?.oneProof ? "Posted" : "Not yet"}</small></div><svg className="arrows" viewBox="0 0 54 54" aria-hidden><path d="M8 20h32l-9-9M46 34H14l9 9" fill="none" stroke="var(--accent)" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /></svg><div className="side"><small>{s && !none(s.two) ? who(s.two, me) : "Them"}</small>{s?.twoDoes ?? "What they’ll post"}<small>{s?.twoProof ? "Posted" : "Not yet"}</small></div></div>,
    stats: [["Deposits held", gd(d.safe)], ["Swaps finished", String(d.finished)], ["You kept", String(d.done)]],
    title: !mine ? "Find your shout partner" : over ? "Time’s up" : !iPosted ? "Your turn to post" : theyPosted ? (iSaid ? "Waiting for their OK" : "Check their post") : "Waiting for their post", text: !mine ? "Offer a swap, or take one below." : over ? "Settle it now. Deposits go by who posted." : (!iPosted ? "Post “" + (one ? s.oneDoes : s.twoDoes) + "”, then paste the link. " : theyPosted && !iSaid ? "Open their link below and see if it’s what they promised. " : "") + left(s.ends, now) + " left.",
    acts: [mine && over && { label: "Settle it", done: "Settled", method: "settle", args: () => [s.id] }, mine && !over && !iPosted && post(s), mine && !over && theyPosted && !iSaid && good(s), !mine && offer],
    extra: mine && theyPosted && safeLink(theyPosted) && <section className="panel"><h2>Their post</h2><a href={theyPosted} target="_blank" rel="noreferrer nofollow">Open it</a></section>,
    list: { title: "Swaps", empty: "No offers yet. Make the first.", cards: d.list.filter((x) => x.state !== 3).map((x) => ({ id: String(x.id), title: "“" + x.oneDoes + "” for “" + x.twoDoes + "”", value: gd(x.deposit), tag: ["Open", "On", "Done"][x.state], tone: x.state === 0 ? "good" : undefined, note: "by " + who(x.one, me), more: x.id !== s?.id && (same(x.one, me) || same(x.two, me)) && safeLink(same(x.one, me) ? x.twoProof : x.oneProof) ? <a href={same(x.one, me) ? x.twoProof : x.oneProof} target="_blank" rel="noreferrer nofollow">Open their post</a> : undefined, acts: [...mineToDo(x), x.state === 0 && !same(x.one, me) && { label: "Take this swap", done: "It’s on", method: "accept", args: () => [x.id, x.deposit], spend: x.deposit }, x.state === 0 && same(x.one, me) && { label: "Take it down", done: "Deposit returned", method: "takeDown", args: () => [x.id] }, x.state === 1 && now >= Number(x.ends) && { label: "Settle it", done: "Settled", method: "settle", args: () => [x.id] }] })) },
  };
}`,
  safety: {
    access: `app.offer("Story", "Reel", 100 ether, 3);
        expectRevert(guest, address(app), abi.encodeCall(app.takeDown, (0)), "only the offerer takes it down");
        expectRevert(guest, address(app), abi.encodeCall(app.settle, (0)), "nothing to settle yet");
        expectRevert(guest, address(app), abi.encodeCall(app.looksGood, (0)), "nothing to approve yet");
        assertEq(app.held(), 100 ether, "the deposit stays put");`,
    action: 'app.offer("Story", "Reel", 100 ether, 3);', nested: 'app.offer("Story", "Reel", 100 ether, 3)', state: 'assertEq(app.held(), 100 ether, "one deposit");',
  },
  main: { act: "Offer a swap", done: "Your offer is up", fields: [["I’ll post…", "A story"], ["You’ll post…", "A reel"], ["Deposit each (G$)", "100"]] },
});

export const GROW = [showUp, splitIt, skipAhead, sevenStraight, kioskTill, treasureTrail, shoutSwap];
