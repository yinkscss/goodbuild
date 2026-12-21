import { campusApp } from "./app-shell";
import { entries, gd, pool, publisher, sol } from "./app-contracts";

export const savingsCircle = campusApp({
  day: 7, id: "savings-circle", name: "Hostel Ajo",
  heading: "Three friends, one pot.", context: "Gidan Kwano · Weekly ajo",
  tagline: "Three wallets put in 200 G$ each week. The 600 G$ pot goes to the next seat in joining order.",
  note: "The first three wallets take the seats. Share with people you trust. An incomplete week closes the circle and returns that week’s deposits. Earlier payouts stand.",
  ledger: "Seat order", empty: "The first seat is open. Invite your ajo group with the share link.",
  actionTitle: "Your ajo seat", metricLabels: ["Seats filled", "This week’s pot", "Week closes"], units: ["count", "gd", "date"],
  states: ["Waiting for deposit", "Paid into this week"], rowUnit: "gd", mark: "◎",
  theme: ["#365721", "#f1f4e6", "#e1ebc9", "Palatino, 'Book Antiqua', serif"],
  skin: `
.intro { background-image: radial-gradient(ellipse at 94% 87%, transparent 28px, #36572133 29px 31px, transparent 32px 48px, #36572133 49px 51px, transparent 52px 68px, #36572133 69px 71px, transparent 72px); }
.intro h1 { letter-spacing: -.04em; }
.sigil { display: none; }
.metrics { border-radius: 999px; padding-inline: 16px; }
.metrics dd { font-size: .98rem; }
.ledger li { border-top: 0; background: var(--tint); margin-bottom: 6px; border-radius: 20px; padding: 9px 11px; }
@media (min-width: 730px) {
  .stage { grid-template-areas: "intro intro" "metrics work" "ledger work" "note note"; }
  .intro { min-height: 240px; }
  .intro h1 { max-width: none; }
}
`,
  contract: "savings", contractName: "HostelAjo", manifest: [{ name: "HostelAjo", args: { gd_: gd, publisher_: publisher } }],
  solidity: sol + pool + `
error SeatUnavailable();
error DepositWindowClosed();
error ShareUnavailable();
error NoActiveWeek();
error WeekStillOpen();
error NoShareToReclaim();

contract HostelAjo is PooledCampusApp {
${entries}
    uint256 public constant SHARE = 200 ether;
    address[] public seats;
    mapping(address => uint256) public seatOf;
    mapping(uint256 => mapping(address => bool)) public paid;
    uint256 public week;
    uint256 public closes;
    uint256 public potAmount;
    bool public cancelled;

    constructor(IERC20 gd_, address publisher_) PooledCampusApp(gd_, "Three-seat hostel ajo", publisher_) {}

    function _begin() internal override {
        week = 1;
    }

    function join() external {
        if (!(seats.length < 3 && seatOf[_msgSender()] == 0)) revert SeatUnavailable();
        seats.push(_msgSender());
        seatOf[_msgSender()] = seats.length;
        if (seats.length == 3) closes = block.timestamp + 7 days;
    }

    function putIn() external nonReentrant {
        if (!(closes != 0 && block.timestamp >= closes - 7 days && block.timestamp < closes)) revert DepositWindowClosed();
        if (!(!cancelled && week <= 3 && seatOf[_msgSender()] != 0 && !paid[week][_msgSender()])) revert ShareUnavailable();
        paid[week][_msgSender()] = true;
        potAmount += SHARE;
        _collect(_msgSender(), SHARE);
    }

    function settle() external nonReentrant {
        if (!(closes != 0 && week <= 3 && !cancelled)) revert NoActiveWeek();
        if (potAmount == 3 * SHARE) {
            address recipient = seats[week - 1];
            potAmount = 0;
            ++week;
            closes = week <= 3 ? block.timestamp + 7 days : 0;
            _pay(recipient, 3 * SHARE);
        } else {
            if (block.timestamp < closes) revert WeekStillOpen();
            cancelled = true;
        }
    }

    function reclaim() external nonReentrant {
        if (!(cancelled && paid[week][_msgSender()])) revert NoShareToReclaim();
        paid[week][_msgSender()] = false;
        potAmount -= SHARE;
        _pay(_msgSender(), SHARE);
    }

    function dashboard(address user) external view returns (uint256[4] memory m, Entry[] memory rows) {
        uint256 flags;
        if (seats.length < 3 && seatOf[user] == 0) flags |= 1;
        if (!cancelled && week <= 3 && closes != 0) {
            if (block.timestamp < closes && seatOf[user] != 0 && !paid[week][user]) flags |= 2;
            if (potAmount == 3 * SHARE || block.timestamp >= closes) flags |= 4;
        }
        if (cancelled && paid[week][user]) flags |= 8;
        m = [seats.length, potAmount, closes, flags];
        rows = new Entry[](seats.length);
        for (uint256 i; i < seats.length; ++i) {
            bool deposited = paid[week][seats[i]];
            rows[i] = Entry(i + 1, i + 1 == week ? "Next to collect" : "Ajo member", seats[i], deposited ? SHARE : 0, deposited ? 1 : 0);
        }
    }
}
`,
  actions: `  const flags = data.metrics[3];
  const result: Action[] = [];
  if (flags & 1n) result.push({ button: "Take a seat", done: "Ajo seat reserved", method: "join" });
  if (flags & 2n) result.push({ button: "Pay 200 G$ into pot", done: "Weekly share paid", method: "putIn", spend: () => amount("200") });
  if (flags & 4n) result.push({ button: "Settle this week", done: "Week settled", method: "settle",
    detail: "A full pot goes to the next seat. If time has run out on an incomplete week, each depositor can reclaim their share." });
  if (flags & 8n) result.push({ button: "Reclaim this week’s share", done: "Share reclaimed", method: "reclaim" });
  return result;`,
  main: { action: "Pay 200 G$ into pot", done: "Weekly share paid" },
});
