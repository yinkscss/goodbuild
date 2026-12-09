/**
 * Hackathon rewards (D226, replaces D130's split): a fixed 300,000 G$ prize pool paid only to the
 * top 3 published projects by verified approvals. On top of that, each of the top 3 earns 10,000 G$
 * for every approval received from BONUS_FROM on (uncapped). Projects below 3rd earn nothing.
 * Ranking uses all approvals. Estimates until the close.
 */
export const RESERVE_POOL_GD = 300_000;
export const APPROVAL_BONUS_GD = 10_000;
/** Approvals received at or after this moment earn the bonus (D226; 9 Dec 2026, 10:40 WAT). */
export const BONUS_FROM = "2026-12-09T09:40:00Z";

/** Prize for rank 1 to 3. Sums to RESERVE_POOL_GD. */
export const RANK_REWARDS_GD: readonly number[] = [150_000, 90_000, 60_000];
export const REWARD_SLOTS = RANK_REWARDS_GD.length;

/** Input ties keep the server's submission-time/id order. Ideas never occupy reward slots. */
export function allocateHackathonRewards<
  T extends { liveUrl: string; approvals: number; /** Approvals since BONUS_FROM. */ newApprovals?: number },
>(entries: T[]) {
  const ranked = [...entries].sort(
    (a, b) =>
      Number(Boolean(b.liveUrl)) - Number(Boolean(a.liveUrl)) ||
      b.approvals - a.approvals,
  );
  let rank = 0;
  return ranked.map((entry) => {
    const position = entry.liveUrl ? ++rank : null;
    const baseGd =
      position !== null && position <= REWARD_SLOTS
        ? RANK_REWARDS_GD[position - 1]
        : 0;
    const topupGd = baseGd > 0 ? (entry.newApprovals ?? 0) * APPROVAL_BONUS_GD : 0;
    return {
      ...entry,
      rank: position,
      baseGd,
      topupGd,
      totalGd: baseGd + topupGd,
    };
  });
}
