// @vitest-environment node
// D270: the mistakes that lose or trap people's money, each written several ways, next to a sound contract that does the
// same job. The fixtures are made up. A sound twin that gets flagged is as much a failure as a bad one that doesn't,
// because the mainnet gate refuses a deploy on any of these.
import { beforeAll, describe, expect, it } from "vitest";

import { checkContracts, type CheckReport } from "./checks";
import { TEMPLATES, templateFiles } from "./contract-templates";
import type { MoneyRule } from "./money-checks";

const HEAD = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Address} from "@openzeppelin/contracts/utils/Address.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
`;
/** Every fixture holds the token as `gd` and has a way out, so only the mistake under test is there to find. */
const BASE = `abstract contract Till {
    using SafeERC20 for IERC20;
    error No();
    IERC20 public immutable gd;
    address public immutable boss;
    constructor(IERC20 gd_) { gd = gd_; boss = msg.sender; }
    modifier onlyToken() { if (msg.sender != address(gd)) revert No(); _; }
    function empty() external { if (msg.sender != boss) revert No(); gd.safeTransfer(boss, gd.balanceOf(address(this))); }
}
`;
const c = (name: string, body: string, bases = "Till", ctor = "constructor(IERC20 t) Till(t) {}") => `contract ${name} is ${bases} {\n    using SafeERC20 for IERC20;\n    ${ctor}\n${body}\n}\n`;
const BILLS = "struct Bill { address to; uint256 price; bool paid; uint8 state; }\n    mapping(uint256 => Bill) public bills;\n    mapping(address => uint256) public owed;\n    uint256 public total;\n    event Paid(uint256 id, uint256 amount);";
const HOOK = "function onTokenTransfer(address from, uint256 amount, bytes calldata data) external onlyToken returns (bool)";

const BAD: Record<MoneyRule, Record<string, string>> = {
  "ignored-amount": {
    HookNeverLooks: c("HookNeverLooks", `${BILLS}\n${HOOK} { uint256 id = abi.decode(data, (uint256)); bills[id].paid = true; owed[bills[id].to] += bills[id].price; from; amount; return true; }`),
    // The branch that settles ignores it, while another branch uses it, and a minimum is checked first.
    HookOneBranch: c("HookOneBranch", `${BILLS}\nuint256 constant MIN_AMOUNT = 100;\n${HOOK} { if (amount < MIN_AMOUNT) revert No(); (uint8 what, uint256 id) = abi.decode(data, (uint8, uint256)); if (what == 1) owed[from] += amount; else _settle(id); return true; }\nfunction _settle(uint256 id) private { Bill storage b = bills[id]; b.state = 1; owed[b.to] += b.price; }`),
    // Counting it and announcing it isn't checking it.
    HookOnlyCounts: c("HookOnlyCounts", `${BILLS}\n${HOOK} { if (amount == 0) revert No(); uint256 id = abi.decode(data, (uint256)); total += amount; bills[id].paid = true; emit Paid(id, amount); from; return true; }`),
    CallerNamesAmount: c("CallerNamesAmount", `${BILLS}\nfunction pay(uint256 id, uint256 amount) external { gd.safeTransferFrom(msg.sender, address(this), amount); Bill storage b = bills[id]; b.paid = true; owed[b.to] += b.price; }`),
    CeloAnyValue: c("CeloAnyValue", `${BILLS}\nfunction pay(uint256 id) external payable { bills[id].paid = true; }\nfunction out() external { if (msg.sender != boss) revert No(); payable(boss).transfer(address(this).balance); }`),
  },
  "spends-others": {
    PayerFromCall: c("PayerFromCall", `mapping(uint256 => uint256) public paidIn;\nfunction depositFor(address payer, uint256 amount, uint256 table) external { paidIn[table] += amount; gd.safeTransferFrom(payer, address(this), amount); }`),
    PayerThroughHelper: c("PayerThroughHelper", `struct Order { address buyer; uint256 amount; }\nmapping(address => uint256) public put;\nfunction order(Order calldata o) external { _take(o.buyer, o.amount); }\nfunction _take(address who, uint256 n) private { put[who] += n; gd.safeTransferFrom(who, address(this), n); }`),
    PayerThroughLibrary: `library Mover { function pull(IERC20 t, address who, uint256 n) internal { SafeERC20.safeTransferFrom(t, who, address(this), n); } }\n` + c("PayerThroughLibrary", `mapping(address => uint256) public put;\nmapping(address => bool) public blocked;\nfunction add(address who, uint256 n) external { if (blocked[msg.sender]) revert No(); put[msg.sender] += n; Mover.pull(gd, who, n); }`),
    // Looks like a subscription, but a stranger writes the plan.
    PlanFromStranger: c("PlanFromStranger", `struct Plan { address to; uint256 price; uint256 next; }\nmapping(address => Plan) public plans;\nfunction start(address who, address to, uint256 price) external { plans[who] = Plan(to, price, block.timestamp); }\nfunction charge(address who) external { Plan storage p = plans[who]; if (p.price == 0 || block.timestamp < p.next) revert No(); p.next = block.timestamp + 30 days; gd.safeTransferFrom(who, p.to, p.price); }`),
    PlanReceiverFromCall: c("PlanReceiverFromCall", `struct Plan { address to; uint256 price; uint256 next; }\nmapping(address => Plan) public plans;\nfunction start(address to, uint256 price) external { plans[msg.sender] = Plan(to, price, block.timestamp); }\nfunction charge(address who, address to) external { Plan storage p = plans[who]; if (block.timestamp < p.next) revert No(); p.next = block.timestamp + 30 days; gd.safeTransferFrom(who, to, p.price); }`),
    PlanNeverDue: c("PlanNeverDue", `struct Plan { address to; uint256 price; uint256 next; }\nmapping(address => Plan) public plans;\nfunction start(address to, uint256 price) external { plans[msg.sender] = Plan(to, price, 0); }\nfunction charge(address who) external { Plan storage p = plans[who]; if (p.price == 0) revert No(); gd.safeTransferFrom(who, p.to, p.price); }`),
    PlanDateNotCompared: c("PlanDateNotCompared", `struct Plan { address to; uint256 price; uint256 next; }\nmapping(address => Plan) public plans;\nfunction start(address to, uint256 price) external { plans[msg.sender] = Plan(to, price, 0); }\nfunction charge(address who) external { Plan storage p = plans[who]; if (p.price == 0) revert No(); p.next = block.timestamp; gd.safeTransferFrom(who, p.to, p.price); }`),
    PlanDateNeverMoves: c("PlanDateNeverMoves", `struct Plan { address to; uint256 price; uint256 next; }\nmapping(address => Plan) public plans;\nfunction start(address to, uint256 price) external { plans[msg.sender] = Plan(to, price, 0); }\nfunction charge(address who) external { Plan storage p = plans[who]; if (p.price == 0 || block.timestamp < p.next) revert No(); gd.safeTransferFrom(who, p.to, p.price); }`),
  },
  "open-when-unset": {
    CountAndList: c("CountAndList", `mapping(address => bool) public helper;\nuint256 public helpers;\nmapping(address => uint256) public owed;\nfunction setHelper(address a) external { if (msg.sender != boss) revert No(); helper[a] = true; helpers++; }\nfunction credit(address[] calldata who, uint256[] calldata n) external { if (helpers > 0 && !helper[msg.sender] && msg.sender != boss) revert No(); for (uint256 i; i < who.length; ++i) { address w = who[i]; owed[w] += n[i]; } }\nfunction take() external { uint256 n = owed[msg.sender]; owed[msg.sender] = 0; gd.safeTransfer(msg.sender, n); }`),
    AddressInModifier: c("AddressInModifier", `address public operator;\nmodifier onlyOperator() { require(operator == address(0) || msg.sender == operator, "no"); _; }\nfunction setOperator(address a) external { if (msg.sender != boss) revert No(); operator = a; }\nfunction send(address to, uint256 n) external onlyOperator { gd.safeTransfer(to, n); }`),
    NestedCheck: c("NestedCheck", `address public operator;\nfunction setOperator(address a) external { if (msg.sender != boss) revert No(); operator = a; }\nfunction send(address to, uint256 n) external { if (operator != address(0)) { if (msg.sender != operator) revert No(); } gd.safeTransfer(to, n); }`),
    OneLineHelper: c("OneLineHelper", `address[] public team;\nmapping(address => bool) public inTeam;\nfunction add(address a) external { if (msg.sender != boss) revert No(); team.push(a); inTeam[a] = true; }\nfunction _ok() private view returns (bool) { return team.length == 0 || inTeam[msg.sender]; }\nfunction send(address to, uint256 n) external { if (!_ok()) revert No(); gd.safeTransfer(to, n); }`),
  },
  "no-way-out": {
    SalesStuck: `contract SalesStuck { using SafeERC20 for IERC20; IERC20 public immutable gd; mapping(address => uint256) public tickets; constructor(IERC20 t) { gd = t; } function buy() external { tickets[msg.sender] += 1; gd.safeTransferFrom(msg.sender, address(this), 5e18); } }`,
    HookStuck: `contract HookStuck { error No(); IERC20 public immutable gd; mapping(address => uint256) public tickets; constructor(IERC20 t) { gd = t; } function onTokenTransfer(address from, uint256 amount, bytes calldata) external returns (bool) { if (msg.sender != address(gd) || amount != 5e18) revert No(); tickets[from] += 1; return true; } }`,
    CeloStuck: `contract CeloStuck { error No(); mapping(address => uint256) public tickets; function buy() external payable { if (msg.value != 1e18) revert No(); tickets[msg.sender] += 1; } }`,
    // Another token leaves, this one doesn't.
    WrongTokenOut: `contract WrongTokenOut { using SafeERC20 for IERC20; IERC20 public immutable gd; IERC20 public immutable prize; mapping(address => uint256) public n; constructor(IERC20 a, IERC20 b) { gd = a; prize = b; } function swap(uint256 x) external { n[msg.sender] += x; gd.safeTransferFrom(msg.sender, address(this), x); prize.safeTransfer(msg.sender, x); } }`,
    RefundOnlyFails: c("RefundOnlyFails", `mapping(address => uint256) public put;\nfunction join() external { put[msg.sender] += 5e18; gd.safeTransferFrom(msg.sender, address(this), 5e18); }\nfunction refund() external pure { revert No(); }`),
  },
  "readable-secret": {
    PlainCode: c("PlainCode", `struct Gift { uint256 amount; bytes32 code; bool done; }\nmapping(bytes32 => Gift) public gifts;\nfunction claim(bytes32 id, bytes32 code) external { Gift storage g = gifts[id]; if (g.done) revert No(); if (code == bytes32(0) || code != g.code) revert No(); g.done = true; gd.safeTransfer(msg.sender, g.amount); }`),
    PlainWord: c("PlainWord", `mapping(uint256 => string) private word;\nfunction claim(uint256 id, string calldata w) external { require(keccak256(bytes(w)) == keccak256(bytes(word[id])), "no"); gd.safeTransfer(msg.sender, 1e18); }`),
  },
  "missing-result": {
    NoWinner: c("NoWinner", `address[] public players;\nmapping(address => uint256) public points;\nfunction _best() private view returns (address) { address top; for (uint256 i; i < players.length; ++i) if (points[players[i]] > points[top]) top = players[i]; }\nfunction prize() external { gd.safeTransfer(_best(), 1e18); }`),
  },
};

const SOUND: Record<string, string> = {
  ExactPrice: c("ExactPrice", `${BILLS}\n${HOOK} { uint256 id = abi.decode(data, (uint256)); Bill storage b = bills[id]; if (amount != b.price) revert No(); b.paid = true; owed[b.to] += amount; from; return true; }`),
  CreditsWhatCame: c("CreditsWhatCame", `${BILLS}\n${HOOK} { if (data.length == 0) _credit(from, amount); else _credit(abi.decode(data, (address)), amount); return true; }\nfunction _credit(address who, uint256 n) private { owed[who] += n; }\nfunction out() external { uint256 n = owed[msg.sender]; owed[msg.sender] = 0; gd.safeTransfer(msg.sender, n); }`),
  TipJar: c("TipJar", `uint256 public total; mapping(address => bool) public gave; uint256 public tips;\n${HOOK} { data; total += amount; tips++; gave[from] = true; return true; }`),
  FixedPrice: c("FixedPrice", `uint256 constant PRICE = 5e18; mapping(uint256 => bool) public taken;\n${HOOK} { if (amount < PRICE) revert No(); taken[abi.decode(data, (uint256))] = true; from; return true; }`),
  RaffleMinimum: c("RaffleMinimum", `uint256 constant MIN_ENTRY = 1e18; address[] public players;\n${HOOK} { data; if (amount < MIN_ENTRY) revert No(); players.push(from); return true; }`),
  MeasuresBalance: c("MeasuresBalance", `mapping(address => uint256) public put; uint256 public held;\n${HOOK} { data; amount; uint256 got = gd.balanceOf(address(this)) - held; held += got; put[from] += got; return true; }`),
  PullsStoredPrice: c("PullsStoredPrice", `${BILLS}\nfunction pay(uint256 id) external { Bill storage b = bills[id]; b.paid = true; owed[b.to] += b.price; gd.safeTransferFrom(msg.sender, address(this), b.price); }`),
  PartPayment: c("PartPayment", `${BILLS}\nfunction pay(uint256 id, uint256 amount) external { Bill storage b = bills[id]; if (amount >= b.price) b.paid = true; owed[b.to] += amount; gd.safeTransferFrom(msg.sender, address(this), amount); }`),
  CeloExact: c("CeloExact", `mapping(uint256 => bool) public paid;\nfunction pay(uint256 id) external payable { if (msg.value != 1e18) revert No(); paid[id] = true; }\nfunction out() external { if (msg.sender != boss) revert No(); (bool ok,) = boss.call{value: address(this).balance}(""); if (!ok) revert No(); }`),
  PayForAFriend: c("PayForAFriend", `mapping(address => uint256) public put;\nfunction giftTo(address friend, uint256 n) external { put[friend] += n; address payer = msg.sender; gd.safeTransferFrom(payer, address(this), n); }`),
  PayerMustCall: c("PayerMustCall", `mapping(address => uint256) public put;\nfunction add(address payer, uint256 n) external { if (payer != msg.sender) revert No(); put[payer] += n; gd.safeTransferFrom(payer, address(this), n); }`),
  OwnerCollectsDues: c("OwnerCollectsDues", `mapping(address => uint256) public put;\nfunction collect(address member, uint256 n) external onlyOwner { put[member] += n; gd.safeTransferFrom(member, address(this), n); }`, "Till, Ownable", "constructor(IERC20 t) Till(t) Ownable(msg.sender) {}"),
  RoleCollects: c("RoleCollects", `bytes32 constant CLERK = keccak256("CLERK"); mapping(address => uint256) public put;\nfunction collect(address member, uint256 n) external onlyRole(CLERK) { put[member] += n; gd.safeTransferFrom(member, address(this), n); }`, "Till, AccessControl"),
  SignedPayment: c("SignedPayment", `mapping(address => uint256) public put; mapping(bytes32 => bool) public used;\nfunction add(address payer, uint256 n, bytes32 salt, bytes calldata sig) external { bytes32 h = keccak256(abi.encode(address(this), payer, n, salt)); if (used[h] || ECDSA.recover(h, sig) != payer) revert No(); used[h] = true; put[payer] += n; gd.safeTransferFrom(payer, address(this), n); }`),
  Subscription: c("Subscription", `struct Plan { address to; uint256 price; uint256 next; }\nmapping(address => Plan) public plans;\nfunction start(address to, uint256 price) external { plans[msg.sender] = Plan(to, price, block.timestamp); }\nfunction stop() external { delete plans[msg.sender]; }\nfunction charge(address who) external { Plan storage p = plans[who]; if (p.price == 0 || block.timestamp < p.next) revert No(); p.next = block.timestamp + 30 days; gd.safeTransferFrom(who, p.to, p.price); }`),
  PaysOutWithSendValue: `contract PaysOutWithSendValue { address payable immutable shop = payable(msg.sender); event Tip(address from, uint256 amount); function tip() external payable { emit Tip(msg.sender, msg.value); } function collect() external { Address.sendValue(shop, address(this).balance); } }`,
  ClosedByDefault: c("ClosedByDefault", `mapping(address => bool) public helper; mapping(address => uint256) public owed;\nfunction credit(address who, uint256 n) external { if (!helper[msg.sender] && msg.sender != boss) revert No(); owed[who] += n; }`),
  SetOperatorMustExist: c("SetOperatorMustExist", `address public operator;\nfunction send(address to, uint256 n) external { if (operator == address(0) || msg.sender != operator) revert No(); gd.safeTransfer(to, n); }`),
  OptionalGuestList: c("OptionalGuestList", `mapping(address => bool) public guest; uint256 public guests; mapping(uint256 => address) public seat;\nfunction buy(uint256 id) external { if (guests > 0 && !guest[msg.sender]) revert No(); if (seat[id] != address(0)) revert No(); seat[id] = msg.sender; gd.safeTransferFrom(msg.sender, address(this), 1e18); }`),
  HashedCode: c("HashedCode", `mapping(bytes32 => uint256) public amount; mapping(bytes32 => bytes32) public hash;\nfunction claim(bytes32 id, bytes32 code) external { if (keccak256(abi.encode(code)) != hash[id]) revert No(); uint256 n = amount[id]; amount[id] = 0; gd.safeTransfer(msg.sender, n); }`),
  ForwardsAtOnce: `contract ForwardsAtOnce { using SafeERC20 for IERC20; IERC20 public immutable gd; address public immutable shop; uint256 public sales; constructor(IERC20 t) { gd = t; shop = msg.sender; } function buy() external { sales++; gd.safeTransferFrom(msg.sender, shop, 5e18); } }`,
  HookForwards: `contract HookForwards { using SafeERC20 for IERC20; error No(); IERC20 public immutable gd; address public immutable shop; uint256 public sales; constructor(IERC20 t) { gd = t; shop = msg.sender; } function onTokenTransfer(address, uint256 amount, bytes calldata) external returns (bool) { if (msg.sender != address(gd)) revert No(); sales++; gd.safeTransfer(shop, amount); return true; } }`,
};

const all = [...Object.values(BAD).flatMap(Object.entries), ...Object.entries(SOUND)] as Array<[string, string]>;
let report: CheckReport;
const rulesFor = (name: string) => (report.money ?? []).filter((m) => m.file === `contracts/${name}.sol`).map((m) => m.rule);

beforeAll(async () => {
  // One compile for all of them.
  const files = Object.fromEntries(all.map(([name, src]) => [`contracts/${name}.sol`, `${HEAD}import {Till} from "./base/Till.sol";\n${src}`]));
  report = await checkContracts({ ...files, "contracts/base/Till.sol": HEAD + BASE }, { allowRequire: true });
  expect(report.errors.filter((e) => e.source === "solc"), "the fixtures must compile").toEqual([]);
}, 60_000);

describe("money-checks finds each mistake however it is written (D270)", () => {
  for (const [rule, cases] of Object.entries(BAD)) {
    for (const name of Object.keys(cases)) it(`${rule}: ${name}`, () => expect(rulesFor(name)).toEqual([rule]));
  }
  it("says where, in which function, and what to do", () => {
    const hit = report.money!.find((m) => m.file === "contracts/PayerFromCall.sol")!;
    expect(hit).toMatchObject({ contract: "PayerFromCall", fn: "depositFor" });
    expect(hit.line).toBeGreaterThan(8);
    expect(hit.message).toMatch(/Only pull from _msgSender\(\)/);
  });
});

describe("money-checks stays quiet on sound contracts", () => {
  for (const name of Object.keys(SOUND)) it(name, () => expect(rulesFor(name)).toEqual([]));

  it("GoodBuild's own templates", async () => {
    const r = await checkContracts(Object.assign({}, ...TEMPLATES.map(templateFiles)));
    expect(r.errors.filter((e) => e.source === "solc")).toEqual([]);
    expect(r.money).toEqual([]);
  }, 60_000);
});

describe("where the result goes", { timeout: 60_000 }, () => {
  const bad = { "contracts/PayerFromCall.sol": `${HEAD}${BASE}${BAD["spends-others"].PayerFromCall}` };
  it("fails the build of a mainnet project, and only reports for a testnet one", async () => {
    const [main, test] = await Promise.all([checkContracts(bad, { mainnet: true }), checkContracts(bad)]);
    expect(main.errors.map((e) => e.message).join("\n")).toMatch(/spend an approval another person gave/);
    expect(test.errors.map((e) => e.message).join("\n")).not.toMatch(/approval/);
    expect(test.money).toHaveLength(1);
  });

  it("names the other blockchains a money contract promises, but not ones in comments", async () => {
    const swap = (field: string) => ({ "contracts/Swap.sol": `${HEAD}${BASE}// pays out on Solana\n${c("Swap", `mapping(uint256 => string) public ${field};\nfunction add() external { gd.safeTransferFrom(msg.sender, address(this), 1e18); }`)}` });
    const [far, near] = await Promise.all([checkContracts(swap("destinationPolygon")), checkContracts(swap("note"))]);
    expect(far.otherChains).toEqual(["Polygon"]);
    expect(near.otherChains).toEqual([]);
  });
});
