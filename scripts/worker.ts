// Standalone background turn worker (P18), for hosting where the web process shouldn't run
// builds (Q31). Run with `pnpm worker`; set GOODBUILD_INLINE_WORKER=0 on the web server so only
// this process claims jobs. Needs DATABASE_URL (Postgres): PGlite is single-process.
import { getDb } from "../src/server/db/client";
import { modelClient, visionClient } from "../src/server/agent";
import { TurnWorker } from "../src/server/jobs/worker";
import { sweepFreeExpiry } from "../src/server/credits/free-expiry";
import { sweepRankSnapshot } from "../src/server/hackathon/ranks";

import { enqueueTakedowns, flushRegistry } from "../src/server/registry/outbox";
import { sweepUnverified } from "../src/server/deploy/verify-sweep";
import { refreshAppActivity } from "../src/server/stats/app-activity";
import { payoutFailureAlert, resendStuckPayouts } from "../src/server/daily-build/resend";
import { viemRewardChain } from "../src/server/daily-build/payout";
import { startAirtimeSweep } from "../src/server/partners/airtime-orders";
import { sendTelegram } from "../src/server/support/ticket";
import { xPostTick } from "../src/server/x-posts/run";

if (!process.env.DATABASE_URL) {
  console.error("pnpm worker needs DATABASE_URL (Postgres). PGlite can't be shared with the web server.");
  process.exit(1);
}

const worker = new TurnWorker({ getDb, model: modelClient, namer: visionClient }).start();
console.log(`[worker] ${worker.id} waiting for turn jobs`);

// Hackathon credits are NOT expired automatically (D130): builders keep what they haven't spent.

// Hourly: take back free credits not spent within FREE_CREDITS_EXPIRE_DAYS (D123). Safe to repeat.
const sweepFree = () => void sweepFreeExpiry(getDb).catch((e) => console.warn(`[worker] free credit expiry: ${(e as Error).message}`));
setInterval(sweepFree, 60 * 60 * 1000).unref();
sweepFree();

// Hourly: record today's hackathon ranks once per WAT day, for the leaderboard arrows (D134). Safe to repeat.
const sweepRanks = () => void sweepRankSnapshot(getDb).catch((e) => console.warn(`[worker] hackathon rank snapshot: ${(e as Error).message}`));
setInterval(sweepRanks, 60 * 60 * 1000).unref();
sweepRanks();

// Every 2 minutes: write queued activity events to the GoodBuild Registry on Celo (D156). Needs the recorder key
// file and REGISTRY_ADDRESS; with neither it does nothing. This is the only process that sends them.
const flush = () => void getDb().then(async (db) => { await enqueueTakedowns(db); return flushRegistry(db); }).catch((e) => console.warn(`[worker] registry: ${(e as Error).message}`));
setInterval(flush, 2 * 60 * 1000).unref();
flush();

// Every 15 minutes: retry source verification for mainnet contracts left pending or failed, with backoff (D213).
const sweepVerify = () => void getDb().then((db) => sweepUnverified(db)).catch((e) => console.warn(`[worker] verify retry: ${(e as Error).message}`));
setInterval(sweepVerify, 15 * 60 * 1000).unref();
sweepVerify();

// Every 2 minutes: re-send rewards-wallet payouts that were signed but never landed, lowest nonce first (D225). One
// dropped payout otherwise holds up every later one. Needs no key: it only re-sends transactions already signed. A
// payout the chain keeps refusing pings the owner on Telegram once per stuck nonce.
let payoutAlerted: number | null = null;
const sweepPayouts = () =>
  void getDb()
    .then(async (db) => {
      const chain = viemRewardChain();
      const r = await resendStuckPayouts(db, chain);
      if (r.checked) console.log(`[worker] payouts: ${r.checked} waiting, ${r.settled} landed, ${r.resent} re-sent, ${r.failed.length} refused`);
      const first = r.failed[0];
      if (first && first.nonce !== payoutAlerted) {
        payoutAlerted = first.nonce;
        await sendTelegram(await payoutFailureAlert(first, chain), process.env, fetch);
      }
      if (!first) payoutAlerted = null;
    })
    .catch((e) => console.warn(`[worker] payout re-send: ${(e as Error).message}`));
setInterval(sweepPayouts, 2 * 60 * 1000).unref();
sweepPayouts();

// Every minute: follow airtime orders until Jara delivers or refunds them, so closing the page never strands a payment
// (D271). Needs JARA_PARTNER_KEY; it keeps running when JARA_PARTNER=off, because people may already have paid.
startAirtimeSweep(getDb, (text) => sendTelegram(text, process.env, fetch));

// Every 30 minutes: count transactions to the apps' mainnet contracts from Celoscan, for /stats (D213). Needs ETHERSCAN_API_KEY.
const sweepActivity = () => void getDb().then((db) => refreshAppActivity(db)).catch((e) => console.warn(`[worker] app activity: ${(e as Error).message}`));
setInterval(sweepActivity, 30 * 60 * 1000).unref();
sweepActivity();

// Every 5 minutes: has today's post on X gone out (D278)? At most one a day. Does nothing until an admin connects
// @goodbuildit and presses Start on /hackathon/admin/x-posts.
let xPosting = false;
const sweepX = () => {
  if (xPosting) return;
  xPosting = true;
  void getDb()
    .then((db) => xPostTick({ db, notify: (text) => sendTelegram(text, process.env, fetch) }))
    .catch((e) => console.warn(`[worker] x post: ${(e as Error).message}`))
    .finally(() => { xPosting = false; });
};
setInterval(sweepX, 5 * 60 * 1000).unref();
sweepX();

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    console.log(`[worker] ${signal}: stopping after running jobs reach a safe point`);
    // Running jobs keep their lease until it expires; another worker resumes them.
    void worker.stop().then(() => process.exit(0));
  });
}
