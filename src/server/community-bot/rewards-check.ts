/**
 * The bot's rewards tools (D255): how payouts are doing for everyone, and what happened to one wallet's rewards.
 * Fixed, parameterised, read-only queries inside a READ ONLY transaction: the model never writes SQL and nothing
 * here can change the app's data. The pure parts (status words, team alerts) are tested without a database.
 */
import { and, desc, eq, gte, inArray, or, sql } from "drizzle-orm";

import { BANK_CLOSED, BANK_EMPTY, BANK_LATE, BANK_PENDING, BANK_SHARE, bankView } from "@/server/daily-build/bank-store";
import type { DailySettings } from "@/server/daily-build/rules";
import type { Db } from "@/server/db/client";
import { dailyCompletions, dailyFollowClaims, dailyRewards } from "@/server/db/daily-build-schema";
import { users } from "@/server/db/schema";

/** A wallet address, lowercased (how the app stores them), or null. Only the first one in the text. */
export function extractWallet(text: string): string | null {
  const m = text.match(/(?<![0-9a-zA-Z])0x[0-9a-fA-F]{40}(?![0-9a-zA-Z])/);
  return m ? m[0].toLowerCase() : null;
}

/** Day rewards held for a later try: the rewards wallet is low, or the day's budget ran out (HELD_REASONS). */
const HELD = ["wallet_low", "day_cap", BANK_SHARE, BANK_LATE];
/** D258: ₦100 owed and added to the next in-window reward (a day outside 1:00 to 2:30 p.m., or a reward held before the rule). */
const OWED = ["outside_window", "held_stipend"];

/** D258, for the model: the reward window rule, always true while it is on. */
export const WINDOW_FACT =
  "RULE (since 21 Dec 2026): a 28-day build day pays its full reward only if the build finishes between 1:00 and 2:30 p.m. Nigeria time (the first 90 minutes of the GoodDollar day). Any other time the streak still counts, and ₦100 is added to the person's next full (in-window) reward; several such days add up. Rewards held before 21 Dec, when the rewards wallet ran low after a huge number of builds, are not paid in full: each became ₦100, added to the person's next in-window reward. Bonuses (X post, follow, invites) are not affected.";

/** D261, for the model: the reward bank's rules, said instead of WINDOW_FACT once the bank is on. */
export const BANK_FACT =
  "RULE: 28-day build rewards come from one daily reward bank. The team decides how much G$ goes in, and the app shows it before 1:00 p.m. Everyone whose build finishes between 1:00 and 2:30 p.m. Nigeria time shares it, at most ₦500 each. Shares go by STREAK LEVEL: Level 1 is days 1 to 6 of a streak (1 part), Level 2 days 7 to 13 (1.5 parts), Level 3 days 14 to 20 (2 parts), Level 4 day 21 and up (2.5 parts). The more people build, the smaller each share. Missing a day starts the streak again at Level 1, except for someone who has already built 28 days in a row: they start again at Level 5, or at Level 4 while there is no Level 5. People can keep building after day 28, with new apps. A build outside the time keeps the streak and the level. A few minutes after 2:30 p.m. the shares are worked out and sent straight to people's wallets; nobody has to claim. A build at any other time keeps the streak but earns no G$ and adds no ₦100. On a day with no bank the app says so before anyone builds, and the streak still counts. Never promise an amount: a share is only known after 2:30 p.m. Rewards people were already owed from before the bank (older ₦100s, friend rewards) are saved and paid separately, a few people each day; there is no exact date for one person.";

/** D267, for the model: Levels 5 to 8. Said only while their pot is on, so nobody hears of money that isn't there. */
export const POT_FACT =
  "RULE: from day 28 in a row there are four more levels, paid from their own daily pot instead of the bank: Level 5 from day 28 (up to ₦500 a day), Level 6 from day 35 (up to ₦600), Level 7 from day 42 (up to ₦700), Level 8 from day 49 (up to ₦800). The ₦500 limit for a share of the bank doesn't apply to them. Always say 'up to': when the pot can't cover everyone, all of them get less by the same part. A higher level never gets less than a lower one. The same time rule applies, 1:00 to 2:30 p.m. Nigeria time.";

/** The bank right now, for the model, or null while the bank isn't on (the older rule then applies). */
export async function bankFacts(db: Db, s: DailySettings, now = new Date()): Promise<string | null> {
  const b = await readOnly(db)((tx) => bankView(tx, null, s, now));
  if (!b) return null;
  const gd = (n: number) => `${n.toLocaleString("en-US")} G$`;
  const day = new Date(b.opensAt).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Lagos" });
  const live = {
    before: b.amountGd > 0 ? `The next bank is for ${day} at 1:00 p.m. and has ${gd(b.amountGd)} so far.` : `The next bank is for ${day} at 1:00 p.m. It is still being filled; the amount shows in the app.`,
    open: `Today's bank is OPEN with ${gd(b.amountGd)}. ${b.builders} people have built in time so far. It closes at 2:30 p.m.`,
    sharing: `Today's bank (${gd(b.amountGd)}) has closed and is being shared between ${b.builders} people now.`,
    shared: `Today's bank is shared: ${b.levelNaira ? `${b.builders} people shared ${gd(b.amountGd)}: ${b.levelNaira.slice(0, 4).map((naira, i) => `Level ${i + 1} got about ₦${naira}`).join(", ")}` : `${b.builders} people got about ₦${b.shareNaira} each (${gd(b.shareGd)})`}. Shares go out one after another.`,
    none: "There is NO reward bank today: the rewards wallet is being refilled. Building still keeps the streak.",
  }[b.phase];
  return [BANK_FACT, b.pot ? POT_FACT : "RULE: there is no Level 5 right now. Level 4 is the top.", `LIVE: ${live}`].join("\n");
}

export type RewardState = "paid" | "sending" | "held" | "owed" | "carried" | "friends" | "in_bank" | "streak_only" | "no_bank" | "review" | "not_paid" | "none";

export interface RewardLine {
  kind: string;
  gdDay: string;
  naira: number;
  state: RewardState;
  txHash: string | null;
  /** Only for not_paid: why (rewards switched off, no price, …). */
  reason: string | null;
  createdAt: Date;
}

export interface WalletReport {
  wallet: string;
  /** Has a GoodBuildIt account or any 28-day build activity. */
  known: boolean;
  /** Days built in the window, newest first, with their reward. */
  days: RewardLine[];
  /** One-off rewards (X post, follow, referral, …), newest first. */
  bonuses: RewardLine[];
  /** X screenshots still waiting for the team to approve. */
  pendingClaims: string[];
}

export function rewardState(status: string | null | undefined, error: string | null | undefined): RewardState {
  if (!status) return "none";
  if (status === "confirmed") return "paid";
  if (status === "signed" || status === "claimed") return "sending";
  if (status === "needs_review") return "review";
  if (status === "skipped" && HELD.includes(error ?? "")) return "held";
  if (status === "skipped" && OWED.includes(error ?? "")) return "owed";
  // D261: a bank day. In time and not split yet; built outside the window; a day whose bank was empty.
  if (status === "skipped" && error === BANK_PENDING) return "in_bank";
  if (status === "skipped" && error === BANK_CLOSED) return "streak_only";
  if (status === "skipped" && error === BANK_EMPTY) return "no_bank";
  if (status === "skipped" && error === "stipend_paid") return "carried";
  // D259: a Grow day waiting for the builder's verified friends.
  if (status === "skipped" && error === "waiting_friends") return "friends";
  return "not_paid";
}

type ReadOnly = <T>(fn: (tx: Db) => Promise<T>) => Promise<T>;

/** Run reads in a READ ONLY transaction, so even a bug here can't write to the app's database. */
export function readOnly(db: Db): ReadOnly {
  return (fn) => db.transaction((tx) => fn(tx as unknown as Db), { accessMode: "read only" });
}

const DAYS_BACK = 14;

export async function walletReport(db: Db, wallet: string, now = new Date()): Promise<WalletReport> {
  const w = wallet.toLowerCase();
  const since = new Date(now.getTime() - DAYS_BACK * 86_400_000);
  return readOnly(db)(async (tx) => {
    const [account, days, bonuses, claims] = await Promise.all([
      tx.select({ id: users.id }).from(users).where(eq(users.wallet, w)).limit(1),
      tx
        .select({ gdDay: dailyCompletions.gdDay, createdAt: dailyCompletions.createdAt, status: dailyRewards.status, error: dailyRewards.error, naira: dailyRewards.naira, txHash: dailyRewards.txHash })
        .from(dailyCompletions)
        .leftJoin(dailyRewards, and(eq(dailyRewards.completionId, dailyCompletions.id), eq(dailyRewards.kind, "day")))
        .where(and(or(eq(dailyCompletions.wallet, w), eq(dailyCompletions.root, w)), gte(dailyCompletions.createdAt, since)))
        .orderBy(desc(dailyCompletions.gdDay), desc(dailyCompletions.createdAt))
        .limit(DAYS_BACK + 2),
      tx
        .select({ kind: dailyRewards.kind, gdDay: dailyRewards.gdDay, status: dailyRewards.status, error: dailyRewards.error, naira: dailyRewards.naira, txHash: dailyRewards.txHash, createdAt: dailyRewards.createdAt })
        .from(dailyRewards)
        .where(and(or(eq(dailyRewards.wallet, w), eq(dailyRewards.root, w)), sql`${dailyRewards.kind} <> 'day'`, gte(dailyRewards.createdAt, since)))
        .orderBy(desc(dailyRewards.createdAt))
        .limit(10),
      tx
        .select({ kind: dailyFollowClaims.kind })
        .from(dailyFollowClaims)
        .where(and(eq(dailyFollowClaims.root, w), eq(dailyFollowClaims.status, "pending")))
        .limit(5),
    ]);
    const line = (r: { kind?: string; gdDay: string; status: string | null; error: string | null; naira: number | null; txHash: string | null; createdAt: Date }): RewardLine => {
      const state = rewardState(r.status, r.error);
      return { kind: r.kind ?? "day", gdDay: r.gdDay, naira: r.naira ?? 0, state, txHash: r.txHash, reason: state === "not_paid" || state === "owed" ? r.error : null, createdAt: r.createdAt };
    };
    return {
      wallet: w,
      known: account.length > 0 || days.length > 0 || bonuses.length > 0,
      days: days.map(line),
      bonuses: bonuses.map(line),
      pendingClaims: claims.map((c) => c.kind),
    };
  });
}

export interface PayoutHealth {
  /** Day rewards waiting for a later try. */
  held: number;
  /** When the oldest of them was earned. */
  oldestHeld: Date | null;
  /** Payouts signed but not yet landed. */
  sending: number;
  /** Payouts the team must look at, from the last 3 days. */
  review: number;
}

export async function payoutHealth(db: Db, now = new Date()): Promise<PayoutHealth> {
  return readOnly(db)(async (tx) => {
    const [held] = await tx
      .select({ n: sql<number>`count(*)::int`, oldest: sql<Date | null>`min(${dailyRewards.createdAt})` })
      .from(dailyRewards)
      .where(and(eq(dailyRewards.status, "skipped"), inArray(dailyRewards.error, HELD)));
    const [sending] = await tx.select({ n: sql<number>`count(*)::int` }).from(dailyRewards).where(inArray(dailyRewards.status, ["signed", "claimed"]));
    const [review] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(dailyRewards)
      .where(and(eq(dailyRewards.status, "needs_review"), gte(dailyRewards.createdAt, new Date(now.getTime() - 3 * 86_400_000))));
    return { held: held?.n ?? 0, oldestHeld: held?.oldest ? new Date(held.oldest) : null, sending: sending?.n ?? 0, review: review?.n ?? 0 };
  });
}

/** Rewards count as delayed once one has waited this long. */
export const DELAYED_AFTER_MS = 60 * 60_000;

export function delayed(h: PayoutHealth, now = new Date()): boolean {
  return h.held > 0 && !!h.oldestHeld && now.getTime() - h.oldestHeld.getTime() > DELAYED_AFTER_MS;
}

const hoursAgo = (d: Date, now: Date) => Math.max(1, Math.round((now.getTime() - d.getTime()) / 3_600_000));

/** Plain words for the model, for everyone's payouts. Never the rewards wallet's balance. */
export function healthFact(h: PayoutHealth, now = new Date()): string {
  if (delayed(h, now))
    return `LIVE: 28-day build rewards are DELAYED right now: ${h.held} in-window rewards are still waiting to be sent, usually because the rewards wallet needs a top-up, the oldest for about ${hoursAgo(h.oldestHeld!, now)} hours. The team has been told. They are paid automatically after the top-up, in the order they were earned. People don't need to build again.`;
  if (h.held > 0) return "LIVE: A few 28-day build rewards are waiting a short while to be sent. They are paid automatically within the hour, in order.";
  return "LIVE: 28-day build rewards are being sent normally right now.";
}

const KIND_WORDS: Record<string, string> = {
  day: "day reward",
  share_x: "X post bonus",
  follow_x: "X follow bonus",
  referral: "invite bonus",
  payback: "older rewards",
  vote: "vote bonus",
  hackathon_post: "hackathon post bonus",
};
const kindWords = (k: string) => KIND_WORDS[k] ?? `${k.replace(/_/g, " ")} bonus`;
const tx = (hash: string | null) => (hash ? ` https://celoscan.io/tx/${hash}` : "");

/** The reply for one wallet: what was paid, what is waiting and why, and what happens next. Exact, no model. */
export function walletReply(r: WalletReport, h: PayoutHealth, now = new Date(), bankIsOn = false): string {
  const short = `${r.wallet.slice(0, 6)}…${r.wallet.slice(-4)}`;
  if (!r.known)
    return `I can't find any GoodBuildIt rewards for ${short} in the last ${DAYS_BACK} days. Check it's the same wallet you sign in to GoodBuildIt with (you'll see it on your Profile), and send me that one. If you're sure it is, I've told the team.`;
  const all = [...r.days, ...r.bonuses];
  const held = all.filter((l) => l.state === "held");
  const owed = r.days.filter((l) => l.state === "owed");
  const carried = r.days.filter((l) => l.state === "carried");
  const friends = r.days.filter((l) => l.state === "friends");
  const inBank = r.days.filter((l) => l.state === "in_bank");
  const streakOnly = r.days.filter((l) => l.state === "streak_only");
  const noBank = r.days.filter((l) => l.state === "no_bank");
  const sending = all.filter((l) => l.state === "sending");
  const review = all.filter((l) => l.state === "review");
  const notPaid = all.filter((l) => l.state === "not_paid");
  const paid = all.filter((l) => l.state === "paid");
  const unpaidDays = r.days.filter((l) => l.state === "none");
  const lateDays = unpaidDays.filter((l) => now.getTime() - l.createdAt.getTime() > DELAYED_AFTER_MS);
  const newDays = unpaidDays.filter((l) => !lateDays.includes(l));
  const sum = (ls: RewardLine[]) => ls.reduce((s, l) => s + l.naira, 0);
  const out: string[] = [`Here's what I found for ${short}:`];
  if (held.length)
    out.push(
      `⏳ ${held.length} reward${held.length > 1 ? "s" : ""} waiting to be sent (about ₦${sum(held)} of G$): ${held.map((l) => `${kindWords(l.kind)} for ${l.gdDay}`).join(", ")}. ${delayed(h, now) ? "Rewards are delayed for many people right now while the team tops up and fixes payouts." : "The rewards wallet is being topped up."} Nothing is lost: they're sent automatically in the order they were earned.`,
    );
  if (owed.length && bankIsOn)
    out.push(`➕ ₦${sum(owed)} from earlier days (${owed.map((l) => l.gdDay).join(", ")}) is saved for you. Older rewards are paid separately from the reward bank, a few people each day, straight to your wallet.`);
  else if (owed.length)
    out.push(
      `➕ ₦${sum(owed)} is waiting to be added to your next full reward (₦100 for each of: ${owed.map((l) => (l.reason === "held_stipend" ? `${l.gdDay}, held when the rewards wallet ran low` : `${l.gdDay}, built outside 1:00 to 2:30 p.m.`)).join("; ")}). Finish your next build between 1:00 and 2:30 p.m. Nigeria time and it comes with that day's reward.`,
    );
  if (inBank.length) out.push(`🏦 You're in the reward bank for ${inBank.map((l) => l.gdDay).join(", ")}. Your share is worked out a few minutes after 2:30 p.m. Nigeria time and sent straight to your wallet.`);
  if (streakOnly.length) out.push(`🔥 ${streakOnly.map((l) => l.gdDay).join(", ")} counted for your streak, but the build finished outside 1:00 to 2:30 p.m. Nigeria time, so it had no share of that day's reward bank.`);
  if (noBank.length) out.push(`🔥 ${noBank.map((l) => l.gdDay).join(", ")} counted for your streak. There was no reward bank that day.`);
  if (friends.length)
    out.push(
      `👥 ${friends.length === 1 ? "Your Grow day" : `${friends.length} Grow days`} (${friends.map((l) => l.gdDay).join(", ")}) counted for your streak. Its G$ is paid as soon as enough verified friends join your apps, if you built between 1:00 and 2:30 p.m. Nigeria time. Open the 28-day build in GoodBuildIt and use "Grow your app" to share your friend link.`,
    );
  if (carried.length) out.push(`✔️ ₦${sum(carried)} owed from ${carried.map((l) => l.gdDay).join(", ")} was added to a later full reward.`);
  if (lateDays.length) out.push(`⌛ You built on ${lateDays.map((l) => l.gdDay).join(", ")}, but that day's reward hasn't started sending yet. That isn't normal, so I've told the team to look.`);
  if (newDays.length) out.push(`🛠️ Today's build (${newDays.map((l) => l.gdDay).join(", ")}) is counted. Its reward is being prepared and usually starts sending within the hour.`);
  if (sending.length) out.push(`📤 ${sending.length} reward${sending.length > 1 ? "s are" : " is"} on the way to your wallet (about ₦${sum(sending)} of G$). ${delayed(h, now) ? "Payouts are slow right now; it goes out automatically." : "It usually lands within a few minutes."}`);
  if (review.length) out.push(`🔎 ${review.length} payout${review.length > 1 ? "s" : ""} didn't go through and the team needs to look at ${review.length > 1 ? "them" : "it"} (${review.map((l) => l.gdDay).join(", ")}). I've told them.`);
  if (notPaid.length) out.push(`ℹ️ ${notPaid.length} reward${notPaid.length > 1 ? "s were" : " was"} not paid (${notPaid.map((l) => `${l.gdDay}: ${notPaidWords(l.reason)}`).join("; ")}).`);
  if (r.pendingClaims.length) out.push(`🕒 Your X screenshot is waiting for the team to approve it. Once approved, the bonus is sent automatically.`);
  const lastPaid = paid[0];
  if (lastPaid) out.push(`✅ Last paid: ${kindWords(lastPaid.kind)} for ${lastPaid.gdDay}, about ₦${lastPaid.naira} of G$.${tx(lastPaid.txHash)}`);
  if (out.length === 1) out.push("No rewards in the last two weeks yet. Rewards come after you finish a day of the 28-day build.");
  if (held.length || sending.length || review.length || unpaidDays.length || owed.length) out.push("You don't need to do anything. Never share your secret words with anyone, including people saying they're from the team.");
  return out.join("\n\n");
}

function notPaidWords(reason: string | null): string {
  switch (reason) {
    case "off":
      return "rewards were switched off that day";
    case "price":
    case "no_price":
      return "the G$ price couldn't be read";
    default:
      return "it didn't qualify";
  }
}

/** Why the team should hear about this wallet, or null when nothing needs a person. */
export function teamReason(r: WalletReport, h: PayoutHealth, now = new Date()): string | null {
  if (!r.known) return "wallet not found";
  const all = [...r.days, ...r.bonuses];
  if (all.some((l) => l.state === "review")) return "payout needs review";
  if (r.days.some((l) => l.state === "none" && now.getTime() - l.createdAt.getTime() > DELAYED_AFTER_MS)) return "built day with no payout";
  if (all.some((l) => l.state === "held") && delayed(h, now)) return "rewards held (backlog)";
  if (all.some((l) => l.state === "sending") && delayed(h, now)) return "payout not landing (backlog)";
  return null;
}
