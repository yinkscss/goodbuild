// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { Address, PublicClient } from "viem";

vi.mock("server-only", () => ({}));

import fixture from "../../../test/fixtures/flowstate-runtime.json";
import { GOODBUILDIT_RECIPIENT } from "@/lib/flowstate/config";
import { GOODCASH_RECIPIENT, goodcashRecipient, planDailyVote, planReallocation } from "./reallocate";

const wallet = "0x1111111111111111111111111111111111111111" as Address;
const GOODCASH = "0xafdeebb89cda1669361117ea2eae3411f1228cb6" as Address;
const OTHER = "0x2222222222222222222222222222222222222222" as Address;
const OTHER2 = "0x3333333333333333333333333333333333333333" as Address;
const gbi = GOODBUILDIT_RECIPIENT as Address;
const n = (x: number) => BigInt(x);

describe("planReallocation", () => {
  it("moves every point 50/50 and zeroes other projects, decreases first", () => {
    const plan = planReallocation({
      power: n(10),
      goodcash: GOODCASH,
      maxSpread: 0,
      current: [
        { recipient: gbi, amount: n(2) },
        { recipient: OTHER, amount: n(5) },
        { recipient: OTHER2, amount: n(1) },
      ],
    });
    expect(plan.target.map((t) => [t.recipient.toLowerCase(), t.amount])).toEqual([
      [gbi, n(5)],
      [GOODCASH, n(5)],
      [OTHER.toLowerCase(), n(0)],
      [OTHER2.toLowerCase(), n(0)],
    ]);
    // Zeroing entries come before the ones that raise a total, so the running sum never passes the power.
    expect(plan.votes.map((v) => v.amount)).toEqual([n(0), n(0), n(5), n(5)]);
    expect(plan.votes.slice(0, 2).map((v) => v.recipient.toLowerCase())).toEqual([OTHER.toLowerCase(), OTHER2.toLowerCase()]);
    expect(plan.unchanged).toBe(false);
    // 3 of them are 2 + 5 + 1 = 8 held, 2 left; all 10 are placed after.
    expect(plan.target.reduce((s, t) => s + t.amount, n(0))).toBe(n(10));
  });

  it("gives GoodCash the rounded-down half of an odd total", () => {
    const plan = planReallocation({ power: n(7), goodcash: GOODCASH, maxSpread: 0, current: [] });
    expect(plan.target.map((t) => t.amount)).toEqual([n(4), n(3)]);
  });

  it("sends nothing when the ballot already matches", () => {
    const plan = planReallocation({ power: n(10), goodcash: GOODCASH, maxSpread: 2, current: [{ recipient: GOODCASH.toUpperCase().replace("0X", "0x") as Address, amount: n(5) }, { recipient: gbi, amount: n(5) }] });
    expect(plan.unchanged).toBe(true);
    expect(plan.votes).toEqual([]);
  });

  it("goes 100% to GoodBuildIt with no GoodCash, and takes back GoodCash's old points", () => {
    const plan = planReallocation({ power: n(10), goodcash: null, maxSpread: 0, current: [{ recipient: GOODCASH, amount: n(4) }, { recipient: gbi, amount: n(1) }] });
    expect(plan.target.map((t) => t.amount)).toEqual([n(10), n(0)]);
    expect(plan.votes.map((v) => v.amount)).toEqual([n(0), n(10)]);
  });

  it("goes 100% to GoodBuildIt when the council allows only one project, or there is one point", () => {
    expect(planReallocation({ power: n(10), goodcash: GOODCASH, maxSpread: 1, current: [] }).target).toHaveLength(1);
    expect(planReallocation({ power: n(1), goodcash: GOODCASH, maxSpread: 0, current: [] }).target).toHaveLength(1);
  });
});

describe("goodcashRecipient", () => {
  it("is off by default (D233): the streak vote goes 100% to GoodBuildIt, even with a recipient address set", () => {
    expect(goodcashRecipient({})).toBeNull();
    expect(goodcashRecipient({ FLOWSTATE_GOODCASH_RECIPIENT: GOODCASH })).toBeNull();
  });
  it("with the split on, uses the built-in address and is null for an invalid override", () => {
    const on = { DAILY_VOTE_SPLIT_GOODCASH: "on" };
    expect(goodcashRecipient(on)).toBe(GOODCASH_RECIPIENT);
    expect(goodcashRecipient({ ...on, FLOWSTATE_GOODCASH_RECIPIENT: "not an address" })).toBeNull();
    expect(goodcashRecipient({ ...on, FLOWSTATE_GOODCASH_RECIPIENT: GOODCASH })).toBe(GOODCASH);
  });
});

function client(opts: { power: number; votes: Array<[Address, number]>; goodcashActive: boolean; simulate?: () => Promise<unknown> }) {
  return {
    getCode: vi.fn(async () => fixture.runtime),
    readContract: vi.fn(async (args: { functionName: string; args?: readonly unknown[] }) => {
      switch (args.functionName) {
        case "getWhitelistedRoot":
          return wallet;
        case "recipients": {
          const who = String(args.args?.[0]).toLowerCase();
          return (who === GOODCASH || who === GOODCASH_RECIPIENT) && !opts.goodcashActive ? ["0x0000000000000000000000000000000000000000", n(0)] : [args.args?.[0], n(1)];
        }
        case "voters":
          return [wallet, n(opts.power)];
        case "maxVotingSpread":
          return 0;
        case "getVotes":
          return opts.votes.map(([recipient, amount]) => ({ recipient, amount: n(amount) }));
        default:
          return 0;
      }
    }),
    simulateContract: vi.fn(opts.simulate ?? (async () => ({}))),
    estimateContractGas: vi.fn(async () => n(100_000)),
  } as unknown as PublicClient & { simulateContract: ReturnType<typeof vi.fn> };
}

describe("planDailyVote", () => {
  it("reads the wallet's state and plans 50/50 including points on other projects", async () => {
    const c = client({ power: 10, votes: [[gbi, 2], [OTHER, 6]], goodcashActive: true });
    const plan = await planDailyVote(c, wallet, { DAILY_VOTE_SPLIT_GOODCASH: "on", FLOWSTATE_GOODCASH_RECIPIENT: GOODCASH });
    expect(plan.status).toBe("ready");
    if (plan.status !== "ready") return;
    expect(plan.votes.map((v) => [v.recipient.toLowerCase(), v.amount])).toEqual([[OTHER.toLowerCase(), n(0)], [gbi, n(5)], [GOODCASH, n(5)]]);
    expect(c.simulateContract).toHaveBeenCalledTimes(1);
  });

  it("with GoodCash unset but not active on the council it plans 100% GoodBuildIt", async () => {
    const c = client({ power: 10, votes: [[OTHER, 6]], goodcashActive: false });
    const plan = await planDailyVote(c, wallet, {});
    if (plan.status !== "ready") throw new Error(plan.status);
    expect(plan.goodcash).toBeNull();
    expect(plan.votes.map((v) => [v.recipient.toLowerCase(), v.amount])).toEqual([[OTHER.toLowerCase(), n(0)], [gbi, n(10)]]);
  });

  it("with a GoodCash address the council doesn't list as active it plans 100% GoodBuildIt", async () => {
    const c = client({ power: 10, votes: [], goodcashActive: false });
    const plan = await planDailyVote(c, wallet, { DAILY_VOTE_SPLIT_GOODCASH: "on", FLOWSTATE_GOODCASH_RECIPIENT: GOODCASH });
    if (plan.status !== "ready") throw new Error(plan.status);
    expect(plan.goodcash).toBeNull();
    expect(plan.votes).toEqual([{ recipient: gbi, amount: n(10) }]);
  });

  it("by default (D233) moves every point to GoodBuildIt, other projects and GoodCash to zero", async () => {
    const plan = await planDailyVote(client({ power: 10, votes: [[GOODCASH, 5], [gbi, 2]], goodcashActive: true }), wallet, { FLOWSTATE_GOODCASH_RECIPIENT: GOODCASH });
    expect(plan.status).toBe("ready");
    if (plan.status !== "ready") return;
    expect(plan.goodcash).toBeNull();
    expect(plan.target.map((t) => [t.recipient.toLowerCase(), t.amount])).toEqual([[gbi.toLowerCase(), BigInt(10)], [GOODCASH.toLowerCase(), BigInt(0)]]);
  });

  it("does nothing when the ballot already matches, or the person has no voting rights", async () => {
    const same = await planDailyVote(client({ power: 10, votes: [[gbi, 5], [GOODCASH, 5]], goodcashActive: true }), wallet, { DAILY_VOTE_SPLIT_GOODCASH: "on", FLOWSTATE_GOODCASH_RECIPIENT: GOODCASH });
    expect(same.status).toBe("noop");
    const none = await planDailyVote(client({ power: 0, votes: [], goodcashActive: true }), wallet, {});
    expect(none).toMatchObject({ status: "skipped", reason: "not_registered" });
  });

  it("skips (no transaction) when the contract refuses the vote", async () => {
    const c = client({ power: 10, votes: [[OTHER, 6]], goodcashActive: true, simulate: async () => { throw new Error("reverted"); } });
    expect(await planDailyVote(c, wallet, {})).toMatchObject({ status: "skipped", reason: expect.stringContaining("simulation_refused") });
  });
});
