import { campusApp } from "./app-shell";
import { entries, gd, nft, publisher, sol } from "./app-contracts";

export const membershipPass = campusApp({
  day: 23, id: "membership-pass", name: "Workshop Pass",
  heading: "Make room for makers.", context: "Campus Makerspace · 30-day access",
  tagline: "Pay 450 G$ for 30 days of makerspace access. Renew from the same wallet whenever you need another month.",
  note: "An attendant checks the wallet’s expiry at the workshop. Initial sales are held in the pass contract for the publisher. Renewals pay the current publisher directly. Early renewals extend the current expiry.",
  ledger: "Your door pass", empty: "No pass is attached to this wallet. The door pass appears after your first payment.",
  actionTitle: "Access desk", metricLabels: ["Passes issued", "30-day price", "Your expiry"], units: ["count", "gd", "date"],
  states: ["Active", "Expired"], mark: "⬡", theme: ["#285568", "#eaf3f5", "#ccedf0", "Impact, 'Arial Narrow', sans-serif"],
  skin: `
.intro { border-radius: 5px 32px 32px 5px; border-left: 12px solid var(--accent); }
.intro h1 { font-weight: 500; letter-spacing: -.03em; }
.sigil { right: 1px; bottom: -12px; }
.ledger { border: 2px solid var(--accent); border-radius: 15px; margin-inline: 12px; }
.metrics { border-radius: 6px; }
.metrics dt { font-family: monospace; }
@media (min-width: 730px) {
  .stage { grid-template-columns: 1.25fr .85fr; grid-template-areas: "intro ledger" "intro ledger" "work metrics" "note metrics"; }
  .intro { min-height: 325px; }
  .ledger { align-self: stretch; margin: 0; }
}
`,
  contract: "nft", contractName: "WorkshopPass", manifest: [{ name: "WorkshopPass", args: { gd_: gd, owner_: publisher } }],
  solidity: sol + nft + `
error PassRequired();

contract WorkshopPass is CampusCredential {
    using SafeERC20 for IERC20;
${entries}
    mapping(address => uint256) public expires;
    event Renewed(address indexed holder, uint256 until);

    constructor(IERC20 gd_, address owner_) CampusCredential("Makerspace Workshop Pass", "MAKE", gd_, 450 ether, 2000, owner_) {}

    function _update(address to, uint256 id, address auth) internal override returns (address) {
        address previous = super._update(to, id, auth);
        expires[to] = block.timestamp + 30 days;
        return previous;
    }

    function renew() external nonReentrant {
        uint256 old = expires[_msgSender()];
        if (old == 0) revert PassRequired();
        uint256 until = (old > block.timestamp ? old : block.timestamp) + 30 days;
        expires[_msgSender()] = until;
        payToken.safeTransferFrom(_msgSender(), owner(), price);
        emit Renewed(_msgSender(), until);
    }

    function dashboard(address user) external view returns (uint256[4] memory m, Entry[] memory rows) {
        uint256 id = credentialOf[user];
        uint256 until = expires[user];
        uint256 flags = id > 0 ? 1 : totalMinted < maxSupply ? 2 : 0;
        if (user == owner()) flags |= 4;
        m = [totalMinted, price, until, flags];
        rows = new Entry[](id > 0 ? 1 : 0);
        if (id > 0) rows[0] = Entry(id, "Makerspace access", user, price, until > block.timestamp ? 0 : 1);
    }
}
`,
  actions: `  const result: Action[] = [];
  const flags = data.metrics[3];
  if (flags & 2n) result.push({ button: "Buy 30-day pass", done: "Workshop pass activated", method: "mint", spend: () => data.metrics[1] });
  if (flags & 1n) result.push({ button: "Renew for 30 days", done: "Pass renewed", method: "renew", spend: () => data.metrics[1] });
  if (flags & 4n) result.push({ button: "Collect first-month sales", done: "Pass sales collected", method: "withdraw", args: () => [account] });
  return result;`,
  main: { action: "Buy 30-day pass", done: "Workshop pass activated" },
});
