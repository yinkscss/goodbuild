import { expect, it } from "vitest";
import { buildLadder, leagueFor } from "./hackathon-ladder";

const live = (id: string, approvals: number) => ({ id, liveUrl: "https://example.com", approvals });
const many = (n: number) => Array.from({ length: n }, (_, i) => live(`p${i}`, 100 - i));

it("assigns leagues by approvals", () => {
  expect([4, 5, 14, 15, 29, 30].map(leagueFor)).toEqual([null, "Bronze", "Bronze", "Silver", "Silver", "Gold"]);
});

it("ranks only published projects and marks the top 3 as the prize zone (D226)", () => {
  const { rows } = buildLadder([...many(22), { id: "idea", liveUrl: "", approvals: 500 }]);
  expect(rows).toHaveLength(22);
  expect(rows.some((r) => r.entry.id === "idea")).toBe(false);
  expect(rows[2].inPrizeZone).toBe(true);
  expect(rows[3].inPrizeZone).toBe(false);
  expect(rows.slice(3).every((r) => r.entry.totalGd === 0)).toBe(true);
});

it("counts how many approvals a project outside the zone needs, counting ties", () => {
  const entries = many(4); // p3 has 97 approvals; p2 holds rank 3 with 98 and was submitted earlier
  const { mine, gapToPrizeZone } = buildLadder(entries, "p3");
  expect(mine?.entry.rank).toBe(4);
  expect(gapToPrizeZone).toBe(2); // 98 only ties p2, who wins ties by submitting earlier, so 99 is needed
});

it("reports 0 when already in the zone and null without a project", () => {
  expect(buildLadder(many(5), "p1").gapToPrizeZone).toBe(0);
  expect(buildLadder(many(5)).gapToPrizeZone).toBeNull();
  expect(buildLadder(many(5), "nobody").mine).toBeNull();
});

it("works out places moved from the previous snapshot, and treats a missing one as no move", () => {
  const entries = [
    { ...live("climber", 50), prevRank: 3 },
    { ...live("slider", 40), prevRank: 1 },
    { ...live("steady", 30), prevRank: 3 },
    live("fresh", 10),
  ];
  const { rows } = buildLadder(entries);
  const moved = Object.fromEntries(rows.map((r) => [r.entry.id, r.moved]));
  expect(moved).toEqual({ climber: 2, slider: -1, steady: 0, fresh: 0 });
  expect(buildLadder([{ ...live("x", 3), stars: [1, 3] }]).rows[0].stars).toEqual([1, 3]);
});

it("uses a smaller zone for the FUTMinna shortlist (D160)", () => {
  const entries = Array.from({ length: 7 }, (_, i) => ({ id: `e${i}`, liveUrl: "https://x.example", approvals: 10 - i }));
  const { rows, mine, gapToPrizeZone } = buildLadder(entries, "e6", 5);
  expect(rows.filter((r) => r.inPrizeZone).map((r) => r.entry.id)).toEqual(["e0", "e1", "e2", "e3", "e4"]);
  expect(mine?.inPrizeZone).toBe(false);
  // e4 has 6 approvals and e6 has 4: 2 more ties e4, and the earlier submission keeps the place, so 3.
  expect(gapToPrizeZone).toBe(3);
});
