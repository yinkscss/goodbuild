/**
 * Pay every held 28-day build reward now, with the code already deployed: no release needed.
 * Copy it into the running web container (it has the rewards key and the production env) and run it there:
 *
 *   docker cp pay-held-now.ts goodbuild-web-1:/app/scripts/pay-held-now.ts
 *   docker exec goodbuild-web-1 npx tsx --require ./scripts/worker-preload.cjs scripts/pay-held-now.ts          # dry run
 *   docker exec goodbuild-web-1 npx tsx --require ./scripts/worker-preload.cjs scripts/pay-held-now.ts --send   # pay
 *
 * Pays rows skipped as wallet_low / day_cap through `payDay` (same lock, nonce sequence and one-row-per-day key as a
 * tap), so it can't pay anyone twice and is safe to run again. Refuses to send unless the switch is on, the wallet covers
 * the whole batch with a 10% margin, and no earlier payout is stuck. Stops at the first payout that doesn't confirm.
 */
import { and, asc, count, eq, inArray } from "drizzle-orm";

import { getDb } from "@/server/db/client";
import { dailyCompletions, dailyRewards } from "@/server/db/daily-build-schema";
import { loadRewardSigner, rewardFeeWei, viemRewardChain } from "@/server/daily-build/payout";
import { ngnPerGd } from "@/server/daily-build/price";
import { resendStuckPayouts } from "@/server/daily-build/resend";
import { dailySettings, topUpGd } from "@/server/daily-build/rules";
import { HELD_REASONS, payDay, REWARDS_SWITCH, settingOn } from "@/server/daily-build/service";

async function main() {
  const send = process.argv.includes("--send");
  const env = process.env;
  const s = dailySettings(env);
  const db = await getDb();
  const chain = viemRewardChain();
  const signer = loadRewardSigner();
  if (!signer) throw new Error("No rewards key in this container (REWARDS_WALLET_KEY_FILE). Run it in goodbuild-web-1.");

  const price = await ngnPerGd(s);
  if (!price) throw new Error("No G$ price right now. Try again in a minute.");

  const held = await db
    .select({ completionId: dailyRewards.completionId, naira: dailyRewards.naira, root: dailyRewards.root, wallet: dailyRewards.wallet, gdDay: dailyRewards.gdDay })
    .from(dailyRewards)
    .innerJoin(dailyCompletions, eq(dailyCompletions.id, dailyRewards.completionId))
    .where(and(eq(dailyRewards.kind, "day"), eq(dailyRewards.status, "skipped"), inArray(dailyRewards.error, HELD_REASONS)))
    .orderBy(asc(dailyRewards.createdAt));

  const rows = held.map((r) => ({ ...r, gd: topUpGd(r.naira, price, s) })).filter((r) => r.gd > 0);
  const needGd = rows.reduce((n, r) => n + r.gd, 0);
  const naira = rows.reduce((n, r) => n + r.naira, 0);
  const people = new Set(rows.map((r) => r.root)).size;
  const fees = await chain.fees();
  const needCelo = rewardFeeWei(fees) * BigInt(rows.length);
  const b = await chain.balances!(signer.address);
  const haveGd = Number(b.gdWei / BigInt(10) ** BigInt(18));
  const wantGd = Math.ceil(needGd * 1.1);
  const wantCelo = (needCelo * BigInt(11)) / BigInt(10);
  const shortGd = Math.max(0, wantGd - haveGd);
  const shortCelo = b.celoWei < wantCelo ? Number(wantCelo - b.celoWei) / 1e18 : 0;
  const switchOn = await settingOn(db, REWARDS_SWITCH);

  console.log(`G$ price: ₦${price} per G$ (UBI deduction ${s.ubiGd} G$ a day, max ${s.payoutMaxGd} G$ a payout).`);
  console.log(`Owed: ${rows.length} days for ${people} people, ₦${naira.toLocaleString()} = ${needGd.toLocaleString()} G$.`);
  console.log(`Network fees: up to ${(Number(needCelo) / 1e18).toFixed(3)} CELO (worst case; unused gas isn't charged).`);
  console.log(`Rewards wallet ${signer.address}: ${haveGd.toLocaleString()} G$, ${(Number(b.celoWei) / 1e18).toFixed(3)} CELO.`);
  console.log(shortGd || shortCelo ? `TOP UP: ${shortGd.toLocaleString()} G$ and ${shortCelo.toFixed(3)} CELO (10% margin included).` : "The wallet covers everything.");
  console.log(`Rewards switch: ${switchOn ? "on" : "OFF"}.`);

  if (!send) return console.log("\nDry run: nothing sent. Add --send to pay.");
  if (!switchOn) throw new Error("Refusing: the daily_rewards switch is off.");
  if (shortGd || shortCelo) throw new Error("Refusing: top up the wallet first (see above).");

  const before = await resendStuckPayouts(db, chain);
  const [{ n: stuck }] = await db.select({ n: count() }).from(dailyRewards).where(eq(dailyRewards.status, "signed"));
  if (before.failed.length || stuck) throw new Error(`Refusing: ${stuck} earlier payout(s) are signed but not landed. New ones would queue behind them.`);

  const deps = { signer, chain, price: async () => price, env };
  let paid = 0;
  let paidGd = 0;
  for (const r of rows) {
    const out = await payDay(db, r.completionId!, deps);
    if (out.status !== "confirmed") {
      console.log(`Stopped at ${r.wallet} (${r.gdDay}): ${out.status}${out.reason ? ` ${out.reason}` : ""}. Run again to continue.`);
      break;
    }
    paid++;
    paidGd += out.amountGd;
    console.log(`paid ${out.amountGd} G$ to ${r.wallet} for ${r.gdDay}  ${out.txHash}`);
  }
  console.log(`\nDone: ${paid} of ${rows.length} paid, ${paidGd.toLocaleString()} G$.`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error((e as Error).message);
    process.exit(1);
  },
);
