import { campusApp } from "./app-shell";
import { entries, nft, publisher, sol } from "./app-contracts";

export const raffle = campusApp({
  day: 15, id: "raffle", name: "Library Draw",
  heading: "A fresh set of past papers.", context: "Library Society · Free draw",
  tagline: "Enter for the society’s printed revision pack. One entry per wallet, with zero G$ entry fee.",
  note: "The draw uses the hash of a future Celo block fixed at publication. Anyone can reveal it within 256 blocks after that block. Block producers can influence hashes, and one person can use multiple wallets. If the reveal window expires, the draw is void. The library society supplies the physical prize.",
  ledger: "Draw slips", empty: "No entry is shown for this wallet yet.",
  actionTitle: "Draw counter", metricLabels: ["Entries", "Draw block", "Current block"], units: ["count", "block", "block"],
  states: ["Entered", "Winning slip", "Draw expired"], mark: "✹",
  theme: ["#72451f", "#fcf3e6", "#ffe6ce", "'Cooper Black', Georgia, serif"],
  skin: `
.intro { border-radius: 64px 12px 64px 12px; padding: 23px 20px; }
.intro h1 { max-width: 14ch; }
.sigil { border: 3px dashed currentColor; border-radius: 50%; rotate: 15deg; bottom: -19px; }
.metrics { border-radius: 8px; background: var(--ink); color: white; }
.metrics dt, .metrics .refresh { color: white; }
.metrics :focus-visible { outline-color: white; }
.ledger { border: 2px dashed var(--accent); border-radius: 14px; }
@media (max-width: 729px) { .stage { grid-template-areas: "intro" "metrics" "work" "note" "ledger"; } }
@media (min-width: 730px) {
  .stage { grid-template-columns: 1.2fr 1fr; grid-template-areas: "intro ledger" "intro work" "metrics work" "note note"; }
  .intro { min-height: 340px; }
}
`,
  contract: "nft", contractName: "LibraryDraw", manifest: [{ name: "LibraryDraw", args: { owner_: publisher } }],
  solidity: sol + nft + `
error EntriesClosed();
error NoPendingDraw();
error OutsideRevealWindow();
error DrawBlockUnavailable();

contract LibraryDraw is CampusCredential {
${entries}
    uint256 public immutable drawBlock;
    uint256 public winningSlip;
    event Drawn(uint256 indexed id, address indexed winner, bytes32 entropy);

    constructor(address owner_) CampusCredential("Library Draw Slip", "SLIP", IERC20(address(0)), 0, 500, owner_) {
        drawBlock = block.number + 600;
    }

    function _update(address to, uint256 id, address auth) internal override returns (address) {
        if (block.number >= drawBlock) revert EntriesClosed();
        return super._update(to, id, auth);
    }

    function reveal() external {
        if (!(winningSlip == 0 && totalMinted > 0)) revert NoPendingDraw();
        if (!(block.number > drawBlock && block.number <= drawBlock + 256)) revert OutsideRevealWindow();
        bytes32 entropy = blockhash(drawBlock);
        if (entropy == bytes32(0)) revert DrawBlockUnavailable();
        winningSlip = uint256(keccak256(abi.encode(entropy, address(this)))) % totalMinted + 1;
        emit Drawn(winningSlip, ownerOf(winningSlip), entropy);
    }

    function dashboard(address user) external view returns (uint256[4] memory m, Entry[] memory rows) {
        uint256 flags;
        uint256 id = credentialOf[user];
        bool expired = block.number > drawBlock + 256 && winningSlip == 0;
        if (block.number < drawBlock && id == 0 && totalMinted < maxSupply) flags = 1;
        if (block.number > drawBlock && !expired && winningSlip == 0 && totalMinted > 0) flags = 2;
        m = [totalMinted, drawBlock, block.number, flags];
        bool separateWinner = winningSlip > 0 && winningSlip != id;
        rows = new Entry[]((id == 0 ? 0 : 1) + (separateWinner ? 1 : 0));
        if (id != 0) rows[0] = Entry(id, "Your draw slip", user, 0, id == winningSlip ? 1 : expired ? 2 : 0);
        if (separateWinner) rows[rows.length - 1] = Entry(winningSlip, "Revision pack winner", ownerOf(winningSlip), 0, 1);
    }
}
`,
  actions: `  if (data.metrics[3] === 1n) return [{ button: "Enter free draw", done: "Draw entry recorded", method: "mint" }];
  if (data.metrics[3] === 2n) return [{ button: "Reveal winning slip", done: "Draw revealed", method: "reveal" }];
  return [];`,
  main: { action: "Enter free draw", done: "Draw entry recorded" },
});
