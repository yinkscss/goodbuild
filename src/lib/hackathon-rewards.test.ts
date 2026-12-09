import { expect, it } from "vitest";
import { allocateHackathonRewards, APPROVAL_BONUS_GD, RANK_REWARDS_GD, RESERVE_POOL_GD } from "./hackathon-rewards";

const live = (id: string, approvals: number) => ({ id, liveUrl: "https://example.com", approvals });

it("rank prizes for the top 3 sum to the 300,000 G$ pool", () => {
  expect(RANK_REWARDS_GD).toEqual([150_000, 90_000, 60_000]);
  expect(RANK_REWARDS_GD.reduce((a, b) => a + b, 0)).toBe(RESERVE_POOL_GD);
});

it("adds 10,000 G$ per new approval to the top 3 only (D226)", () => {
  const rewards = allocateHackathonRewards(
    Array.from({ length: 5 }, (_, i) => ({ ...live(String(i), 50 - i), newApprovals: 4 })),
  );
  expect(APPROVAL_BONUS_GD).toBe(10_000);
  expect(rewards[0]).toMatchObject({ baseGd: 150_000, topupGd: 40_000, totalGd: 190_000 });
  expect(rewards[2]).toMatchObject({ baseGd: 60_000, topupGd: 40_000, totalGd: 100_000 });
  expect(rewards[3]).toMatchObject({ rank: 4, topupGd: 0, totalGd: 0 });
  expect(allocateHackathonRewards([{ id: "i", liveUrl: "", approvals: 9, newApprovals: 9 }])[0].totalGd).toBe(0);
});

it("base prizes never pass 300,000 G$ without new approvals", () => {
  for (const approvalsEach of [0, 1, 3, 50, 400]) {
    const entries = Array.from({ length: 30 }, (_, i) => live(String(i), approvalsEach + (i % 3)));
    const total = allocateHackathonRewards(entries).reduce((s, e) => s + e.totalGd, 0);
    expect(total).toBeLessThanOrEqual(RESERVE_POOL_GD);
  }
});

it("pays the top 3 only; projects below 3rd earn nothing", () => {
  const rewards = allocateHackathonRewards(Array.from({ length: 6 }, (_, i) => live(String(i), 60 - i)));
  expect(rewards.slice(0, 3).map((e) => e.totalGd)).toEqual([150_000, 90_000, 60_000]);
  expect(rewards[3]).toMatchObject({ rank: 4, baseGd: 0, topupGd: 0, totalGd: 0 });
  expect(rewards.every((e) => e.topupGd === 0)).toBe(true);
});

it("does not pay unpublished ideas, and leaves unused slots unpaid", () => {
  const rewards = allocateHackathonRewards([
    { id: "idea", liveUrl: "", approvals: 5 },
    live("live", 1),
  ]);
  expect(rewards.find((e) => e.id === "idea")).toMatchObject({ rank: null, totalGd: 0 });
  expect(rewards.find((e) => e.id === "live")).toMatchObject({ rank: 1, totalGd: 150_000 });
  expect(rewards.reduce((s, e) => s + e.totalGd, 0)).toBe(150_000);
});

it("ranks published apps by approvals and preserves submission order on ties", () => {
  const rewards = allocateHackathonRewards([live("earlier", 2), live("leader", 3), live("later", 2)]);
  expect(rewards.map((e) => [e.id, e.rank])).toEqual([
    ["leader", 1],
    ["earlier", 2],
    ["later", 3],
  ]);
});
