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
    // D258: a build outside 1:00 to 2:30 p.m. Lagos still counts; ₦100 rides on the next in-window reward.
    // D259: a Grow day counts for the streak; its G$ waits for the builder's verified friends.
    // D261: a day paid from the reward bank.
    if (reward.reason === "bank_pending") return "You're in today's reward bank. Your equal share is sent to your wallet soon after 2:30 p.m.";
    if (reward.reason === "bank_share") return "Your share of today's reward bank is on its way.";
    if (reward.reason === "bank_late") return "You built in time. Your share is saved and will be sent soon.";
    if (reward.reason === "bank_closed") return "Your streak counts. For a share of the reward bank, finish between 1:00 and 2:30 p.m. Nigeria time.";
    if (reward.reason === "bank_empty") return "Your streak counts. There was no reward bank today.";
    if (reward.reason === "waiting_friends") return "Today counts. Your G$ for this Grow day is paid once enough verified friends join your apps.";
    if (reward.reason === "outside_window") return "You built outside the reward window, so ₦100 is added to your next full reward (finish between 1:00 and 2:30 p.m.).";
    if (reward.reason === "wallet_low" || reward.reason === "day_cap") return "Your G$ is saved and will be sent after the rewards wallet is topped up.";
    if (reward.reason === "covered_by_ubi") return "Your daily GoodDollar claim already covers today's reward.";
  }
  return "G$ rewards are paused right now.";
}
