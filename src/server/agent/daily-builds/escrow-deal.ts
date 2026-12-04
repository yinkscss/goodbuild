import { campusApp } from "./app-shell";
import { amountField, assets, entries, idField, personField, sol } from "./app-contracts";

export const escrowDeal = campusApp({
  day: 19, id: "escrow-deal", name: "Hand Over",
  heading: "Pay on delivery.", context: "Campus freelance · G$ escrow",
  tagline: "Lock G$ for a project. Release it when the agreed work is delivered.",
  note: "The payer or optional arbiter can release. The recipient or arbiter can refund. After seven days the payer can refund too, unless the deal has already settled.",
  ledger: "Deals for your wallet", empty: "Connect your wallet to see the deals you’re part of.",
  actionTitle: "Escrow instructions", metricLabels: ["Deals on Celo", "Recent funded deals"], rowUnit: "gd",
  states: ["", "Funded", "Released", "Refunded"], mark: "⇄",
  theme: ["#334c89", "#edf0f8", "#dbebfa", "Verdana, sans-serif"],
  skin: `
.intro { border-radius: 24px 24px 6px 6px; }
.intro h1 { letter-spacing: -.08em; max-width: 12ch; }
.sigil { right: 8px; bottom: -3px; }
.work { border-left: 4px solid var(--accent); border-radius: 6px 24px 24px 6px; }
.metrics { border-radius: 4px 4px 24px 24px; }
.ledger li:nth-child(odd) { background: var(--tint); padding-inline: 8px; }
@media (min-width: 730px) {
  .stage { grid-template-columns: 1fr 1.15fr; grid-template-areas: "intro work" "metrics work" "ledger work" "note note"; }
  .intro { min-height: 275px; }
}
`,
  contract: "escrow", contractName: "DeliveryEscrow",
  solidity: sol + assets + `
import {GoodEscrow} from "./goodbuild/GoodEscrow.sol";

contract DeliveryEscrow is GoodEscrow {
${entries}
    constructor(IERC20 gd_) GoodEscrow(gd_) {}

    function dashboard(address user) external view returns (uint256[4] memory m, Entry[] memory rows) {
        uint256[] memory mine = this.dealsOf(user);
        uint256 size = mine.length < 8 ? mine.length : 8;
        rows = new Entry[](size);
        uint256 funded;
        for (uint256 i; i < size; ++i) {
            uint256 id = mine[mine.length - 1 - i];
            Deal memory deal = this.getDeal(id);
            if (deal.status == Status.Funded) ++funded;
            string memory title = user == deal.payer ? "You funded this deal" : user == deal.payee ? "Funds held for you" : "You arbitrate this deal";
            rows[i] = Entry(id, title, deal.payee, deal.amount, uint8(deal.status));
        }
        m = [dealCount, funded, mine.length, block.timestamp];
    }
}
`,
  actions: `  const result: Action[] = [{ button: "Fund deal", done: "Deal funded", method: "createDeal",
    fields: [${personField}, ${amountField}, { key: "arbiter", label: "Arbiter wallet", kind: "address", optional: true }],
    args: (v) => [walletAddress(v.person), walletAddress(v.arbiter, true), amount(v.amount), data.metrics[3] + 604800n],
    spend: (v) => amount(v.amount) }];
  if (data.metrics[2]) result.push(
    { button: "Release payment", done: "Payment released", method: "release", fields: [${idField}], args: (v) => [integer(v.id)] },
    { button: "Refund deal", done: "Deal refunded", method: "refund", fields: [${idField}], args: (v) => [integer(v.id)] });
  return result;`,
  main: { action: "Fund deal", done: "Deal funded", fields: [["Recipient wallet", "0x2000000000000000000000000000000000000001"], ["Amount (G$)", "125"]] },
});
