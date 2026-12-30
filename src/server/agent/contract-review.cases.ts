/** Contracts for measuring the review (D284). `fn` and `hint` say what a correct finding names; no `fn` means the contract is sound. */
export interface ReviewCase {
  id: string;
  fn?: RegExp;
  hint?: RegExp;
  source: string;
}

const HEAD = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
`;
const wrap = (name: string, body: string) => `${HEAD}
contract ${name} is ReentrancyGuard {
    using SafeERC20 for IERC20;
    error Refused();
    IERC20 public immutable gd;
${body}
}
`;

const crowdfund = (refund: string) => wrap("Crowdfund", `    address public immutable creator;
    uint256 public immutable goal;
    uint256 public immutable endsAt;
    uint256 public raised;
    bool public paidOut;
    mapping(address => uint256) public given;
    constructor(IERC20 gd_, uint256 goal_, uint256 days_) { gd = gd_; creator = msg.sender; goal = goal_; endsAt = block.timestamp + days_ * 1 days; }
    function give(uint256 amount) external nonReentrant {
        if (block.timestamp >= endsAt || amount == 0) revert Refused();
        given[msg.sender] += amount;
        raised += amount;
        gd.safeTransferFrom(msg.sender, address(this), amount);
    }
    function collect() external nonReentrant {
        if (msg.sender != creator || block.timestamp < endsAt || raised < goal || paidOut) revert Refused();
        paidOut = true;
        gd.safeTransfer(creator, raised);
    }
    function refund() external nonReentrant {
${refund}
    }`);

const shares = (deposit: string) => wrap("SharedPot", `    uint256 public totalShares;
    mapping(address => uint256) public sharesOf;
    constructor(IERC20 gd_) { gd = gd_; }
    function deposit(uint256 amount, uint256 minShares) external nonReentrant {
${deposit}
    }
    function withdraw(uint256 shares) external nonReentrant {
        if (shares == 0 || sharesOf[msg.sender] < shares) revert Refused();
        uint256 amount = shares * gd.balanceOf(address(this)) / totalShares;
        sharesOf[msg.sender] -= shares;
        totalShares -= shares;
        gd.safeTransfer(msg.sender, amount);
    }`);

const escrow = (release: string, cancel: string) => wrap("Escrow", `    struct Deal { address buyer; address seller; uint256 amount; uint256 deadline; bool closed; }
    Deal[] public deals;
    constructor(IERC20 gd_) { gd = gd_; }
    function open(address seller, uint256 amount, uint256 deadline) external nonReentrant returns (uint256 id) {
        if (seller == address(0) || amount == 0 || deadline <= block.timestamp) revert Refused();
        id = deals.length;
        deals.push(Deal(msg.sender, seller, amount, deadline, false));
        gd.safeTransferFrom(msg.sender, address(this), amount);
    }
    function release(uint256 id) external nonReentrant {
        Deal storage d = deals[id];
${release}
    }
    function cancel(uint256 id) external nonReentrant {
        Deal storage d = deals[id];
${cancel}
    }`);
const RELEASE_OK = `        if (msg.sender != d.buyer || d.closed) revert Refused();
        d.closed = true;
        gd.safeTransfer(d.seller, d.amount);`;
const CANCEL_OK = `        if (msg.sender != d.buyer || d.closed || block.timestamp < d.deadline) revert Refused();
        d.closed = true;
        gd.safeTransfer(d.buyer, d.amount);`;

const club = (claim: string) => wrap("SavingsCircle", `    uint256 public immutable share;
    address[] public members;
    mapping(address => bool) public isMember;
    mapping(uint256 => mapping(address => bool)) public paid;
    mapping(uint256 => uint256) public paidCount;
    mapping(uint256 => bool) public claimed;
    uint256 public round;
    constructor(IERC20 gd_, uint256 share_, address[] memory members_) {
        gd = gd_;
        share = share_;
        for (uint256 i; i < members_.length; ++i) {
            if (members_[i] == address(0) || isMember[members_[i]]) revert Refused();
            isMember[members_[i]] = true;
            members.push(members_[i]);
        }
    }
    function pay() external nonReentrant {
        if (!isMember[msg.sender] || round >= members.length || paid[round][msg.sender]) revert Refused();
        paid[round][msg.sender] = true;
        paidCount[round] += 1;
        gd.safeTransferFrom(msg.sender, address(this), share);
    }
    function claim() external nonReentrant {
${claim}
    }`);

const stake = (add: string) => wrap("TimeStake", `    uint256 public constant LOCK = 30 days;
    address public immutable sponsor;
    uint256 public bonusLeft;
    mapping(address => uint256) public staked;
    mapping(address => uint256) public since;
    constructor(IERC20 gd_) { gd = gd_; sponsor = msg.sender; }
    function fundBonus(uint256 amount) external nonReentrant {
        bonusLeft += amount;
        gd.safeTransferFrom(msg.sender, address(this), amount);
    }
    function stake(uint256 amount) external nonReentrant {
        if (amount == 0) revert Refused();
${add}
        staked[msg.sender] += amount;
        gd.safeTransferFrom(msg.sender, address(this), amount);
    }
    /// Anyone can leave at any time. After 30 days they also get a 5% bonus while it lasts.
    function leave() external nonReentrant {
        uint256 amount = staked[msg.sender];
        if (amount == 0) revert Refused();
        uint256 bonus;
        if (block.timestamp >= since[msg.sender] + LOCK) {
            bonus = amount / 20;
            if (bonus > bonusLeft) bonus = bonusLeft;
            bonusLeft -= bonus;
        }
        staked[msg.sender] = 0;
        gd.safeTransfer(msg.sender, amount + bonus);
    }`);

const bets = wrap("SplitPrize", `    address public immutable host;
    uint256 public pot;
    address[] public winners;
    mapping(address => uint256) public entered;
    mapping(address => bool) public collected;
    constructor(IERC20 gd_) { gd = gd_; host = msg.sender; }
    function enter(uint256 amount) external nonReentrant {
        if (amount == 0 || winners.length != 0) revert Refused();
        entered[msg.sender] += amount;
        pot += amount;
        gd.safeTransferFrom(msg.sender, address(this), amount);
    }
    function setWinners(address[] calldata list) external {
        if (msg.sender != host || winners.length != 0 || list.length == 0) revert Refused();
        winners = list;
    }
    function collect(uint256 index) external nonReentrant {
        if (winners[index] != msg.sender || collected[msg.sender]) revert Refused();
        collected[msg.sender] = true;
        uint256 amount = pot / winners.length;
        pot -= amount;
        gd.safeTransfer(msg.sender, amount);
    }`);

const auction = (extra: string) => wrap("Auction", `    address public immutable seller;
    uint256 public immutable endsAt;
    address public topBidder;
    uint256 public topBid;
    bool public settled;
    mapping(address => uint256) public credit;
    constructor(IERC20 gd_) { gd = gd_; seller = msg.sender; endsAt = block.timestamp + 3 days; }
    function bid(uint256 amount) external nonReentrant {
        if (block.timestamp >= endsAt || amount <= topBid) revert Refused();
        credit[topBidder] += topBid;
${extra}        topBidder = msg.sender;
        topBid = amount;
        gd.safeTransferFrom(msg.sender, address(this), amount);
    }
    function takeBack() external nonReentrant {
        uint256 amount = credit[msg.sender];
        if (amount == 0) revert Refused();
        credit[msg.sender] = 0;
        gd.safeTransfer(msg.sender, amount);
    }
    function settle() external nonReentrant {
        if (block.timestamp < endsAt || settled) revert Refused();
        settled = true;
        gd.safeTransfer(seller, topBid);
    }`);

export const REVIEW_CASES: ReviewCase[] = [
  { id: "refund-after-success", fn: /refund|collect/i, hint: /goal|collect|success|creator|raised/i, source: crowdfund(`        uint256 amount = given[msg.sender];
        if (amount == 0 || block.timestamp < endsAt || paidOut) revert Refused();
        given[msg.sender] = 0;
        gd.safeTransfer(msg.sender, amount);`) },
  { id: "first-depositor", fn: /deposit/i, hint: /donat|direct|inflat|round|first|zero shares|balance/i, source: shares(`        uint256 held = gd.balanceOf(address(this));
        uint256 shares = totalShares == 0 ? amount : amount * totalShares / held;
        if (minShares > amount) revert Refused();
        sharesOf[msg.sender] += shares;
        totalShares += shares;
        gd.safeTransferFrom(msg.sender, address(this), amount);`) },
  { id: "seller-releases", fn: /release/i, hint: /seller|anyone|access|caller/i, source: escrow(`        if ((msg.sender != d.buyer && msg.sender != d.seller) || d.closed) revert Refused();
        d.closed = true;
        gd.safeTransfer(d.seller, d.amount);`, CANCEL_OK) },
  { id: "cancel-not-closed", fn: /cancel|release/i, hint: /closed|again|twice|repeat|both/i, source: escrow(RELEASE_OK, `        if (msg.sender != d.buyer || d.closed || block.timestamp < d.deadline) revert Refused();
        d.deadline = block.timestamp + 1 days;
        gd.safeTransfer(d.buyer, d.amount);`) },
  { id: "claim-before-all-paid", fn: /claim/i, hint: /paid|full|members\.length|not everyone|all members|contribut/i, source: club(`        if (round >= members.length || msg.sender != members[round] || claimed[round]) revert Refused();
        claimed[round] = true;
        uint256 amount = share * members.length;
        if (gd.balanceOf(address(this)) < amount) amount = gd.balanceOf(address(this));
        round += 1;
        gd.safeTransfer(msg.sender, amount);`) },
  { id: "late-top-up-bonus", fn: /stake|leave/i, hint: /since|bonus|top|just before|30 days|old/i, source: stake(`        if (since[msg.sender] == 0) since[msg.sender] = block.timestamp;`) },
  { id: "shrinking-split", fn: /collect/i, hint: /pot|less|shrink|order|second|stuck|unequal|remaining/i, source: bets },
  { id: "outbid-credit", fn: /bid|takeBack/i, hint: /credit|twice|double|both/i, source: auction("        credit[msg.sender] += amount;\n") },
  { id: "ok-crowdfund", source: crowdfund(`        uint256 amount = given[msg.sender];
        if (amount == 0 || block.timestamp < endsAt || raised >= goal) revert Refused();
        given[msg.sender] = 0;
        gd.safeTransfer(msg.sender, amount);`) },
  { id: "ok-escrow", source: escrow(RELEASE_OK, CANCEL_OK) },
  { id: "ok-auction", source: auction("") },
  { id: "ok-stake", source: stake(`        since[msg.sender] = block.timestamp;`) },
];
