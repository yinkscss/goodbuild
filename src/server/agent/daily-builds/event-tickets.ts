import { campusApp } from "./app-shell";
import { entries, gd, nft, publisher, sol } from "./app-contracts";

export const eventTickets = campusApp({
  day: 5, id: "event-tickets", name: "Studio Night Tickets",
  heading: "Film night at LT2", context: "Campus Film Club · Main campus",
  tagline: "Get a 300 G$ ticket for the next Saturday screening. The film crew opens the doors at 5 pm.",
  note: "One ticket per wallet. Show your ticket number and wallet at the door. The publisher checks the holder before marking a ticket used.",
  ledger: "Your ticket stub", empty: "Your ticket number appears here after purchase. Connect the wallet that bought it.",
  actionTitle: "Ticket counter", metricLabels: ["Seats left", "Checked in", "Ticket price"], units: ["count", "count", "gd"],
  states: ["Ready at the door", "Checked in"],
  mark: "▣", theme: ["#994013", "#fff5df", "#ffe7ab", "'Arial Narrow', 'Franklin Gothic Medium', sans-serif"],
  skin: `
.intro { border-radius: 5px; border-block: 8px dotted var(--canvas); }
.intro h1 { text-transform: uppercase; letter-spacing: -.03em; max-width: 12ch; }
.sigil { background: repeating-linear-gradient(90deg, currentColor 0 2px, transparent 2px 8px, currentColor 8px 12px, transparent 12px 15px); height: 40px; bottom: 12px; right: 14px; }
.sigil span { visibility: hidden; }
.work { border-radius: 5px; border-top: 3px dashed var(--accent); }
.ledger { border-radius: 5px; }
@media (max-width: 729px) { .stage { grid-template-areas: "intro" "metrics" "ledger" "work" "note"; } }
@media (min-width: 730px) {
  .stage { grid-template-columns: 1.4fr 1fr; grid-template-areas: "intro work" "metrics work" "ledger note"; }
  .intro { min-height: 300px; }
}
`,
  contract: "nft", contractName: "StudioTicket", manifest: [{ name: "StudioTicket", args: { gd_: gd, owner_: publisher } }],
  solidity: sol + nft + `
error TicketHolderMismatchOrUsed();

contract StudioTicket is CampusCredential {
${entries}
    mapping(uint256 => bool) public checkedIn;
    uint256 public admissions;

    event CheckedIn(uint256 indexed id, address indexed holder);

    constructor(IERC20 gd_, address owner_) CampusCredential("Studio Night Ticket", "STUDIO", gd_, 300 ether, 60, owner_) {}

    function checkIn(uint256 id, address holder) external onlyOwner {
        if (!(ownerOf(id) == holder && !checkedIn[id])) revert TicketHolderMismatchOrUsed();
        checkedIn[id] = true;
        ++admissions;
        emit CheckedIn(id, holder);
    }

    function dashboard(address user) external view returns (uint256[4] memory m, Entry[] memory rows) {
        m = [maxSupply - totalMinted, admissions, price, user == owner() ? uint256(1) : 0];
        uint256 id = credentialOf[user];
        rows = new Entry[](id > 0 ? 1 : 0);
        if (id > 0) rows[0] = Entry(id, "LT2 screening", user, price, checkedIn[id] ? 1 : 0);
    }
}
`,
  actions: `  const result: Action[] = [];
  if (data.metrics[0] && !data.rows.length) result.push({ button: "Buy ticket", done: "Ticket purchased", method: "mint", spend: () => data.metrics[2] });
  if (data.metrics[3]) {
    result.push({ button: "Check in ticket", done: "Guest checked in", method: "checkIn",
      fields: [{ key: "id", label: "Ticket number", kind: "integer" }, { key: "person", label: "Holder wallet", kind: "address" }],
      args: (v) => [integer(v.id), walletAddress(v.person)] });
    result.push({ button: "Collect ticket sales", done: "Ticket sales collected", method: "withdraw", args: () => [account] });
  }
  return result;`,
  main: { action: "Buy ticket", done: "Ticket purchased" },
});
