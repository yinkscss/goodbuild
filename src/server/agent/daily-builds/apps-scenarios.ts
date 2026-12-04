import { encodeFunctionData, keccak256, parseAbi, toBytes, zeroAddress, type Address } from "viem";
import { expect } from "vitest";

import { appChain, GUEST, MEMBER, THIRD, UNIT } from "./apps-fixture";

type Chain = Awaited<ReturnType<typeof appChain>>;
type Scenario = (chain: Chain) => Promise<void>;

export const scenarios: Record<string, Scenario> = {
  "tip-jar": async (c) => {
    await c.approve(BigInt(80) * UNIT, GUEST);
    await c.write("leaveTip", [BigInt(80) * UNIT, "Thanks for the past questions"], GUEST);
    const [metrics, rows] = await c.read("dashboard", [MEMBER]) as [bigint[], { title: string }[]];
    expect(metrics.slice(0, 3)).toEqual([BigInt(80) * UNIT, BigInt(1), BigInt(80) * UNIT]);
    expect(rows[0].title).toContain("past questions");
    await expect(c.write("collectTips", [], GUEST)).rejects.toThrow();
    const before = await c.balance(MEMBER);
    await c.write("collectTips");
    expect(await c.balance(MEMBER)).toBe(before + BigInt(80) * UNIT);
    await expect(c.write("collectTips")).rejects.toThrow();
  },
  "event-tickets": async (c) => {
    await c.approve(BigInt(600) * UNIT, GUEST);
    await c.write("mint", [], GUEST);
    expect(await c.read("credentialOf", [GUEST])).toBe(BigInt(1));
    await expect(c.write("mint", [], GUEST)).rejects.toThrow();
    await expect(c.write("checkIn", [BigInt(1), GUEST], THIRD)).rejects.toThrow();
    await expect(c.write("checkIn", [BigInt(1), THIRD])).rejects.toThrow();
    await c.write("checkIn", [BigInt(1), GUEST]);
    expect(await c.read("admissions")).toBe(BigInt(1));
    await expect(c.write("checkIn", [BigInt(1), GUEST])).rejects.toThrow();
  },
  "savings-circle": async (c) => {
    const wallets = [MEMBER, GUEST, THIRD];
    for (const wallet of wallets) {
      await c.write("join", [], wallet);
      await c.approve(BigInt(600) * UNIT, wallet);
    }
    await expect(c.write("putIn", [], zeroAddress)).rejects.toThrow();
    for (const recipient of wallets.slice(0, 2)) {
      for (const wallet of wallets) await c.write("putIn", [], wallet);
      await expect(c.write("putIn", [], recipient)).rejects.toThrow();
      const before = await c.balance(recipient);
      await c.write("settle", [], THIRD);
      expect(await c.balance(recipient)).toBe(before + BigInt(600) * UNIT);
    }
    await c.write("putIn", [], GUEST);
    await expect(c.write("settle")).rejects.toThrow();
    c.advance(BigInt(7) * BigInt(86400));
    await c.write("settle");
    const beforeRefund = await c.balance(GUEST);
    await c.write("reclaim", [], GUEST);
    expect(await c.balance(GUEST)).toBe(beforeRefund + BigInt(200) * UNIT);
    await expect(c.write("reclaim", [], GUEST)).rejects.toThrow();
  },
  crowdfund: async (c) => {
    const before = await c.balance(GUEST);
    await c.approve(BigInt(500) * UNIT, GUEST);
    await c.write("pledge", [BigInt(500) * UNIT], GUEST);
    await expect(c.write("claimRefund", [], GUEST)).rejects.toThrow();
    c.advance(BigInt(14) * BigInt(86400));
    await expect(c.write("collectFund")).rejects.toThrow();
    await c.write("claimRefund", [], GUEST);
    expect(await c.balance(GUEST)).toBe(before);
    await expect(c.write("claimRefund", [], GUEST)).rejects.toThrow();
  },
  "member-badges": async (c) => {
    await expect(c.write("mint", [], GUEST)).rejects.toThrow();
    await expect(c.write("approveReporter", [GUEST], THIRD)).rejects.toThrow();
    await c.write("approveReporter", [GUEST]);
    await c.write("mint", [], GUEST);
    expect(await c.read("ownerOf", [BigInt(1)])).toBe(GUEST);
    expect(await c.read("tokenURI", [BigInt(1)])).toMatch(/^data:application\/json/);
    await expect(c.write("transferFrom", [GUEST, THIRD, BigInt(1)], GUEST)).rejects.toThrow();
  },
  "bounty-board": async (c) => {
    await c.approve(BigInt(250) * UNIT);
    await c.write("postTask", ["Design the seminar flyer", BigInt(250) * UNIT]);
    await c.write("submitWork", [BigInt(1), "Flyer draft is ready"], GUEST);
    expect(await c.read("submission", [BigInt(1), GUEST])).toBe("Flyer draft is ready");
    await expect(c.write("approveWork", [BigInt(1), GUEST], THIRD)).rejects.toThrow();
    const before = await c.balance(GUEST);
    await c.write("approveWork", [BigInt(1), GUEST]);
    expect(await c.balance(GUEST)).toBe(before + BigInt(250) * UNIT);
    await expect(c.write("approveWork", [BigInt(1), GUEST])).rejects.toThrow();
  },
  raffle: async (c) => {
    await c.write("mint", [], GUEST);
    await c.write("mint", [], THIRD);
    await expect(c.write("reveal")).rejects.toThrow();
    const drawBlock = await c.read("drawBlock") as bigint;
    c.advance(BigInt(60), drawBlock - c.block() + BigInt(1));
    await expect(c.write("mint")).rejects.toThrow();
    await c.write("reveal");
    expect([BigInt(1), BigInt(2)]).toContain(await c.read("winningSlip"));
    await expect(c.write("reveal", [], GUEST)).rejects.toThrow();
  },
  marketplace: async (c) => {
    await c.write("listItem", ["Used lab coat", BigInt(120) * UNIT]);
    await c.approve(BigInt(120) * UNIT, GUEST);
    await expect(c.write("buy", [BigInt(1), BigInt(100) * UNIT], GUEST)).rejects.toThrow();
    const before = await c.balance(MEMBER);
    await c.write("buy", [BigInt(1), BigInt(120) * UNIT], GUEST);
    expect(await c.balance(MEMBER)).toBe(before + BigInt(120) * UNIT);
    expect(await c.read("sold")).toBe(BigInt(1));
    await expect(c.write("buy", [BigInt(1), BigInt(120) * UNIT], GUEST)).rejects.toThrow();
  },
  "escrow-deal": async (c) => {
    await c.approve(BigInt(250) * UNIT);
    await c.write("createDeal", [GUEST, zeroAddress, BigInt(125) * UNIT, c.time() + BigInt(604800)]);
    await expect(c.write("release", [BigInt(1)], THIRD)).rejects.toThrow();
    const before = await c.balance(GUEST);
    await c.write("release", [BigInt(1)]);
    expect(await c.balance(GUEST)).toBe(before + BigInt(125) * UNIT);
    await expect(c.write("release", [BigInt(1)])).rejects.toThrow();
    await c.write("createDeal", [GUEST, zeroAddress, BigInt(125) * UNIT, c.time() + BigInt(604800)]);
    await expect(c.write("refund", [BigInt(2)])).rejects.toThrow();
    c.advance(BigInt(604801));
    const funded = await c.balance(MEMBER);
    await c.write("refund", [BigInt(2)]);
    expect(await c.balance(MEMBER)).toBe(funded + BigInt(125) * UNIT);
  },
  "club-treasury": async (c) => {
    const votes = {
      address: await c.read("token") as Address,
      abi: parseAbi(["function delegate(address)", "function transfer(address,uint256) returns (bool)"]),
    };
    await c.approve(BigInt(600) * UNIT);
    await c.write("fundTreasury", [BigInt(600) * UNIT]);
    await expect(c.write("pay", [GUEST, BigInt(150) * UNIT])).rejects.toThrow();
    await expect(c.write("requestSpend", [GUEST, BigInt(150) * UNIT, "Projector hire"], GUEST)).rejects.toThrow();
    await c.call(votes, "delegate", [MEMBER]);
    c.advance(BigInt(2));
    await c.write("requestSpend", [GUEST, BigInt(150) * UNIT, "Projector hire"]);
    await expect(c.write("voteOn", [BigInt(1), 1])).rejects.toThrow();
    c.advance(BigInt(62));
    await c.call(votes, "transfer", [THIRD, BigInt(25) * UNIT]);
    await c.call(votes, "delegate", [THIRD], THIRD);
    await c.write("voteOn", [BigInt(1), 0], THIRD);
    await c.write("voteOn", [BigInt(1), 1]);
    await expect(c.write("voteOn", [BigInt(1), 1])).rejects.toThrow();
    const proposal = await c.read("hashProposal", [
      [c.main.address], [BigInt(0)], [encodePayment(c, GUEST, BigInt(150) * UNIT)], purposeHash,
    ]);
    expect(await c.read("proposalVotes", [proposal])).toEqual([BigInt(0), BigInt(100) * UNIT, BigInt(0)]);
    c.advance(BigInt(3) * BigInt(86400) + BigInt(1));
    const before = await c.balance(GUEST);
    await c.write("executeSpend", [BigInt(1)], THIRD);
    expect(await c.balance(GUEST)).toBe(before + BigInt(150) * UNIT);
    await expect(c.write("executeSpend", [BigInt(1)])).rejects.toThrow();
  },
  "membership-pass": async (c) => {
    await c.approve(BigInt(900) * UNIT, GUEST);
    await expect(c.write("renew", [], GUEST)).rejects.toThrow();
    await c.write("mint", [], GUEST);
    const first = await c.read("expires", [GUEST]) as bigint;
    const before = await c.balance(MEMBER);
    await c.write("renew", [], GUEST);
    expect(await c.read("expires", [GUEST])).toBe(first + BigInt(30) * BigInt(86400));
    expect(await c.balance(MEMBER)).toBe(before + BigInt(450) * UNIT);
    c.advance(BigInt(61) * BigInt(86400));
    await c.approve(BigInt(450) * UNIT, GUEST);
    await c.write("renew", [], GUEST);
    expect(await c.read("expires", [GUEST])).toBe(c.time() + BigInt(30) * BigInt(86400));
  },
  staking: async (c) => {
    await c.approve(BigInt(12_000) * UNIT);
    await c.write("startRewards", [BigInt(12_000) * UNIT]);
    await c.approve(BigInt(100) * UNIT, GUEST);
    await c.write("lockStake", [BigInt(100) * UNIT], GUEST);
    await expect(c.write("withdrawStake", [], GUEST)).rejects.toThrow();
    c.advance(BigInt(86400));
    const beforeClaim = await c.balance(GUEST);
    await c.write("collectRewards", [], GUEST);
    expect(await c.balance(GUEST)).toBeGreaterThan(beforeClaim);
    c.advance(BigInt(6) * BigInt(86400));
    const beforeExit = await c.balance(GUEST);
    await c.write("withdrawStake", [], GUEST);
    expect(await c.balance(GUEST)).toBeGreaterThan(beforeExit + BigInt(100) * UNIT);
  },
  "community-vote": async (c) => {
    await c.write("putMotion", ["Open the library until 9 pm"], GUEST);
    await c.write("vote", [BigInt(1), 0], MEMBER);
    await c.write("vote", [BigInt(1), 1], GUEST);
    await expect(c.write("vote", [BigInt(1), 1], MEMBER)).rejects.toThrow();
    expect(await c.read("results", [BigInt(1)])).toEqual([BigInt(1), BigInt(1), BigInt(0)]);
    c.advance(BigInt(3) * BigInt(86400));
    await expect(c.write("vote", [BigInt(1), 2], THIRD)).rejects.toThrow();
  },
  "class-poll": async (c) => {
    const target = {
      address: await c.read("ballot") as Address,
      abi: parseAbi(["function vote(uint256,uint8)", "function results(uint256) view returns (uint256[])"]),
    };
    await c.call(target, "vote", [BigInt(1), 0], GUEST);
    await expect(c.call(target, "vote", [BigInt(1), 1], GUEST)).rejects.toThrow();
    expect(await c.readTarget(target, "results", [BigInt(1)])).toEqual([BigInt(1), BigInt(0), BigInt(0)]);
  },
};

const purposeHash = keccak256(toBytes("Projector hire"));
function encodePayment(c: Chain, recipient: Address, amount: bigint) {
  return encodeFunctionData({ abi: c.main.abi, functionName: "pay", args: [recipient, amount] });
}
