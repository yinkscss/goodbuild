import { campusApp } from "./app-shell";
import { amountField, entries, gd, pool, publisher, sol } from "./app-contracts";

export const tipJar = campusApp({
  day: 1, id: "tip-jar", name: "After Class Tips",
  heading: "Buy the tutor zobo.", context: "Peer tutorials · FUT Minna",
  tagline: "Send G$ to the crew that stayed back to run the MAT 101 revision class.",
  note: "The revision crew’s publisher can collect tips. Your note and wallet appear on the public wall.",
  ledger: "Thank-you wall", empty: "The wall is empty. Leave the first thank-you after class.",
  actionTitle: "Leave a tip", metricLabels: ["Tips received", "Thank-yous"], units: ["gd", "count"], rowUnit: "gd",
  mark: "✳", theme: ["#7a2559", "#f9edf4", "#f7dce9", "Georgia, serif"],
  skin: `
.intro { border-radius: 42px 42px 16px 42px; padding-right: 36px; }
.intro .sigil { right: -19px; bottom: -26px; rotate: -16deg; border: 5px double currentColor; border-radius: 50%; }
.ledger { border-top: 6px dotted var(--accent); }
.metrics dl > div:first-child { border-right: 1px solid var(--rule); padding-right: 11px; }
@media (min-width: 730px) {
  .stage { grid-template-columns: 1.45fr 1fr; grid-template-areas: "intro work" "metrics work" "ledger ledger" "note note"; }
  .intro { min-height: 320px; }
  .intro h1 { font-style: italic; }
}
`,
  contract: "savings", contractName: "AfterClassTips", manifest: [{ name: "AfterClassTips", args: { gd_: gd, publisher_: publisher } }],
  solidity: sol + pool + `
error InvalidTipNote();
error TipsUnavailable();

contract AfterClassTips is PooledCampusApp {
${entries}
    Entry[] private wall;
    uint256 public tipped;
    uint256 public available;

    constructor(IERC20 gd_, address publisher_) PooledCampusApp(gd_, "Revision crew tip jar", publisher_) {}

    function leaveTip(uint256 amount, string calldata message) external nonReentrant {
        if (!(bytes(message).length > 0 && bytes(message).length <= 96)) revert InvalidTipNote();
        _collect(_msgSender(), amount);
        tipped += amount;
        available += amount;
        wall.push(Entry(wall.length + 1, message, _msgSender(), amount, 0));
    }

    function collectTips() external nonReentrant {
        if (!(_msgSender() == publisher && available > 0)) revert TipsUnavailable();
        uint256 payment = available;
        available = 0;
        _pay(publisher, payment);
    }

    function dashboard(address user) external view returns (uint256[4] memory m, Entry[] memory rows) {
        m = [tipped, wall.length, available, user == publisher ? uint256(1) : 0];
        uint256 size = wall.length < 8 ? wall.length : 8;
        rows = new Entry[](size);
        for (uint256 i; i < size; ++i) rows[i] = wall[wall.length - 1 - i];
    }
}
`,
  actions: `  const result: Action[] = [{ button: "Send tip", done: "Tip sent", method: "leaveTip",
    fields: [${amountField}, { key: "message", label: "Thank-you note", kind: "text", example: "Thanks for the past questions!" }],
    args: (v) => [amount(v.amount), text(v.message)], spend: (v) => amount(v.amount) }];
  if (data.metrics[3] && data.metrics[2]) result.push({ button: "Collect tips", done: "Tips collected", method: "collectTips" });
  return result;`,
  main: { action: "Send tip", done: "Tip sent", fields: [["Amount (G$)", "80"], ["Thank-you note", "Thanks for the past questions!"]] },
});
