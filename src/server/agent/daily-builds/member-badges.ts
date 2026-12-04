import { campusApp } from "./app-shell";
import { entries, nft, personField, publisher, sol } from "./app-contracts";

export const memberBadges = campusApp({
  day: 11, id: "member-badges", name: "Press Club Badges",
  heading: "Wear your byline.", context: "Campus Press Club · Newsroom",
  tagline: "Reporters on the editor’s roster can claim a free membership badge for their wallet.",
  note: "The editor checks the roster before approving a wallet. A badge stays with the wallet that claimed it. The mint has a Celo network fee.",
  ledger: "Your press badge", empty: "No badge is visible for this wallet yet.",
  actionTitle: "Newsroom desk", metricLabels: ["Badges issued", "Badges left"], states: ["Issued"],
  mark: "✦", theme: ["#294369", "#edf2f8", "#dce9ff", "'Times New Roman', serif"],
  skin: `
.intro { border-radius: 3px; border: 2px solid var(--accent); outline: 1px solid var(--accent); outline-offset: -8px; text-align: center; padding-inline: 21px; }
.intro h1 { max-width: none; letter-spacing: -.04em; }
.intro p { margin-inline: auto; }
.sigil { top: 5px; bottom: auto; right: 7px; }
.ledger { border-radius: 2px; border-bottom: 4px double var(--accent); }
.ledger li { background: var(--tint); padding-inline: 12px; }
@media (max-width: 729px) { .stage { grid-template-areas: "intro" "ledger" "work" "metrics" "note"; } }
@media (min-width: 730px) {
  .stage { grid-template-columns: 1fr 1fr 1fr; grid-template-areas: "intro intro intro" "ledger work metrics" "note note note"; }
  .intro { min-height: 240px; display: grid; place-content: center; }
}
`,
  contract: "nft", contractName: "NewsroomBadge", manifest: [{ name: "NewsroomBadge", args: { owner_: publisher } }],
  solidity: sol + nft + `
error InvalidReporterWallet();
error ReporterNotOnRoster();

contract NewsroomBadge is CampusCredential {
${entries}
    mapping(address => bool) public approved;
    event RosterApproved(address indexed reporter);

    constructor(address owner_) CampusCredential("Campus Press Club Badge", "PRESS", IERC20(address(0)), 0, 100, owner_) {
        approved[owner_] = true;
    }

    function approveReporter(address reporter) external onlyOwner {
        if (reporter == address(0)) revert InvalidReporterWallet();
        approved[reporter] = true;
        emit RosterApproved(reporter);
    }

    function _update(address to, uint256 id, address auth) internal override returns (address) {
        if (!approved[to]) revert ReporterNotOnRoster();
        return super._update(to, id, auth);
    }

    function tokenURI(uint256 id) public view override returns (string memory) {
        ownerOf(id);
        return "data:application/json,%7B%22name%22%3A%22Campus%20Press%20Club%20Badge%22%2C%22description%22%3A%22Issued%20to%20a%20wallet%20on%20the%20campus%20editor%20roster.%22%7D";
    }

    function dashboard(address user) external view returns (uint256[4] memory m, Entry[] memory rows) {
        uint256 id = credentialOf[user];
        uint256 flags = approved[user] && id == 0 && totalMinted < maxSupply ? 1 : 0;
        if (user == owner()) flags |= 2;
        m = [totalMinted, maxSupply - totalMinted, id, flags];
        rows = new Entry[](id == 0 ? 0 : 1);
        if (id != 0) rows[0] = Entry(id, "Campus Press Club member", user, 0, 0);
    }
}
`,
  actions: `  const result: Action[] = [];
  if (data.metrics[3] & 1n) result.push({ button: "Mint press badge", done: "Press badge minted", method: "mint" });
  if (data.metrics[3] & 2n) result.push({ button: "Approve reporter", done: "Reporter approved", method: "approveReporter",
    fields: [${personField}], args: (v) => [walletAddress(v.person)] });
  return result;`,
  main: { action: "Mint press badge", done: "Press badge minted" },
});
