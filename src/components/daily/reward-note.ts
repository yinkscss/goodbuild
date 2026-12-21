/**
 * What the reward screen says about today's G$ when it isn't confirmed yet (D224). Each payout status, and each
 * reason a payout was held, gets its own plain line, so people aren't told rewards are "paused" when their G$ is
 * only on its way or waiting for a top-up.
 */
export type RewardLike = { status: string; reason?: string };

export function rewardNote(reward: RewardLike): string {
  if (reward.status === "signed") return "Your G$ is on its way. It can take a few minutes to arrive.";
  if (reward.status === "needs_review") return "Your G$ is being checked by our team. It will be sent after that.";
  if (reward.status === "skipped") {
    // D256: a build outside 1:00 to 2:30 p.m. Lagos still counts; ₦100 rides on the next in-window reward.
    if (reward.reason === "outside_window") return "You built outside the reward window, so ₦100 is added to your next full reward (finish between 1:00 and 2:30 p.m.).";
    if (reward.reason === "wallet_low" || reward.reason === "day_cap") return "Your G$ is saved and will be sent after the rewards wallet is topped up.";
    if (reward.reason === "covered_by_ubi") return "Your daily GoodDollar claim already covers today's reward.";
  }
  return "G$ rewards are paused right now.";
}
