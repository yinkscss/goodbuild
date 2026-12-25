import { studio } from "./contracts";
import { studioApp } from "./studio-app";

const ajoRing = studioApp({
  day: 29, id: "ajo-ring", quest: "ship", level: 2, name: "Ajo Ring",
  heading: "Save together. Collect in turn.", tagline: "Everyone pays the same share. Each turn, one person takes the whole pot.",
  mission: "Ship a real ajo: friends pay in, and the pot goes round by itself.",
  icon: "HandCoins", scenes: ["Ring"], contractName: "AjoRing",
  how: ["The organiser sets the share, the number of seats and the days per turn.", "You join with one share as a safety deposit.",
    "Every turn, everyone pays one share and the next person in the ring collects.", "Miss a turn and your deposit pays for you. Miss again and that pot comes up short, so save with people you know.",
    "When the ring is finished, unused deposits go back."],
  solidity: studio("AjoRing", `
    error RingIsFull();
    error RingIsStillRunning();
    error SomeoneHasNotPaid();

    struct Seat { address who; bool paid; bool deposit; }
    struct Look { uint256 time; uint256 share; uint256 seats; uint256 period; uint256 turn; uint256 due; uint256 pot; bool mine; Seat[] people; }

    uint256 public share;
    uint256 public seats;
    uint256 public period;
    uint256 public season;
    /// 0 while the ring fills, then 1 to seats, then seats + 1 when it is finished.
    uint256 public turn;
    uint256 public due;
    uint256 public pot;
    mapping(uint256 => address[]) private people;
    mapping(uint256 => mapping(address => bool)) public joined;
    mapping(uint256 => mapping(address => uint256)) public deposits;
    mapping(uint256 => mapping(uint256 => mapping(address => bool))) public paid;

    function openRing(uint256 share_, uint256 seats_, uint256 days_) external onlyPublisher {
        if (season != 0 && turn <= seats && people[season].length != 0) revert RingIsStillRunning();
        if (share_ == 0 || seats_ < 2 || seats_ > 12 || days_ == 0 || days_ > 60) revert CheckTheDetails();
        ++season;
        (share, seats, period, turn) = (share_, seats_, days_ * 1 days, 0);
    }

    function join() external nonReentrant {
        if (season == 0 || turn != 0) revert NotOpenRightNow();
        address me = _msgSender();
        if (joined[season][me]) revert AlreadyDone();
        if (people[season].length >= seats) revert RingIsFull();
        joined[season][me] = true;
        people[season].push(me);
        deposits[season][me] = share;
        if (people[season].length == seats) (turn, due) = (1, block.timestamp + period);
        _take(share);
    }

    function leave() external nonReentrant {
        address me = _msgSender();
        if (turn != 0 || !joined[season][me]) revert NotOpenRightNow();
        address[] storage list = people[season];
        for (uint256 i; i < list.length; ++i) {
            if (list[i] == me) { list[i] = list[list.length - 1]; list.pop(); break; }
        }
        joined[season][me] = false;
        uint256 back = deposits[season][me];
        deposits[season][me] = 0;
        _give(me, back);
    }

    function payShare() external nonReentrant {
        address me = _msgSender();
        if (turn == 0 || turn > seats) revert NotOpenRightNow();
        if (!joined[season][me]) revert NotForThisWallet();
        if (paid[season][turn][me]) revert AlreadyDone();
        paid[season][turn][me] = true;
        pot += share;
        _take(share);
    }

    /// Anyone may move the ring on once everyone has paid, or once the turn's time is up.
    function closeTurn() external nonReentrant {
        if (turn == 0 || turn > seats) revert NotOpenRightNow();
        bool late = block.timestamp >= due;
        address[] storage list = people[season];
        for (uint256 i; i < list.length; ++i) {
            if (paid[season][turn][list[i]]) continue;
            if (!late) revert SomeoneHasNotPaid();
            pot += deposits[season][list[i]];
            deposits[season][list[i]] = 0;
        }
        uint256 out = pot;
        address next = list[turn - 1];
        pot = 0;
        ++turn;
        due = block.timestamp + period;
        _give(next, out);
        if (turn <= seats) return;
        // The ring is complete: every deposit that was never needed goes home.
        for (uint256 i; i < list.length; ++i) {
            uint256 back = deposits[season][list[i]];
            deposits[season][list[i]] = 0;
            _give(list[i], back);
        }
    }

    function look(address user) external view returns (Look memory v) {
        address[] storage list = people[season];
        v = Look(block.timestamp, share, seats, period, turn, due, pot, joined[season][user], new Seat[](list.length));
        for (uint256 i; i < list.length; ++i) v.people[i] = Seat(list[i], paid[season][turn][list[i]], deposits[season][list[i]] != 0);
    }
`),
  code: `
const sample: Data = { time: T, share: G(200), seats: 5n, period: 604800n, turn: 2n, due: T + 190000n, pot: G(600), mine: true,
  people: [1, 2, 3, 4, 5].map((n) => ({ who: P(n), paid: n < 4, deposit: true })) };

function view({ d, me, boss, now }: Ctx<Data>): View {
  const seats = Number(d.seats), turn = Number(d.turn), running = turn > 0 && turn <= seats, over = seats > 0 && turn > seats;
  const next = d.people[turn - 1], mine = d.people.find((p) => same(p.who, me));
  const allIn = d.people.every((p) => p.paid), late = now >= Number(d.due);
  const open: Act = { label: "Open the ring", done: "Your ring is open", method: "openRing", say: "Everyone will pay the same share.",
    fields: [{ key: "share", label: "Share each turn (G$)", kind: "gd", hint: "200" }, { key: "seats", label: "How many people", kind: "pick", start: "5", options: [3, 4, 5, 6, 8, 10, 12].map((n) => [String(n), n + " people"]) },
      { key: "days", label: "How often", kind: "pick", start: "7", options: [["1", "Every day"], ["7", "Every week"], ["30", "Every month"]] }],
    args: (f) => [f.gd("share"), f.int("seats"), f.int("days")] };
  const scene = <Ring big={d.seats ? gd(running ? d.pot : d.share * d.seats) : "Ajo"} small={running ? "in the pot now" : over ? "went round" : d.seats ? "each full pot" : "no ring yet"}
    fill={running ? d.people.filter((p) => p.paid).length / seats : over ? 1 : 0}
    people={Array.from({ length: seats || 5 }, (_, i) => ({ name: d.people[i] ? who(d.people[i].who, me).slice(0, 6) : "open", on: Boolean(d.people[i]) && (!running || d.people[i].paid), now: running && i === turn - 1 }))} />;
  return {
    scene, stats: [["Share", gd(d.share)], ["Seats", d.people.length + " of " + (seats || "?")], running ? ["Turn ends in", left(d.due, now)] : ["Turn", over ? "Finished" : "Not started"]],
    title: !seats ? "Open the ring" : over ? "The ring is complete" : !running ? (d.mine ? "Waiting for friends" : "Take a seat") : late || allIn ? "Time to pay out" : mine && !mine.paid ? "Your share is due" : "You’re all paid up",
    text: !seats ? (boss ? "Set the share and the number of people, then send the link." : "The organiser hasn’t opened a ring yet.") : over ? "Everyone has had a turn, and unused deposits went back to their owners."
      : !running ? "The first turn starts by itself when the last seat is taken. Joining costs one share as a deposit." : "Turn " + turn + " of " + seats + ". " + who(next.who, me) + (same(next.who, me) ? " collect" : " collects") + " this pot.",
    acts: [!seats && boss && open, over && boss && { ...open, label: "Start a new ring" },
      seats > 0 && !turn && !d.mine && { label: "Join the ring", done: "You’re in the ring", method: "join", spend: d.share, say: "One share stays here as your deposit." },
      !turn && d.mine && { label: "Leave the ring", done: "You left, deposit returned", method: "leave" },
      running && Boolean(mine) && !mine!.paid && { label: "Pay my share", done: "Share paid", method: "payShare", spend: d.share },
      running && (late || allIn) && { label: "Pay out this turn", done: "Pot paid out", method: "closeTurn", say: late && !allIn ? "Time is up, so deposits cover whoever hasn’t paid." : "Everyone has paid." }],
    list: seats ? { title: "The order", empty: "No one has joined yet. Be the first.", cards: d.people.map((p, i) => ({ id: p.who, title: i + 1 + ". " + who(p.who, me), note: over ? "Done" : p.deposit ? "Deposit in place" : "Deposit used",
      tag: i < turn - 1 ? "Collected" : running && i === turn - 1 ? "Collects now" : running ? (p.paid ? "Paid" : "Not paid yet") : "Ready", tone: running && !p.paid ? "warn" : "good" })) } : undefined,
  };
}`,
  safety: {
    setup: "app.openRing(200 ether, 3, 7);",
    access: `app.join();
        expectRevert(guest, address(app), abi.encodeCall(app.openRing, (1 ether, 2, 1)), "only the organiser opens a ring");
        expectRevert(guest, address(app), abi.encodeCall(app.leave, ()), "a stranger has no deposit to take");
        assertEq(app.held(), 200 ether, "the deposit stays");`,
    action: "app.join();", nested: "app.join()", state: 'assertEq(app.held(), 200 ether, "one deposit taken");',
  },
  main: { act: "Open the ring", done: "Your ring is open", fields: [["Share each turn (G$)", "200"]] },
});

const safeTrade = studioApp({
  day: 30, id: "safe-trade", quest: "ship", level: 3, name: "Safe Trade",
  heading: "Buy from anyone. Pay when it lands.", tagline: "Your G$ waits in the middle until the item is in your hands.",
  mission: "Ship a marketplace where the money waits until the buyer is happy.",
  icon: "ShieldCheck", scenes: ["Track"], contractName: "SafeTrade",
  how: ["A seller lists an item with a price.", "The buyer pays. The G$ is held by this app, not by the seller.", "The seller marks it handed over, the buyer says it’s fine, and the seller is paid.",
    "If the buyer goes quiet for 3 days after the handover, the seller can collect. If the seller goes quiet for 3 days, the buyer can take the money back.", "A problem goes to the app’s owner to decide. If they don’t, or they’re in the trade, either side can split it after 7 days."],
  solidity: studio("SafeTrade", `
    error PriceHasChanged();
    error WaitALittleLonger();

    struct Deal { uint256 id; address seller; address buyer; uint256 price; uint256 at; uint8 state; string title; }
    struct Look { uint256 time; uint256 pages; uint256 count; uint256 sold; uint256 waiting; Deal[] deals; }

    // 0 for sale, 1 paid, 2 handed over, 3 done, 4 problem, 5 refunded, 6 taken down, 7 split
    Deal[] private deals;
    uint256 public sold;

    function listItem(string calldata title, uint256 price) external {
        _words(title);
        if (price == 0) revert CheckTheDetails();
        deals.push(Deal(deals.length + 1, _msgSender(), address(0), price, block.timestamp, 0, title));
    }

    function takeDown(uint256 id) external { _step(id, 0, true).state = 6; }

    function buy(uint256 id, uint256 price) external nonReentrant {
        Deal storage deal = _deal(id);
        if (deal.state != 0 || deal.seller == _msgSender()) revert NotOpenRightNow();
        if (deal.price != price) revert PriceHasChanged();
        (deal.buyer, deal.state, deal.at) = (_msgSender(), 1, block.timestamp);
        _take(price);
    }

    function handOver(uint256 id) external {
        Deal storage deal = _step(id, 1, true);
        (deal.state, deal.at) = (2, block.timestamp);
    }

    function allGood(uint256 id) external nonReentrant {
        Deal storage deal = _deal(id);
        if (deal.buyer != _msgSender()) revert NotForThisWallet();
        if (deal.state != 1 && deal.state != 2 && deal.state != 4) revert NotOpenRightNow();
        _finish(deal, deal.seller, 3);
    }

    function sellerCollect(uint256 id) external nonReentrant {
        Deal storage deal = _step(id, 2, true);
        if (block.timestamp < deal.at + 3 days) revert WaitALittleLonger();
        _finish(deal, deal.seller, 3);
    }

    function buyerTakeBack(uint256 id) external nonReentrant {
        Deal storage deal = _step(id, 1, false);
        if (block.timestamp < deal.at + 3 days) revert WaitALittleLonger();
        _finish(deal, deal.buyer, 5);
    }

    function refund(uint256 id) external nonReentrant {
        Deal storage deal = _deal(id);
        if (deal.seller != _msgSender()) revert NotForThisWallet();
        if (deal.state != 1 && deal.state != 2 && deal.state != 4) revert NotOpenRightNow();
        _finish(deal, deal.buyer, 5);
    }

    function reportProblem(uint256 id) external {
        Deal storage deal = _step(id, 2, false);
        (deal.state, deal.at) = (4, block.timestamp);
    }

    function decide(uint256 id, bool buyerIsRight) external onlyPublisher nonReentrant {
        Deal storage deal = _deal(id);
        if (deal.state != 4) revert NotOpenRightNow();
        if (publisher == deal.seller || publisher == deal.buyer) revert NotForThisWallet();
        _finish(deal, buyerIsRight ? deal.buyer : deal.seller, buyerIsRight ? 5 : 3);
    }

    function splitIt(uint256 id) external nonReentrant {
        Deal storage deal = _deal(id);
        if (_msgSender() != deal.seller && _msgSender() != deal.buyer) revert NotForThisWallet();
        if (deal.state != 4 || block.timestamp < deal.at + 7 days) revert WaitALittleLonger();
        deal.state = 7;
        uint256 half = deal.price / 2;
        _give(deal.buyer, half);
        _give(deal.seller, deal.price - half);
    }

    function _finish(Deal storage deal, address to, uint8 state) private {
        deal.state = state;
        if (state == 3) ++sold;
        _give(to, deal.price);
    }

    function _deal(uint256 id) private view returns (Deal storage) {
        if (id == 0 || id > deals.length) revert CheckTheDetails();
        return deals[id - 1];
    }

    function _step(uint256 id, uint8 state, bool bySeller) private view returns (Deal storage deal) {
        deal = _deal(id);
        if (_msgSender() != (bySeller ? deal.seller : deal.buyer)) revert NotForThisWallet();
        if (deal.state != state) revert NotOpenRightNow();
    }

    function look(address, uint256 back) external view returns (Look memory v) {
        (uint256 top, uint256 size) = _page(deals.length, back, 12);
        v = Look(block.timestamp, _pages(deals.length, 12), deals.length, sold, held, new Deal[](size));
        for (uint256 i; i < size; ++i) v.deals[i] = deals[top - 1 - i];
    }
`),
  code: `
const sample: Data = { time: T, pages: 1n, count: 3n, sold: 14n, waiting: G(4200), deals: [
  { id: 3n, seller: P(1), buyer: P(2), price: G(4200), at: T - 90000n, state: 2, title: "Used calculator, works fine" },
  { id: 2n, seller: P(3), buyer: P(9), price: G(900), at: T - 4000n, state: 0, title: "Drawing board" },
  { id: 1n, seller: P(4), buyer: P(5), price: G(1500), at: T - 200000n, state: 3, title: "Lab coat, size M" }] };
const STATES = ["For sale", "Paid, waiting", "Handed over", "Done", "Problem", "Refunded", "Taken down", "Split in half"];

function view({ d, me, boss, now }: Ctx<Data>): View {
  const involved = (x: Data["deals"][number]) => same(x.seller, me) || same(x.buyer, me);
  const top = d.deals.find((x) => involved(x) && [1, 2, 4].includes(x.state)) ?? d.deals.find((x) => [1, 2, 4].includes(x.state)) ?? d.deals[0];
  const at = !top ? -1 : [0, 1, 2, 3, 2, 3, 3, 3][top.state];
  const list: Act = { label: "Sell something", done: "Your item is listed", method: "listItem", fields: [{ key: "title", label: "What is it?", kind: "text", hint: "Used calculator, works fine" }, { key: "price", label: "Price (G$)", kind: "gd", hint: "1500" }], args: (f) => [f.text("title"), f.gd("price")] };
  const acts = (x: Data["deals"][number]): (Act | false)[] => {
    const seller = same(x.seller, me), buyer = same(x.buyer, me), a = [x.id] as const, waited = (days: number) => now >= Number(x.at) + days * DAY;
    return [
      x.state === 0 && !seller && { label: "Buy safely", done: "Paid and held safely", method: "buy", args: () => [x.id, x.price], spend: x.price, say: "The seller can’t touch this until you’re happy." },
      x.state === 0 && seller && { label: "Take down", done: "Item taken down", method: "takeDown", args: () => a },
      x.state === 1 && seller && { label: "I handed it over", done: "Marked as handed over", method: "handOver", args: () => a },
      buyer && [1, 2, 4].includes(x.state) && { label: "It’s good, pay seller", done: "Seller paid", method: "allGood", args: () => a, say: "Only tap this when you have the item." },
      x.state === 2 && buyer && { label: "There’s a problem", done: "Problem reported", method: "reportProblem", args: () => a, say: "The money stays held while this is sorted out." },
      x.state === 1 && buyer && waited(3) && { label: "Take my money back", done: "Money returned", method: "buyerTakeBack", args: () => a },
      x.state === 2 && seller && waited(3) && { label: "Collect payment", done: "Payment collected", method: "sellerCollect", args: () => a },
      seller && [1, 2, 4].includes(x.state) && { label: "Refund buyer", done: "Buyer refunded", method: "refund", args: () => a },
      x.state === 4 && boss && !seller && !buyer && { label: "Buyer is right", done: "Buyer refunded", method: "decide", args: () => [x.id, true] },
      x.state === 4 && boss && !seller && !buyer && { label: "Seller is right", done: "Seller paid", method: "decide", args: () => [x.id, false] },
      x.state === 4 && (seller || buyer) && waited(7) && { label: "Split it in half", done: "Split in half", method: "splitIt", args: () => a },
    ];
  };
  return {
    scene: <Track steps={["Listed", "Buyer pays", "Handed over", "Seller paid"].map((label, i) => ({ label, note: i === 0 ? (top?.title ?? "With a price") : i === 1 ? "G$ held in the middle" : i === 2 ? "Buyer checks it" : "Everyone happy", state: i < at || at === 3 ? "done" : i === at ? "now" : "next" }))} />,
    stats: [["Held safely", gd(d.waiting)], ["Trades done", String(d.sold)], ["Items", String(d.count)]],
    title: d.deals.some((x) => involved(x) && [1, 2, 4].includes(x.state)) ? "You have a trade open" : "Sell or buy, safely",
    text: d.deals.some((x) => involved(x) && [1, 2, 4].includes(x.state)) ? "Your next step is on the item below." : "List what you don’t need. Money only moves when the buyer has it.",
    acts: [list],
    list: { title: "On the market", empty: "Nothing listed yet. Put up the first item.", cards: d.deals.map((x) => ({ id: String(x.id), title: x.title, value: gd(x.price), tag: STATES[x.state], tone: x.state === 3 ? "good" : x.state === 4 ? "warn" : undefined, note: "by " + who(x.seller, me), acts: acts(x) })) },
  };
}`,
  safety: {
    setup: 'guest.exec(address(app), abi.encodeCall(app.listItem, ("Lab coat", 100 ether)));',
    access: `app.buy(1, 100 ether);
        expectRevert(another, address(app), abi.encodeCall(app.allGood, (1)), "a stranger cannot release the money");
        expectRevert(guest, address(app), abi.encodeCall(app.sellerCollect, (1)), "the seller cannot collect before handing over");
        expectRevert(another, address(app), abi.encodeCall(app.refund, (1)), "a stranger cannot refund");
        assertEq(app.held(), 100 ether, "the money is still held");`,
    action: "app.buy(1, 100 ether);", nested: "app.buy(1, 100 ether)", state: 'assertEq(app.held(), 100 ether, "paid once");',
  },
  main: { act: "Sell something", done: "Your item is listed", fields: [["What is it?", "Used calculator"], ["Price (G$)", "1500"]] },
});

const fanClub = studioApp({
  day: 31, id: "fan-club", quest: "ship", level: 3, name: "Fan Club",
  heading: "Monthly support, paid by the second.", tagline: "Join for as long as you like. Leave any time and unused days come back.",
  mission: "Ship G$ subscriptions: fans pay ahead, and you earn it second by second.",
  icon: "Heart", scenes: ["Dial"], contractName: "FanClub",
  how: ["The creator sets a price for 30 days.", "A fan pays for one or more months ahead. The G$ is held here.", "The creator can only collect what has been earned so far, second by second.", "A fan who leaves gets every unused second back."],
  solidity: studio("FanClub", `
    error ClubIsFull();
    error SetAPriceFirst();

    struct Fan { address who; uint256 last; uint256 until; uint256 left; }
    struct Post { uint256 id; string text; uint256 at; uint256 hearts; bool mine; }
    struct Look { uint256 time; uint256 price; uint256 active; uint256 earned; uint256 collected; Fan me; Fan[] fans; Post[] posts; }

    uint256 public price;
    uint256 public ready;
    uint256 public collected;
    Fan[] private fans;
    mapping(address => uint256) private spot;
    Post[] private posts;
    mapping(uint256 => mapping(address => bool)) public hearted;

    function setPrice(uint256 monthly) external onlyPublisher {
        if (monthly == 0) revert CheckTheDetails();
        price = monthly;
    }

    function subscribe(uint256 months, uint256 monthly) external nonReentrant {
        if (price == 0) revert SetAPriceFirst();
        if (months == 0 || months > 12 || monthly != price) revert CheckTheDetails();
        address me = _msgSender();
        if (spot[me] == 0) {
            uint256 at = fans.length;
            if (at < 100) fans.push(); else at = _freeSpot();
            fans[at] = Fan(me, block.timestamp, block.timestamp, 0);
            spot[me] = at + 1;
        }
        Fan storage fan = fans[spot[me] - 1];
        _settle(fan);
        if (fan.until < block.timestamp) fan.until = block.timestamp;
        fan.until += months * 30 days;
        fan.left += months * monthly;
        _take(months * monthly);
    }

    /// The place of someone whose time is over. What they paid is all earned by then, so it goes to the creator.
    function _freeSpot() private returns (uint256) {
        for (uint256 i; i < fans.length; ++i) {
            if (fans[i].until > block.timestamp) continue;
            _settle(fans[i]);
            spot[fans[i].who] = 0;
            return i;
        }
        revert ClubIsFull();
    }

    function leave() external nonReentrant {
        address me = _msgSender();
        if (spot[me] == 0) revert NotForThisWallet();
        Fan storage fan = fans[spot[me] - 1];
        _settle(fan);
        uint256 back = fan.left;
        if (back == 0) revert NothingToCollect();
        (fan.left, fan.until) = (0, block.timestamp);
        _give(me, back);
    }

    function collect() external onlyPublisher nonReentrant {
        for (uint256 i; i < fans.length; ++i) _settle(fans[i]);
        uint256 out = ready;
        if (out == 0) revert NothingToCollect();
        ready = 0;
        collected += out;
        _give(publisher, out);
    }

    function writePost(string calldata text) external onlyPublisher {
        _words(text);
        posts.push(Post(posts.length, text, block.timestamp, 0, false));
    }

    function heart(uint256 id) external {
        if (id >= posts.length) revert CheckTheDetails();
        if (hearted[id][_msgSender()]) revert AlreadyDone();
        hearted[id][_msgSender()] = true;
        ++posts[id].hearts;
    }

    function _due(Fan storage fan) private view returns (uint256) {
        if (fan.left == 0 || block.timestamp >= fan.until) return fan.left;
        return fan.left * (block.timestamp - fan.last) / (fan.until - fan.last);
    }

    function _settle(Fan storage fan) private {
        uint256 due = _due(fan);
        fan.left -= due;
        fan.last = block.timestamp;
        ready += due;
    }

    function look(address user) external view returns (Look memory v) {
        v.time = block.timestamp;
        v.price = price;
        v.earned = ready;
        v.collected = collected;
        for (uint256 i; i < fans.length; ++i) {
            v.earned += _due(fans[i]);
            if (fans[i].until > block.timestamp) ++v.active;
        }
        if (spot[user] != 0) v.me = fans[spot[user] - 1];
        uint256 size = _min(fans.length, 10);
        v.fans = new Fan[](size);
        for (uint256 i; i < size; ++i) v.fans[i] = fans[fans.length - 1 - i];
        size = _min(posts.length, 6);
        v.posts = new Post[](size);
        for (uint256 i; i < size; ++i) {
            v.posts[i] = posts[posts.length - 1 - i];
            v.posts[i].mine = hearted[posts.length - 1 - i][user];
        }
    }
`),
  code: `
const sample: Data = { time: T, price: G(500), active: 18n, earned: G(3420), collected: G(9100), me: { who: P(1), last: T - 864000n, until: T + 1728000n, left: G(333) },
  fans: [2, 3, 4].map((n) => ({ who: P(n), last: T, until: T + BigInt(n) * 700000n, left: G(400) })),
  posts: [{ id: 1n, text: "New set drops on Friday. You hear it first.", at: T - 9000n, hearts: 12n, mine: false }, { id: 0n, text: "Thank you for the first ten fans", at: T - 400000n, hearts: 31n, mine: true }] };

function view({ d, me, boss, now }: Ctx<Data>): View {
  const daysLeft = Math.max(0, (Number(d.me.until) - now) / DAY), active = daysLeft > 0;
  const join: Act = { label: active ? "Add more months" : "Join the club", done: "You’re in the club", method: "subscribe", say: gd(d.price) + " for each 30 days. Leave any time and unused days come back.",
    fields: [{ key: "months", label: "How long", kind: "pick", start: "1", options: [["1", "1 month"], ["3", "3 months"], ["6", "6 months"], ["12", "12 months"]] }], args: (f) => [f.int("months"), d.price], spend: (f) => f.int("months") * d.price };
  const setPrice: Act = { label: d.price ? "Change the price" : "Set the price", done: "Price is set", method: "setPrice", fields: [{ key: "price", label: "Price for 30 days (G$)", kind: "gd", hint: "500" }], args: (f) => [f.gd("price")] };
  return {
    scene: boss ? <Dial value={Number(d.active) / 100} big={gd(d.earned)} small="earned, ready to collect" marks={["0 fans", "100"]} /> : <Dial value={daysLeft / 30} big={active ? Math.ceil(daysLeft) + " days" : "Join"} small={active ? "left in the club" : "and support the work"} marks={["Today", "30 days"]} />,
    stats: [["Fans now", String(d.active)], ["30 days", d.price ? gd(d.price) : "Not set"], ["Paid to creator", gd(d.collected)]],
    title: boss ? (d.price ? "Your club" : "Set your price") : active ? "You’re a member" : d.price ? "Become a fan" : "Opening soon",
    text: boss ? (d.price ? "You earn a little every second. Collect whenever you like." : "Pick what 30 days in the club costs. You can change it later.") : active ? "Your place is good until " + day(d.me.until) + "." : d.price ? "Pay ahead for as long as you want." : "The creator is still setting the price.",
    acts: [boss && !d.price && setPrice, boss && d.earned > 0n && { label: "Collect " + gd(d.earned), done: "Earnings collected", method: "collect" },
      boss && { label: "Write a post", done: "Post is up", method: "writePost", fields: [{ key: "text", label: "Your post", kind: "text", hint: "New set drops on Friday" }], args: (f) => [f.text("text")] }, boss && d.price > 0n && setPrice,
      !boss && d.price > 0n && join, !boss && active && { label: "Leave and refund unused days", done: "You left, unused days returned", method: "leave" }],
    list: { title: "From the creator", empty: "No posts yet.", cards: d.posts.map((p) => ({ id: String(p.id), title: p.text, note: day(p.at) + " · " + many(p.hearts, "heart"),
      acts: [!p.mine && { label: "Send a heart", done: "Heart sent", method: "heart", args: () => [p.id] }] })) },
  };
}`,
  safety: {
    setup: "app.setPrice(300 ether);",
    access: `app.subscribe(1, 300 ether);
        expectRevert(guest, address(app), abi.encodeCall(app.collect, ()), "only the creator collects");
        expectRevert(guest, address(app), abi.encodeCall(app.leave, ()), "a stranger has nothing to take back");
        expectRevert(guest, address(app), abi.encodeCall(app.setPrice, (1 ether)), "only the creator sets the price");
        assertEq(app.held(), 300 ether, "the month stays held");`,
    action: "app.subscribe(1, 300 ether);", nested: "app.subscribe(1, 300 ether)", state: 'assertEq(app.held(), 300 ether, "paid once");',
  },
  main: { act: "Set the price", done: "Price is set", fields: [["Price for 30 days (G$)", "500"]] },
});

const stageFund = studioApp({
  day: 32, id: "stage-fund", quest: "ship", level: 3, name: "Stage Fund",
  heading: "Fund it step by step.", tagline: "Backers release the money one stage at a time, only when the work shows.",
  mission: "Ship a crowdfund with stages, where backers vote before each payment.",
  icon: "Milestone", scenes: ["Track"], contractName: "StageFund",
  how: ["The maker sets a goal, an end date and three stages.", "People back it with G$. If the goal isn’t reached, everyone takes their G$ back.", "For each stage the maker shows the work and asks for a third of the money.",
    "Backers have 2 days to answer, and bigger backers count for more. No answer means it’s fine.", "If backers say no, or the maker goes quiet for 30 days, what’s left goes back to backers."],
  solidity: studio("StageFund", `
    error VotingIsStillOpen();
    error ThisFundHasStopped();

    struct Look { uint256 time; uint256 goal; uint256 raised; uint256 end; uint256 lastMove; uint256 stage; uint256 askEnds; uint256 yes; uint256 no; uint256 backers; uint256 mine; uint256 canRefund; bool answered; bool stopped; string proof; string[3] stages; }

    uint256 public goal;
    uint256 public raised;
    uint256 public end;
    /// How many stages have been paid out.
    uint256 public stage;
    uint256 public askEnds;
    uint256 public yes;
    uint256 public no;
    uint256 public backers;
    uint256 public lastMove;
    uint256 public leftAtStop;
    bool public stopped;
    string public proof;
    string[3] private stages;
    mapping(address => uint256) public backed;
    mapping(address => bool) public refunded;
    mapping(uint256 => mapping(address => bool)) public answered;

    function open(uint256 goal_, uint256 days_, string calldata one, string calldata two, string calldata three) external onlyPublisher {
        if (goal != 0) revert AlreadyDone();
        if (goal_ < 3 || days_ == 0 || days_ > 90) revert CheckTheDetails();
        _words(one); _words(two); _words(three);
        (goal, end) = (goal_, block.timestamp + days_ * 1 days);
        lastMove = end;
        stages = [one, two, three];
    }

    function back(uint256 amount) external nonReentrant {
        if (goal == 0 || block.timestamp >= end) revert NotOpenRightNow();
        if (backed[_msgSender()] == 0) ++backers;
        backed[_msgSender()] += amount;
        raised += amount;
        _take(amount);
    }

    function _running() private view returns (bool) {
        return goal != 0 && block.timestamp >= end && raised >= goal && !stopped && stage < 3;
    }

    function ask(string calldata proof_) external onlyPublisher {
        if (!_running() || askEnds != 0 || block.timestamp > lastMove + 30 days) revert NotOpenRightNow();
        _words(proof_);
        proof = proof_;
        (askEnds, yes, no) = (block.timestamp + 2 days, 0, 0);
    }

    function answer(bool good) external {
        uint256 weight = backed[_msgSender()];
        if (weight == 0) revert NotForThisWallet();
        if (askEnds == 0 || block.timestamp >= askEnds) revert NotOpenRightNow();
        if (answered[stage][_msgSender()]) revert AlreadyDone();
        answered[stage][_msgSender()] = true;
        if (good) yes += weight; else no += weight;
    }

    /// Anyone may close a vote: when its time is up, or as soon as more than half of all G$ has answered one way.
    function closeVote() external nonReentrant {
        if (askEnds == 0 || !_running()) revert NotOpenRightNow();
        if (block.timestamp < askEnds && yes * 2 <= raised && no * 2 <= raised) revert VotingIsStillOpen();
        (askEnds, lastMove) = (0, block.timestamp);
        if (no > yes) return _stop();
        ++stage;
        _give(publisher, stage == 3 ? raised - raised / 3 * 2 : raised / 3);
    }

    /// Goal missed, or the maker has been quiet for 30 days.
    function stopFund() external {
        if (goal == 0 || stopped || stage == 3 || askEnds != 0) revert NotOpenRightNow();
        bool missed = block.timestamp >= end && raised < goal;
        if (!missed && block.timestamp <= lastMove + 30 days) revert NotOpenRightNow();
        _stop();
    }

    function _stop() private {
        stopped = true;
        leftAtStop = held;
    }

    function _refundOf(address user) private view returns (uint256) {
        return stopped && !refunded[user] && raised != 0 ? leftAtStop * backed[user] / raised : 0;
    }

    function takeRefund() external nonReentrant {
        uint256 amount = _refundOf(_msgSender());
        if (amount == 0) revert NothingToCollect();
        refunded[_msgSender()] = true;
        _give(_msgSender(), amount);
    }

    function look(address user) external view returns (Look memory) {
        return Look(block.timestamp, goal, raised, end, lastMove, stage, askEnds, yes, no, backers, backed[user], _refundOf(user), answered[stage][user], stopped, proof, stages);
    }
`),
  code: `
const sample: Data = { time: T, goal: G(60000), raised: G(72000), end: T - 500000n, lastMove: T - 90000n, stage: 1n, askEnds: T + 90000n, yes: G(26000), no: G(4000), backers: 31n, mine: G(2000), canRefund: 0n, answered: false, stopped: false,
  proof: "Frame is welded, photos in the group", stages: ["Buy the parts", "Build the frame", "Paint and hand over"] };

function view({ d, boss, now }: Ctx<Data>): View {
  const stage = Number(d.stage), open = d.goal > 0n && now < Number(d.end), missed = d.goal > 0n && !open && d.raised < d.goal, voting = d.askEnds > 0n;
  const running = d.goal > 0n && !open && !missed && !d.stopped && stage < 3, share = d.raised / 3n;
  const canClose = voting && (now >= Number(d.askEnds) || d.yes * 2n > d.raised || d.no * 2n > d.raised);
  return {
    scene: d.goal ? <Track steps={[{ label: open ? "Raising the money" : missed ? "Goal missed" : "Money raised", note: gd(d.raised) + " of " + gd(d.goal), state: open ? "now" as const : "done" as const },
      ...d.stages.map((label, i) => ({ label: label || "Stage " + (i + 1), note: i < stage ? "Paid" : i === stage && voting ? "Backers are voting" : "A third of the money", state: i < stage ? "done" as const : i === stage && running ? "now" as const : "next" as const }))]} />
      : <Track steps={["Raise the money", "First stage", "Second stage", "Third stage"].map((label) => ({ label, state: "next" }))} />,
    stats: [["Raised", gd(d.raised)], ["Backers", String(d.backers)], open ? ["Ends in", left(d.end, now)] : voting ? ["Vote ends in", left(d.askEnds, now)] : ["Paid out", stage + " of 3"]],
    title: !d.goal ? "Set your goal" : d.stopped ? "This fund has stopped" : missed ? "The goal wasn’t reached" : open ? "Back this project" : stage === 3 ? "All three stages done" : voting ? "Is stage " + (stage + 1) + " good?" : "Building stage " + (stage + 1),
    text: !d.goal ? (boss ? "Name three stages. Each one unlocks a third of the money." : "The maker is still setting this up.") : d.stopped || missed ? "What’s left goes back to the people who backed it." : open ? "Nothing is paid until the goal is reached and the work shows."
      : stage === 3 ? "Every stage was approved by backers." : voting ? "The maker says: “" + d.proof + "”" : boss ? "Show your work, then ask backers for the next " + gd(share) + "." : "The maker is working. You’ll vote when they ask for the next payment.",
    acts: [!d.goal && boss && { label: "Open the fund", done: "Your fund is open", method: "open", fields: [{ key: "goal", label: "Goal (G$)", kind: "gd", hint: "60000" }, { key: "days", label: "Open for", kind: "pick", start: "14", options: [["7", "7 days"], ["14", "14 days"], ["30", "30 days"]] },
        { key: "one", label: "Stage 1", kind: "text", hint: "Buy the parts" }, { key: "two", label: "Stage 2", kind: "text", hint: "Build the frame" }, { key: "three", label: "Stage 3", kind: "text", hint: "Paint and hand over" }], args: (f) => [f.gd("goal"), f.int("days"), f.text("one"), f.text("two"), f.text("three")] },
      open && { label: "Back it", done: "You’re a backer", method: "back", fields: [{ key: "amount", label: "Amount (G$)", kind: "gd", hint: "500" }], args: (f) => [f.gd("amount")], spend: (f) => f.gd("amount") },
      running && !voting && boss && { label: "Ask for the next payment", done: "Backers are voting", method: "ask", fields: [{ key: "proof", label: "What did you finish?", kind: "text", hint: "Frame is welded, photos in the group" }], args: (f) => [f.text("proof")] },
      voting && !canClose && d.mine > 0n && !d.answered && { label: "Yes, pay this stage", done: "Your yes is in", method: "answer", args: () => [true] },
      voting && !canClose && d.mine > 0n && !d.answered && { label: "No, stop here", done: "Your no is in", method: "answer", args: () => [false], say: "If more G$ says no than yes, the rest goes back to backers." },
      canClose && { label: "Close the vote", done: "Vote closed", method: "closeVote" },
      !d.stopped && (missed || (running && !voting && now > Number(d.lastMove) + 30 * DAY && !boss)) && { label: "Open refunds", done: "Refunds are open", method: "stopFund" },
      d.canRefund > 0n && { label: "Take back " + gd(d.canRefund), done: "Refund taken", method: "takeRefund" }],
    list: voting ? { title: "The vote so far", empty: "", cards: [{ id: "yes", title: "Yes", value: gd(d.yes), bar: Number(d.yes) / Number(d.raised), tone: "good" }, { id: "no", title: "No", value: gd(d.no), bar: Number(d.no) / Number(d.raised) }] } : undefined,
  };
}`,
  safety: {
    setup: 'app.open(1000 ether, 7, "Parts", "Build", "Paint");',
    access: `app.back(500 ether);
        expectRevert(guest, address(app), abi.encodeCall(app.ask, ("Done")), "only the maker asks");
        expectRevert(guest, address(app), abi.encodeCall(app.closeVote, ()), "nothing to pay out before a vote");
        expectRevert(guest, address(app), abi.encodeCall(app.takeRefund, ()), "a stranger has no refund");
        assertEq(app.held(), 500 ether, "the money is still held");`,
    action: "app.back(500 ether);", nested: "app.back(500 ether)", state: 'assertEq(app.raised(), 500 ether, "counted once");',
  },
  main: { act: "Open the fund", done: "Your fund is open", fields: [["Goal (G$)", "60000"], ["Stage 1", "Buy the parts"], ["Stage 2", "Build the frame"], ["Stage 3", "Paint it"]] },
});

const paySplit = studioApp({
  day: 33, id: "pay-split", quest: "ship", level: 2, name: "Pay Split",
  heading: "One payment. Everyone gets their cut.", tagline: "Clients pay the team once, and each person’s share is ready to collect.",
  mission: "Ship a payroll that splits every payment by itself.",
  icon: "ChartPie", contractName: "PaySplit",
  how: ["Teammates ask to join with their name.", "The team lead gives each person parts. Two parts earn twice as much as one.", "Every payment is split by the parts at that moment.", "Each person collects their own G$. Nobody can collect for them, or take it back."],
  css: `.pie text { font-weight: 800; }
.pie path { stroke: var(--tint); stroke-width: 3; transition: opacity .3s; }`,
  solidity: studio("PaySplit", `
    error GiveSomeoneAPartFirst();
    error TeamIsFull();

    struct Person { address who; string name; uint256 parts; uint256 ready; uint256 total; }
    struct Payment { address from; string note; uint256 amount; uint256 at; }
    struct Look { uint256 time; uint256 totalParts; uint256 totalPaid; uint256 mine; bool joined; Person[] team; Payment[] payments; }

    uint256 public totalParts;
    uint256 public totalPaid;
    uint256 private perPart;
    Person[] private team;
    Payment[] private payments;
    mapping(address => uint256) private spot;
    mapping(address => uint256) private mark;

    function askToJoin(string calldata name) external {
        _words(name);
        if (spot[_msgSender()] != 0) revert AlreadyDone();
        if (team.length == 16) _dropOldestAsk();
        team.push(Person(_msgSender(), name, 0, 0, 0));
        spot[_msgSender()] = team.length;
        mark[_msgSender()] = perPart;
    }

    /// Asking never uses up the team: when the list is full, the oldest person with no parts and nothing earned makes room.
    /// Anyone with parts now, or who has ever earned, stays with everything they are owed.
    function _dropOldestAsk() private {
        for (uint256 i; i < team.length; ++i) {
            if (team[i].parts != 0 || team[i].total != 0) continue;
            spot[team[i].who] = 0;
            for (; i + 1 < team.length; ++i) {
                team[i] = team[i + 1];
                spot[team[i].who] = i + 1;
            }
            team.pop();
            return;
        }
        revert TeamIsFull();
    }

    function setParts(address who, uint256 parts) external onlyPublisher {
        if (spot[who] == 0 || parts > 100) revert CheckTheDetails();
        Person storage person = team[spot[who] - 1];
        _settle(person);
        totalParts = totalParts - person.parts + parts;
        person.parts = parts;
    }

    function payTeam(string calldata note, uint256 amount) external nonReentrant {
        _words(note);
        if (totalParts == 0) revert GiveSomeoneAPartFirst();
        perPart += amount * 1e18 / totalParts;
        totalPaid += amount;
        payments.push(Payment(_msgSender(), note, amount, block.timestamp));
        _take(amount);
    }

    function collect() external nonReentrant {
        if (spot[_msgSender()] == 0) revert NotForThisWallet();
        Person storage person = team[spot[_msgSender()] - 1];
        _settle(person);
        uint256 out = person.ready;
        if (out == 0) revert NothingToCollect();
        person.ready = 0;
        _give(_msgSender(), out);
    }

    function _settle(Person storage person) private {
        uint256 due = person.parts * (perPart - mark[person.who]) / 1e18;
        mark[person.who] = perPart;
        person.ready += due;
        person.total += due;
    }

    function look(address user) external view returns (Look memory v) {
        v.time = block.timestamp;
        v.totalParts = totalParts;
        v.totalPaid = totalPaid;
        v.joined = spot[user] != 0;
        v.team = team;
        for (uint256 i; i < v.team.length; ++i) {
            uint256 due = v.team[i].parts * (perPart - mark[v.team[i].who]) / 1e18;
            v.team[i].ready += due;
            v.team[i].total += due;
            if (v.team[i].who == user) v.mine = v.team[i].ready;
        }
        uint256 size = _min(payments.length, 8);
        v.payments = new Payment[](size);
        for (uint256 i; i < size; ++i) v.payments[i] = payments[payments.length - 1 - i];
    }
`),
  code: `
const sample: Data = { time: T, totalParts: 10n, totalPaid: G(48000), mine: G(4800), joined: true,
  team: [["Ada, design", 4], ["Bola, code", 3], ["Chidi, photos", 2], ["Dami, words", 1]].map(([name, parts], i) => ({ who: P(i + 1), name: String(name), parts: BigInt(parts), ready: G(Number(parts) * 1200), total: G(Number(parts) * 4800) })),
  payments: [{ from: P(8), note: "Logo and flyers for the dinner", amount: G(12000), at: T - 7000n }, { from: P(9), note: "Website, second half", amount: G(36000), at: T - 300000n }] };

function Pie({ d }: { d: Data }) {
  let turn = 0;
  const people = d.team.filter((p) => p.parts > 0n), total = Number(d.totalParts) || 1;
  return <svg className="pie" viewBox="0 0 320 230" width="370" role="img" aria-label={people.map((p) => p.name + " " + p.parts + " of " + total).join(", ") || "No shares yet"}>
    {!people.length && <><circle cx="160" cy="115" r="88" fill="#fff" stroke="var(--accent)" strokeWidth="3" strokeDasharray="8 7" /><text x="160" y="120" textAnchor="middle" fontSize="14" fill="var(--accent)">No shares yet</text></>}
    {people.map((p, i) => {
      const share = Number(p.parts) / total, a = turn * 2 * Math.PI - Math.PI / 2, mid = a + share * Math.PI, b = a + share * 2 * Math.PI * .9999;
      turn += share;
      const out = 6, x = 160 + Math.cos(mid) * out, y = 115 + Math.sin(mid) * out;
      return <g key={p.who}><path d={"M" + x + " " + y + "L" + (x + Math.cos(a) * 92) + " " + (y + Math.sin(a) * 92) + "A92 92 0 " + (share > .5 ? 1 : 0) + " 1 " + (x + Math.cos(b) * 92) + " " + (y + Math.sin(b) * 92) + "Z"} fill={i % 2 ? "var(--spark)" : "var(--accent)"} opacity={1 - Math.floor(i / 2) * .22} />
        <text x={x + Math.cos(mid) * 58} y={y + Math.sin(mid) * 58 + 5} textAnchor="middle" fontSize="14" fill={i % 2 ? "#17151c" : "#fff"}>{Math.round(share * 100)}%</text></g>;
    })}
  </svg>;
}

function view({ d, me, boss }: Ctx<Data>): View {
  return {
    scene: <Pie d={d} />,
    stats: [["Paid to the team", gd(d.totalPaid)], ["Ready for you", gd(d.mine)], ["People", String(d.team.length)]],
    title: d.mine > 0n ? "You’ve been paid" : boss && !d.joined ? "Start with yourself" : boss ? "Set everyone’s parts" : d.joined ? "You’re on the team" : "Pay or join the team",
    text: d.mine > 0n ? "Your share is waiting. It’s yours whenever you want it." : boss ? "Add your name, send the link to your team, then give each person parts below." : d.joined ? "Your share builds up with every payment." : "Clients can pay right here. Teammates can ask to join.",
    acts: [d.mine > 0n && { label: "Collect " + gd(d.mine), done: "Share collected", method: "collect" },
      !d.joined && { label: "Join the team", done: "You’re on the list", method: "askToJoin", fields: [{ key: "name", label: "Your name and job", kind: "text", hint: "Ada, design" }], args: (f) => [f.text("name")] },
      d.totalParts > 0n && { label: "Pay the team", done: "Team paid", method: "payTeam", fields: [{ key: "note", label: "What is it for?", kind: "text", hint: "Logo and flyers" }, { key: "amount", label: "Amount (G$)", kind: "gd", hint: "5000" }], args: (f) => [f.text("note"), f.gd("amount")], spend: (f) => f.gd("amount") }],
    list: { title: "The team", empty: "No one yet. Add your own name first.", cards: [...d.team.map((p) => ({ id: p.who, title: p.name, value: gd(p.total), note: (same(p.who, me) ? "You · " : "") + many(p.parts, "part"), bar: d.totalParts ? Number(p.parts) / Number(d.totalParts) : 0,
      acts: [boss && { label: "Set parts", done: "Parts updated", method: "setParts", say: "Past payments don’t change. This counts from the next one.", fields: [{ key: "parts", label: "Parts for " + p.name, kind: "number" as const, start: String(p.parts || 1) }], args: (f: { int: (k: string) => bigint }) => [p.who, f.int("parts")] }] })),
      ...d.payments.map((p) => ({ id: p.from + p.at, title: p.note, value: gd(p.amount), note: "Payment from " + who(p.from, me) + ", " + day(p.at) }))] },
  };
}`,
  safety: {
    setup: `app.askToJoin("Ada");
        guest.exec(address(app), abi.encodeCall(app.askToJoin, ("Guest")));
        app.setParts(address(guest), 1);`,
    access: `app.payTeam("Flyers", 100 ether);
        expectRevert(another, address(app), abi.encodeCall(app.collect, ()), "a stranger collects nothing");
        expectRevert(guest, address(app), abi.encodeCall(app.setParts, (address(guest), 50)), "only the lead sets parts");
        assertEq(app.held(), 100 ether, "the pay waits for its owner");
        guest.exec(address(app), abi.encodeCall(app.collect, ()));
        assertEq(gd.balanceOf(address(guest)), 10100 ether, "the teammate got the whole payment");`,
    action: 'app.payTeam("Flyers", 100 ether);', nested: 'app.payTeam("Flyers", 100 ether)', state: 'assertEq(app.totalPaid(), 100 ether, "paid once");',
  },
  main: { act: "Join the team", done: "You’re on the list", fields: [["Your name and job", "Ada, design"]] },
});

const groupBuy = studioApp({
  day: 34, id: "group-buy", quest: "ship", level: 2, name: "Bulk Buddies",
  heading: "Enough of us? Then it’s cheaper.", tagline: "Join a bulk order. If it doesn’t fill in time, your G$ comes back.",
  mission: "Ship a group buy that fills up, or gives everyone their money back.",
  icon: "ShoppingBasket", contractName: "BulkBuy",
  how: ["Anyone can start an order: what it is, the price each, how many people it needs, and how long.", "You pay when you join. The G$ is held here.", "If it fills, the organiser buys in bulk and hands items over.",
    "Tap “Got it” when the item is in your hand. That pays the organiser for yours.", "If the order doesn’t fill, or 14 days pass after it fills and you haven’t tapped “Got it”, you can take your G$ back."],
  css: `.crate { width: min(360px, 100%); display: grid; gap: 7px; background: var(--accent); padding: 16px; border-radius: 20px; }
.crate div { display: grid; grid-template-columns: repeat(auto-fit, minmax(38px, 1fr)); gap: 7px; }
.crate i { aspect-ratio: 1; border-radius: 11px; background: #ffffff2b; border: 2px dashed #ffffff80; }
.crate i.in { background: var(--spark); border: 0; animation: pop .5s backwards; }
.crate strong { color: #fff; font: 700 1.35rem/1.15 var(--display); overflow-wrap: anywhere; } .crate span { color: #fff; font-weight: 650; }`,
  solidity: studio("BulkBuy", `
    struct Order { uint256 id; address organiser; string title; uint256 price; uint256 need; uint256 count; uint256 end; uint256 filledAt; uint256 delivered; uint8 mine; }
    struct Look { uint256 time; uint256 pages; uint256 orders; uint256 waiting; uint256 delivered; Order[] list; }

    Order[] private orders;
    uint256 public delivered;
    // 0 not in, 1 in, 2 got it, 3 took the money back
    mapping(uint256 => mapping(address => uint8)) public stateOf;

    function startOrder(string calldata title, uint256 price, uint256 need, uint256 days_) external {
        _words(title);
        if (price == 0 || need < 2 || need > 50 || days_ == 0 || days_ > 30) revert CheckTheDetails();
        orders.push(Order(orders.length + 1, _msgSender(), title, price, need, 0, block.timestamp + days_ * 1 days, 0, 0, 0));
    }

    function join(uint256 id, uint256 price) external nonReentrant {
        Order storage order = _order(id);
        if (order.filledAt != 0 || block.timestamp >= order.end || order.price != price) revert NotOpenRightNow();
        if (stateOf[id][_msgSender()] == 1) revert AlreadyDone();
        stateOf[id][_msgSender()] = 1;
        if (++order.count == order.need) order.filledAt = block.timestamp;
        _take(price);
    }

    function gotIt(uint256 id) external nonReentrant {
        Order storage order = _order(id);
        if (order.filledAt == 0 || stateOf[id][_msgSender()] != 1) revert NotOpenRightNow();
        stateOf[id][_msgSender()] = 2;
        ++order.delivered;
        ++delivered;
        _give(order.organiser, order.price);
    }

    function takeBack(uint256 id) external nonReentrant {
        Order storage order = _order(id);
        if (stateOf[id][_msgSender()] != 1) revert NothingToCollect();
        bool filled = order.filledAt != 0;
        if (filled ? block.timestamp < order.filledAt + 14 days : block.timestamp < order.end) revert NotOpenRightNow();
        stateOf[id][_msgSender()] = 3;
        _give(_msgSender(), order.price);
    }

    function _order(uint256 id) private view returns (Order storage) {
        if (id == 0 || id > orders.length) revert CheckTheDetails();
        return orders[id - 1];
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        (uint256 top, uint256 size) = _page(orders.length, back, 12);
        v = Look(block.timestamp, _pages(orders.length, 12), orders.length, held, delivered, new Order[](size));
        for (uint256 i; i < size; ++i) {
            v.list[i] = orders[top - 1 - i];
            v.list[i].mine = stateOf[v.list[i].id][user];
        }
    }
`),
  code: `
const sample: Data = { time: T, pages: 1n, orders: 2n, waiting: G(18200), delivered: 41n, list: [
  { id: 2n, organiser: P(1), title: "Bag of rice, shared by paint bucket", price: G(2600), need: 10n, count: 7n, end: T + 170000n, filledAt: 0n, delivered: 0n, mine: 1 },
  { id: 1n, organiser: P(2), title: "Department hoodies, black", price: G(5200), need: 20n, count: 20n, end: T - 90000n, filledAt: T - 200000n, delivered: 13n, mine: 0 }] };

function view({ d, me, now }: Ctx<Data>): View {
  const open = (o: Data["list"][number]) => !o.filledAt && now < Number(o.end);
  const top = d.list.find(open) ?? d.list[0];
  const acts = (o: Data["list"][number]): (Act | false)[] => [
    open(o) && o.mine !== 1 && { label: "Join for " + gd(o.price), done: "You’re in the order", method: "join", args: () => [o.id, o.price], spend: o.price, say: "If it doesn’t fill in time, you take this back." },
    o.filledAt > 0n && o.mine === 1 && { label: "Got it", done: "Organiser paid", method: "gotIt", args: () => [o.id], say: "Only tap this when the item is in your hand. It pays the organiser." },
    o.mine === 1 && (o.filledAt ? now >= Number(o.filledAt) + 14 * DAY : now >= Number(o.end)) && { label: "Take my G$ back", done: "Money returned", method: "takeBack", args: () => [o.id] }];
  return {
    scene: <div className="crate"><strong>{top?.title ?? "Your first bulk order"}</strong><div>{Array.from({ length: Number(top?.need ?? 10) }, (_, i) => <i key={i} className={i < Number(top?.count ?? 0) ? "in" : ""} style={{ animationDelay: i * 40 + "ms" }} />)}</div>
      <span>{!top ? "Every square is a person" : top.filledAt ? "Full. " + top.delivered + " handed over" : open(top) ? many(Number(top.need - top.count), "more person", "more people") + " in " + left(top.end, now) : "Didn’t fill. Take your G$ back"}</span></div>,
    stats: [["Held for buyers", gd(d.waiting)], ["Handed over", String(d.delivered)], ["Orders", String(d.orders)]],
    title: d.list.some((o) => o.mine === 1) ? "You’re in" : "Buy it together",
    text: d.list.some((o) => o.mine === 1) ? "Send the link to friends so the order fills faster." : "Start an order and share the link, or join one below.",
    acts: [{ label: "Start an order", done: "Order started", method: "startOrder", fields: [{ key: "title", label: "What are we buying?", kind: "text", hint: "Bag of rice" }, { key: "price", label: "Price each (G$)", kind: "gd", hint: "2600" }, { key: "need", label: "People needed", kind: "number", hint: "10" },
      { key: "days", label: "Open for", kind: "pick", start: "3", options: [["1", "1 day"], ["3", "3 days"], ["7", "7 days"], ["14", "14 days"]] }], args: (f) => [f.text("title"), f.gd("price"), f.int("need"), f.int("days")] }],
    list: { title: "Orders", empty: "No orders yet. Start the first one.", cards: d.list.map((o) => ({ id: String(o.id), title: o.title, value: gd(o.price), bar: Number(o.count) / Number(o.need), tag: o.filledAt ? "Full" : open(o) ? "Open" : "Didn’t fill", tone: o.filledAt ? "good" : open(o) ? undefined : "warn",
      note: o.count + " of " + o.need + " · by " + who(o.organiser, me), acts: acts(o) })) },
  };
}`,
  safety: {
    setup: 'guest.exec(address(app), abi.encodeCall(app.startOrder, ("Rice", 100 ether, 3, 3)));',
    access: `app.join(1, 100 ether);
        expectRevert(guest, address(app), abi.encodeCall(app.gotIt, (1)), "the organiser cannot say someone got it");
        expectRevert(another, address(app), abi.encodeCall(app.takeBack, (1)), "a stranger has nothing to take back");
        assertEq(app.held(), 100 ether, "the money is still held");`,
    action: "app.join(1, 100 ether);", nested: "app.join(1, 100 ether)", state: 'assertEq(app.held(), 100 ether, "paid once");',
  },
  main: { act: "Start an order", done: "Order started", fields: [["What are we buying?", "Bag of rice"], ["Price each (G$)", "2600"], ["People needed", "10"]] },
});

const rentIt = studioApp({
  day: 35, id: "rent-it", quest: "ship", level: 3, name: "Rent It",
  heading: "Borrow it. Bring it back.", tagline: "Pay by the day with a deposit that comes back when the thing does.",
  mission: "Ship a rental desk that keeps the deposit safe and counts the late days.",
  icon: "KeyRound", scenes: ["Dial"], contractName: "RentDesk",
  how: ["Owners list a thing with a daily price and a deposit.", "You pay the days plus the deposit when you rent.", "When it’s back, the owner taps “It’s back”. The owner gets the days, you get the deposit.", "Each late day costs one more day’s price, taken from the deposit.",
    "If the owner forgets, tap “I returned it”. After 2 days without an answer you get your deposit. If the owner disagrees, the app’s owner decides, or either side can split the deposit after 7 days."],
  solidity: studio("RentDesk", `
    error WaitALittleLonger();

    struct Thing { uint256 id; address owner; string title; uint256 daily; uint256 deposit; address renter; uint256 days_; uint256 due; uint256 backAt; uint256 rentals; uint8 state; }
    struct Look { uint256 time; uint256 pages; uint256 count; uint256 out; uint256 deposits; Thing[] things; }

    // 0 free, 1 rented, 2 renter says it's back, 3 the two disagree, 4 taken down
    Thing[] private things;
    uint256 public out;

    function listThing(string calldata title, uint256 daily, uint256 deposit) external {
        _words(title);
        if (daily == 0 || deposit < daily) revert CheckTheDetails();
        things.push(Thing(things.length + 1, _msgSender(), title, daily, deposit, address(0), 0, 0, 0, 0, 0));
    }

    function rent(uint256 id, uint256 days_, uint256 daily, uint256 deposit) external nonReentrant {
        Thing storage thing = _thing(id, 0);
        if (thing.owner == _msgSender()) revert NotForThisWallet();
        if (days_ == 0 || days_ > 30 || daily != thing.daily || deposit != thing.deposit) revert CheckTheDetails();
        (thing.renter, thing.days_, thing.due, thing.state) = (_msgSender(), days_, block.timestamp + days_ * 1 days, 1);
        ++thing.rentals;
        ++out;
        _take(daily * days_ + deposit);
    }

    function itsBack(uint256 id) external nonReentrant {
        Thing storage thing = things[_known(id)];
        if (thing.owner != _msgSender()) revert NotForThisWallet();
        if (thing.state == 0 || thing.state == 4) revert NotOpenRightNow();
        _settle(thing, thing.state == 1 ? block.timestamp : thing.backAt);
    }

    function iReturnedIt(uint256 id) external {
        Thing storage thing = _thing(id, 1);
        if (thing.renter != _msgSender()) revert NotForThisWallet();
        (thing.state, thing.backAt) = (2, block.timestamp);
    }

    function notBackYet(uint256 id) external {
        Thing storage thing = _thing(id, 2);
        if (thing.owner != _msgSender()) revert NotForThisWallet();
        if (block.timestamp >= thing.backAt + 2 days) revert NotOpenRightNow();
        thing.state = 3;
    }

    function finish(uint256 id) external nonReentrant {
        Thing storage thing = _thing(id, 2);
        if (thing.renter != _msgSender()) revert NotForThisWallet();
        if (block.timestamp < thing.backAt + 2 days) revert WaitALittleLonger();
        _settle(thing, thing.backAt);
    }

    function decide(uint256 id, bool isBack) external onlyPublisher nonReentrant {
        Thing storage thing = _thing(id, 3);
        if (publisher == thing.owner || publisher == thing.renter) revert NotForThisWallet();
        _pay(thing, isBack ? _lateFee(thing, thing.backAt) : thing.deposit);
    }

    function splitDeposit(uint256 id) external nonReentrant {
        Thing storage thing = _thing(id, 3);
        if (_msgSender() != thing.owner && _msgSender() != thing.renter) revert NotForThisWallet();
        if (block.timestamp < thing.backAt + 7 days) revert WaitALittleLonger();
        _pay(thing, thing.deposit / 2);
    }

    /// Never came back: once the late days have used up the deposit, the owner takes it all.
    function keepDeposit(uint256 id) external nonReentrant {
        Thing storage thing = _thing(id, 1);
        if (thing.owner != _msgSender()) revert NotForThisWallet();
        if (_lateFee(thing, block.timestamp) < thing.deposit) revert WaitALittleLonger();
        _pay(thing, thing.deposit);
    }

    function takeDown(uint256 id) external {
        Thing storage thing = _thing(id, 0);
        if (thing.owner != _msgSender()) revert NotForThisWallet();
        thing.state = 4;
    }

    function _lateFee(Thing storage thing, uint256 at) private view returns (uint256) {
        if (at <= thing.due) return 0;
        return _min(thing.deposit, ((at - thing.due) / 1 days + 1) * thing.daily);
    }

    function _settle(Thing storage thing, uint256 at) private { _pay(thing, _lateFee(thing, at)); }

    function _pay(Thing storage thing, uint256 fromDeposit) private {
        (address renter, uint256 fee, uint256 back) = (thing.renter, thing.daily * thing.days_ + fromDeposit, thing.deposit - fromDeposit);
        (thing.state, thing.renter, thing.due, thing.backAt) = (0, address(0), 0, 0);
        --out;
        _give(thing.owner, fee);
        _give(renter, back);
    }

    function _known(uint256 id) private view returns (uint256) {
        if (id == 0 || id > things.length) revert CheckTheDetails();
        return id - 1;
    }

    function _thing(uint256 id, uint8 state) private view returns (Thing storage thing) {
        thing = things[_known(id)];
        if (thing.state != state) revert NotOpenRightNow();
    }

    function look(address, uint256 back) external view returns (Look memory v) {
        (uint256 top, uint256 size) = _page(things.length, back, 12);
        v = Look(block.timestamp, _pages(things.length, 12), things.length, out, held, new Thing[](size));
        for (uint256 i; i < size; ++i) v.things[i] = things[top - 1 - i];
    }
`),
  code: `
const sample: Data = { time: T, pages: 1n, count: 2n, out: 1n, deposits: G(6900), things: [
  { id: 2n, owner: P(1), title: "Camera, with two batteries", daily: G(900), deposit: G(4200), renter: P(2), days_: 3n, due: T + 100000n, backAt: 0n, rentals: 6n, state: 1 },
  { id: 1n, owner: P(3), title: "Big speaker for hall week", daily: G(1500), deposit: G(6000), renter: P(9), days_: 0n, due: 0n, backAt: 0n, rentals: 11n, state: 0 }] };

function view({ d, me, boss, now }: Ctx<Data>): View {
  type Thing = Data["things"][number];
  const mine = d.things.find((x) => x.state > 0 && x.state < 4 && same(x.renter, me)), shown = mine ?? d.things.find((x) => x.state > 0 && x.state < 4);
  const late = shown ? now - Number(shown.due) : 0;
  const acts = (x: Thing): (Act | false)[] => {
    const owner = same(x.owner, me), renter = same(x.renter, me), a = [x.id] as const;
    const lateDays = Math.floor((now - Number(x.due)) / DAY) + 1;
    return [
      x.state === 0 && !owner && { label: "Rent it", done: "It’s yours for now", method: "rent", say: gd(x.daily) + " a day, plus a " + gd(x.deposit) + " deposit you get back.", fields: [{ key: "days", label: "For how long", kind: "pick" as const, start: "1", options: [1, 2, 3, 5, 7, 14].map((n) => [String(n), many(n, "day")] as [string, string]) }],
        args: (f: { int: (k: string) => bigint }) => [x.id, f.int("days"), x.daily, x.deposit], spend: (f: { int: (k: string) => bigint }) => x.daily * f.int("days") + x.deposit },
      x.state === 0 && owner && { label: "Take down", done: "Taken down", method: "takeDown", args: () => a },
      owner && x.state > 0 && x.state < 4 && { label: "It’s back", done: "Rental finished", method: "itsBack", args: () => a, say: "You get the days, they get the deposit, less any late days." },
      owner && x.state === 2 && now < Number(x.backAt) + 2 * DAY && { label: "It’s not back", done: "Sent for a decision", method: "notBackYet", args: () => a },
      owner && x.state === 1 && BigInt(Math.max(0, lateDays)) * x.daily >= x.deposit && { label: "Keep the deposit", done: "Deposit kept", method: "keepDeposit", args: () => a },
      renter && x.state === 1 && { label: "I returned it", done: "Owner has 2 days to answer", method: "iReturnedIt", args: () => a },
      renter && x.state === 2 && now >= Number(x.backAt) + 2 * DAY && { label: "Get my deposit", done: "Deposit returned", method: "finish", args: () => a },
      boss && !owner && !renter && x.state === 3 && { label: "It came back", done: "Decided: it’s back", method: "decide", args: () => [x.id, true] },
      boss && !owner && !renter && x.state === 3 && { label: "It didn’t", done: "Decided: not back", method: "decide", args: () => [x.id, false] },
      (owner || renter) && x.state === 3 && now >= Number(x.backAt) + 7 * DAY && { label: "Split the deposit", done: "Deposit split", method: "splitDeposit", args: () => a },
    ];
  };
  return {
    scene: shown ? <Dial value={1 - (Number(shown.due) - now) / (Number(shown.days_) * DAY || 1)} big={late > 0 ? "Late" : left(shown.due, now)} small={shown.title.slice(0, 34)} marks={["Taken", "Due back"]} /> : <Dial value={0} big={String(d.count)} small="things to rent" marks={["Take it", "Bring it back"]} />,
    stats: [["Out now", String(d.out)], ["Held safely", gd(d.deposits)], ["Things", String(d.count)]],
    title: mine ? (late > 0 ? "It’s late" : "You’re borrowing") : "Rent out something",
    text: mine ? (late > 0 ? "Each late day costs " + gd(mine.daily) + " from your deposit. Take it back soon." : "Bring it back by " + day(mine.due) + " to get your whole deposit.") : "That camera, iron or speaker could be earning while you’re in class.",
    acts: [{ label: "List a thing", done: "It’s ready to rent", method: "listThing", fields: [{ key: "title", label: "What is it?", kind: "text", hint: "Camera, with two batteries" }, { key: "daily", label: "Price a day (G$)", kind: "gd", hint: "900" }, { key: "deposit", label: "Deposit (G$)", kind: "gd", hint: "4000" }], args: (f) => [f.text("title"), f.gd("daily"), f.gd("deposit")] }],
    list: { title: "Ready to borrow", empty: "Nothing here yet. List the first thing.", cards: d.things.filter((x) => x.state !== 4).map((x) => ({ id: String(x.id), title: x.title, value: gd(x.daily) + " a day", tag: ["Free", "Out", "Checking", "Being decided"][x.state], tone: x.state === 0 ? "good" : x.state === 3 ? "warn" : undefined,
      note: "by " + who(x.owner, me) + " · rented " + many(x.rentals, "time"), acts: acts(x) })) },
  };
}`,
  safety: {
    setup: 'guest.exec(address(app), abi.encodeCall(app.listThing, ("Camera", 10 ether, 50 ether)));',
    access: `app.rent(1, 2, 10 ether, 50 ether);
        expectRevert(another, address(app), abi.encodeCall(app.itsBack, (1)), "only the owner says it is back");
        expectRevert(guest, address(app), abi.encodeCall(app.keepDeposit, (1)), "the owner cannot keep the deposit early");
        assertEq(app.held(), 70 ether, "days and deposit are held");`,
    action: "app.rent(1, 2, 10 ether, 50 ether);", nested: "app.rent(1, 2, 10 ether, 50 ether)", state: 'assertEq(app.held(), 70 ether, "paid once");',
  },
  main: { act: "List a thing", done: "It’s ready to rent", fields: [["What is it?", "Camera"], ["Price a day (G$)", "900"], ["Deposit (G$)", "4000"]] },
});

export const SHIP = [ajoRing, safeTrade, fanClub, stageFund, paySplit, groupBuy, rentIt];
