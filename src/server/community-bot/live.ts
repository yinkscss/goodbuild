/**
 * Live facts the bot reads before answering (D249), so numbers that change are never frozen into the notes.
 * Read-only: the bot never holds a wallet key and never writes to the app's database.
 */
import { and, eq, like } from "drizzle-orm";
import { createPublicClient, formatEther, http, parseEther, type Address } from "viem";
import { celo } from "viem/chains";

import type { Db } from "@/server/db/client";
import { gasGrants } from "@/server/db/gas-grant-schema";
import { appSettings } from "@/server/db/settings-schema";
import { bonusOn, dailySettings } from "@/server/daily-build/rules";
import { referralPayPaused, referralPaySettings } from "@/server/ambassador/pay";
import { bonusNaira } from "@/server/daily-build/bonus";
import { GAS_DEPLOY_GRANTS_KEY } from "@/server/gas-grant/deploy-grant";
import { grantsEnabled } from "@/server/gas-grant/grant";

import { bankFacts, healthFact, WINDOW_FACT, type PayoutHealth } from "./rewards-check";

/** The gas wallet's public address (D157). Only its balance is read. */
export const GAS_WALLET: Address = (process.env.GAS_WALLET_ADDRESS as Address) || "0x26B0C612e2073c368557929861D1EB665c5924CB";

/** One top-up (to 0.3 CELO) plus its own fee: below this, nobody can be covered. */
export const EMPTY_BELOW = parseEther("0.35");

/** "unknown": the balance or the database couldn't be read. Never posted, never told to members as on. */
export type FeeState = "on" | "off" | "paused" | "empty" | "unknown";

export interface FeeStatus {
  state: FeeState;
  /** Whole CELO left in the gas wallet, or null when it couldn't be read. */
  celoLeft: number | null;
}

/** Pure: what free network fees look like for everyone right now. */
export function feeState(input: { switchOn: boolean; paused: boolean; balanceWei: bigint | null }): FeeState {
  if (!input.switchOn) return "off";
  if (input.paused) return "paused";
  if (input.balanceWei === null) return "unknown";
  if (input.balanceWei < EMPTY_BELOW) return "empty";
  return "on";
}

export interface LiveDeps {
  db: Db;
  balance: (address: Address) => Promise<bigint>;
  env?: Record<string, string | undefined>;
}

export function chainBalance(rpc = process.env.CELO_RPC_URL): LiveDeps["balance"] {
  const client = createPublicClient({ chain: celo, transport: http(rpc || undefined) });
  return (address) => client.getBalance({ address });
}

export async function readFeeStatus(deps: LiveDeps): Promise<FeeStatus> {
  const [switchOn, pausedRows, balanceWei] = await Promise.all([
    grantsEnabled(deps.db, GAS_DEPLOY_GRANTS_KEY),
    // A transfer re-sent three times without landing stops every grant until the owner looks (D236).
    deps.db.select({ id: gasGrants.id }).from(gasGrants).where(and(eq(gasGrants.status, "signed"), like(gasGrants.error, "%paused"))).limit(1),
    deps.balance(GAS_WALLET).catch(() => null),
  ]);
  return {
    state: feeState({ switchOn, paused: pausedRows.length > 0, balanceWei }),
    celoLeft: balanceWei === null ? null : Number(formatEther(balanceWei)),
  };
}

/** Plain words for the model and for the group post. Never the wallet balance: that is the owner's business. */
export function feeFact(s: FeeStatus): string | null {
  switch (s.state) {
    case "unknown":
      return null;
    case "on":
      return "LIVE: Free network fees are ON right now for verified people (each person up to 3 deploy top-ups a day, 10 if they have bought credits; personal counts reset at 1am Nigeria time).";
    case "off":
      return "LIVE: Free network fees are switched OFF right now for everyone. People need a little CELO in their own wallet to continue.";
    case "paused":
      return "LIVE: Free network fees are PAUSED right now because of a stuck transfer. The team has been told automatically. People can wait, or add a little CELO to their own wallet to continue now.";
    case "empty":
      return "LIVE: The free network fee fund is EMPTY right now, so free fees are not available. The team has been told and will refill it. People can wait, or add a little CELO to their own wallet to continue now.";
  }
}

export async function rewardsFacts(deps: LiveDeps & { health?: () => Promise<PayoutHealth> }): Promise<string> {
  const env = deps.env ?? process.env;
  const s = dailySettings(env);
  const [row] = await deps.db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, "daily_rewards")).limit(1);
  const on = row ? row.value === "on" : false;
  // D261: once the reward bank is on, its rules replace the fixed amounts and the ₦100s.
  const bank = await bankFacts(deps.db, s).catch(() => null);
  return [
    bank ?? `LIVE: 28-day build pays ₦${s.startNaira} of G$ on day 1, +₦${s.stepNaira} each next streak day, at most ₦${s.capNaira} a day.`,
    !bank && s.windowMinutes > 0 ? WINDOW_FACT : "",
    `LIVE: Bonuses: ${bonusOn("share_x", env) ? `post on X about your build ₦${bonusNaira("share_x", env)} a day` : "the X post bonus is PAUSED for now, posting pays nothing"}; ${bonusOn("hackathon_post", env) ? `adding a daily build to the hackathon ₦${bonusNaira("hackathon_post", env)} a day` : "the hackathon bonus is PAUSED for now, adding a build pays nothing"}; ${bonusOn("follow_x", env) ? `follow on X ₦${bonusNaira("follow_x", env)} once` : "the X follow bonus is PAUSED for now, following pays nothing"}. Cash out needs at least ₦${s.cashOutMinNaira} of G$; the bank payout partner's own minimum can make it higher, and the exact amount is shown on the Cash out page.`,
    referralPayPaused(env) ? "LIVE: Referral (invite) pay is PAUSED: new friends earn no G$ for now. What people already earned from friends is saved and still owed, and is paid a little each day; there is no exact date." : `LIVE: Referral (invite) pay is ON: ₦${referralPaySettings(env).naira} of G$ for each friend who finishes the steps.`,
    on ? "LIVE: Daily reward payouts are ON." : "LIVE: Daily reward payouts are PAUSED right now; earned rewards wait and are paid later, nothing is lost.",
    // The switch alone says "on" while payouts wait for a top-up (21 Dec 2026), so say how they are really going.
    deps.health ? await deps.health().then((h) => healthFact(h)).catch(() => "") : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Which live facts a question needs. Cheap word check; extra facts never hurt, missing ones do. */
export function needsLive(question: string): { fees: boolean; rewards: boolean } {
  const q = question.toLowerCase();
  return {
    fees: /\b(gas|fee|fees|celo|sponsor|free fee|network|deploy|top.?up|grant)\b/.test(q),
    rewards: /\b(rewards?|streak|earn(ed|ings?)?|naira|cash ?out|payouts?|paid|pay|bonus(es)?|28|daily|airtime|referr\w*|invites?|credited|window|stipend|held|bank|share|pool|g\$?|gd)\b|₦|g\$|what time|1 ?pm|2:30/.test(q),
  };
}
