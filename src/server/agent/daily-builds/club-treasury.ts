import { campusApp } from "./app-shell";
import { amountField, assets, entries, gd, idField, personField, publisher, sol, titleField } from "./app-contracts";

export const clubTreasury = campusApp({
  day: 21, id: "club-treasury", name: "Dues & Decisions",
  heading: "Show where dues go.", context: "Engineering Society · Club treasury",
  tagline: "Fund the club’s G$ balance. Members can propose spending and approve it through an on-chain vote.",
  note: "The publisher starts with 100 voting units and distributes them to members. Delegate to yourself before a proposal’s snapshot. Voting lasts three days. A spend needs a majority and 50% quorum before anyone can execute it.",
  ledger: "Spending motions", empty: "No expenses have been proposed. Put a recipient, amount and purpose on the record.",
  actionTitle: "Treasury desk", metricLabels: ["Treasury balance", "Spending motions", "Your voting power"], units: ["gd", "count", "count"], rowUnit: "gd",
  states: ["Pending", "Active", "Cancelled", "Defeated", "Approved", "Queued", "Expired", "Paid"], mark: "⊞",
  theme: ["#524078", "#f2eff6", "#e8dcfa", "'Lucida Sans Unicode', 'Segoe UI', sans-serif"],
  skin: `
.intro { min-height: 194px; border-radius: 22px; background-image: linear-gradient(#52407814 1px, transparent 1px), linear-gradient(90deg, #52407814 1px, transparent 1px); background-size: 20px 20px; }
.intro h1 { letter-spacing: -.075em; }
.sigil { right: 8px; bottom: -3px; }
.metrics { border-radius: 14px; border: 2px solid var(--accent); }
.metrics dl { column-gap: 14px; }
.ledger { border-radius: 14px; box-shadow: none; }
@media (min-width: 730px) {
  .stage { grid-template-columns: 1fr 1fr 1fr; grid-template-areas: "intro intro metrics" "ledger ledger work" "note note work"; }
  .intro { min-height: 260px; }
  .metrics { align-self: stretch; align-items: flex-start; }
  .metrics dl { display: grid; }
}
`,
  contract: "governance", contractName: "ClubTreasury", manifest: [{ name: "ClubTreasury", args: { gd_: gd, founder_: publisher } }],
  solidity: sol + assets + `
import {GoodGovernor} from "./goodbuild/GoodGovernor.sol";
import {GoodVotesToken} from "./goodbuild/GoodVotesToken.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IVotes} from "@openzeppelin/contracts/governance/utils/IVotes.sol";

error InvalidFundingAmount();
error InvalidSpendingMotion();

contract ClubSeatVotes is GoodVotesToken {
    constructor(address founder) GoodVotesToken("Engineering Society Votes", "ENGV", 100 ether, founder) {}
}

contract ClubTreasury is GoodGovernor, ReentrancyGuard {
    using SafeERC20 for IERC20;
${entries}
    struct Motion {
        uint256 proposalId;
        address recipient;
        uint256 amount;
        string purpose;
    }
    IERC20 public immutable gd;
    Motion[] private motions;

    constructor(IERC20 gd_, address founder_) GoodGovernor("Engineering Society Treasury", IVotes(address(new ClubSeatVotes(founder_))), 60, 3 days, 1 ether, 50) {
        gd = gd_;
    }

    function fundTreasury(uint256 amount) external nonReentrant {
        if (amount == 0) revert InvalidFundingAmount();
        gd.safeTransferFrom(_msgSender(), address(this), amount);
    }

    function requestSpend(address recipient, uint256 amount, string calldata purpose) external {
        if (!(recipient != address(0) && amount > 0 && bytes(purpose).length > 0 && bytes(purpose).length <= 96)) revert InvalidSpendingMotion();
        (address[] memory targets, uint256[] memory values, bytes[] memory calls) = _payload(recipient, amount);
        uint256 proposal = propose(targets, values, calls, purpose);
        motions.push(Motion(proposal, recipient, amount, purpose));
    }

    function voteOn(uint256 id, uint8 support) external {
        castVote(motions[id - 1].proposalId, support);
    }

    function executeSpend(uint256 id) external {
        Motion storage motion = motions[id - 1];
        (address[] memory targets, uint256[] memory values, bytes[] memory calls) = _payload(motion.recipient, motion.amount);
        execute(targets, values, calls, keccak256(bytes(motion.purpose)));
    }

    function pay(address recipient, uint256 amount) external onlyGovernance nonReentrant {
        gd.safeTransfer(recipient, amount);
    }

    function _payload(address recipient, uint256 amount) private view returns (address[] memory targets, uint256[] memory values, bytes[] memory calls) {
        targets = new address[](1);
        targets[0] = address(this);
        values = new uint256[](1);
        calls = new bytes[](1);
        calls[0] = abi.encodeCall(this.pay, (recipient, amount));
    }

    function dashboard(address user) external view returns (uint256[4] memory m, Entry[] memory rows) {
        ClubSeatVotes votes = ClubSeatVotes(address(token()));
        m = [gd.balanceOf(address(this)), motions.length, votes.getVotes(user) / 1 ether, uint256(uint160(address(votes)))];
        uint256 size = motions.length < 8 ? motions.length : 8;
        rows = new Entry[](size);
        for (uint256 i; i < size; ++i) {
            uint256 index = motions.length - 1 - i;
            Motion storage motion = motions[index];
            rows[i] = Entry(index + 1, motion.purpose, motion.recipient, motion.amount, uint8(state(motion.proposalId)));
        }
    }
}
`,
  actions: `  const votes = toHex(data.metrics[3], { size: 20 });
  const result: Action[] = [
    { button: "Add G$ to treasury", done: "Treasury funded", method: "fundTreasury", fields: [${amountField}],
      args: (v) => [amount(v.amount)], spend: (v) => amount(v.amount) },
    { button: "Activate my votes", done: "Voting power delegated", method: "delegate", to: votes,
      signature: "function delegate(address delegatee)", args: () => [account] },
    { button: "Send voting units", done: "Voting units sent", method: "transfer", to: votes,
      signature: "function transfer(address to, uint256 value) returns (bool)", fields: [${personField}, { key: "amount", label: "Voting units", kind: "amount" }],
      args: (v) => [walletAddress(v.person), amount(v.amount)] },
  ];
  if (data.metrics[2]) result.push({ button: "Propose spending", done: "Spending proposed", method: "requestSpend",
    fields: [${titleField}, ${personField}, ${amountField}], args: (v) => [walletAddress(v.person), amount(v.amount), text(v.title)] });
  if (data.rows.some((row) => row.state === 1)) result.push(
    ...["Against", "For", "Abstain"].map((label, support) => ({ button: "Vote " + label.toLowerCase(), done: "Treasury vote recorded", method: "voteOn",
      fields: [${idField}] as Field[], args: (v: Record<string, string>) => [integer(v.id), support] })));
  if (data.rows.some((row) => row.state === 4)) result.push({ button: "Pay approved expense", done: "Approved expense paid", method: "executeSpend",
    fields: [${idField}], args: (v) => [integer(v.id)] });
  return result;`,
  main: { action: "Add G$ to treasury", done: "Treasury funded", fields: [["Amount (G$)", "600"]] },
});
