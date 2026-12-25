import { studioNft } from "./contracts";
import { studioApp } from "./studio-app";

const crewPass = studioApp({
  day: 36, id: "crew-pass", quest: "own", level: 2, name: "Crew Pass",
  heading: "Your name’s on the list.", tagline: "A season pass you own, with room for two guests.",
  mission: "Ship a members’ pass people own, and can bring two friends with.",
  icon: "IdCard", scenes: ["Pass"], contractName: "CrewPass",
  how: ["The crew sets the price and how many days a season lasts.", "A pass is an NFT in your wallet. Renew it to add another season.", "Two friends can ask to be your guests. You say yes, and they’re in for as long as you are.", "Members tap in once a day, so the crew can see who really shows up.", "You can sell or give your pass away. Your guests stay with the pass."],
  solidity: studioNft("CrewPass", "Crew Pass", "CREW", `
    error GuestListIsFull();
    error OnePassEach();

    struct PassInfo { uint256 id; address owner; uint256 until; uint256 visits; address[] guests; address[] asking; }
    struct Look { uint256 time; uint256 pages; uint256 price; uint256 season; uint256 members; uint256 visits; uint256 takings; uint256 myPass; uint256 guestOf; bool tappedToday; PassInfo mine; PassInfo host; PassInfo[] passes; }

    uint256 public price;
    uint256 public season;
    uint256 public visits;
    uint256 public takings;
    mapping(uint256 => PassInfo) private info;
    mapping(address => uint256) public passOf;
    mapping(address => uint256) public guestOf;
    mapping(address => uint256) public askedFor;
    mapping(address => uint256) public lastTap;

    function openSeason(uint256 price_, uint256 days_) external onlyPublisher {
        if (price_ == 0 || days_ == 0 || days_ > 365) revert CheckTheDetails();
        (price, season) = (price_, days_ * 1 days);
    }

    function getPass(uint256 price_) external nonReentrant {
        address me = _msgSender();
        if (price == 0) revert NotOpenRightNow();
        if (price_ != price) revert CheckTheDetails();
        uint256 id = passOf[me];
        if (id == 0) {
            id = ++minted;
            info[id].id = id;
            _mint(me, id);
        }
        uint256 from = info[id].until > block.timestamp ? info[id].until : block.timestamp;
        info[id].until = from + season;
        takings += price;
        _take(price);
    }

    function askToBeGuest(uint256 id) external {
        address me = _msgSender();
        _requireOwned(id);
        if (passOf[me] != 0 || guestOf[me] != 0 || askedFor[me] != 0) revert AlreadyDone();
        if (info[id].asking.length >= 6) revert GuestListIsFull();
        askedFor[me] = id;
        info[id].asking.push(me);
    }

    function answerGuest(address friend, bool yes) external {
        uint256 id = passOf[_msgSender()];
        if (id == 0 || askedFor[friend] != id) revert NotForThisWallet();
        askedFor[friend] = 0;
        address[] storage asking = info[id].asking;
        for (uint256 i; i < asking.length; ++i) {
            if (asking[i] == friend) { asking[i] = asking[asking.length - 1]; asking.pop(); break; }
        }
        if (!yes) return;
        if (info[id].guests.length >= 2) revert GuestListIsFull();
        guestOf[friend] = id;
        info[id].guests.push(friend);
    }

    function isIn(address who) public view returns (bool) {
        uint256 id = passOf[who] != 0 ? passOf[who] : guestOf[who];
        return id != 0 && info[id].until > block.timestamp;
    }

    function tapIn() external {
        address me = _msgSender();
        if (!isIn(me)) revert NotForThisWallet();
        if (lastTap[me] == block.timestamp / 1 days) revert AlreadyDone();
        lastTap[me] = block.timestamp / 1 days;
        ++visits;
        ++info[passOf[me] != 0 ? passOf[me] : guestOf[me]].visits;
    }

    function collect() external onlyPublisher nonReentrant {
        uint256 out = takings;
        if (out == 0) revert NothingToCollect();
        takings = 0;
        _give(publisher, out);
    }

    function _update(address to, uint256 id, address auth) internal override returns (address from) {
        if (to != address(0) && passOf[to] != 0) revert OnePassEach();
        from = super._update(to, id, auth);
        passOf[from] = 0;
        passOf[to] = id;
    }

    function tokenURI(uint256 id) public view override returns (string memory) {
        _requireOwned(id);
        return _art("Crew Pass", string.concat(info[id].visits.toString(), " visits"), "#3d1f8a", id);
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        v.time = block.timestamp;
        v.pages = _pages(minted, 12);
        v.price = price;
        v.season = season;
        v.members = minted;
        v.visits = visits;
        v.takings = takings;
        v.myPass = passOf[user];
        v.guestOf = guestOf[user] != 0 ? guestOf[user] : askedFor[user];
        v.tappedToday = lastTap[user] == block.timestamp / 1 days;
        if (v.myPass != 0) v.mine = _passInfo(v.myPass);
        if (v.guestOf != 0) v.host = _passInfo(v.guestOf);
        (uint256 top, uint256 size) = _page(minted, back, 12);
        v.passes = new PassInfo[](size);
        for (uint256 i; i < size; ++i) v.passes[i] = _passInfo(top - i);
    }

    function _passInfo(uint256 id) private view returns (PassInfo memory pass) {
        pass = info[id];
        pass.owner = ownerOf(id);
    }
`),
  code: `
const sample: Data = { time: T, pages: 1n, price: G(800), season: 2592000n, members: 27n, visits: 214n, takings: G(5600), myPass: 27n, guestOf: 0n, tappedToday: false, mine: { id: 27n, owner: P(1), until: T + 1600000n, visits: 9n, guests: [P(2)], asking: [P(5)] }, host: { id: 0n, owner: P(0), until: 0n, visits: 0n, guests: [], asking: [] }, passes: [
  { id: 27n, owner: P(1), until: T + 1600000n, visits: 9n, guests: [P(2)], asking: [P(5)] }, { id: 26n, owner: P(3), until: T + 900000n, visits: 14n, guests: [P(4), P(6)], asking: [] }] };

function view({ d, me, boss, now, back }: Ctx<Data>): View {
  const mine = d.myPass ? d.mine : undefined, good = mine && now < Number(mine.until), guest = !mine && d.guestOf > 0n ? d.host : undefined;
  const invited = guest?.guests.some((g) => same(g, me)), isGuest = invited && now < Number(guest!.until);
  const open: Act = { label: d.price ? "Change the season" : "Open the season", done: "The season is open", method: "openSeason", fields: [{ key: "price", label: "Pass price (G$)", kind: "gd", hint: "800" }, { key: "days", label: "A season lasts", kind: "pick", start: "30", options: [["7", "1 week"], ["30", "1 month"], ["90", "3 months"]] }], args: (f) => [f.gd("price"), f.int("days")] };
  const buy: Act = { label: mine ? "Renew for " + gd(d.price) : "Get my pass", done: mine ? "Season added" : "You’re on the list", method: "getPass", args: () => [d.price], spend: d.price };
  const tap: Act = { label: "Tap in for today", done: "Tapped in", method: "tapIn" };
  return {
    scene: <Pass title={mine ? "Member" : isGuest ? "Guest" : "Crew Pass"} line={mine ? (good ? "Good until " + day(mine.until) : "Season ended") : isGuest ? "In with pass " + d.guestOf : d.price ? "Yours for " + gd(d.price) : "Doors open soon"} serial={"No. " + String(mine?.id ?? d.members + 1n).padStart(3, "0")} seed={Number(mine?.id ?? 7n)} tag={good || isGuest ? "In" : undefined}
      rows={[["Visits", String(mine?.visits ?? 0)], ["Guests", (mine?.guests.length ?? 0) + " of 2"]]} />,
    stats: [["Members", String(d.members)], ["Visits", String(d.visits)], ["Pass", d.price ? gd(d.price) : "Not set"]],
    title: !d.price ? (boss ? "Open the season" : "Doors open soon") : mine ? (good ? "You’re in" : "Your season ended") : isGuest ? "You’re a guest" : invited ? "Your host’s season ended" : guest ? "Waiting for a yes" : "Join the crew",
    text: !d.price ? "Set a price and how long a season lasts." : mine ? (good ? left(mine.until, now) + " left this season." : "Renew to get back on the list.") : isGuest ? "You’re in for as long as your host is." : invited ? "Get your own pass, or wait for your host to renew." : guest ? "The pass owner can say yes from their own phone." : "Get your own pass, or ask a member below to bring you.",
    acts: [boss && !d.price && open, (good || isGuest) && !d.tappedToday && tap, d.price > 0n && !isGuest && buy, boss && d.takings > 0n && { label: "Collect " + gd(d.takings), done: "Takings collected", method: "collect" }, boss && d.price > 0n && open],
    list: { title: "The list", empty: "No members yet. Yours could be number one.", cards: [
      ...(back ? [] : mine?.asking ?? []).map((friend) => ({ id: "ask" + friend, title: who(friend, me) + " wants to come with you", tag: "Asking", tone: "warn" as const, acts: [{ label: "Yes, my guest", done: "Guest added", method: "answerGuest", args: () => [friend, true] }, { label: "No", done: "Answered", method: "answerGuest", args: () => [friend, false] }] })),
      ...d.passes.map((p) => ({ id: String(p.id), title: "No. " + p.id + " · " + who(p.owner, me), tag: now < Number(p.until) ? "In" : "Ended", tone: now < Number(p.until) ? "good" as const : undefined, note: many(p.visits, "visit") + " · " + many(p.guests.length, "guest"),
        acts: [!mine && !d.guestOf && p.guests.length < 2 && { label: "Ask to be a guest", done: "Asked. Now tell them", method: "askToBeGuest", args: () => [p.id] }] }))] },
  };
}`,
  safety: {
    setup: "app.openSeason(100 ether, 30);",
    access: `app.getPass(100 ether);
        expectRevert(guest, address(app), abi.encodeCall(app.collect, ()), "only the crew collects");
        expectRevert(guest, address(app), abi.encodeCall(app.tapIn, ()), "a stranger is not on the list");
        expectRevert(guest, address(app), abi.encodeWithSignature("transferFrom(address,address,uint256)", address(this), address(guest), 1), "a stranger cannot take a pass");`,
    action: "app.getPass(100 ether);", nested: "app.getPass(100 ether)", state: 'assertEq(app.takings(), 100 ether, "paid once");',
  },
  main: { act: "Open the season", done: "The season is open", fields: [["Pass price (G$)", "800"]] },
});

const pocketBeast = studioApp({
  day: 37, id: "pocket-beast", quest: "own", level: 2, name: "Pocket Beast",
  heading: "Feed it. Watch it grow.", tagline: "A little beast that lives on Celo and changes as you look after it.",
  mission: "Ship an NFT that levels up every day someone looks after it.",
  icon: "PawPrint", contractName: "PocketBeast",
  how: ["Adopt a beast. It’s free, one for each wallet, and it’s an NFT.", "Feed it once a day. Days in a row give it more.", "Each feed trains one thing: speed, strength or wit.", "It grows at levels 2, 4, 7 and 10. The picture on Celo changes too.", "Send a treat to someone else’s beast: 5 G$ goes to its owner and the beast gets a boost."],
  css: `.beast { width: 250px; } .beast .body { animation: breathe 2.6s ease-in-out infinite; transform-origin: 50% 90%; } .beast .eye { animation: blink 4s infinite; transform-box: fill-box; transform-origin: center; }
.list .beast { width: 52px; }
@keyframes breathe { 50% { transform: scale(1.03, .97); } } @keyframes blink { 0%, 94%, 100% { transform: none; } 97% { transform: scaleY(.1); } }`,
  solidity: studioNft("PocketBeast", "Pocket Beast", "BEAST", `
    error ItIsFullToday();
    error OneBeastEach();

    struct Beast { uint256 id; address owner; string name; uint256 xp; uint256 streak; uint256 lastDay; uint256 speed; uint256 strength; uint256 wit; }
    struct Look { uint256 time; uint256 pages; uint256 beasts; uint256 feeds; uint256 treats; uint256 mine; bool fed; bool treated; Beast my; Beast[] top; }

    uint256 public constant TREAT = 5 ether;
    uint256 public feeds;
    uint256 public treats;
    mapping(uint256 => Beast) private beasts;
    mapping(address => uint256) public beastOf;
    mapping(address => uint256) public lastTreat;

    function adopt(string calldata name_) external {
        _words(name_);
        address me = _msgSender();
        if (beastOf[me] != 0) revert OneBeastEach();
        uint256 id = ++minted;
        beasts[id] = Beast(id, me, name_, 0, 0, 0, 1, 1, 1);
        _mint(me, id);
    }

    function feed(uint8 train) external {
        uint256 id = beastOf[_msgSender()];
        if (id == 0) revert NotForThisWallet();
        if (train > 2) revert CheckTheDetails();
        Beast storage beast = beasts[id];
        uint256 today = block.timestamp / 1 days;
        if (beast.lastDay == today) revert ItIsFullToday();
        beast.streak = beast.lastDay + 1 == today ? beast.streak + 1 : 1;
        beast.lastDay = today;
        beast.xp += 10 + _min(beast.streak, 10);
        if (train == 0) ++beast.speed; else if (train == 1) ++beast.strength; else ++beast.wit;
        ++feeds;
    }

    function treat(uint256 id) external nonReentrant {
        address to = _requireOwned(id);
        address me = _msgSender();
        uint256 today = block.timestamp / 1 days;
        if (to == me) revert NotForThisWallet();
        if (lastTreat[me] == today) revert AlreadyDone();
        lastTreat[me] = today;
        beasts[id].xp += 5;
        ++treats;
        _take(TREAT);
        _give(to, TREAT);
    }

    /// Level 1 needs nothing, level 2 needs 20, level 3 needs 60, then 120, 200 and so on.
    function levelOf(uint256 id) public view returns (uint256 level) {
        level = 1;
        while (level < 50 && beasts[id].xp >= 10 * level * (level + 1)) ++level;
    }

    function _update(address to, uint256 id, address auth) internal override returns (address from) {
        if (to != address(0) && beastOf[to] != 0) revert OneBeastEach();
        from = super._update(to, id, auth);
        beastOf[from] = 0;
        beastOf[to] = id;
        beasts[id].owner = to;
    }

    function tokenURI(uint256 id) public view override returns (string memory) {
        _requireOwned(id);
        return _art("Pocket Beast", string.concat("Level ", levelOf(id).toString()), "#1f5b2e", id);
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        uint256 id = beastOf[user];
        (uint256 top, uint256 size) = _page(minted, back, 12);
        v = Look(block.timestamp, _pages(minted, 12), minted, feeds, treats, id, id != 0 && beasts[id].lastDay == block.timestamp / 1 days, lastTreat[user] == block.timestamp / 1 days, beasts[id], new Beast[](size));
        for (uint256 i; i < size; ++i) v.top[i] = beasts[top - i];
    }
`),
  code: `
const sample: Data = { time: T, pages: 1n, beasts: 34n, feeds: 412n, treats: 58n, mine: 34n, fed: false, treated: false, my: { id: 34n, owner: P(1), name: "Biscuit", xp: 260n, streak: 6n, lastDay: 1n, speed: 4n, strength: 7n, wit: 3n }, top: [
  { id: 34n, owner: P(1), name: "Biscuit", xp: 260n, streak: 6n, lastDay: 1n, speed: 4n, strength: 7n, wit: 3n }, { id: 33n, owner: P(2), name: "Sir Hops", xp: 620n, streak: 19n, lastDay: 1n, speed: 14n, strength: 6n, wit: 9n }, { id: 32n, owner: P(3), name: "Mimi", xp: 90n, streak: 2n, lastDay: 1n, speed: 2n, strength: 2n, wit: 5n }] };
const levelOf = (xp: number) => { let level = 1; while (level < 50 && xp >= 10 * level * (level + 1)) level++; return level; };
/** The same little beast at three ages, in its own colour. */
function Beast({ id, level, name }: { id: number; level: number; name: string }) {
  return <div className="beast"><Pic grid={[3, 1]} at={level < 4 ? 0 : level < 7 ? 1 : 2} turn={id % 6 * 55} label={name + ", level " + level} /></div>;
}

function view({ d, me }: Ctx<Data>): View {
  const mine = d.mine ? d.my : undefined, level = mine ? levelOf(Number(mine.xp)) : 1, from = 10 * (level - 1) * level, to = 10 * level * (level + 1);
  const feed = (train: number, label: string): Act => ({ label, done: "Yum! It’s growing", method: "feed", args: () => [train] });
  return {
    scene: <Beast id={Number(mine?.id ?? d.beasts + 1n)} level={level} name={mine?.name ?? "Your beast"} />,
    stats: mine ? [["Level", String(level)], ["Days in a row", String(mine.streak)], ["Next level in", to - Number(mine.xp) + " points"]] : [["Beasts", String(d.beasts)], ["Meals", String(d.feeds)], ["Treats", String(d.treats)]],
    title: !mine ? "Adopt your beast" : d.fed ? mine.name + " is full" : mine.name + " is hungry",
    text: !mine ? "It’s free. Give it a name and look after it every day." : d.fed ? (d.treated ? "Come back tomorrow." : "Come back tomorrow, or send a treat to a friend’s beast below.") : "Pick what to train while it eats.",
    acts: mine ? (d.fed ? [] : [feed(0, "Feed and run"), feed(1, "Feed and lift"), feed(2, "Feed and read")]) : [{ label: "Adopt a beast", done: "Welcome home", method: "adopt", fields: [{ key: "name", label: "Its name", kind: "text", hint: "Biscuit" }], args: (f) => [f.text("name")] }],
    extra: mine && <section className="panel"><h2>What it’s good at</h2>{([["Speed", mine.speed], ["Strength", mine.strength], ["Wit", mine.wit]] as const).map(([label, value]) => <div key={label}><div className="line"><span>{label}</span><b>{String(value)}</b></div><div className="bar"><i style={{ width: Math.min(100, Number(value) * 5) + "%" }} /></div></div>)}
      <p className="small">{Number(mine.xp) - from} of {to - from} points to level {level + 1}</p></section>,
    list: { title: "The neighbourhood", empty: "No beasts yet. Yours can be the first.", cards: d.top.map((b) => ({ id: String(b.id), title: b.name, value: "Level " + levelOf(Number(b.xp)), note: who(b.owner, me) + " · " + many(b.streak, "day") + " in a row", art: <Beast id={Number(b.id)} level={levelOf(Number(b.xp))} name={b.name} />,
      acts: [!same(b.owner, me) && !d.treated && { label: "Send a treat", done: "Treat sent", method: "treat", args: () => [b.id], spend: G(5), say: "5 G$ goes straight to " + b.name + "’s owner." }] })) },
  };
}`,
  safety: {
    setup: 'guest.exec(address(app), abi.encodeCall(app.adopt, ("Biscuit")));',
    access: `expectRevert(another, address(app), abi.encodeCall(app.feed, (0)), "no beast, nothing to feed");
        expectRevert(another, address(app), abi.encodeWithSignature("transferFrom(address,address,uint256)", address(guest), address(another), 1), "a stranger cannot take a beast");`,
    action: "app.treat(1);", nested: "app.treat(1)", state: `assertEq(app.treats(), 1, "one treat");
        assertEq(gd.balanceOf(address(guest)), 10005 ether, "the owner got the treat");`,
  },
  main: { act: "Adopt a beast", done: "Welcome home", fields: [["Its name", "Biscuit"]] },
});

const frontRow = studioApp({
  day: 38, id: "front-row", quest: "own", level: 3, name: "Front Row",
  heading: "Pick your seat.", tagline: "Real tickets you own. Hand them back before the day, or resell for no more than you paid.",
  mission: "Ship event tickets with a live seat map and no touts.",
  icon: "Armchair", scenes: ["Cells"], contractName: "FrontRow",
  how: ["The organiser names the event, the price and the day. There are 40 seats.", "Tap a seat to buy it. The ticket is an NFT.", "Changed your mind? Hand it back up to a day before and get your G$.", "Resell it here for the same price or less, never more.", "The organiser is paid only after the event starts. If it’s cancelled, everyone is refunded."],
  css: `.hall { width: min(400px, 100%); display: grid; gap: 14px; justify-items: center; } .hall .screen { width: 82%; text-align: center; padding: 7px; border-radius: 50% 50% 10px 10px / 26px 26px 10px 10px; background: var(--accent); color: var(--on); font: 700 1rem var(--display); overflow-wrap: anywhere; }
.hall .cells button { border-radius: 9px 9px 4px 4px; font-size: .78rem; }`,
  solidity: studioNft("FrontRow", "Front Row", "SEAT", `
    error SeatIsTaken();
    error NeverMoreThanFacePrice();

    struct Seat { address owner; uint256 resale; bool used; }
    struct Look { uint256 time; string title; uint256 price; uint256 starts; uint256 sold; uint256 inside; uint256 takings; bool cancelled; bool paidOut; Seat[40] seats; }

    string public title;
    uint256 public price;
    uint256 public starts;
    uint256 public sold;
    uint256 public inside;
    bool public cancelled;
    bool public paidOut;
    mapping(uint256 => uint256) public resale;
    mapping(uint256 => bool) public used;

    function openEvent(string calldata title_, uint256 price_, uint256 starts_) external onlyPublisher {
        if (starts != 0) revert AlreadyDone();
        _words(title_);
        if (price_ == 0 || starts_ < block.timestamp + 1 hours || starts_ > block.timestamp + 365 days) revert CheckTheDetails();
        (title, price, starts) = (title_, price_, starts_);
    }

    modifier beforeStart() {
        if (starts == 0 || cancelled || block.timestamp >= starts) revert NotOpenRightNow();
        _;
    }

    function takeSeat(uint256 seat) external nonReentrant beforeStart {
        if (seat == 0 || seat > 40) revert CheckTheDetails();
        if (_ownerOf(seat) != address(0)) revert SeatIsTaken();
        ++sold;
        ++minted;
        _mint(_msgSender(), seat);
        _take(price);
    }

    function handBack(uint256 seat) external nonReentrant {
        if (ownerOf(seat) != _msgSender()) revert NotForThisWallet();
        if (!cancelled && (used[seat] || block.timestamp + 1 days > starts)) revert NotOpenRightNow();
        --sold;
        _burn(seat);
        _give(_msgSender(), price);
    }

    function resell(uint256 seat, uint256 price_) external beforeStart {
        if (ownerOf(seat) != _msgSender()) revert NotForThisWallet();
        if (used[seat]) revert AlreadyDone();
        if (price_ > price) revert NeverMoreThanFacePrice();
        resale[seat] = price_;
    }

    function buyResale(uint256 seat, uint256 price_) external nonReentrant beforeStart {
        address from = ownerOf(seat);
        if (price_ == 0 || used[seat] || resale[seat] != price_ || from == _msgSender()) revert NotOpenRightNow();
        _transfer(from, _msgSender(), seat);
        _take(price_);
        _give(from, price_);
    }

    function letIn(uint256 seat) external onlyPublisher {
        _requireOwned(seat);
        if (used[seat]) revert AlreadyDone();
        (used[seat], resale[seat]) = (true, 0);
        ++inside;
    }

    function cancelEvent() external onlyPublisher beforeStart { cancelled = true; }

    function collect() external onlyPublisher nonReentrant {
        if (starts == 0 || cancelled || block.timestamp < starts || paidOut) revert NotOpenRightNow();
        paidOut = true;
        _give(publisher, sold * price);
    }

    function _update(address to, uint256 seat, address auth) internal override returns (address) {
        resale[seat] = 0;
        return super._update(to, seat, auth);
    }

    function tokenURI(uint256 seat) public view override returns (string memory) {
        _requireOwned(seat);
        return _art("Front Row", string.concat("Seat ", seat.toString()), "#7a1022", seat);
    }

    function look(address) external view returns (Look memory v) {
        v.time = block.timestamp;
        v.title = title;
        v.price = price;
        v.starts = starts;
        v.sold = sold;
        v.inside = inside;
        v.takings = sold * price;
        v.cancelled = cancelled;
        v.paidOut = paidOut;
        for (uint256 i; i < 40; ++i) v.seats[i] = Seat(_ownerOf(i + 1), resale[i + 1], used[i + 1]);
    }
`),
  code: `
const NOBODY = "0x" + "0".repeat(40) as Address;
const sample: Data = { time: T, title: "Hall Week Film Night", price: G(300), starts: T + 340000n, sold: 19n, inside: 0n, takings: G(5700), cancelled: false, paidOut: false,
  seats: Array.from({ length: 40 }, (_, i) => ({ owner: [2, 3, 5, 9, 10, 11, 12, 13, 17, 18, 19, 20, 21, 26, 27, 28, 29, 34, 35].includes(i) ? P(i === 20 ? 1 : 2) : NOBODY, resale: i === 9 ? G(250) : 0n, used: false })) as unknown as Data["seats"] };
const seatName = (i: number) => "ABCDE"[Math.floor(i / 8)] + (i % 8 + 1);

function view({ d, me, boss, now, go }: Ctx<Data>): View {
  const set = d.starts > 0n, open = set && !d.cancelled && now < Number(d.starts), started = set && !d.cancelled && !open;
  const mine = d.seats.map((s, i) => ({ ...s, i })).filter((s) => same(s.owner, me)), shown = mine.length ? mine : [];
  const pick = (i: number) => {
    const s = d.seats[i], id = BigInt(i + 1);
    if (none(s.owner)) go({ label: "Take seat " + seatName(i), done: "Seat " + seatName(i) + " is yours", method: "takeSeat", args: () => [id], spend: d.price, say: "You can hand it back up to a day before." });
    else if (s.resale > 0n && !same(s.owner, me)) go({ label: "Buy seat " + seatName(i), done: "Seat " + seatName(i) + " is yours", method: "buyResale", args: () => [id, s.resale], spend: s.resale });
    else if (boss && !s.used) go({ label: "Let in seat " + seatName(i), done: "They’re in", method: "letIn", args: () => [id], say: "Do this at the door, when you’ve seen the person." });
  };
  return {
    scene: <div className="hall"><div className="screen">{d.title || "Your event"}</div><Cells cols={8} onPick={set && !d.cancelled ? pick : undefined} cells={d.seats.map((s, i) => ({ name: "Seat " + seatName(i) + (none(s.owner) ? ", free" : same(s.owner, me) ? ", yours" : s.resale ? ", for resale" : ", taken"), show: seatName(i), tone: same(s.owner, me) ? "spark" as const : !none(s.owner) ? (s.resale ? undefined : "on" as const) : undefined, off: (!open && !boss) || (!none(s.owner) && !s.resale && !boss) }))} /></div>,
    stats: [["Seats taken", d.sold + " of 40"], ["Price", d.price ? gd(d.price) : "Not set"], open ? ["Starts in", left(d.starts, now)] : ["Inside", String(d.inside)]],
    title: !set ? (boss ? "Set up your event" : "Tickets open soon") : d.cancelled ? "This event is cancelled" : started ? "It’s on" : mine.length ? "You have " + many(mine.length, "seat") : "Tap a seat",
    text: !set ? "Name it, set a price and pick the day." : d.cancelled ? "Every ticket can be handed back for its full price." : started ? (boss ? "Tap a seat on the map as each person walks in." : "Show your ticket at the door.") : "Tap an open seat on the map. " + (boss ? "You’re paid when the event starts." : "Your G$ is held until the event starts."),
    acts: [!set && boss && { label: "Set up the event", done: "Tickets are open", method: "openEvent", fields: [{ key: "title", label: "What is it?", kind: "text", hint: "Hall Week Film Night" }, { key: "price", label: "Price a seat (G$)", kind: "gd", hint: "300" }, { key: "days", label: "When", kind: "pick", start: "7", options: [["2", "In 2 days"], ["3", "In 3 days"], ["7", "In a week"], ["14", "In 2 weeks"], ["30", "In a month"]] }],
        args: (f) => [f.text("title"), f.gd("price"), BigInt(now) + f.int("days") * 86400n] },
      started && boss && !d.paidOut && d.takings > 0n && { label: "Collect " + gd(d.takings), done: "Ticket money collected", method: "collect" }, open && boss && { label: "Cancel the event", done: "Event cancelled", method: "cancelEvent", say: "Everyone will be able to hand their ticket back for the full price. This can’t be undone." }],
    list: { title: "Your tickets", empty: "None yet. Tap a free seat on the map.", cards: shown.map((s) => ({ id: String(s.i), title: "Seat " + seatName(s.i), tag: s.used ? "Used" : s.resale ? "Reselling" : "Yours", tone: "good", value: s.resale ? gd(s.resale) : undefined, note: d.title,
      acts: [(d.cancelled || (!s.used && now + DAY <= Number(d.starts))) && { label: "Hand it back", done: "Refunded", method: "handBack", args: () => [BigInt(s.i + 1)], say: "You get " + gd(d.price) + " back." }, open && !s.used && { label: "Resell", done: "Up for resale", method: "resell", fields: [{ key: "price", label: "Price, up to " + gd(d.price), kind: "gd" as const }], args: (f) => [BigInt(s.i + 1), f.gd("price")] }] })) },
  };
}`,
  safety: {
    setup: 'app.openEvent("Film", 100 ether, block.timestamp + 7 days);',
    access: `app.takeSeat(1);
        expectRevert(guest, address(app), abi.encodeCall(app.collect, ()), "only the organiser collects");
        expectRevert(guest, address(app), abi.encodeCall(app.handBack, (1)), "only the ticket's owner hands it back");
        expectRevert(guest, address(app), abi.encodeWithSignature("transferFrom(address,address,uint256)", address(this), address(guest), 1), "a stranger cannot take a ticket");
        app.letIn(1);
        app.cancelEvent();
        app.handBack(1);
        assertEq(app.held(), 0, "a cancelled event refunds everyone, even someone already let in");`,
    action: "app.takeSeat(1);", nested: "app.takeSeat(2)", state: 'assertEq(app.sold(), 1, "one seat sold");',
  },
  main: { act: "Set up the event", done: "Tickets are open", fields: [["What is it?", "Film Night"], ["Price a seat (G$)", "300"]] },
});

const fullSet = studioApp({
  day: 39, id: "full-set", quest: "own", level: 2, name: "Full Set",
  heading: "Twelve cards. Get them all.", tagline: "A free card every day, and friends to swap the doubles with.",
  mission: "Ship a card collection people swap to finish.",
  icon: "Layers", contractName: "FullSet",
  how: ["Open one free card a day. Each card is an NFT.", "There are 12 in the set, and you’ll get doubles.", "Offer a double and say which card you want for it.", "When someone takes your offer, both cards move at the same moment.", "Finish the set to put your name on the wall, first come first."],
  css: `.album { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; width: min(400px, 100%); }
.album figure { margin: 0; aspect-ratio: 5/7; border-radius: 12px; background: var(--panel); display: grid; align-content: space-between; justify-items: center; padding: 5px; position: relative; overflow: hidden; transition: transform .3s; } .album figure:hover { transform: rotate(-3deg) scale(1.05); }
.album .need { background: transparent; border: 2px dashed var(--accent); opacity: .55; } .album svg { width: 100%; } .album figcaption { font: 700 .72rem var(--display); }
.album b { position: absolute; top: 4px; right: 4px; background: var(--spark); border-radius: 9px; padding: 0 6px; font-size: .72rem; }`,
  solidity: studioNft("FullSet", "Full Set", "CARD", `
    error ComeBackTomorrow();
    error OfferIsGone();
    error SetIsNotComplete();

    struct Offer { uint256 id; address from; uint256 card; uint8 kind; uint8 want; bool open; }
    struct Look { uint256 time; uint256 pages; uint256 cards; uint256 swaps; uint256 finished; bool openedToday; uint256 place; uint256[12] mine; uint256[12] firstCard; Offer[] offers; address[] wall; }

    uint256 public swaps;
    Offer[] private offers;
    address[] private wall;
    mapping(uint256 => uint8) public kindOf;
    mapping(address => uint256[12]) private counts;
    mapping(address => mapping(uint256 => uint256[])) private held12;
    mapping(address => uint256) public lastDay;
    mapping(address => uint256) public place;

    /// Free, so nobody pays for luck: the card depends on the block and on who opens it.
    function openCard() external {
        address me = _msgSender();
        uint256 today = block.timestamp / 1 days;
        if (lastDay[me] == today) revert ComeBackTomorrow();
        lastDay[me] = today;
        uint256 id = ++minted;
        kindOf[id] = uint8(uint256(keccak256(abi.encode(block.prevrandao, me, today, id))) % 12);
        _mint(me, id);
    }

    function offerSwap(uint256 card, uint8 want) external {
        if (ownerOf(card) != _msgSender()) revert NotForThisWallet();
        if (want > 11 || want == kindOf[card]) revert CheckTheDetails();
        offers.push(Offer(offers.length, _msgSender(), card, kindOf[card], want, true));
    }

    function closeOffer(uint256 id) external {
        if (id >= offers.length || offers[id].from != _msgSender()) revert NotForThisWallet();
        offers[id].open = false;
    }

    function takeSwap(uint256 id, uint256 card) external nonReentrant {
        if (id >= offers.length || !offers[id].open || _ownerOf(offers[id].card) != offers[id].from) revert OfferIsGone();
        Offer storage offer = offers[id];
        address me = _msgSender();
        if (offer.from == me || ownerOf(card) != me) revert NotForThisWallet();
        if (kindOf[card] != offer.want) revert CheckTheDetails();
        offer.open = false;
        ++swaps;
        _transfer(offer.from, me, offer.card);
        _transfer(me, offer.from, card);
    }

    function finishSet() external {
        address me = _msgSender();
        if (place[me] != 0) revert AlreadyDone();
        for (uint256 i; i < 12; ++i) if (counts[me][i] == 0) revert SetIsNotComplete();
        wall.push(me);
        place[me] = wall.length;
    }

    function _update(address to, uint256 id, address auth) internal override returns (address from) {
        from = super._update(to, id, auth);
        uint256 kind = kindOf[id];
        if (from != address(0)) {
            --counts[from][kind];
            uint256[] storage list = held12[from][kind];
            for (uint256 i; i < list.length; ++i) if (list[i] == id) { list[i] = list[list.length - 1]; list.pop(); break; }
        }
        if (to != address(0)) { ++counts[to][kind]; held12[to][kind].push(id); }
    }

    function tokenURI(uint256 id) public view override returns (string memory) {
        _requireOwned(id);
        return _art("Full Set", string.concat("Card ", (uint256(kindOf[id]) + 1).toString(), " of 12"), "#0a4a8f", kindOf[id] + 1);
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        v.time = block.timestamp;
        v.cards = minted;
        v.swaps = swaps;
        v.finished = wall.length;
        v.openedToday = lastDay[user] == block.timestamp / 1 days;
        v.place = place[user];
        v.mine = counts[user];
        for (uint256 i; i < 12; ++i) if (v.mine[i] != 0) v.firstCard[i] = held12[user][i][v.mine[i] - 1];
        uint256 size;
        v.pages = _pages(offers.length, 40);
        (uint256 top, uint256 some) = _page(offers.length, back, 40);
        for (uint256 i = top - some; i < top; ++i) if (_live(i)) ++size;
        v.offers = new Offer[](size);
        for (uint256 i = top - some; i < top; ++i) if (_live(i)) v.offers[--size] = offers[i];
        v.wall = new address[](_min(wall.length, 5));
        for (uint256 i; i < v.wall.length; ++i) v.wall[i] = wall[i];
    }

    function _live(uint256 i) private view returns (bool) { return offers[i].open && _ownerOf(offers[i].card) == offers[i].from; }
`),
  code: `
const sample: Data = { time: T, pages: 1n, cards: 318n, swaps: 42n, finished: 3n, openedToday: false, place: 0n, mine: [1n, 2n, 0n, 1n, 1n, 0n, 3n, 1n, 0n, 1n, 0n, 1n], firstCard: [1n, 2n, 0n, 3n, 4n, 0n, 5n, 6n, 0n, 7n, 0n, 8n],
  offers: [{ id: 4n, from: P(2), card: 40n, kind: 2, want: 6, open: true }, { id: 3n, from: P(3), card: 41n, kind: 8, want: 1, open: true }], wall: [P(4), P(5), P(6)] };
const NAMES = ["Sun", "Drum", "Kite", "Palm", "Wave", "Comet", "Fish", "Lamp", "Boat", "Bird", "Bell", "Crown"];
const Art = ({ kind }: { kind: number }) => <Pic grid={[4, 3]} at={kind} />;

function view({ d, me, back }: Ctx<Data>): View {
  const have = d.mine.filter((n) => n > 0n).length;
  const need = NAMES.map((name, i) => [String(i), name] as [string, string]).filter(([i]) => !d.mine[Number(i)]);
  return {
    scene: <div className="album" role="img" aria-label={"You have " + have + " of 12"}>{NAMES.map((name, i) => <figure key={name} className={d.mine[i] ? "" : "need"}><Art kind={i} /><figcaption>{name}</figcaption>{d.mine[i] > 1n && <b>x{String(d.mine[i])}</b>}</figure>)}</div>,
    stats: [["You have", have + " of 12"], ["Swaps made", String(d.swaps)], ["Sets finished", String(d.finished)]],
    title: d.place ? "You finished it, number " + d.place : have === 12 ? "That’s the full set" : d.openedToday ? "Swap your doubles" : "Today’s card is ready",
    text: d.place ? "Your name is on the wall for good." : have === 12 ? "Put your name on the wall." : d.openedToday ? "A new card is free tomorrow. Until then, trade for the ones you’re missing." : "One free card, every day.",
    acts: [have === 12 && !d.place && { label: "Put my name up", done: "You’re on the wall", method: "finishSet" }, !d.openedToday && { label: "Open today’s card", done: "New card, take a look", method: "openCard" }],
    list: { title: "Swaps and doubles", empty: "No swaps yet. When you have a double, offer it here.", cards: [
      ...d.offers.map((o) => ({ id: "o" + o.id, title: NAMES[o.kind] + " for " + NAMES[o.want], art: <Art kind={o.kind} />, tag: d.mine[o.kind] ? undefined : "You need this", tone: "good" as const, note: "from " + who(o.from, me),
        acts: [same(o.from, me) ? { label: "Take it down", done: "Offer closed", method: "closeOffer", args: () => [o.id] } : d.mine[o.want] > 0n && { label: "Give my " + NAMES[o.want], done: "Swapped", method: "takeSwap", args: () => [o.id, d.firstCard[o.want]] }] })),
      ...NAMES.map((name, i) => ({ name, i })).filter(({ i }) => !back && d.mine[i] > 1n).map(({ name, i }) => ({ id: "d" + i, title: "Your spare " + name, art: <Art kind={i} />, note: "You have " + d.mine[i],
        acts: [need.length > 0 && { label: "Offer a swap", done: "Your offer is up", method: "offerSwap", fields: [{ key: "want", label: "I want", kind: "pick" as const, options: need }], args: (f: { int: (k: string) => bigint }) => [d.firstCard[i], Number(f.int("want"))] }] })),
      ...(back ? [] : d.wall).map((w, i) => ({ id: "w" + w, title: i + 1 + ". " + who(w, me), tag: "Full set", tone: "good" as const }))] },
  };
}`,
  safety: {
    access: `app.openCard();
        expectRevert(guest, address(app), abi.encodeWithSignature("transferFrom(address,address,uint256)", address(this), address(guest), 1), "a stranger cannot take a card");
        expectRevert(guest, address(app), abi.encodeCall(app.offerSwap, (1, app.kindOf(1) == 0 ? 1 : 0)), "only the owner offers a card");
        expectRevert(guest, address(app), abi.encodeCall(app.finishSet, ()), "the wall needs all twelve");`,
    action: "", nested: "", state: "app.openCard();",
  },
  main: { act: "Open today’s card", done: "New card, take a look" },
});

const skillProof = studioApp({
  day: 40, id: "skill-proof", quest: "own", level: 3, name: "Skill Proof",
  heading: "Learn it. Prove it. Own it.", tagline: "Four steps, checked by a teacher, then a certificate that’s yours for good.",
  mission: "Ship a course that ends in a certificate nobody can fake.",
  icon: "GraduationCap", scenes: ["Track"], contractName: "SkillProof",
  how: ["The teacher names the course and its four steps.", "You join with your name and send your work for each step.", "The teacher says it’s good, or asks you to try again.", "After step four your certificate is made. It’s an NFT that can’t be sold or moved, so it always means you did it.", "Anyone can put G$ in the prize fund. Each graduate gets the prize while it lasts."],
  solidity: studioNft("SkillProof", "Skill Proof", "PROOF", `
    error ItStaysWithYou();

    struct Learner { address who; string name; string work; uint8 step; bool waiting; uint256 certificate; }
    struct Look { uint256 time; uint256 pages; string course; string[4] steps; uint256 prize; uint256 fund; uint256 graduates; Learner me; Learner[] learners; }

    string public course;
    string[4] private steps;
    uint256 public prize;
    uint256 public fund;
    Learner[] private learners;
    mapping(address => uint256) private spot;

    function openCourse(string calldata course_, string calldata one, string calldata two, string calldata three, string calldata four, uint256 prize_) external onlyPublisher {
        if (bytes(course).length != 0) revert AlreadyDone();
        _words(course_); _words(one); _words(two); _words(three); _words(four);
        course = course_;
        steps = [one, two, three, four];
        prize = prize_;
    }

    function addToFund(uint256 amount) external nonReentrant {
        fund += amount;
        _take(amount);
    }

    function joinCourse(string calldata name_) external {
        if (bytes(course).length == 0) revert NotOpenRightNow();
        if (spot[_msgSender()] != 0) revert AlreadyDone();
        _words(name_);
        learners.push(Learner(_msgSender(), name_, "", 0, false, 0));
        spot[_msgSender()] = learners.length;
    }

    function sendWork(string calldata work) external {
        if (spot[_msgSender()] == 0) revert NotForThisWallet();
        _words(work);
        Learner storage learner = learners[spot[_msgSender()] - 1];
        if (learner.step == 4) revert AlreadyDone();
        (learner.work, learner.waiting) = (work, true);
    }

    function checkWork(address who, bool good) external onlyPublisher nonReentrant {
        if (spot[who] == 0 || who == publisher) revert CheckTheDetails();
        Learner storage learner = learners[spot[who] - 1];
        if (!learner.waiting) revert NotOpenRightNow();
        learner.waiting = false;
        if (!good) return;
        if (++learner.step < 4) return;
        learner.certificate = ++minted;
        _mint(who, minted);
        uint256 out = _min(prize, fund);
        fund -= out;
        _give(who, out);
    }

    /// Made once, for one person: a certificate can't be moved, sold or given away.
    function _update(address to, uint256 id, address auth) internal override returns (address from) {
        if (_ownerOf(id) != address(0)) revert ItStaysWithYou();
        return super._update(to, id, auth);
    }

    function tokenURI(uint256 id) public view override returns (string memory) {
        _requireOwned(id);
        return _art("Skill Proof", "All four steps done", "#14532d", id);
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        (uint256 top, uint256 size) = _page(learners.length, back, 20);
        v.pages = _pages(learners.length, 20);
        v.time = block.timestamp;
        v.course = course;
        v.steps = steps;
        v.prize = prize;
        v.fund = fund;
        v.graduates = minted;
        v.learners = new Learner[](size);
        if (spot[user] != 0) v.me = learners[spot[user] - 1];
        for (uint256 i; i < size; ++i) v.learners[i] = learners[top - 1 - i];
    }
`),
  code: `
const sample: Data = { time: T, pages: 1n, course: "Fix a phone screen", steps: ["Open it safely", "Take out the old screen", "Fit the new one", "Test every button"], prize: G(250), fund: G(3000), graduates: 6n, me: { who: P(1), name: "Ada", work: "Photo is in the group", step: 2, waiting: true, certificate: 0n },
  learners: [{ who: P(2), name: "Bola", work: "Video of the new screen working", step: 3, waiting: true, certificate: 0n }, { who: P(3), name: "Chidi", work: "", step: 4, waiting: false, certificate: 6n }] };

function view({ d, me, boss }: Ctx<Data>): View {
  const open = Boolean(d.course), joined = !none(d.me.who), step = d.me.step;
  const fund: Act = { label: "Add to the prize fund", done: "Added to the fund", method: "addToFund", fields: [{ key: "amount", label: "Amount (G$)", kind: "gd", hint: "500" }], args: (f) => [f.gd("amount")], spend: (f) => f.gd("amount") };
  return {
    scene: <Track steps={[...(open ? d.steps : ["Step one", "Step two", "Step three", "Step four"]).map((label, i) => ({ label, note: joined && i === step && d.me.waiting ? "With the teacher" : undefined, state: joined && i < step ? "done" as const : joined && i === step ? "now" as const : "next" as const })), { label: "Your certificate", note: d.prize ? "and " + gd(d.prize) : "yours for good", state: step === 4 && joined ? "done" as const : "next" as const }]} />,
    stats: [["Graduates", String(d.graduates)], ["Learning", String(d.learners.filter((l) => l.step < 4).length)], ["Prize fund", gd(d.fund)]],
    title: !open ? (boss ? "Write your course" : "Starting soon") : boss ? d.learners.filter((l) => l.waiting).length + " waiting for you" : !joined ? d.course : step === 4 ? "You did it, " + d.me.name : d.me.waiting ? "The teacher is checking" : "Step " + (step + 1) + ": " + d.steps[step],
    text: !open ? "Name the skill and the four steps to get there." : boss ? "Check each person’s work below. Be fair, it’s their proof." : !joined ? "Join free. Send your work after each step." : step === 4 ? "Certificate number " + d.me.certificate + " is in your wallet for good." : d.me.waiting ? "You can send it again if you want to change something." : "Do it, then send a link or a short note as proof.",
    acts: [!open && boss && { label: "Open the course", done: "Your course is open", method: "openCourse", fields: [{ key: "course", label: "What will they learn?", kind: "text", hint: "Fix a phone screen" }, ...["one", "two", "three", "four"].map((key, i) => ({ key, label: "Step " + (i + 1), kind: "text" as const, hint: ["Open it safely", "Take out the old screen", "Fit the new one", "Test every button"][i] })), { key: "prize", label: "Prize for each graduate", kind: "pick", start: "0", options: [["0", "No prize"], ["100", "100 G$"], ["250", "250 G$"], ["500", "500 G$"]] }],
        args: (f) => [f.text("course"), f.text("one"), f.text("two"), f.text("three"), f.text("four"), f.int("prize") * 10n ** 18n] },
      open && !boss && !joined && { label: "Join the course", done: "You’re in the class", method: "joinCourse", fields: [{ key: "name", label: "Your name", kind: "text", hint: "Ada" }], args: (f) => [f.text("name")] },
      open && joined && step < 4 && { label: d.me.waiting ? "Send it again" : "Send my work", done: "Sent to the teacher", method: "sendWork", fields: [{ key: "work", label: "Link or note", kind: "text", hint: "Photo is in the group" }], args: (f) => [f.text("work")] }, open && fund],
    list: { title: boss ? "Your class" : "The class", empty: "No one has joined yet.", cards: d.learners.map((l) => ({ id: l.who, title: l.name, bar: l.step / 4, tag: l.step === 4 ? "Graduate" : l.waiting ? "Waiting" : "Step " + (l.step + 1), tone: l.step === 4 ? "good" : l.waiting ? "warn" : undefined, note: l.waiting ? "“" + l.work + "”" : who(l.who, me),
      acts: [boss && l.waiting && !same(l.who, me) && { label: "It’s good", done: l.step === 3 ? "Certificate made" : "Step approved", method: "checkWork", args: () => [l.who, true] }, boss && l.waiting && !same(l.who, me) && { label: "Try again", done: "Sent back", method: "checkWork", args: () => [l.who, false] }] })) },
  };
}`,
  safety: {
    setup: `app.openCourse("Phones", "One", "Two", "Three", "Four", 50 ether);
        guest.exec(address(app), abi.encodeCall(app.joinCourse, ("Ada")));`,
    access: `app.addToFund(100 ether);
        guest.exec(address(app), abi.encodeCall(app.sendWork, ("Done")));
        expectRevert(guest, address(app), abi.encodeCall(app.checkWork, (address(guest), true)), "a learner cannot mark their own work");
        assertEq(app.fund(), 100 ether, "the fund stays");`,
    action: "app.addToFund(100 ether);", nested: "app.addToFund(100 ether)", state: 'assertEq(app.fund(), 100 ether, "added once");',
  },
  main: { act: "Open the course", done: "Your course is open", fields: [["What will they learn?", "Fix a phone screen"], ["Step 1", "Open it"], ["Step 2", "Clean it"], ["Step 3", "Fit it"], ["Step 4", "Test it"]] },
});

const printShop = studioApp({
  day: 41, id: "print-shop", quest: "own", level: 3, name: "Print Shop",
  heading: "Artists get paid. Every time.", tagline: "Buy a numbered print. When it’s resold here, the artist earns again.",
  mission: "Ship an art shop where the artist earns on every resale.",
  icon: "Palette", contractName: "PrintShop",
  how: ["Any artist can put up a print: a title, a style, a price and how many copies.", "Each copy is a numbered NFT. The first sale pays the artist in full.", "Owners can resell here at any price.", "On each resale the artist gets 10% and the seller gets the rest."],
  css: `.wall { width: min(420px, 100%); display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; align-items: end; } .wall > :first-child { grid-column: span 2; grid-row: span 2; }
.print { display: block; width: 100%; background: var(--panel); padding: 6%; box-shadow: 0 10px 22px -12px #0009; border: 3px solid #17151c; } .list .print { border-width: 2px; }`,
  solidity: studioNft("PrintShop", "Print Shop", "PRINT", `
    error SoldOut();

    struct Work { uint256 id; address artist; string title; uint8 style; uint256 price; uint256 copies; uint256 sold; uint256 earned; }
    struct Copy { uint256 id; uint256 work; uint256 number; address owner; uint256 price; }
    struct Look { uint256 time; uint256 pages; uint256 works; uint256 prints; uint256 royalties; uint256 myEarnings; Work[] shop; Copy[] copies; Work[] from; }

    Work[] private works;
    uint256 public royalties;
    mapping(uint256 => Copy) private copies;
    mapping(address => uint256) public earnedBy;

    function publishWork(string calldata title, uint8 style, uint256 price, uint256 copies_) external {
        _words(title);
        if (style > 5 || price == 0 || copies_ == 0 || copies_ > 500) revert CheckTheDetails();
        works.push(Work(works.length + 1, _msgSender(), title, style, price, copies_, 0, 0));
    }

    function buyPrint(uint256 id, uint256 price) external nonReentrant {
        if (id == 0 || id > works.length || works[id - 1].price != price) revert CheckTheDetails();
        Work storage work = works[id - 1];
        if (work.sold == work.copies) revert SoldOut();
        ++minted;
        copies[minted] = Copy(minted, id, ++work.sold, _msgSender(), 0);
        work.earned += price;
        earnedBy[work.artist] += price;
        _mint(_msgSender(), minted);
        _take(price);
        _give(work.artist, price);
    }

    function resell(uint256 id, uint256 price) external {
        if (ownerOf(id) != _msgSender()) revert NotForThisWallet();
        copies[id].price = price;
    }

    function buyResale(uint256 id, uint256 price) external nonReentrant {
        address seller = ownerOf(id);
        if (price == 0 || copies[id].price != price || seller == _msgSender()) revert NotOpenRightNow();
        Work storage work = works[copies[id].work - 1];
        uint256 share = price / 10;
        work.earned += share;
        royalties += share;
        earnedBy[work.artist] += share;
        _transfer(seller, _msgSender(), id);
        _take(price);
        _give(work.artist, share);
        _give(seller, price - share);
    }

    function _update(address to, uint256 id, address auth) internal override returns (address) {
        (copies[id].owner, copies[id].price) = (to, 0);
        return super._update(to, id, auth);
    }

    function tokenURI(uint256 id) public view override returns (string memory) {
        _requireOwned(id);
        return _art("Print Shop", string.concat("Print ", copies[id].number.toString(), " of ", works[copies[id].work - 1].copies.toString()), "#8f1f4f", copies[id].work);
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        (uint256 top, uint256 size) = _page(works.length, back, 12);
        v = Look(block.timestamp, _pages(works.length, 12), works.length, minted, royalties, earnedBy[user], new Work[](size), new Copy[](0), new Work[](0));
        for (uint256 i; i < size; ++i) v.shop[i] = works[top - 1 - i];
        if (_pages(minted, 24) > v.pages) v.pages = _pages(minted, 24);
        (top, size) = _page(minted, back, 24);
        (v.copies, v.from) = (new Copy[](size), new Work[](size));
        for (uint256 i; i < size; ++i) {
            v.copies[i] = copies[top - i];
            v.from[i] = works[v.copies[i].work - 1];
        }
    }
`),
  code: `
const sample: Data = { time: T, pages: 1n, works: 3n, prints: 41n, royalties: G(1260), myEarnings: G(3400), shop: [
  { id: 3n, artist: P(1), title: "Lagos at 6am", style: 1, price: G(400), copies: 20n, sold: 13n, earned: G(5600) }, { id: 2n, artist: P(2), title: "Danfo Dreams", style: 3, price: G(250), copies: 50n, sold: 24n, earned: G(6200) }, { id: 1n, artist: P(3), title: "Still Water", style: 4, price: G(900), copies: 4n, sold: 4n, earned: G(3900) }],
  copies: [{ id: 41n, work: 1n, number: 4n, owner: P(4), price: G(1500) }],
  from: [{ id: 1n, artist: P(3), title: "Still Water", style: 4, price: G(900), copies: 4n, sold: 4n, earned: G(3900) }] };
const STYLES = ["Sunset", "City", "Leaves", "Rain", "Moon", "Portrait"];

/** Six pictures to publish under. A work keeps its own shade of one, so two of the same style don't look the same. */
function Print({ style, seed, title }: { style: number; seed: number; title: string }) {
  return <div className="print"><Pic grid={[3, 2]} at={style} turn={(seed % 5 - 2) * 9} flip={seed % 2 === 0} label={title || undefined} /></div>;
}

function view({ d, me }: Ctx<Data>): View {
  const work = (id: bigint) => d.from.find((w) => w.id === id);
  return {
    scene: <div className="wall">{(d.shop.length ? d.shop.slice(0, 3) : [{ id: 1n, style: 0, title: "Your print here" }, { id: 2n, style: 1, title: "And here" }, { id: 3n, style: 5, title: "And here" }]).map((w) => <Print key={String(w.id)} style={w.style} seed={Number(w.id)} title={w.title} />)}</div>,
    stats: [["Prints sold", String(d.prints)], ["Resale pay to artists", gd(d.royalties)], ["You’ve earned", gd(d.myEarnings)]],
    title: "Sell your art", text: "Pick a style, name it, and choose how many copies exist. You’re paid the moment one sells.",
    acts: [{ label: "Put up a print", done: "Your print is on the wall", method: "publishWork", fields: [{ key: "title", label: "Title", kind: "text", hint: "Lagos at 6am" }, { key: "style", label: "Style", kind: "pick", start: "0", options: STYLES.map((s, i) => [String(i), s]) }, { key: "price", label: "Price each (G$)", kind: "gd", hint: "400" }, { key: "copies", label: "How many copies", kind: "number", hint: "20" }], args: (f) => [f.text("title"), Number(f.int("style")), f.gd("price"), f.int("copies")] }],
    list: { title: "In the shop", empty: "The walls are bare. Put up the first print.", cards: [...d.shop.map((w) => ({ id: "w" + w.id, title: w.title, value: gd(w.price), art: <Print style={w.style} seed={Number(w.id)} title={w.title} />, bar: Number(w.sold) / Number(w.copies), note: "by " + who(w.artist, me) + " · " + w.sold + " of " + w.copies + " sold", tag: w.sold === w.copies ? "Sold out" : undefined,
        acts: [w.sold < w.copies && { label: "Buy a print", done: "It’s yours", method: "buyPrint", args: () => [w.id, w.price], spend: w.price, say: "Copy " + (w.sold + 1n) + " of " + w.copies + ". The artist is paid straight away." }] })),
      ...d.copies.filter((x) => x.price > 0n || same(x.owner, me)).map((x) => ({ id: "c" + x.id, title: (work(x.work)?.title ?? "Print") + " No. " + x.number, value: x.price ? gd(x.price) : undefined, art: <Print style={work(x.work)?.style ?? 0} seed={Number(x.work)} title="" />, tag: x.price ? "Resale" : "Yours", note: x.price ? "10% goes to the artist" : undefined,
        acts: [same(x.owner, me) ? { label: x.price ? "Change price" : "Resell it", done: "Up for resale", method: "resell", fields: [{ key: "price", label: "Price (G$)", kind: "gd" as const }], args: (f: { gd: (k: string) => bigint }) => [x.id, f.gd("price")] } : { label: "Buy this one", done: "It’s yours", method: "buyResale", args: () => [x.id, x.price], spend: x.price }] }))] },
  };
}`,
  safety: {
    setup: 'guest.exec(address(app), abi.encodeCall(app.publishWork, ("Sunrise", 0, 100 ether, 5)));',
    access: `app.buyPrint(1, 100 ether);
        expectRevert(another, address(app), abi.encodeCall(app.resell, (1, 1 ether)), "only the owner resells");
        expectRevert(another, address(app), abi.encodeWithSignature("transferFrom(address,address,uint256)", address(this), address(another), 1), "a stranger cannot take a print");
        assertEq(gd.balanceOf(address(guest)), 10100 ether, "the artist was paid");`,
    action: "app.buyPrint(1, 100 ether);", nested: "app.buyPrint(1, 100 ether)", state: 'assertEq(app.minted(), 1, "one print sold");',
  },
  main: { act: "Put up a print", done: "Your print is on the wall", fields: [["Title", "Lagos at 6am"], ["Price each (G$)", "400"], ["How many copies", "20"]] },
});

const goldenHour = studioApp({
  day: 42, id: "golden-hour", quest: "own", level: 3, name: "Golden Hour",
  heading: "The price falls with the sun.", tagline: "One photo, a few copies. Wait for a better price, or grab yours before it’s gone.",
  mission: "Ship a photo drop where the price falls until people buy.",
  icon: "Sunset", contractName: "GoldenHour",
  how: ["The photographer sets a high start price, a low end price, the hours and the copies.", "The price falls every second until the drop ends or sells out.", "Buy when it feels right. Each copy is an NFT.", "Everyone pays the same in the end: the last price anyone paid. If you paid more, you get the difference back."],
  css: `.sky { width: min(400px, 100%); border-radius: 18px; overflow: hidden; display: grid; background: #17151c; } .sky svg { width: 100%; } .sky b { color: #fff; font: 700 1.9rem var(--display); padding: 10px 16px 0; } .sky span { color: #fff; opacity: .85; padding: 0 16px 12px; }`,
  solidity: studioNft("GoldenHour", "Golden Hour", "HOUR", `
    error SoldOut();
    error PriceWentUp();

    struct Look { uint256 time; string title; uint256 startPrice; uint256 endPrice; uint256 starts; uint256 ends; uint256 copies; uint256 sold; uint256 price; uint256 last; uint256 owed; uint256 mine; bool over; bool paidOut; address[] buyers; uint256[] paid; }

    string public title;
    uint256 public startPrice;
    uint256 public endPrice;
    uint256 public starts;
    uint256 public ends;
    uint256 public copies;
    uint256 public last;
    bool public paidOut;
    mapping(address => uint256) public spent;
    mapping(address => uint256) public bought;
    mapping(uint256 => address) private buyerOf;
    mapping(uint256 => uint256) private paidFor;

    function startDrop(string calldata title_, uint256 start_, uint256 end_, uint256 hours_, uint256 copies_) external onlyPublisher {
        if (starts != 0) revert AlreadyDone();
        _words(title_);
        if (end_ == 0 || start_ <= end_ || hours_ == 0 || hours_ > 168 || copies_ == 0 || copies_ > 200) revert CheckTheDetails();
        (title, startPrice, endPrice, starts, ends, copies) = (title_, start_, end_, block.timestamp, block.timestamp + hours_ * 1 hours, copies_);
    }

    function priceNow() public view returns (uint256) {
        if (starts == 0) return 0;
        if (block.timestamp >= ends) return endPrice;
        return startPrice - (startPrice - endPrice) * (block.timestamp - starts) / (ends - starts);
    }

    function isOver() public view returns (bool) { return starts != 0 && (block.timestamp >= ends || minted == copies); }

    function buy(uint256 most) external nonReentrant {
        if (starts == 0 || block.timestamp >= ends) revert NotOpenRightNow();
        if (minted == copies) revert SoldOut();
        uint256 price = priceNow();
        if (price > most) revert PriceWentUp();
        last = price;
        spent[_msgSender()] += price;
        ++bought[_msgSender()];
        _mint(_msgSender(), ++minted);
        (buyerOf[minted], paidFor[minted]) = (_msgSender(), price);
        _take(price);
    }

    function owedTo(address who) public view returns (uint256) { return isOver() ? spent[who] - bought[who] * last : 0; }

    function takeDifference() external nonReentrant {
        uint256 out = owedTo(_msgSender());
        if (out == 0) revert NothingToCollect();
        spent[_msgSender()] -= out;
        _give(_msgSender(), out);
    }

    function collect() external onlyPublisher nonReentrant {
        if (!isOver() || paidOut || minted == 0) revert NotOpenRightNow();
        paidOut = true;
        _give(publisher, minted * last);
    }

    function tokenURI(uint256 id) public view override returns (string memory) {
        _requireOwned(id);
        return _art("Golden Hour", string.concat("Copy ", id.toString(), " of ", copies.toString()), "#8c3b00", id);
    }

    function look(address user) external view returns (Look memory v) {
        uint256 size = _min(minted, 12);
        v.time = block.timestamp;
        v.title = title;
        v.startPrice = startPrice;
        v.endPrice = endPrice;
        v.starts = starts;
        v.ends = ends;
        v.copies = copies;
        v.sold = minted;
        v.price = priceNow();
        v.last = last;
        v.owed = owedTo(user);
        v.mine = bought[user];
        v.over = isOver();
        v.paidOut = paidOut;
        v.buyers = new address[](size);
        v.paid = new uint256[](size);
        for (uint256 i; i < size; ++i) (v.buyers[i], v.paid[i]) = (buyerOf[minted - i], paidFor[minted - i]);
    }
`),
  code: `
const sample: Data = { time: T, title: "Third Mainland, 6:41pm", startPrice: G(2000), endPrice: G(200), starts: T - 30000n, ends: T + 42000n, copies: 24n, sold: 9n, price: G(1250), last: G(1320), owed: 0n, mine: 1n, over: false, paidOut: false, buyers: [P(1), P(2), P(3)], paid: [G(1320), G(1500), G(1790)] };


function view({ d, me, boss, now }: Ctx<Data>): View {
  const set = d.starts > 0n, over = d.over || (set && now >= Number(d.ends)), span = Number(d.ends - d.starts) || 1, fall = set ? Math.min(1, (now - Number(d.starts)) / span) : 0;
  const price = set ? d.startPrice - (d.startPrice - d.endPrice) * BigInt(Math.round(fall * 1e6)) / 1000000n : 0n;
  return {
    scene: <div className="sky"><i className="dusk" style={{ opacity: fall }} aria-hidden /><b>{!set ? "Your photo" : over ? gd(d.last) : gd(price)}</b><span>{!set ? "The light fades as the price falls" : over ? "Everyone’s final price" : d.title + ", falling now"}</span></div>,
    stats: [["Copies left", set ? String(d.copies - d.sold) : "0"], ["Last bought at", gd(d.last)], over ? ["Drop", "Finished"] : ["Ends in", set ? left(d.ends, now) : "Not started"]],
    title: !set ? (boss ? "Set up your drop" : "Coming soon") : d.owed > 0n ? "You get some back" : over ? "The sun has set" : d.mine ? "You own " + d.mine : "Now, or wait?",
    text: !set ? "Start high, end low, and let people decide what it’s worth." : d.owed > 0n ? "The last price was lower than yours, so the difference is yours." : over ? many(d.sold, "copy", "copies") + " found a home." : "It gets cheaper every second, but there are only " + (d.copies - d.sold) + " left.",
    acts: [!set && boss && { label: "Start the drop", done: "The drop is live", method: "startDrop", fields: [{ key: "title", label: "Photo title", kind: "text", hint: "Third Mainland, 6:41pm" }, { key: "start", label: "Start price (G$)", kind: "gd", hint: "2000" }, { key: "end", label: "End price (G$)", kind: "gd", hint: "200" }, { key: "hours", label: "It lasts", kind: "pick", start: "24", options: [["6", "6 hours"], ["12", "12 hours"], ["24", "1 day"], ["72", "3 days"]] }, { key: "copies", label: "Copies", kind: "number", hint: "24" }], args: (f) => [f.text("title"), f.gd("start"), f.gd("end"), f.int("hours"), f.int("copies")] },
      d.owed > 0n && { label: "Take back " + gd(d.owed), done: "Difference returned", method: "takeDifference" }, set && !over && d.sold < d.copies && { label: "Buy at " + gd(price), done: "It’s yours", method: "buy", args: () => [price], spend: price, say: "If the price ends lower, you get the difference back." },
      over && boss && !d.paidOut && d.sold > 0n && { label: "Collect " + gd(d.last * d.sold), done: "Drop money collected", method: "collect" }],
    list: { title: "Who bought", empty: "Nobody yet. Who goes first?", cards: d.buyers.map((b, i) => ({ id: b + i, title: "Copy " + (Number(d.sold) - i), value: gd(d.paid[i]), note: who(b, me) })) },
  };
}`,
  safety: {
    setup: 'app.startDrop("Bridge", 200 ether, 100 ether, 24, 5);',
    access: `app.buy(200 ether);
        expectRevert(guest, address(app), abi.encodeCall(app.collect, ()), "only the photographer collects");
        expectRevert(guest, address(app), abi.encodeCall(app.takeDifference, ()), "a stranger is owed nothing");
        assertEq(app.held(), 200 ether, "the payment is held until the drop ends");`,
    action: "app.buy(200 ether);", nested: "app.buy(200 ether)", state: 'assertEq(app.minted(), 1, "one copy sold");',
  },
  main: { act: "Start the drop", done: "The drop is live", fields: [["Photo title", "Third Mainland"], ["Start price (G$)", "2000"], ["End price (G$)", "200"], ["Copies", "24"]] },
});

export const OWN = [crewPass, pocketBeast, frontRow, fullSet, skillProof, printShop, goldenHour];
