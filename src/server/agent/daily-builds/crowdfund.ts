import { campusApp } from "./app-shell";
import { amountField, entries, gd, pool, publisher, sol } from "./app-contracts";

export const crowdfund = campusApp({
  day: 9, id: "crowdfund", name: "Lab Light Fund",
  heading: "Keep the lab lit.", context: "Engineering Students’ Association · Lab 3",
  tagline: "Chip in for rechargeable lamps so practicals can carry on when the power cuts.",
  note: "The publisher can collect after the deadline if the goal is met. If the fund falls short, each contributor can claim their full pledge back.",
  ledger: "Recent pledges", progress: "Pledge progress towards the lamp fund goal", empty: "No pledges have cleared yet. Help get the first lamp funded.",
  actionTitle: "Pledge to the fund", metricLabels: ["Raised", "Goal", "Closes"], units: ["gd", "gd", "date"], rowUnit: "gd",
  mark: "ϟ", theme: ["#625006", "#f6f3e6", "#fff1a4", "Rockwell, 'Courier New', serif"],
  skin: `
.intro { border-radius: 0 34px 0 0; background: #fff1a4; }
.intro h1 { max-width: 13ch; }
.sigil { border: 4px solid currentColor; border-radius: 50%; bottom: 12px; right: 11px; opacity: .22; }
.metrics { border-radius: 0; border-bottom: 5px solid var(--accent); flex-wrap: wrap; }
.metrics dl { width: auto; flex: 1; }
.metrics .refresh { order: 0; }
.metrics .progress { order: 1; }
.metrics dl { justify-content: space-between; }
.metrics dt { text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 4px; }
.work { border-radius: 0; }
@media (min-width: 730px) {
  .stage { grid-template-columns: 1fr 1fr; grid-template-areas: "intro intro" "metrics metrics" "ledger work" "note work"; }
  .intro { min-height: 230px; }
}
`,
  contract: "savings", contractName: "LabLightFund", manifest: [{ name: "LabLightFund", args: { gd_: gd, publisher_: publisher } }],
  solidity: sol + pool + `
error PledgesClosed();
error RefundsUnavailable();
error NoPledgeToRefund();
error CampaignPayoutUnavailable();

contract LabLightFund is PooledCampusApp {
${entries}
    uint256 public constant GOAL = 10000 ether;
    uint256 public deadline;
    uint256 public raised;
    bool public released;
    mapping(address => uint256) public pledged;
    Entry[] private ledger;

    constructor(IERC20 gd_, address publisher_) PooledCampusApp(gd_, "Lab 3 rechargeable lamps", publisher_) {}

    function _begin() internal override {
        deadline = block.timestamp + 14 days;
    }

    function pledge(uint256 amount) external nonReentrant {
        if (block.timestamp >= deadline) revert PledgesClosed();
        _collect(_msgSender(), amount);
        pledged[_msgSender()] += amount;
        raised += amount;
        ledger.push(Entry(ledger.length + 1, "Lamp fund pledge", _msgSender(), amount, 0));
    }

    function claimRefund() external nonReentrant {
        if (!(block.timestamp >= deadline && raised < GOAL)) revert RefundsUnavailable();
        uint256 amount = pledged[_msgSender()];
        if (amount == 0) revert NoPledgeToRefund();
        pledged[_msgSender()] = 0;
        _pay(_msgSender(), amount);
    }

    function collectFund() external nonReentrant {
        if (!(_msgSender() == publisher && block.timestamp >= deadline && raised >= GOAL && !released)) revert CampaignPayoutUnavailable();
        released = true;
        _pay(publisher, raised);
    }

    function dashboard(address user) external view returns (uint256[4] memory m, Entry[] memory rows) {
        uint256 status;
        if (block.timestamp < deadline) status = 1;
        else if (raised < GOAL && pledged[user] > 0) status = 2;
        else if (raised >= GOAL && user == publisher && !released) status = 3;
        m = [raised, GOAL, deadline, status];
        uint256 size = ledger.length < 8 ? ledger.length : 8;
        rows = new Entry[](size);
        for (uint256 i; i < size; ++i) rows[i] = ledger[ledger.length - 1 - i];
    }
}
`,
  actions: `  switch (data.metrics[3]) {
    case 1n: return [{ button: "Send pledge", done: "Pledge confirmed", method: "pledge",
      fields: [${amountField}], args: (v) => [amount(v.amount)], spend: (v) => amount(v.amount) }];
    case 2n: return [{ button: "Claim pledge refund", done: "Refund received", method: "claimRefund" }];
    case 3n: return [{ button: "Collect campaign funds", done: "Fund collected", method: "collectFund" }];
    default: return [];
  }`,
  main: { action: "Send pledge", done: "Pledge confirmed", fields: [["Amount (G$)", "500"]] },
});
