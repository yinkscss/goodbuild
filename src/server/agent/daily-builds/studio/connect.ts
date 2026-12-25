import { studio, studioNft } from "./contracts";
import { studioApp } from "./studio-app";

const doubleUp = studioApp({
  day: 57, id: "double-up", quest: "connect", level: 2, name: "Double Up",
  heading: "Your 50 becomes 100.", tagline: "Support a cause and a shared pool matches you, G$ for G$.",
  mission: "Ship a support board where sponsors match every giver.",
  icon: "HeartHandshake", contractName: "DoubleUp",
  how: ["Anyone can post a cause. Whoever runs the board checks it first.", "Sponsors fill the matching pool.", "Your first support for a cause is matched up to 50 G$, while the pool lasts.", "The person behind the cause collects both parts.", "You can’t support your own cause."],
  css: `.jars { width: min(430px, 100%); display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; text-align: center; font-size: .82rem; font-weight: 700; } .jars svg { width: 100%; } .jars span { overflow-wrap: anywhere; } .key { display: flex; gap: 16px; justify-content: center; font-size: .82rem; } .key i { display: inline-block; width: 12px; height: 12px; border-radius: 4px; margin-right: 6px; vertical-align: -1px; }`,
  solidity: studio("DoubleUp", `
    struct Cause { uint256 id; address owner; string name; uint256 direct; uint256 matched; uint256 supporters; uint256 ready; uint8 state; bool matchedMe; }
    struct Look { uint256 time; uint256 pages; uint256 pool; uint256 raised; uint256 matched; uint256 waiting; Cause[] list; }

    uint256 public constant MOST = 50 ether;
    uint256 public pool;
    uint256 public raised;
    uint256 public matched;
    uint256 public waiting;
    Cause[] private causes;
    mapping(uint256 => mapping(address => bool)) public supported;

    /// state: 0 waiting to be checked, 1 on the board, 2 turned down.
    function postCause(string calldata name) external {
        _words(name);
        causes.push(Cause(causes.length, _msgSender(), name, 0, 0, 0, 0, _msgSender() == publisher ? 1 : 0, false));
        if (_msgSender() != publisher) ++waiting;
    }

    function check(uint256 id, bool good) external onlyPublisher {
        if (id >= causes.length || causes[id].state != 0) revert AlreadyDone();
        causes[id].state = good ? 1 : 2;
        --waiting;
    }

    function fillPool(uint256 amount) external nonReentrant {
        pool += amount;
        _take(amount);
    }

    function support(uint256 id, uint256 amount) external nonReentrant {
        if (id >= causes.length || causes[id].state != 1) revert NotOpenRightNow();
        Cause storage cause = causes[id];
        if (cause.owner == _msgSender()) revert NotForThisWallet();
        uint256 extra;
        if (!supported[id][_msgSender()]) {
            supported[id][_msgSender()] = true;
            ++cause.supporters;
            extra = _min(_min(amount, MOST), pool);
            pool -= extra;
        }
        cause.direct += amount;
        cause.matched += extra;
        cause.ready += amount + extra;
        raised += amount + extra;
        matched += extra;
        _take(amount);
    }

    function collect(uint256 id) external nonReentrant {
        if (id >= causes.length || causes[id].owner != _msgSender()) revert NotForThisWallet();
        uint256 out = causes[id].ready;
        if (out == 0) revert NothingToCollect();
        causes[id].ready = 0;
        _give(_msgSender(), out);
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        (uint256 top, uint256 size) = _page(causes.length, back, 12);
        v = Look(block.timestamp, _pages(causes.length, 12), pool, raised, matched, waiting, new Cause[](size));
        for (uint256 i; i < size; ++i) {
            v.list[i] = causes[top - 1 - i];
            v.list[i].matchedMe = supported[v.list[i].id][user];
        }
    }
`),
  code: `
const cause = (id: number, n: number, name: string, direct: number, matched: number, supporters: number, state = 1) => ({ id: BigInt(id), owner: P(n), name, direct: G(direct), matched: G(matched), supporters: BigInt(supporters), ready: G(n === 1 ? direct + matched : 0), state, matchedMe: false });
const sample: Data = { time: T, pages: 1n, pool: G(1850), raised: G(6240), matched: G(2150), waiting: 1n, list: [cause(4, 5, "New nets for the pitch", 0, 0, 0, 0), cause(3, 2, "Printer for the study room", 1400, 850, 22), cause(2, 3, "First aid box, Block C", 700, 500, 13), cause(1, 1, "Coding club snacks", 990, 800, 19)] };

function Jar({ c, top }: { c?: Data["list"][number]; top: number }) {
  const a = c ? Number(c.direct) / top * 84 : 0, b = c ? Number(c.matched) / top * 84 : 0;
  return <div><svg viewBox="0 0 100 130" aria-hidden><clipPath id={"jar" + (c?.id ?? "x")}><rect x="12" y="26" width="76" height="94" rx="18" /></clipPath><rect x="12" y="26" width="76" height="94" rx="18" fill="#fff" />
    <g clipPath={"url(#jar" + (c?.id ?? "x") + ")"}><rect x="12" y={120 - a} width="76" height={a} fill="var(--accent)" /><rect x="12" y={120 - a - b} width="76" height={b} fill="var(--spark)" /></g><rect x="12" y="26" width="76" height="94" rx="18" fill="none" stroke="var(--accent)" strokeWidth="4" /><rect x="22" y="12" width="56" height="14" rx="5" fill="var(--accent)" /></svg><span>{c ? c.name : "Your cause"}</span></div>;
}

function view({ d, me, boss }: Ctx<Data>): View {
  const live = d.list.filter((c) => c.state === 1), shown = [...live].sort((x, y) => Number(y.direct + y.matched - x.direct - x.matched)).slice(0, 3), top = Math.max(1, ...shown.map((c) => Number(c.direct + c.matched)));
  return {
    scene: <><div className="jars">{(shown.length ? shown : [undefined, undefined, undefined]).map((c, i) => <Jar key={i} c={c} top={top} />)}</div><div className="key"><span><i style={{ background: "var(--accent)" }} />From people</span><span><i style={{ background: "var(--spark)" }} />Matched</span></div></>,
    stats: [["Matching pool", gd(d.pool)], ["Raised", gd(d.raised)], ["Matched so far", gd(d.matched)]],
    title: d.pool > 0n ? "Your support counts double" : "Fill the pool", text: d.pool > 0n ? "The first time you support a cause, up to 50 G$ is matched." : "Put G$ in, and everyone who supports a cause gets matched.",
    acts: [{ label: "Fill the matching pool", done: "The pool just grew", method: "fillPool", fields: [{ key: "amount", label: "Amount (G$)", kind: "gd", hint: "500" }], args: (f) => [f.gd("amount")], spend: (f) => f.gd("amount") }, { label: "Post a cause", done: boss ? "It’s on the board" : "Sent to be checked", method: "postCause", fields: [{ key: "name", label: "What’s it for?", kind: "text", hint: "Printer for the study room" }], args: (f) => [f.text("name")] }],
    list: { title: "Causes", empty: "No causes yet. Post the first one.", cards: d.list.filter((c) => c.state === 1 || (c.state === 0 && (boss || same(c.owner, me)))).map((c) => ({ id: String(c.id), title: c.name, value: gd(c.direct + c.matched), note: "by " + who(c.owner, me) + " · " + many(c.supporters, "supporter"), tag: c.state ? (c.matchedMe ? "You helped" : undefined) : "Being checked", tone: c.state ? "good" : "warn",
      acts: [boss && !c.state && { label: "Put it on the board", done: "It’s on the board", method: "check", args: () => [c.id, true] }, boss && !c.state && { label: "Turn it down", done: "Turned down", method: "check", args: () => [c.id, false] },
        c.state === 1 && !same(c.owner, me) && { label: "Support", done: "Thank you", method: "support", fields: [{ key: "amount", label: "Amount (G$)", kind: "gd", hint: "50" }], args: (f) => [c.id, f.gd("amount")], spend: (f) => f.gd("amount"), say: !c.matchedMe && d.pool > 0n ? "The pool matches the first 50 G$." : undefined }, same(c.owner, me) && c.ready > 0n && { label: "Collect " + gd(c.ready), done: "Collected", method: "collect", args: () => [c.id] }] })) },
  };
}`,
  safety: {
    setup: `guest.exec(address(app), abi.encodeCall(app.postCause, ("Printer")));
        app.check(0, true);`,
    access: `app.support(0, 100 ether);
        expectRevert(another, address(app), abi.encodeCall(app.collect, (0)), "only the cause's owner collects");
        expectRevert(guest, address(app), abi.encodeCall(app.support, (0, 1 ether)), "nobody supports their own cause");
        expectRevert(guest, address(app), abi.encodeCall(app.check, (0, true)), "only the board's owner checks causes");`,
    action: "app.support(0, 100 ether);", nested: "app.support(0, 100 ether)", state: 'assertEq(app.raised(), 100 ether, "counted once");',
  },
  main: { act: "Fill the matching pool", done: "The pool just grew", fields: [["Amount (G$)", "500"]] },
});

const giftMint = studioApp({
  day: 58, id: "gift-mint", quest: "connect", level: 3, name: "Gift Mint",
  heading: "Send art, not airtime.", tagline: "Pick a friend from the list and mint an NFT straight into their hands, from this shop or anyone else’s.",
  mission: "Ship a gift shop that sells NFTs from other people’s apps.",
  icon: "PackageOpen", contractName: "GiftMint",
  how: ["Add your name to the list so friends can find you.", "Pick a friend, pick an NFT and write a note.", "Your G$ pays the NFT’s own shop, and it lands with your friend in the same tap.", "The owner can stock NFTs from other GoodBuild apps, so their makers earn too."],
  css: `.shelf { width: min(430px, 100%); display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px 12px; padding: 14px 12px 0; border-bottom: 12px solid var(--accent); border-radius: 0 0 8px 8px; text-align: center; font-size: .8rem; font-weight: 700; } .shelf svg { width: 100%; animation: sway 3.4s ease-in-out infinite; transform-origin: 50% 0; } .shelf > :nth-child(2) svg { animation-delay: -1.2s; } .shelf b { display: block; color: var(--link); padding-bottom: 8px; } @keyframes sway { 50% { transform: rotate(3deg); } }`,
  solidity: studioNft("GiftMint", "Gift Mint", "GIFT", `
    error ThatShopIsNotGoodDollar();
    error PriceChanged();
    error ThatShopLimitsEachWallet();

    struct Item { uint256 id; address nft; string name; uint256 price; }
    struct Friend { address who; string name; uint256 got; }
    struct Gift { address from; address to; string item; string note; uint256 at; }
    struct Look { uint256 time; uint256 pages; uint256 gifts; uint256 takings; uint256 sent; bool listed; Item[] shelf; Friend[] friends; Gift[] latest; }

    uint256 public price;
    uint256 public takings;
    Item[] private shelf;
    Friend[] private friends;
    Gift[] private gifts;
    mapping(address => uint256) private spot;
    mapping(address => uint256) public sentBy;

    /// The shop's own print sits first on the shelf.
    function openShop(string calldata name_, uint256 price_) external onlyPublisher {
        if (shelf.length != 0) revert AlreadyDone();
        if (price_ == 0) revert CheckTheDetails();
        _words(name_);
        price = price_;
        shelf.push(Item(0, address(this), name_, price_));
    }

    /// Any NFT with GoodBuild's own mint() can be stocked. It must be free or priced in G$. This shop does every mint
    /// itself, so an NFT with a limit for each wallet would run out after that many gifts to anyone.
    function stock(string calldata name_, address nft) external onlyPublisher {
        if (shelf.length == 0 || shelf.length == 12 || nft == address(this)) revert NotOpenRightNow();
        _words(name_);
        uint256 cost = IShopNft(nft).price();
        if (cost != 0 && IShopNft(nft).payToken() != address(gd)) revert ThatShopIsNotGoodDollar();
        try IShopNft(nft).maxPerWallet() returns (uint256 most) { if (most != 0) revert ThatShopLimitsEachWallet(); } catch {}
        shelf.push(Item(shelf.length, nft, name_, cost));
    }

    function joinList(string calldata name_) external {
        if (spot[_msgSender()] != 0) revert AlreadyDone();
        _words(name_);
        friends.push(Friend(_msgSender(), name_, 0));
        spot[_msgSender()] = friends.length;
    }

    function sendGift(uint256 item, address to, string calldata note, uint256 most) external nonReentrant {
        if (item >= shelf.length || spot[to] == 0 || to == _msgSender()) revert CheckTheDetails();
        _words(note);
        Item storage pick = shelf[item];
        bool ours = pick.nft == address(this);
        uint256 cost = ours ? price : IShopNft(pick.nft).price();
        if (cost > most) revert PriceChanged();
        gifts.push(Gift(_msgSender(), to, pick.name, note, block.timestamp));
        ++sentBy[_msgSender()];
        ++friends[spot[to] - 1].got;
        if (cost != 0) _take(cost);
        if (ours) {
            takings += cost;
            _mint(to, ++minted);
            return;
        }
        held -= cost;
        gd.approve(pick.nft, cost);
        uint256 id = IShopNft(pick.nft).mint();
        gd.approve(pick.nft, 0);
        ERC721(pick.nft).transferFrom(address(this), to, id);
    }

    function collect() external onlyPublisher nonReentrant {
        uint256 out = takings;
        if (out == 0) revert NothingToCollect();
        takings = 0;
        _give(publisher, out);
    }

    function tokenURI(uint256 id) public view override returns (string memory) {
        _requireOwned(id);
        return _art("Gift Mint", string.concat("Gift number ", id.toString()), "#6b2150", id);
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        v = Look(block.timestamp, _pages(friends.length, 40), gifts.length, takings, sentBy[user], spot[user] != 0, shelf, new Friend[](0), new Gift[](0));
        if (_pages(gifts.length, 12) > v.pages) v.pages = _pages(gifts.length, 12);
        (uint256 top, uint256 size) = _page(friends.length, back, 40);
        v.friends = new Friend[](size);
        for (uint256 i; i < size; ++i) v.friends[i] = friends[top - 1 - i];
        (top, size) = _page(gifts.length, back, 12);
        v.latest = new Gift[](size);
        for (uint256 i; i < size; ++i) v.latest[i] = gifts[top - 1 - i];
    }
`).replace("\nerror AlreadySetUp", `
interface IShopNft {
    function price() external view returns (uint256);
    function payToken() external view returns (address);
    function maxPerWallet() external view returns (uint256);
    function mint() external returns (uint256);
}

error AlreadySetUp`),
  code: `
const sample: Data = { time: T, pages: 1n, gifts: 87n, takings: G(620), sent: 4n, listed: true, shelf: [{ id: 0n, nft: P(9), name: "Sunday print", price: G(40) }, { id: 1n, nft: P(8), name: "Crew badge", price: G(100) }, { id: 2n, nft: P(7), name: "Lucky fish", price: 0n }],
  friends: [{ who: P(1), name: "Ada", got: 3n }, { who: P(2), name: "Bola", got: 5n }, { who: P(3), name: "Chidi", got: 1n }], latest: [{ from: P(2), to: P(1), item: "Sunday print", note: "For carrying our group project", at: T - 4000n }, { from: P(3), to: P(2), item: "Lucky fish", note: "Good luck tomorrow", at: T - 90000n }] };

function Frame({ seed }: { seed: number }) {
  const hue = seed * 83 % 360;
  return <svg viewBox="0 0 100 120" aria-hidden><path d="M50 0L28 22M50 0l22 22" stroke="var(--accent)" strokeWidth="2" /><rect x="8" y="20" width="84" height="94" rx="6" fill="#fff" stroke="var(--accent)" strokeWidth="4" /><rect x="17" y="29" width="66" height="76" fill={"hsl(" + hue + " 70% 84%)"} />
    {seed % 3 === 0 ? <><circle cx="50" cy="60" r="17" fill={"hsl(" + (hue + 40) + " 85% 58%)"} /><path d="M17 88q17-16 33 0t33 0v17H17z" fill={"hsl(" + hue + " 55% 38%)"} /></> : seed % 3 === 1 ? <path d="M50 40l9 19 21 3-15 14 4 20-19-10-19 10 4-20-15-14 21-3z" fill={"hsl(" + (hue + 60) + " 75% 48%)"} /> : <><path d="M26 68q22-26 42 0-20 26-42 0M66 68l14-12v24z" fill={"hsl(" + (hue + 30) + " 70% 46%)"} /><circle cx="38" cy="64" r="3" fill="#fff" /></>}</svg>;
}

function view({ d, me, boss }: Ctx<Data>): View {
  const others = d.friends.filter((f) => !same(f.who, me)), open = d.shelf.length > 0;
  const send = (to?: Address): Act => ({ label: to ? "Send a gift" : "Send someone a gift", done: "Delivered", method: "sendGift", fields: [...(to ? [] : [{ key: "to", label: "Who’s it for?", kind: "pick" as const, start: others[0]?.who, options: others.map((f) => [f.who, f.name] as [string, string]) }]), { key: "item", label: "Pick a gift", kind: "pick", start: "0", options: d.shelf.map((i) => [String(i.id), i.name + ", " + (i.price ? gd(i.price) : "free")]) }, { key: "note", label: "Your note", kind: "text", hint: "For carrying our project" }],
    args: (f) => [f.int("item"), to ?? (f.raw("to") as Address), f.text("note"), d.shelf[Number(f.int("item"))].price], spend: (f) => d.shelf[Number(f.int("item"))].price });
  return {
    scene: <div className="shelf">{(open ? d.shelf.slice(0, 6) : [{ id: 0n, name: "Your print", price: 0n }, { id: 1n, name: "Another app’s", price: 0n }, { id: 2n, name: "And another", price: 0n }]).map((i) => <div key={String(i.id)}><Frame seed={Number(i.id)} />{i.name}<b>{i.price ? gd(i.price) : open ? "Free" : ""}</b></div>)}</div>,
    stats: [["Gifts sent", String(d.gifts)], ["You sent", String(d.sent)], ["On the list", String(d.friends.length)]],
    title: !open ? (boss ? "Open your gift shop" : "Opening soon") : !d.listed ? "Add your name" : others.length ? "Who deserves something?" : "Bring a friend", text: !open ? "Name your first print and set its price." : !d.listed ? "Friends can only send you gifts once you’re on the list." : others.length ? "It lands with them in the same tap." : "Share the link. Once they add their name you can send them something.",
    acts: [!open && boss && { label: "Open the shop", done: "Your shop is open", method: "openShop", fields: [{ key: "name", label: "Name your first print", kind: "text", hint: "Sunday print" }, { key: "price", label: "Price (G$)", kind: "gd", hint: "40" }], args: (f) => [f.text("name"), f.gd("price")] }, open && !d.listed && { label: "Put me on the list", done: "Friends can find you", method: "joinList", fields: [{ key: "name", label: "Your name", kind: "text", hint: "Ada" }], args: (f) => [f.text("name")] }, open && others.length > 0 && send(),
      boss && d.takings > 0n && { label: "Collect " + gd(d.takings), done: "Takings collected", method: "collect" }, boss && open && d.shelf.length < 12 && { label: "Stock another app’s NFT", done: "On the shelf", method: "stock", say: "Paste the address of an NFT app made on GoodBuild. It can’t be one that limits how many each person gets.", fields: [{ key: "name", label: "What to call it", kind: "text", hint: "Crew badge" }, { key: "nft", label: "Its address (starts with 0x)", kind: "address" }], args: (f) => [f.text("name"), f.address("nft")] }],
    list: { title: "Friends and gifts", empty: "Nobody’s on the list yet.", cards: [...d.friends.map((f) => ({ id: f.who, title: f.name + (same(f.who, me) ? " (you)" : ""), note: many(f.got, "gift") + " received", acts: [open && !same(f.who, me) && send(f.who)] })), ...d.latest.map((g, i) => ({ id: "g" + i, title: "“" + g.note + "”", tag: g.item, note: (d.friends.find((f) => same(f.who, g.from))?.name ?? who(g.from, me)) + " to " + (d.friends.find((f) => same(f.who, g.to))?.name ?? who(g.to, me)) }))] },
  };
}`,
  safety: {
    setup: `app.openShop("Print", 100 ether);
        guest.exec(address(app), abi.encodeCall(app.joinList, ("Ada")));`,
    access: `app.sendGift(0, address(guest), "Hi", 100 ether);
        expectRevert(guest, address(app), abi.encodeCall(app.collect, ()), "only the shop collects");
        expectRevert(guest, address(app), abi.encodeCall(app.stock, ("Mine", address(guest))), "only the shop stocks the shelf");
        assertEq(app.ownerOf(1), address(guest), "the gift went to the friend");`,
    action: 'app.sendGift(0, address(guest), "Hi", 100 ether);', nested: 'app.sendGift(0, address(guest), "Hi", 100 ether)', state: 'assertEq(app.takings(), 100 ether, "paid once");',
  },
  main: { act: "Open the shop", done: "Your shop is open", fields: [["Name your first print", "Sunday print"], ["Price (G$)", "40"]] },
});

const appRadar = studioApp({
  day: 59, id: "app-radar", quest: "connect", level: 2, name: "App Radar",
  heading: "See who’s growing.", tagline: "Put any app on the radar and watch how much G$ it holds, hour by hour.",
  mission: "Ship a live tracker for other people’s apps.",
  icon: "Radar", contractName: "AppRadar",
  how: ["Add an app by pasting its address. It starts with your own.", "A reading saves how much G$ the app holds right then.", "Anyone can take a reading, once an hour for each app. It’s free.", "The line shows the last 24 readings. They come from Celo, so nobody can fake them."],
  css: `.radar { width: min(330px, 100%); } .radar .sweep { transform-origin: 150px 150px; animation: sweep 4s linear infinite; } @keyframes sweep { to { transform: rotate(360deg); } } .spark { width: 126px; display: block; margin-top: 6px; }`,
  solidity: studio("AppRadar", `
    error ThatIsNotAnApp();
    error OneReadingAnHour();

    struct Reading { uint64 at; uint192 amount; }
    struct Blip { uint256 id; address app; string name; address by; uint256 fans; bool mine; Reading[] readings; }
    struct Look { uint256 time; uint256 pages; uint256 readings; uint256 myReadings; uint256 watching; Blip[] list; }

    uint256 public readings;
    uint256 private count;
    mapping(uint256 => Blip) private blips;
    mapping(address => uint256) public idOf;
    mapping(address => uint256) public readingsBy;
    mapping(uint256 => mapping(address => bool)) public follows;

    function addApp(string calldata name, address app) external {
        _words(name);
        if (app.code.length == 0) revert ThatIsNotAnApp();
        if (idOf[app] != 0) revert AlreadyDone();
        uint256 id = ++count;
        idOf[app] = id;
        (blips[id].id, blips[id].app, blips[id].name, blips[id].by) = (id, app, name, _msgSender());
        _read(id);
    }

    function takeReading(uint256 id) external {
        if (id == 0 || id > count) revert CheckTheDetails();
        Reading[] storage past = blips[id].readings;
        if (block.timestamp < past[past.length - 1].at + 1 hours) revert OneReadingAnHour();
        _read(id);
    }

    function _read(uint256 id) private {
        blips[id].readings.push(Reading(uint64(block.timestamp), uint192(gd.balanceOf(blips[id].app))));
        ++readings;
        ++readingsBy[_msgSender()];
    }

    function follow(uint256 id) external {
        if (id == 0 || id > count) revert CheckTheDetails();
        bool now_ = !follows[id][_msgSender()];
        follows[id][_msgSender()] = now_;
        if (now_) ++blips[id].fans; else --blips[id].fans;
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        (uint256 top, uint256 size) = _page(count, back, 12);
        v = Look(block.timestamp, _pages(count, 12), readings, readingsBy[user], count, new Blip[](size));
        for (uint256 i; i < size; ++i) {
            Blip storage from = blips[top - i];
            uint256 keep = _min(from.readings.length, 24);
            v.list[i] = Blip(from.id, from.app, from.name, from.by, from.fans, follows[from.id][user], new Reading[](keep));
            for (uint256 k; k < keep; ++k) v.list[i].readings[k] = from.readings[from.readings.length - keep + k];
        }
    }
`),
  code: `
const line = (n: number, up: number) => Array.from({ length: 14 }, (_, i) => ({ at: T - BigInt((14 - i) * 3700), amount: G(Math.round(n * (1 + i * up + ((i * 7) % 5) / 20))) }));
const sample: Data = { time: T, pages: 1n, readings: 402n, myReadings: 31n, watching: 9n, list: [{ id: 9n, app: P(2), name: "Ajo Ring, Block C", by: P(1), fans: 12n, mine: true, readings: line(900, .09) }, { id: 8n, app: P(3), name: "Lights Off", by: P(2), fans: 7n, mine: false, readings: line(400, .2) }, { id: 7n, app: P(4), name: "Front Row", by: P(4), fans: 21n, mine: false, readings: line(2600, -.04) }] };
type Readings = Data["list"][number]["readings"];
const last = (r: Readings) => r[r.length - 1]?.amount ?? 0n;
const change = (r: Readings) => r.length > 1 && r[0].amount ? Math.round(Number((last(r) - r[0].amount) * 100n / r[0].amount)) : 0;

function Spark({ r }: { r: Readings }) {
  const values = r.map((x) => Number(x.amount)), low = Math.min(...values), high = Math.max(...values, low + 1), at = (v: number, i: number) => (values.length > 1 ? i / (values.length - 1) * 80 + 2 : 42) + " " + (34 - (v - low) / (high - low) * 28);
  return <svg className="spark" viewBox="0 0 84 40" aria-hidden><path d={"M" + values.map(at).join("L")} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />{values.length > 0 && <circle cx={at(values[values.length - 1], values.length - 1).split(" ")[0]} cy={at(values[values.length - 1], values.length - 1).split(" ")[1]} r="4" fill="var(--accent)" />}</svg>;
}

function view({ d, me, now }: Ctx<Data>): View {
  const top = Math.max(1, ...d.list.map((b) => Number(last(b.readings)))), rising = [...d.list].sort((a, b) => change(b.readings) - change(a.readings))[0];
  const due = d.list.find((b) => now >= Number(b.readings[b.readings.length - 1].at) + 3600);
  return {
    scene: <svg className="radar" viewBox="0 0 300 300" role="img" aria-label={many(d.list.length, "app") + " on the radar"}><circle cx="150" cy="150" r="146" fill="#06281a" />{[48, 96, 144].map((r) => <circle key={r} cx="150" cy="150" r={r} fill="none" stroke="#8dff9e" strokeOpacity=".28" />)}<path d="M4 150h292M150 4v292" stroke="#8dff9e" strokeOpacity=".2" /><path className="sweep" d="M150 150L150 6A144 144 0 0 1 252 48z" fill="#8dff9e" opacity=".2" />
      {d.list.map((b) => { const n = Number(b.id), a = n * 2.4, far = 34 + n * 29 % 84, x = 150 + Math.cos(a) * far, y = 150 + Math.sin(a) * far, r = 6 + Number(last(b.readings)) / top * 14; return <g key={n}><circle cx={x} cy={y} r={r} fill="#8dff9e" opacity=".85" /><text x={x} y={y + r + 13} textAnchor="middle" fontSize="11" fontWeight="700" fill="#fff">{b.name.slice(0, 14)}</text></g>; })}</svg>,
    stats: [["Apps tracked", String(d.watching)], ["Readings", String(d.readings)], ["Yours", String(d.myReadings)]],
    title: !d.list.length ? "Put an app on the radar" : rising && change(rising.readings) > 0 ? rising.name + " is climbing" : "All quiet", text: !d.list.length ? "Start with this one, then add your friends’ apps." : due ? due.name + " is ready for a fresh reading." : "Every app has a fresh reading. Check back within the hour.",
    acts: [due && { label: "Take a reading", done: "Reading saved", method: "takeReading", args: () => [due.id] }, { label: "Add an app", done: "It’s on the radar", method: "addApp", fields: [{ key: "name", label: "What’s it called?", kind: "text", hint: "Ajo Ring" }, { key: "app", label: "Its address (starts with 0x)", kind: "address", start: d.list.length ? undefined : address }], args: (f) => [f.text("name"), f.address("app")] }],
    list: { title: "On the radar", empty: "Nothing here yet.", cards: d.list.map((b) => { const c = change(b.readings); return { id: String(b.id), title: b.name, value: gd(last(b.readings)), more: <Spark r={b.readings} />, tag: c ? (c > 0 ? "Up " : "Down ") + Math.abs(c) + "%" : "Steady", tone: c > 0 ? "good" as const : c < 0 ? "warn" as const : undefined, note: many(b.fans, "follower") + " · added by " + who(b.by, me),
      acts: [{ label: b.mine ? "Stop following" : "Follow", done: b.mine ? "Unfollowed" : "Following", method: "follow", args: () => [b.id] }, now >= Number(b.readings[b.readings.length - 1].at) + 3600 && { label: "New reading", done: "Reading saved", method: "takeReading", args: () => [b.id] }] }; }) },
  };
}`,
  safety: {
    setup: 'app.addApp("Radar", address(app));',
    access: `expectRevert(guest, address(app), abi.encodeCall(app.takeReading, (1)), "one reading an hour");
        expectRevert(guest, address(app), abi.encodeCall(app.addApp, ("Again", address(app))), "an app is listed once");
        expectRevert(guest, address(app), abi.encodeCall(app.addApp, ("Nothing", address(9))), "an address with no app is refused");`,
    action: "", nested: "", state: "app.follow(1);",
  },
  main: { act: "Add an app", done: "It’s on the radar", fields: [["What’s it called?", "App Radar"]] },
});

const tripleCrown = studioApp({
  day: 60, id: "triple-crown", quest: "connect", level: 3, name: "Triple Crown",
  heading: "Three games. One champion.", tagline: "A league that reads real scores from different games and ranks everyone together.",
  mission: "Ship a league table fed by other people’s games.",
  icon: "Crown", scenes: ["Bars"], contractName: "TripleCrown", imports: 'import { useEffect, useRef, useState } from "react";',
  how: ["The first game is built in: tap as fast as you can when the light turns green.", "The owner can add two more games made on GoodBuild, as long as they share their best scores.", "Join with your name. Your best in each game is read straight from that game.", "The record holder in a game gets 100 points. Everyone else gets their share of that.", "It’s for bragging rights. There’s no prize money."],
  css: `.scene button.reflex, .reflex { width: 100%; max-width: 420px; min-height: 150px; border-radius: 22px; color: #fff; background: #6b5237; font: 800 1.5rem/1.2 var(--display); white-space: normal; touch-action: manipulation; } .reflex.wait { background: #a51d2d; } .reflex.now { background: #17803d; } .reflex small { display: block; font: 600 .9rem var(--display); margin-top: 6px; opacity: .92; } .games { width: 100%; display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; font-size: .78rem; font-weight: 700; text-align: center; } .games span { background: var(--panel); border-radius: 13px; padding: 9px 5px; overflow-wrap: anywhere; } .games b { display: block; color: var(--link); }`,
  solidity: studio("TripleCrown", `
    error ThatGameSharesNoScores();

    struct Game { address at; string name; uint256 record; address holder; }
    struct Player { address who; string name; uint256[3] best; uint256 points; }
    struct Look { uint256 time; uint256 runs; bool joined; uint256 myReflex; uint256 count; Game[3] games; Player[] players; }

    uint256 public runs;
    Game[3] private games;
    Player[] private players;
    mapping(address => uint256) private spot;
    /// The built-in game shares its scores the same way the others do.
    mapping(address => uint256) public bestOf;

    function _begin() internal override { (games[0].at, games[0].name) = (address(this), "Quick hands"); }

    function addGame(uint256 slot, string calldata name, address at) external onlyPublisher {
        if (slot != 1 && slot != 2) revert CheckTheDetails();
        _words(name);
        if (at == address(this) || at.code.length == 0) revert ThatGameSharesNoScores();
        try IScores(at).bestOf(address(this)) returns (uint256) {} catch { revert ThatGameSharesNoScores(); }
        games[slot] = Game(at, name, 0, address(0));
        for (uint256 i; i < players.length; ++i) players[i].best[slot] = 0;
    }

    function join(string calldata name) external {
        if (spot[_msgSender()] != 0 || players.length == 100) revert AlreadyDone();
        _words(name);
        players.push();
        Player storage player = players[players.length - 1];
        (player.who, player.name) = (_msgSender(), name);
        spot[_msgSender()] = players.length;
        _refresh(_msgSender());
    }

    /// 1000 minus the milliseconds it took, so faster is higher. It comes from the player's phone, so it's for fun.
    function saveReflex(uint256 score) external {
        if (score == 0 || score > 900) revert CheckTheDetails();
        ++runs;
        if (score > bestOf[_msgSender()]) bestOf[_msgSender()] = score;
        if (spot[_msgSender()] != 0) _refresh(_msgSender());
    }

    function refresh(address who) external {
        if (spot[who] == 0) revert CheckTheDetails();
        _refresh(who);
    }

    function _refresh(address who) private {
        Player storage player = players[spot[who] - 1];
        for (uint256 i; i < 3; ++i) {
            if (games[i].at == address(0)) continue;
            uint256 best = i == 0 ? bestOf[who] : IScores(games[i].at).bestOf(who);
            player.best[i] = best;
            if (best > games[i].record) (games[i].record, games[i].holder) = (best, who);
        }
    }

    function look(address user) external view returns (Look memory v) {
        v.time = block.timestamp;
        v.runs = runs;
        v.joined = spot[user] != 0;
        v.myReflex = bestOf[user];
        v.count = players.length;
        v.games = games;
        v.players = new Player[](players.length);
        for (uint256 i; i < players.length; ++i) {
            v.players[i] = players[i];
            for (uint256 k; k < 3; ++k) if (games[k].record != 0) v.players[i].points += v.players[i].best[k] * 100 / games[k].record;
        }
    }
`).replace("\nerror AlreadySetUp", `
interface IScores {
    function bestOf(address player) external view returns (uint256);
}

error AlreadySetUp`),
  code: `
const NOBODY = "0x" + "0".repeat(40) as Address;
const sample: Data = { time: T, runs: 316n, joined: true, myReflex: 742n, count: 24n, games: [{ at: P(9), name: "Quick hands", record: 801n, holder: P(2) }, { at: P(8), name: "Danfo Dash", record: 1240n, holder: P(1) }, { at: P(7), name: "Block Stack", record: 88n, holder: P(3) }],
  players: [{ who: P(1), name: "Ada", best: [742n, 1240n, 61n], points: 261n }, { who: P(2), name: "Bola", best: [801n, 910n, 70n], points: 252n }, { who: P(3), name: "Chidi", best: [690n, 402n, 88n], points: 218n }, { who: P(4), name: "Efe", best: [710n, 0n, 40n], points: 133n }] };

function Reflex({ best, save }: { best: number; save: (score: number) => void }) {
  const [stage, setStage] = useState<"start" | "wait" | "now" | "early" | number>("start"), timer = useRef(0), lit = useRef(0), pressed = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  const tap = () => {
    if (stage === "wait") { clearTimeout(timer.current); setStage("early"); }
    else if (stage === "now") setStage(Math.max(100, Math.round(performance.now() - lit.current)));
    else { setStage("wait"); timer.current = window.setTimeout(() => { lit.current = performance.now(); setStage("now"); }, 1200 + Math.random() * 2600); }
  };
  // A round is timed from the press, not the release, so the click that ends that same press is left out.
  const done = typeof stage === "number", score = done ? 1000 - stage : 0;
  return <><button type="button" className={"reflex " + (stage === "wait" || stage === "now" ? stage : "")} onPointerDown={() => { pressed.current = stage === "now" || stage === "wait"; if (pressed.current) tap(); }} onPointerCancel={() => { pressed.current = false; }}
    onClick={(e) => { const counted = pressed.current && e.detail > 0; pressed.current = false; if (!counted) tap(); }}>
    {stage === "wait" ? "Wait for green" : stage === "now" ? "Tap!" : stage === "early" ? "Too early" : done ? stage + " ms" : "Quick hands"}<small>{done ? "Tap to try again" : stage === "early" ? "Tap to try again" : stage === "start" ? "Tap to start" : "Don’t blink"}</small></button>
    {done && score > best && score > 0 && <button type="button" className="first" onClick={() => save(score)}>Save {score} points</button>}</>;
}

function view({ d, me, boss, go }: Ctx<Data>): View {
  const table = [...d.players].sort((a, b) => Number(b.points - a.points)), place = table.findIndex((p) => same(p.who, me)) + 1, mine = table[place - 1], games = d.games.filter((g) => g.at !== NOBODY && !none(g.at));
  const free = d.games.findIndex((g, i) => i > 0 && none(g.at));
  return {
    scene: <><Reflex best={Number(d.myReflex)} save={(score) => go({ label: "Save my score", done: "Saved", method: "saveReflex", args: () => [BigInt(score)] })} /><div className="games">{d.games.map((g, i) => <span key={i}>{none(g.at) ? "Open slot" : g.name}<b>{g.record ? String(g.record) : "No record"}</b></span>)}</div><Bars empty="The table fills as people join." rows={table.slice(0, 5).map((p) => ({ name: p.name, value: Number(p.points), show: String(p.points), mine: same(p.who, me) }))} /></>,
    stats: [["Players", String(d.count)], ["Games linked", String(games.length)], ["Your points", String(mine?.points ?? 0)]],
    title: !d.joined ? "Join the table" : place === 1 ? "You lead the league" : "You’re number " + place, text: !d.joined ? "Your best scores from every linked game are read in one go." : "Beat your best in any linked game, then come back and update your line.",
    acts: [!d.joined && { label: "Join the league", done: "You’re on the table", method: "join", fields: [{ key: "name", label: "Your name", kind: "text", hint: "Ada" }], args: (f) => [f.text("name")] }, d.joined && { label: "Update my scores", done: "Your line is fresh", method: "refresh", args: () => [me] }, boss && free > 0 && { label: "Link another game", done: "Game linked", method: "addGame", say: "Paste the address of a GoodBuild game that shares best scores, like Danfo Dash.", fields: [{ key: "name", label: "Game name", kind: "text", hint: "Danfo Dash" }, { key: "at", label: "Its address (starts with 0x)", kind: "address" }], args: (f) => [BigInt(free), f.text("name"), f.address("at")] }],
    list: { title: "The table", empty: "Nobody yet. Be the first name.", cards: table.map((p, i) => ({ id: p.who, title: i + 1 + ". " + p.name, value: p.points + " points", note: d.games.map((g, k) => none(g.at) ? "" : g.name + " " + p.best[k]).filter(Boolean).join(" · "), tag: d.games.some((g) => same(g.holder, p.who)) ? many(d.games.filter((g) => same(g.holder, p.who)).length, "crown") : undefined, tone: "good" as const })) },
  };
}`,
  safety: {
    setup: 'app.join("Ada");',
    access: `expectRevert(guest, address(app), abi.encodeCall(app.addGame, (1, "Mine", address(gd))), "only the owner links games");
        expectRevert(guest, address(app), abi.encodeCall(app.refresh, (address(guest))), "only players have a line");
        try app.addGame(1, "Not a game", address(gd)) { assertTrue(false, "a game with no scores is refused"); } catch {}`,
    action: "", nested: "", state: "app.saveReflex(500);",
  },
  main: { act: "Join the league", done: "You’re on the table", fields: [["Your name", "Ada"]] },
});

const duoStudio = studioApp({
  day: 61, id: "duo-studio", quest: "connect", level: 3, name: "Duo Studio",
  heading: "Two people. Two yeses.", tagline: "A shared pot for a side hustle, where nothing is spent until both partners agree.",
  mission: "Ship a shared purse that needs two people to open.",
  icon: "Handshake", contractName: "DuoStudio",
  how: ["Start a duo and share the link. You choose who you accept.", "Either of you can add G$ to the pot.", "Ask for money by saying what it’s for. It only moves when your partner says yes.", "Done working together? When you both agree to close, the pot is split in half.", "If your partner goes quiet for 30 days after you ask to close, you can close it yourself. It’s still split in half."],
  css: `.duo { width: min(380px, 100%); } .duo .hand { transition: transform .6s; }`,
  solidity: studio("DuoStudio", `
    struct Duo { uint256 id; string name; address one; address two; uint256 pot; uint256 spent; uint8 state; address closing; uint256 closingAt; }
    struct Ask { uint256 id; uint256 duo; address by; string what; uint256 amount; uint8 state; }
    struct Look { uint256 time; uint256 pages; uint256 duos; uint256 shared; Duo mine; Ask[] asks; Duo[] open; }

    /// Duo state: 0 looking for a partner, 1 someone asked to join, 2 working, 3 closed. Ask state: 0 waiting, 1 yes, 2 no.
    uint256 public shared;
    Duo[] private duos;
    Ask[] private asks;
    mapping(uint256 => uint256[]) private asksOf;
    mapping(address => uint256) public duoOf;

    function startDuo(string calldata name) external {
        if (duoOf[_msgSender()] != 0) revert AlreadyDone();
        _words(name);
        duos.push(Duo(duos.length + 1, name, _msgSender(), address(0), 0, 0, 0, address(0), 0));
        duoOf[_msgSender()] = duos.length;
    }

    function askToJoin(uint256 id) external {
        if (id == 0 || id > duos.length || duos[id - 1].state != 0) revert NotOpenRightNow();
        if (duoOf[_msgSender()] != 0) revert AlreadyDone();
        duoOf[_msgSender()] = id;
        (duos[id - 1].two, duos[id - 1].state) = (_msgSender(), 1);
    }

    function answerPartner(bool yes) external {
        Duo storage duo = _mine();
        if (duo.one != _msgSender()) revert NotForThisWallet();
        if (duo.state != 1) revert NotOpenRightNow();
        if (yes) { duo.state = 2; return; }
        duoOf[duo.two] = 0;
        (duo.two, duo.state) = (address(0), 0);
    }

    function addMoney(uint256 amount) external nonReentrant {
        Duo storage duo = _working();
        duo.pot += amount;
        shared += amount;
        _take(amount);
    }

    function askFor(string calldata what, uint256 amount) external {
        Duo storage duo = _working();
        if (amount == 0 || amount > duo.pot) revert CheckTheDetails();
        _words(what);
        asks.push(Ask(asks.length, duo.id, _msgSender(), what, amount, 0));
        asksOf[duo.id].push(asks.length - 1);
    }

    function answerAsk(uint256 id, bool yes) external nonReentrant {
        Duo storage duo = _working();
        if (id >= asks.length || asks[id].duo != duo.id || asks[id].by == _msgSender()) revert NotForThisWallet();
        Ask storage item = asks[id];
        if (item.state != 0) revert AlreadyDone();
        item.state = yes ? 1 : 2;
        if (!yes) return;
        if (item.amount > duo.pot) revert CheckTheDetails();
        duo.pot -= item.amount;
        duo.spent += item.amount;
        _give(item.by, item.amount);
    }

    /// The first call asks. The partner's call, or a second one 30 days later, closes it.
    function closeDuo() external nonReentrant {
        Duo storage duo = _mine();
        if (duo.state < 2) {
            duo.state = duo.one == _msgSender() ? 3 : 0;
            if (duo.state == 3 && duo.two != address(0)) duoOf[duo.two] = 0;
            duo.two = address(0);
            duoOf[_msgSender()] = 0;
            return;
        }
        if (duo.closing == address(0)) { (duo.closing, duo.closingAt) = (_msgSender(), block.timestamp); return; }
        if (duo.closing == _msgSender() && block.timestamp < duo.closingAt + 30 days) revert NotOpenRightNow();
        uint256 pot = duo.pot;
        (duo.pot, duo.state) = (0, 3);
        (duoOf[duo.one], duoOf[duo.two]) = (0, 0);
        _give(duo.one, pot - pot / 2);
        _give(duo.two, pot / 2);
    }

    function keepGoing() external {
        Duo storage duo = _working();
        duo.closing = address(0);
    }

    function _mine() private view returns (Duo storage) {
        if (duoOf[_msgSender()] == 0) revert NotForThisWallet();
        return duos[duoOf[_msgSender()] - 1];
    }

    function _working() private view returns (Duo storage duo) {
        duo = _mine();
        if (duo.state != 2) revert NotOpenRightNow();
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        v.time = block.timestamp;
        v.duos = duos.length;
        v.shared = shared;
        uint256 mine = duoOf[user];
        if (mine != 0) {
            v.mine = duos[mine - 1];
            uint256[] storage ids = asksOf[mine];
            v.pages = _pages(ids.length, 12);
            (uint256 last, uint256 shown) = _page(ids.length, back, 12);
            v.asks = new Ask[](shown);
            for (uint256 i; i < shown; ++i) v.asks[i] = asks[ids[last - 1 - i]];
            return v;
        }
        v.pages = _pages(duos.length, 40);
        (uint256 top, uint256 some) = _page(duos.length, back, 40);
        uint256 size;
        for (uint256 i = top - some; i < top; ++i) if (duos[i].state == 0) ++size;
        v.open = new Duo[](size);
        for (uint256 i = top - some; i < top; ++i) if (duos[i].state == 0) v.open[--size] = duos[i];
    }
`),
  code: `
const NOBODY = "0x" + "0".repeat(40) as Address;
const sample: Data = { time: T, pages: 1n, duos: 16n, shared: G(48200), mine: { id: 9n, name: "Ada and Bola Braids", one: P(1), two: P(2), pot: G(6400), spent: G(3100), state: 2, closing: NOBODY, closingAt: 0n }, asks: [{ id: 4n, duo: 9n, by: P(2), what: "New clips and combs", amount: G(900), state: 0 }, { id: 3n, duo: 9n, by: P(1), what: "Flyers", amount: G(600), state: 1 }], open: [] };

function view({ d, me, now }: Ctx<Data>): View {
  const duo = d.mine.id ? d.mine : undefined, starter = duo && same(duo.one, me), other = duo && (starter ? duo.two : duo.one), working = duo?.state === 2, waiting = d.asks.find((a) => a.state === 0 && !same(a.by, me)), closing = working && !none(duo.closing), iClose = closing && same(duo.closing, me);
  const hand = (left_: boolean, on: boolean) => <g className="hand" transform={(left_ ? "" : "translate(300 0) scale(-1 1) ") + "translate(" + (on ? 0 : -26) + " 0)"}><path d="M0 128h46l40-20q12-5 20 4l12 14q7 9-2 16-8 6-17-1l-9-7-10 9 38 0q13 1 12 12 0 11-13 11H92q-30 12-46 8H0z" fill={left_ ? "var(--accent)" : "var(--spark)"} stroke="#17151c" strokeWidth="3" strokeLinejoin="round" /></g>;
  return {
    scene: <svg className="duo" viewBox="0 0 300 200" role="img" aria-label={working ? "Two hands on one pot" : "One hand waiting for another"}><rect x="100" y="24" width="100" height="78" rx="22" fill="#fff" stroke="#17151c" strokeWidth="4" /><rect x="92" y="16" width="116" height="16" rx="8" fill="var(--accent)" stroke="#17151c" strokeWidth="3" /><text x="150" y="68" textAnchor="middle" fontSize="19" fontWeight="800" fill="#17151c">{duo ? gd(duo.pot) : "0 G$"}</text><text x="150" y="86" textAnchor="middle" fontSize="11" fill="#54505c">in the pot</text>{hand(true, Boolean(duo))}{hand(false, Boolean(duo && duo.state > 0))}<text x="8" y="196" fontSize="12" fontWeight="700" fill="#17151c">{duo ? who(duo.one, me) : "You"}</text><text x="292" y="196" fontSize="12" fontWeight="700" textAnchor="end" fill="#17151c">{duo && !none(duo.two) ? who(duo.two, me) : "Partner"}</text></svg>,
    stats: [["In your pot", gd(duo?.pot ?? 0n)], ["Agreed spending", gd(duo?.spent ?? 0n)], ["Duos started", String(d.duos)]],
    title: !duo ? "Find your other half" : duo.state === 0 ? "Waiting for a partner" : duo.state === 1 ? (starter ? "Someone wants in" : "Waiting for a yes") : closing ? (iClose ? "You asked to close" : "Your partner wants to close") : waiting ? "Your partner is asking" : duo.name,
    text: !duo ? "Start one, or join a friend’s below." : duo.state === 0 ? "Send the link. When someone asks to join, you decide." : duo.state === 1 ? (starter ? who(duo.two, me) + " asked to join " + duo.name + ". Only say yes to someone you know." : "They’ll see your request on their phone.") : closing ? "The pot is split in half when you both agree." : waiting ? gd(waiting.amount) + " for “" + waiting.what + "”" : "Add to the pot, or ask to spend. Every ask needs a yes from " + who(other!, me) + ".",
    acts: [!duo && { label: "Start a duo", done: "Now send the link", method: "startDuo", fields: [{ key: "name", label: "What are you two called?", kind: "text", hint: "Ada and Bola Braids" }], args: (f) => [f.text("name")] }, duo?.state === 1 && starter && { label: "Yes, that’s my partner", done: "You’re a duo", method: "answerPartner", args: () => [true] }, duo?.state === 1 && starter && { label: "No, I don’t know them", done: "Turned down", method: "answerPartner", args: () => [false] },
      working && waiting && { label: "Yes, pay " + gd(waiting.amount), done: "Paid", method: "answerAsk", args: () => [waiting.id, true] }, working && waiting && { label: "Not this time", done: "Answered", method: "answerAsk", args: () => [waiting.id, false] },
      working && !waiting && !closing && { label: "Add to the pot", done: "In the pot", method: "addMoney", fields: [{ key: "amount", label: "Amount (G$)", kind: "gd", hint: "500" }], args: (f) => [f.gd("amount")], spend: (f) => f.gd("amount") }, working && !waiting && !closing && duo.pot > 0n && { label: "Ask to spend", done: "Your partner will see it", method: "askFor", fields: [{ key: "what", label: "What’s it for?", kind: "text", hint: "New clips" }, { key: "amount", label: "Amount (G$)", kind: "gd", hint: "300" }], args: (f) => [f.text("what"), f.gd("amount")] },
      closing && (!iClose || now >= Number(duo.closingAt) + 30 * DAY) && { label: "Agree and split the pot", done: "Split in half", method: "closeDuo" }, closing && { label: "Keep going", done: "Back to work", method: "keepGoing" }, duo && !closing && { label: working ? "Ask to close the duo" : "Cancel", done: working ? "Your partner will see it" : "Cancelled", method: "closeDuo", say: working ? "Your partner has to agree. The pot is split in half." : undefined }],
    list: { title: duo ? "What you’ve asked for" : "Looking for a partner", empty: duo ? "Nothing yet." : "Nobody’s waiting. Start your own.", cards: duo ? d.asks.map((a) => ({ id: String(a.id), title: a.what, value: gd(a.amount), note: "asked by " + who(a.by, me), tag: ["Waiting", "Paid", "Turned down"][a.state], tone: a.state === 1 ? "good" : a.state ? "warn" : undefined, acts: working && !a.state && !same(a.by, me) ? [{ label: "Yes, pay it", done: "Paid", method: "answerAsk", args: () => [a.id, true] }, { label: "No", done: "Answered", method: "answerAsk", args: () => [a.id, false] }] : [] })) : d.open.map((o) => ({ id: String(o.id), title: o.name, note: "started by " + who(o.one, me), acts: [{ label: "Ask to join", done: "Asked", method: "askToJoin", args: () => [o.id] }] })) },
  };
}`,
  safety: {
    setup: `app.startDuo("Braids");
        guest.exec(address(app), abi.encodeCall(app.askToJoin, (1)));
        app.answerPartner(true);`,
    access: `app.addMoney(100 ether);
        app.askFor("Combs", 100 ether);
        expectRevert(another, address(app), abi.encodeCall(app.answerAsk, (0, true)), "a stranger cannot approve");
        try app.answerAsk(0, true) { assertTrue(false, "nobody approves their own ask"); } catch {}
        assertEq(app.held(), 100 ether, "the pot stays shut");`,
    action: "app.addMoney(100 ether);", nested: "app.addMoney(100 ether)", state: 'assertEq(app.shared(), 100 ether, "added once");',
  },
  main: { act: "Start a duo", done: "Now send the link", fields: [["What are you two called?", "Ada and Bola Braids"]] },
});

const topTen = studioApp({
  day: 62, id: "top-ten", quest: "connect", level: 2, name: "Top Ten",
  heading: "Which apps are worth it?", tagline: "Put G$ behind the apps you rate. The ten with the most behind them make the board.",
  mission: "Ship a chart where people back the apps they believe in.",
  icon: "ChartNoAxesColumn", contractName: "TopTen",
  how: ["List an app with its link and at least 10 G$ behind it.", "Back any app on the list with your own G$.", "Your G$ is never spent. Take it all back any time after three days.", "The ten apps with the most behind them make the board.", "Whoever runs the board can hide a listing that breaks the rules. Backers still get everything back."],
  css: `.chart { width: min(440px, 100%); list-style: none; padding: 0; margin: 0; display: grid; gap: 6px; } .chart li { display: grid; grid-template-columns: 40px 1fr auto; align-items: center; gap: 10px; background: var(--panel); border-radius: 12px; padding: 7px 12px 7px 7px; font-weight: 700; } .chart li > :first-child { background: var(--accent); color: var(--on); border-radius: 8px; text-align: center; font: 700 1.3rem/38px var(--display); } .chart li:first-child { background: var(--spark); padding-block: 12px; } .chart li span:nth-child(2) { overflow-wrap: anywhere; }`,
  solidity: studio("TopTen", `
    struct Entry { uint256 id; address owner; string name; string link; uint256 behind; uint256 backers; bool hidden; uint256 mine; uint256 freeAt; }
    struct Look { uint256 time; uint256 pages; uint256 listed; uint256 behind; uint256 mine; Entry[] top; Entry[] fresh; }

    uint256 public constant LEAST = 10 ether;
    Entry[] private entries;
    mapping(uint256 => mapping(address => uint256)) public stakeOf;
    mapping(uint256 => mapping(address => uint256)) public freeAt;
    mapping(address => uint256) public stakedBy;

    function listApp(string calldata name, string calldata link, uint256 amount) external nonReentrant {
        if (amount < LEAST || entries.length == 200) revert CheckTheDetails();
        _words(name);
        _words(link);
        Entry storage entry = entries.push();
        entry.id = entries.length - 1;
        (entry.owner, entry.name, entry.link) = (_msgSender(), name, link);
        _back(entry, amount);
    }

    function backApp(uint256 id, uint256 amount) external nonReentrant {
        if (id >= entries.length || entries[id].hidden) revert NotOpenRightNow();
        _back(entries[id], amount);
    }

    function _back(Entry storage entry, uint256 amount) private {
        address me = _msgSender();
        if (stakeOf[entry.id][me] == 0) ++entry.backers;
        stakeOf[entry.id][me] += amount;
        freeAt[entry.id][me] = block.timestamp + 3 days;
        stakedBy[me] += amount;
        entry.behind += amount;
        _take(amount);
    }

    function takeBack(uint256 id) external nonReentrant {
        address me = _msgSender();
        uint256 out = stakeOf[id][me];
        if (out == 0) revert NothingToCollect();
        if (block.timestamp < freeAt[id][me] && !entries[id].hidden) revert NotOpenRightNow();
        stakeOf[id][me] = 0;
        stakedBy[me] -= out;
        entries[id].behind -= out;
        --entries[id].backers;
        _give(me, out);
    }

    function hide(uint256 id, bool hidden) external onlyPublisher {
        if (id >= entries.length) revert CheckTheDetails();
        entries[id].hidden = hidden;
    }

    function look(address user, uint256 back) external view returns (Look memory v) {
        v.time = block.timestamp;
        v.listed = entries.length;
        v.behind = held;
        v.mine = stakedBy[user];
        uint256[10] memory best;
        uint256 found;
        for (uint256 i; i < entries.length; ++i) {
            if (entries[i].hidden || entries[i].behind == 0) continue;
            uint256 at = found < 10 ? found : 9;
            if (found == 10 && entries[best[9]].behind >= entries[i].behind) continue;
            for (; at != 0 && entries[best[at - 1]].behind < entries[i].behind; --at) best[at] = best[at - 1];
            best[at] = i;
            if (found < 10) ++found;
        }
        v.top = new Entry[](found);
        for (uint256 i; i < found; ++i) v.top[i] = _entry(best[i], user);
        v.pages = _pages(entries.length, 20);
        (uint256 last, uint256 size) = _page(entries.length, back, 20);
        v.fresh = new Entry[](size);
        for (uint256 i; i < v.fresh.length; ++i) v.fresh[i] = _entry(last - 1 - i, user);
    }

    function _entry(uint256 id, address user) private view returns (Entry memory entry) {
        entry = entries[id];
        (entry.mine, entry.freeAt) = (stakeOf[id][user], freeAt[id][user]);
    }
`),
  code: `
const entry = (id: number, name: string, behind: number, backers: number, mine = 0) => ({ id: BigInt(id), owner: P(id + 1), name, link: "https://goodbuildit.xyz", behind: G(behind), backers: BigInt(backers), hidden: false, mine: G(mine), freeAt: T - 1n });
const list_ = [entry(3, "Mama Nkechi’s Queue", 4200, 31), entry(1, "Lights Off", 3650, 28, 200), entry(6, "Hall Week Tickets", 2100, 17), entry(2, "Beat Bank Unilag", 1480, 12), entry(5, "Fork Tales", 900, 9)];
const sample: Data = { time: T, pages: 1n, listed: 14n, behind: G(13900), mine: G(200), top: list_, fresh: list_ };

function view({ d, boss, now, back }: Ctx<Data>): View {
  const rows = [...(back ? [] : d.top), ...d.fresh.filter((f) => (back > 0 || !d.top.some((t) => t.id === f.id)) && (!f.hidden || f.mine > 0n || boss))];
  return {
    scene: <ol className="chart">{(d.top.length ? d.top.slice(0, 5) : [{ id: 0n, name: "Number one is open", behind: 0n }]).map((e, i) => <li key={String(e.id)}><span>{i + 1}</span><span>{e.name}</span><b>{gd(e.behind)}</b></li>)}</ol>,
    stats: [["Behind apps", gd(d.behind)], ["Apps listed", String(d.listed)], ["Yours", gd(d.mine)]],
    title: d.top.length ? "Back a winner" : "Start the chart", text: "Your G$ stays yours. It shows what you rate, and you can take it back after three days.",
    acts: [{ label: "List an app", done: "It’s on the list", method: "listApp", fields: [{ key: "name", label: "App name", kind: "text", hint: "Lights Off" }, { key: "link", label: "Where to find it", kind: "text", hint: "https://…" }, { key: "amount", label: "Put behind it (G$, 10 or more)", kind: "gd", hint: "50" }], args: (f) => { if (!/^https:[/][/][^ ]+[.][^ ]+$/.test(f.text("link"))) throw new Error("The link needs to start with https://"); return [f.text("name"), f.text("link"), f.gd("amount")]; }, spend: (f) => f.gd("amount") }],
    list: { title: "All apps", empty: "Nothing listed yet.", cards: rows.map((e) => ({ id: String(e.id), title: e.name, value: gd(e.behind), tag: e.hidden ? "Hidden" : e.mine ? "You: " + gd(e.mine) : undefined, tone: e.hidden ? "warn" : "good", note: many(e.backers, "backer"), more: !e.hidden && e.link.startsWith("https://") ? <a href={e.link} target="_blank" rel="noreferrer nofollow">Open the app</a> : undefined,
      acts: [!e.hidden && { label: "Back it", done: "You’re behind it", method: "backApp", fields: [{ key: "amount", label: "Amount (G$)", kind: "gd", hint: "50" }], args: (f) => [e.id, f.gd("amount")], spend: (f) => f.gd("amount"), say: "You can take it all back after three days." }, e.mine > 0n && (e.hidden || now >= Number(e.freeAt)) && { label: "Take mine back", done: "Back in your wallet", method: "takeBack", args: () => [e.id] }, boss && { label: e.hidden ? "Show it" : "Hide it", done: e.hidden ? "Showing again" : "Hidden", method: "hide", args: () => [e.id, !e.hidden] }] })) },
  };
}`,
  safety: {
    access: `app.listApp("One", "https://one.app", 100 ether);
        expectRevert(guest, address(app), abi.encodeCall(app.takeBack, (0)), "a stranger has nothing behind it");
        expectRevert(guest, address(app), abi.encodeCall(app.hide, (0, true)), "only the board's owner hides");
        assertEq(app.held(), 100 ether, "the backing stays put");`,
    action: 'app.listApp("One", "https://one.app", 100 ether);', nested: "app.backApp(0, 100 ether)", state: 'assertEq(app.stakedBy(address(this)), 100 ether, "counted once");',
  },
  main: { act: "List an app", done: "It’s on the list", fields: [["App name", "Lights Off"], ["Where to find it", "https://goodbuildit.xyz"], ["Put behind it (G$, 10 or more)", "50"]] },
});

const remixTree = studioApp({
  day: 63, id: "remix-tree", quest: "connect", level: 3, name: "Remix Tree",
  heading: "Good ideas have parents.", tagline: "Remix someone’s idea, and when yours is loved, they earn too.",
  mission: "Ship an idea tree that pays everyone who came before.",
  icon: "GitFork", contractName: "RemixTree",
  how: ["Plant an idea, or remix one that’s already growing.", "Love an idea by sending it G$.", "The person who wrote it keeps 70%.", "20% goes to the idea it came from, and 10% to the one before that.", "A brand new idea has no parents, so its writer keeps it all."],
  css: `.tree { width: min(420px, 100%); } .tree .leaf { cursor: pointer; }`,
  solidity: studio("RemixTree", `
    struct Idea { uint256 id; uint256 from; address author; string text; uint256 loved; uint256 remixes; }
    struct Look { uint256 time; uint256 count; uint256 loved; uint256 earned; uint256 mine; Idea[] ideas; }

    uint256 public loved;
    Idea[] private ideas;
    mapping(address => uint256) public earned;
    mapping(address => uint256) public ideasBy;

    /// from is 0 for a brand new idea, else the number of the idea it grew from.
    function plant(uint256 from, string calldata text) external {
        if (from > ideas.length || ideas.length == 200) revert CheckTheDetails();
        _words(text);
        if (from != 0) ++ideas[from - 1].remixes;
        ideas.push(Idea(ideas.length + 1, from, _msgSender(), text, 0, 0));
        ++ideasBy[_msgSender()];
    }

    function love(uint256 id, uint256 amount) external nonReentrant {
        if (id == 0 || id > ideas.length || ideas[id - 1].author == _msgSender()) revert CheckTheDetails();
        Idea storage idea = ideas[id - 1];
        idea.loved += amount;
        loved += amount;
        uint256 rest = amount;
        if (idea.from != 0) {
            Idea storage parent = ideas[idea.from - 1];
            rest -= amount / 5;
            earned[parent.author] += amount / 5;
            if (parent.from != 0) {
                rest -= amount / 10;
                earned[ideas[parent.from - 1].author] += amount / 10;
            }
        }
        earned[idea.author] += rest;
        _take(amount);
    }

    function collect() external nonReentrant {
        uint256 out = earned[_msgSender()];
        if (out == 0) revert NothingToCollect();
        earned[_msgSender()] = 0;
        _give(_msgSender(), out);
    }

    function look(address user) external view returns (Look memory) { return Look(block.timestamp, ideas.length, loved, earned[user], ideasBy[user], ideas); }
`),
  code: `
const idea = (id: number, from: number, author: number, text: string, loved: number, remixes: number) => ({ id: BigInt(id), from: BigInt(from), author: P(author), text, loved: G(loved), remixes: BigInt(remixes) });
const sample: Data = { time: T, count: 8n, loved: G(1930), earned: G(86), mine: 2n, ideas: [idea(1, 0, 2, "A shared lift list for early lectures", 500, 3), idea(2, 1, 1, "Drivers save a seat for a friend", 320, 2), idea(3, 1, 3, "Vote on the pickup point", 210, 1), idea(4, 1, 4, "Night bus version", 180, 0), idea(5, 2, 5, "The friend brings breakfast", 400, 0), idea(6, 2, 6, "Swap seats for notes", 120, 0), idea(7, 3, 1, "Pickup moves with the rain", 200, 0), idea(8, 0, 7, "Borrow a charger map", 0, 0)] };

/** Lays the newest busy tree out by generation, with bigger leaves for ideas people love. */
function Tree({ ideas, me }: { ideas: Data["ideas"]; me: Address }) {
  const roots = ideas.filter((i) => !i.from), size = (id: bigint): number => 1 + ideas.filter((i) => i.from === id).reduce((n, i) => n + size(i.id), 0), root = [...roots].sort((a, b) => size(b.id) - size(a.id))[0];
  const rows: { i: Data["ideas"][number]; x: number; y: number; px: number; py: number }[] = [], width = (id: bigint): number => { const kids = ideas.filter((i) => i.from === id); return kids.length ? kids.reduce((n, k) => n + width(k.id), 0) : 1; };
  const place = (i: Data["ideas"][number], a: number, b: number, depth: number, px: number, py: number) => { const x = (a + b) / 2, y = 226 - depth * 62; if (depth > 3 || rows.length > 24) return; rows.push({ i, x, y, px, py }); let at = a; const kids = ideas.filter((k) => k.from === i.id), all = width(i.id); for (const k of kids) { const next = at + (b - a) * width(k.id) / all; place(k, at, next, depth + 1, x, y); at = next; } };
  if (root) place(root, 14, 326, 0, 170, 276);
  const top = Math.max(1, ...rows.map((r) => Number(r.i.loved)));
  return <svg className="tree" viewBox="0 0 340 290" role="img" aria-label={root ? "Ideas growing from: " + root.text : "A seed waiting to grow"}><path d="M0 276q170-26 340 0v14H0z" fill="var(--accent)" opacity=".35" />
    {rows.map((r) => <path key={"p" + r.i.id} d={"M" + r.px + " " + r.py + "C" + r.px + " " + (r.py - 34) + " " + r.x + " " + (r.y + 34) + " " + r.x + " " + r.y} fill="none" stroke="#7a4f24" strokeWidth={Math.max(3, 9 - (226 - r.y) / 30)} strokeLinecap="round" />)}
    {rows.map((r) => { const s = 11 + Number(r.i.loved) / top * 13, mine = same(r.i.author, me); return <g key={String(r.i.id)}><circle cx={r.x} cy={r.y} r={s} fill={mine ? "var(--spark)" : "var(--accent)"} stroke="#fff" strokeWidth="3" /><text x={r.x} y={r.y + 4.5} textAnchor="middle" fontSize="12.5" fontWeight="800" fill={mine ? "#17151c" : "#fff"}>{String(r.i.id)}</text></g>; })}
    {!root && <><ellipse cx="170" cy="262" rx="12" ry="8" fill="#7a4f24" /><path d="M170 256q-4-26 16-34-2 24-16 34" fill="var(--accent)" /></>}</svg>;
}

function view({ d, me }: Ctx<Data>): View {
  const field = (hint: string) => [{ key: "text", label: "The idea", kind: "text" as const, hint }];
  return {
    scene: <Tree ideas={d.ideas} me={me} />,
    stats: [["Ideas", String(d.count)], ["Love sent", gd(d.loved)], ["You’ve earned", gd(d.earned)]],
    title: d.mine ? "You have " + many(d.mine, "idea") + " growing" : "Plant or remix", text: d.mine ? "Yours are the golden ones. You earn when a remix of them is loved." : "Start something new, or take an idea below somewhere better.",
    acts: [d.earned > 0n && { label: "Collect " + gd(d.earned), done: "Collected", method: "collect" }, { label: "Plant a new idea", done: "It’s growing", method: "plant", fields: field("A shared lift list"), args: (f) => [0n, f.text("text")] }],
    list: { title: "Every idea", empty: "Nothing planted yet.", cards: [...d.ideas].reverse().slice(0, 24).map((i) => ({ id: String(i.id), title: i.id + ". " + i.text, value: i.loved ? gd(i.loved) : undefined, tag: i.from ? "Remix of " + i.from : "New idea", note: "by " + who(i.author, me) + " · " + many(i.remixes, "remix", "remixes"),
      acts: [{ label: "Remix it", done: "Your remix is growing", method: "plant", fields: field("Yours, with a twist"), args: (f) => [i.id, f.text("text")] }, !same(i.author, me) && { label: "Love it", done: "Shared with everyone behind it", method: "love", fields: [{ key: "amount", label: "Amount (G$)", kind: "gd", hint: "20" }], args: (f) => [i.id, f.gd("amount")], spend: (f) => f.gd("amount") }] })) },
  };
}`,
  safety: {
    setup: `app.plant(0, "Seed");
        guest.exec(address(app), abi.encodeCall(app.plant, (1, "Remix")));`,
    access: `app.love(2, 100 ether);
        expectRevert(another, address(app), abi.encodeCall(app.collect, ()), "a stranger earned nothing");
        expectRevert(guest, address(app), abi.encodeCall(app.love, (2, 1 ether)), "nobody loves their own idea");
        assertEq(app.earned(address(guest)), 80 ether, "the writer keeps the rest");
        assertEq(app.earned(address(this)), 20 ether, "the parent idea earns too");`,
    action: "app.love(2, 100 ether);", nested: "app.love(2, 100 ether)", state: 'assertEq(app.loved(), 100 ether, "loved once");',
  },
  main: { act: "Plant a new idea", done: "It’s growing", fields: [["The idea", "A shared lift list"]] },
});

export const CONNECT = [doubleUp, giftMint, appRadar, tripleCrown, duoStudio, topTen, remixTree];
