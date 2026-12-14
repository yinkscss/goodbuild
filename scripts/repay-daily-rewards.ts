/**
 * Pays every 28-day build reward that was counted but never reached the person (D232). Day rewards only (kind "day");
 * bonuses and referral pay have their own flows.
 *
 * What counts as missing, each listed on its own in the dry run:
 *   no row       the day was counted but the payout was never recorded (the request died between the two)
 *   held         skipped as wallet_low or day_cap (normally paid when the person next opens the app)
 *   no price/key skipped as no_price or no_rewards_key (nothing ever retried these)
 *   reverted     the transfer reverted on chain (the 5 Dec gas-limit bug); it paid nothing
 *   nonce_used   another transaction took the nonce, so it never landed
 *   rewards_off  skipped while payouts were switched off. Only with --include-off, because that may have been on purpose
 * Never touched: covered_by_ubi (a correct zero), and rows still `signed` (the worker re-sends those, see
 * resendStuckPayouts; re-signing one would pay twice if the old transaction lands later).
 *
 * It goes through `payDay`, the same code a person's tap uses: same lock, same nonce sequence, one row per person per
 * GoodDollar day, so running it twice or while the app is live can't pay twice. A reverted / nonce_used row is first
 * checked on chain, and one that did land is recorded as paid instead of paid again.
 *
 *   pnpm repay:daily-rewards                 # dry run: counts, G$ needed, wallet balances, what to top up. Sends nothing.
 *   pnpm repay:daily-rewards -- --send       # pay them, oldest first; stops when the wallet runs out
 *   ... --include-off                        # also the rewards_off rows
 *
 * Run on the server with the production env: DATABASE_URL, REWARDS_WALLET_KEY_FILE (for --send), the daily settings.
 */
import { asc, eq } from "drizzle-orm";
import { getAddress } from "viem";

import { getDb } from "../src/server/db/client";
import { dailyCompletions, dailyRewards } from "../src/server/db/daily-build-schema";
import { loadRewardSigner, rewardFeeWei, viemRewardChain } from "../src/server/daily-build/payout";
import { ngnPerGd } from "../src/server/daily-build/price";
import { dailySettings, nairaFor, topUpGd } from "../src/server/daily-build/rules";
import { resendStuckPayouts } from "../src/server/daily-build/resend";
import { payDay } from "../src/server/daily-build/service";
import { sendTelegram } from "../src/server/support/ticket";

type Bucket = "no_row" | "held" | "no_price_or_key" | "reverted" | "nonce_used" | "rewards_off";
const LABEL: Record<Bucket, string> = {
  no_row: "counted, never recorded",
  held: "held (wallet_low / day_cap)",
  no_price_or_key: "skipped (no_price / no_rewards_key)",
  reverted: "transfer reverted",
  nonce_used: "nonce taken by another transaction",
  rewards_off: "skipped while rewards were off",
};

const bucketOf = (row: { status: string; error: string | null } | undefined): Bucket | "fine" | "info" => {
  if (!row) return "no_row";
  if (row.status === "skipped") {
    if (row.error === "wallet_low" || row.error === "day_cap") return "held";
    if (row.error === "no_price" || row.error === "no_rewards_key") return "no_price_or_key";
    if (row.error === "rewards_off") return "rewards_off";
    return "fine"; // covered_by_ubi and anything unknown
  }
  if (row.status === "needs_review" && row.error === "reverted") return "reverted";
  if (row.status === "needs_review" && row.error === "nonce_used") return "nonce_used";
  if (row.status === "signed" || row.status === "needs_review") return "info";
  return "fine";
};

async function main() {
  const send = process.argv.includes("--send");
  const includeOff = process.argv.includes("--include-off");
  const env = process.env;
  const s = dailySettings(env);
  const db = await getDb();
  const chain = viemRewardChain();
  const signer = loadRewardSigner();
  if (send && !signer) throw new Error("--send needs the rewards wallet key (REWARDS_WALLET_KEY_FILE).");

  const price = await ngnPerGd(s);
  if (!price) throw new Error("No G$ price right now, so nothing can be worked out. Try again in a minute.");

  const completions = await db.select().from(dailyCompletions).orderBy(asc(dailyCompletions.createdAt));
  const rewards = await db.select().from(dailyRewards).where(eq(dailyRewards.kind, "day"));
  const byCompletion = new Map(rewards.filter((r) => r.completionId).map((r) => [r.completionId!, r]));

  const owed: { id: string; bucket: Bucket; gd: number; wallet: string }[] = [];
  const info = { signed: 0, otherReview: 0 };
  for (const c of completions) {
    const row = byCompletion.get(c.id);
    const b = bucketOf(row);
    if (b === "fine") continue;
    if (b === "info") {
      if (row!.status === "signed") info.signed++;
      else info.otherReview++;
      continue;
    }
    if (b === "rewards_off" && !includeOff) {
      owed.push({ id: c.id, bucket: b, gd: -topUpGd(nairaFor(c.streak, s), price, s), wallet: c.wallet }); // negative = not included
      continue;
    }
    const gd = topUpGd(nairaFor(c.streak, s), price, s);
    if (gd > 0) owed.push({ id: c.id, bucket: b, gd, wallet: c.wallet });
  }

  const included = owed.filter((o) => o.gd > 0);
  console.log(`G$ price ₦${price}; ${completions.length} counted days.\n`);
  for (const b of Object.keys(LABEL) as Bucket[]) {
    const all = owed.filter((o) => o.bucket === b);
    if (!all.length) continue;
    const total = all.reduce((n, o) => n + Math.abs(o.gd), 0);
    const note = b === "rewards_off" && !includeOff ? "  (NOT included; add --include-off if payouts were off by mistake)" : "";
    console.log(`  ${String(all.length).padStart(5)}  ${LABEL[b].padEnd(40)} ${total.toLocaleString()} G$${note}`);
  }
  if (info.signed) console.log(`\n  ${info.signed} payout(s) still signed and waiting: the worker re-sends those (not touched here).`);
  if (info.otherReview) console.log(`  ${info.otherReview} other payout(s) under review: left alone.`);

  const needGd = included.reduce((n, o) => n + o.gd, 0);
  const fees = await chain.fees();
  const needCelo = rewardFeeWei(fees) * BigInt(included.length);
  console.log(`\nTo pay now: ${included.length} people, ${needGd.toLocaleString()} G$, and up to ${(Number(needCelo) / 1e18).toFixed(2)} CELO in network fees (worst case; unused gas is refunded).`);
  const holder = signer?.address ?? (env.REWARDS_WALLET_ADDRESS ? getAddress(env.REWARDS_WALLET_ADDRESS) : null);
  if (holder && chain.balances) {
    const b = await chain.balances(holder);
    const haveGd = Number(b.gdWei / BigInt(10) ** BigInt(18));
    console.log(`Rewards wallet ${holder}: ${haveGd.toLocaleString()} G$, ${(Number(b.celoWei) / 1e18).toFixed(2)} CELO.`);
    const shortGd = Math.max(0, needGd - haveGd);
    const shortCelo = b.celoWei < needCelo ? Number(needCelo - b.celoWei) / 1e18 : 0;
    console.log(shortGd || shortCelo ? `Top up: ${shortGd.toLocaleString()} G$ and ${shortCelo.toFixed(2)} CELO.` : "The wallet covers everything.");
  } else {
    console.log("Wallet balance not checked (set REWARDS_WALLET_KEY_FILE or REWARDS_WALLET_ADDRESS).");
  }

  if (!send) {
    console.log("\nDry run: nothing sent. Run again with --send to pay.");
    return;
  }

  const deps = { signer, chain, price: async () => price, env, alert: (text: string) => sendTelegram(text, env, fetch) };
  const retryReasons = ["no_price", "no_rewards_key", "reverted", "nonce_used", ...(includeOff ? ["rewards_off"] : [])];
  const tally: Record<string, number> = {};
  let sentGd = 0;
  for (const o of included) {
    const r = await payDay(db, o.id, deps, { retryReasons });
    tally[r.status === "skipped" ? `skipped:${r.reason}` : r.status] = (tally[r.status === "skipped" ? `skipped:${r.reason}` : r.status] ?? 0) + 1;
    if (r.status === "confirmed" || r.status === "signed") sentGd += r.amountGd;
    if (r.status === "skipped" && r.reason === "wallet_low") {
      console.log("\nThe rewards wallet ran out. Stopping; top it up and run again, it picks up where it left off.");
      break;
    }
  }
  const resent = await resendStuckPayouts(db, chain);
  console.log(`\nSent ${sentGd.toLocaleString()} G$.`, tally, `Waiting payouts: ${resent.checked} checked, ${resent.settled} landed, ${resent.resent} re-sent, ${resent.failed.length} refused.`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
