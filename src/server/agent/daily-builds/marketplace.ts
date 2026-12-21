import { campusApp } from "./app-shell";
import { amountField, assets, entries, idField, sol, titleField } from "./app-contracts";

export const marketplace = campusApp({
  day: 17, id: "marketplace", name: "Hostel Swap Shelf",
  heading: "Give it another semester.", context: "Bosso campus · Student marketplace",
  tagline: "List a spare textbook, charger or lab coat. Agree a campus pickup with the seller before paying in G$.",
  note: "Payment settles to the seller immediately. Check the item in person before paying. The sale record is public and pickup is arranged off-chain.",
  ledger: "New on the shelf", empty: "The shelf is bare. Give a book or lab coat a new owner.",
  actionTitle: "List or buy", metricLabels: ["Available items", "Sales completed"], rowUnit: "gd",
  states: ["Available", "Sold", "Removed"], mark: "▤",
  theme: ["#1b5c50", "#eaf4ef", "#d5eee4", "'Gill Sans', 'Trebuchet MS', sans-serif"],
  skin: `
.intro { border-radius: 20px 20px 4px 4px; border-bottom: 10px solid var(--accent); }
.intro h1 { max-width: 13ch; }
.sigil { right: 4px; bottom: 4px; background: repeating-linear-gradient(90deg, currentColor 0 8px, transparent 8px 12px, currentColor 12px 22px, transparent 22px 26px); height: 50px; border-bottom: 6px solid currentColor; }
.sigil span { visibility: hidden; }
.ledger li { border-top: 0; box-shadow: inset 0 -2px var(--accent); padding-inline: 9px; background: var(--tint); margin-bottom: 8px; }
@media (max-width: 729px) { .stage { grid-template-areas: "intro" "metrics" "ledger" "work" "note"; } }
@media (min-width: 730px) {
  .stage { grid-template-columns: 1fr .9fr 1fr; grid-template-areas: "intro intro work" "ledger ledger work" "metrics metrics note"; }
}
`,
  contract: "escrow", contractName: "HostelShelf",
  solidity: sol + assets + `
import {GoodEscrow} from "./goodbuild/GoodEscrow.sol";
import {GoodBuildContext} from "./goodbuild/GoodBuildContext.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

error InvalidListing();
error BuyerOrPriceMismatch();
error OnlySellerMayDelist();
error UnknownListing();
error ListingUnavailable();

contract ShelfSettlement is GoodEscrow {
    constructor(IERC20 gd_) GoodEscrow(gd_) {}
}

contract HostelShelf is ReentrancyGuard, GoodBuildContext {
    using SafeERC20 for IERC20;
${entries}
    IERC20 public immutable gd;
    ShelfSettlement public immutable settlement;
    Entry[] private shelf;
    uint256 public available;
    uint256 public sold;
    event Sale(uint256 indexed id, address indexed buyer, address indexed seller, uint256 escrowId);

    constructor(IERC20 gd_) {
        gd = gd_;
        settlement = new ShelfSettlement(gd_);
    }

    function listItem(string calldata title, uint256 asking) external {
        if (!(bytes(title).length > 0 && bytes(title).length <= 96 && asking > 0)) revert InvalidListing();
        shelf.push(Entry(shelf.length + 1, title, _msgSender(), asking, 0));
        ++available;
    }

    function buy(uint256 id, uint256 expectedPrice) external nonReentrant {
        Entry storage item = _listed(id);
        if (!(item.person != _msgSender() && item.amount == expectedPrice)) revert BuyerOrPriceMismatch();
        item.state = 1;
        --available;
        ++sold;
        gd.safeTransferFrom(_msgSender(), address(this), item.amount);
        gd.forceApprove(address(settlement), item.amount);
        uint256 escrowId = settlement.createDeal(item.person, address(0), item.amount, 0);
        settlement.release(escrowId);
        emit Sale(id, _msgSender(), item.person, escrowId);
    }

    function delist(uint256 id) external {
        Entry storage item = _listed(id);
        if (item.person != _msgSender()) revert OnlySellerMayDelist();
        item.state = 2;
        --available;
    }

    function _listed(uint256 id) private view returns (Entry storage item) {
        if (!(id > 0 && id <= shelf.length)) revert UnknownListing();
        item = shelf[id - 1];
        if (item.state != 0) revert ListingUnavailable();
    }

    function dashboard(address) external view returns (uint256[4] memory m, Entry[] memory rows) {
        m = [available, sold, shelf.length, 0];
        uint256 size = shelf.length < 8 ? shelf.length : 8;
        rows = new Entry[](size);
        for (uint256 i; i < size; ++i) rows[i] = shelf[shelf.length - 1 - i];
    }
}
`,
  actions: `  const result: Action[] = [{ button: "List item", done: "Item listed", method: "listItem",
    fields: [${titleField}, ${amountField}], args: (v) => [text(v.title), amount(v.amount)] }];
  if (data.metrics[0]) result.push(
    { button: "Buy listed item", done: "Item purchased", method: "buy", fields: [${idField},
      { key: "amount", label: "Listed price (G$)", kind: "amount" }],
      args: (v) => [integer(v.id), amount(v.amount)], spend: (v) => amount(v.amount), detail: "Use the price and record number shown on the shelf." },
    { button: "Remove my listing", done: "Listing removed", method: "delist", fields: [${idField}], args: (v) => [integer(v.id)] });
  return result;`,
  main: { action: "List item", done: "Item listed", fields: [["Title", "Used CHM 101 lab coat"], ["Amount (G$)", "120"]] },
});
