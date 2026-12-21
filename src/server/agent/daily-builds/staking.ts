import { campusApp } from "./app-shell";
import { amountField, assets, entries, gd, publisher, sol } from "./app-contracts";

export const staking = campusApp({
  day: 25, id: "staking", name: "Seven-Day Stake",
  heading: "Put your G$ to work.", context: "Campus Web3 Society · Reward pool",
  tagline: "Lock G$ for seven days and earn a share of the pool while a funded reward period is active.",
  note: "A top-up restarts the seven-day lock on your whole position. Rewards depend on funding and total stake. Claim earned rewards during the lock, or withdraw the entire position after it unlocks.",
  ledger: "Your locked position", empty: "No G$ is locked for this wallet yet.",
  actionTitle: "Manage stake", metricLabels: ["Your stake", "Rewards end", "Earned rewards"], units: ["gd", "date", "gd"], rowUnit: "gd",
  states: ["Locked", "Ready to withdraw"], mark: "⧗", theme: ["#713832", "#f8f1ed", "#f5ded5", "'Courier New', monospace"],
  skin: `
.intro { border-radius: 4px; background-image: repeating-linear-gradient(135deg, transparent 0 13px, #71383216 13px 14px); }
.intro h1 { letter-spacing: -.09em; }
.sigil { bottom: 0; right: 0; }
.metrics { border: 3px double var(--accent); border-radius: 4px; }
.ledger { border-radius: 4px; border-left: 8px solid var(--accent); }
.work { border-radius: 4px; }
@media (min-width: 730px) {
  .stage { grid-template-columns: .95fr 1.05fr; grid-template-areas: "intro work" "intro metrics" "ledger ledger" "note note"; }
  .intro { min-height: 330px; }
}
`,
  contract: "staking", contractName: "CampusLockStake", manifest: [{ name: "CampusLockStake", args: { gd_: gd, publisher_: publisher } }],
  solidity: sol + assets + `
import {GoodStaking} from "./goodbuild/GoodStaking.sol";
import {GoodBuildContext} from "./goodbuild/GoodBuildContext.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

error OnlyPositionController();
error PositionStillLocked();
error OnlyPublisherFundsRewards();
error StakeUnavailable();
error InvalidPublisher();

contract CampusRewardPool is GoodStaking {
    constructor(IERC20 gd_) GoodStaking(gd_, gd_, 30 days, _msgSender()) {}
}

contract LockedStakePosition {
    using SafeERC20 for IERC20;
    IERC20 private immutable gd;
    CampusRewardPool private immutable pool;
    address private immutable controller;
    address private immutable member;
    uint256 public unlockAt;

    constructor(IERC20 gd_, CampusRewardPool pool_, address member_) {
        gd = gd_;
        pool = pool_;
        member = member_;
        controller = msg.sender;
    }

    modifier controlled() {
        if (msg.sender != controller) revert OnlyPositionController();
        _;
    }

    function topUp(uint256 amount) external controlled {
        unlockAt = block.timestamp + 7 days;
        gd.forceApprove(address(pool), amount);
        pool.stake(amount);
    }

    function collect() external controlled {
        uint256 before = gd.balanceOf(address(this));
        pool.claim();
        uint256 amount = gd.balanceOf(address(this)) - before;
        if (amount > 0) gd.safeTransfer(member, amount);
    }

    function unlock() external controlled {
        if (block.timestamp < unlockAt) revert PositionStillLocked();
        uint256 before = gd.balanceOf(address(this));
        pool.exit();
        uint256 amount = gd.balanceOf(address(this)) - before;
        if (amount > 0) gd.safeTransfer(member, amount);
    }
}

contract CampusLockStake is ReentrancyGuard, GoodBuildContext {
    using SafeERC20 for IERC20;
${entries}
    IERC20 public immutable gd;
    CampusRewardPool public immutable pool;
    address public immutable publisher;
    mapping(address => LockedStakePosition) public positions;

    // The person's own wallet, passed in: GoodBuild's daily contract deploys this, so msg.sender would be that contract.
    constructor(IERC20 gd_, address publisher_) {
        if (publisher_ == address(0)) revert InvalidPublisher();
        gd = gd_;
        publisher = publisher_;
        pool = new CampusRewardPool(gd_);
    }

    function startRewards(uint256 amount) external nonReentrant {
        if (_msgSender() != publisher) revert OnlyPublisherFundsRewards();
        gd.safeTransferFrom(_msgSender(), address(this), amount);
        gd.forceApprove(address(pool), amount);
        pool.notifyRewardAmount(amount);
    }

    function lockStake(uint256 amount) external nonReentrant {
        if (!(amount > 0 && block.timestamp < pool.finishAt())) revert StakeUnavailable();
        LockedStakePosition position = positions[_msgSender()];
        if (address(position) == address(0)) {
            position = new LockedStakePosition(gd, pool, _msgSender());
            positions[_msgSender()] = position;
        }
        gd.safeTransferFrom(_msgSender(), address(position), amount);
        position.topUp(amount);
    }

    function collectRewards() external nonReentrant {
        positions[_msgSender()].collect();
    }

    function withdrawStake() external nonReentrant {
        positions[_msgSender()].unlock();
    }

    function dashboard(address user) external view returns (uint256[4] memory m, Entry[] memory rows) {
        LockedStakePosition position = positions[user];
        uint256 value = pool.stakedOf(address(position));
        uint256 earned = pool.earned(address(position));
        uint256 flags = block.timestamp < pool.finishAt() ? 1 : 0;
        if (user == publisher) flags |= 2;
        bool unlocked = value > 0 && block.timestamp >= position.unlockAt();
        if (unlocked) flags |= 4;
        m = [value, pool.finishAt(), earned, flags];
        rows = new Entry[](value > 0 ? 1 : 0);
        if (value > 0) rows[0] = Entry(1, "Seven-day term from last deposit", user, value, unlocked ? 1 : 0);
    }
}
`,
  actions: `  const flags = data.metrics[3];
  const result: Action[] = [];
  if (flags & 1n) result.push({ button: "Lock G$ for seven days", done: "Stake locked", method: "lockStake",
    fields: [${amountField}], args: (v) => [amount(v.amount)], spend: (v) => amount(v.amount) });
  if (data.metrics[2]) result.push({ button: "Claim earned rewards", done: "Rewards claimed", method: "collectRewards" });
  if (flags & 4n) result.push({ button: "Withdraw unlocked stake", done: "Stake withdrawn", method: "withdrawStake" });
  if (flags & 2n) result.push({ button: "Fund reward period", done: "Reward period funded", method: "startRewards",
    fields: [${amountField}], args: (v) => [amount(v.amount)], spend: (v) => amount(v.amount), detail: "Fund or extend a 30-day reward period." });
  return result;`,
  main: { action: "Lock G$ for seven days", done: "Stake locked", fields: [["Amount (G$)", "100"]] },
});
