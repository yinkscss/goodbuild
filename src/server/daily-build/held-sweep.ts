import "server-only";

import { checkGasTopUp } from "@/server/alerts/gas-topup";
import { getDb } from "@/server/db/client";
import { grantsEnabled } from "@/server/gas-grant/grant";
import { gasGrantDeps } from "@/server/gas-grant/runtime";
import { sendTelegram } from "@/server/support/ticket";

import { loadRewardSigner, viemRewardChain } from "./payout";
import { ngnPerGd } from "./price";
import { bankTick } from "./bank";
import { repayAllHeld } from "./service";

/** Every minute since the reward bank (D261), which has to open and split on time. */
const HELD_SWEEP_MS = 60 * 1000;
/** Held days paid in one tick, so a long queue never delays the bank by more than about a minute. */
const HELD_PER_TICK = 10;
const g = globalThis as { __gbHeldPayouts?: ReturnType<typeof setInterval> };

/**
 * Runs the daily reward bank (D261) and pays held 28-day build days every minute, so a top-up of the rewards wallet pays everyone waiting without them
 * coming back (D232). Starts in a process with either wallet key (the web server), once per process.
 */
export function startHeldPayoutSweep(): void {
  if (g.__gbHeldPayouts) return;
  const signer = loadRewardSigner();
  if (!signer && !gasGrantDeps().signer) return;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      if (signer) {
        const deps = { signer, chain: viemRewardChain(), price: ngnPerGd, alert: (text: string) => sendTelegram(text, process.env, fetch) };
        const db = await getDb();
        const r = await bankTick(db, deps, async () => {
          const held = await repayAllHeld(db, deps, { limit: HELD_PER_TICK });
          if (held.paid) console.log(`[daily-build] paid ${held.paid} held day(s)${held.stopped ? `, stopped: ${held.stopped}` : ""}`);
          return held;
        });
        if (r.sharesPaid || r.paidBack) console.log(`[daily-build] bank ${r.bank?.gdDay ?? ""}: sent ${r.sharesPaid} share(s), paid back ${r.paidBack}`);
      }
    } catch (error) {
      console.error("[daily-build] held payout sweep failed:", (error as Error).message);
    }
    // The gas wallet's own check (D285): apart from the bank, so neither can stop the other.
    try {
      const db = await getDb();
      const gas = gasGrantDeps();
      const { signer: gasSigner, chain } = gas;
      if (gasSigner && (await grantsEnabled(db))) await checkGasTopUp(db, { address: gasSigner.address, balance: () => chain.getBalance(gasSigner.address), maxFeePerGas: async () => (await chain.fees()).maxFeePerGas, receipt: (hash) => chain.receipt(hash), send: gas.alert });
    } catch (error) {
      console.error("[alerts] morning gas check failed:", (error as Error).message);
    } finally {
      running = false;
    }
  };
  g.__gbHeldPayouts = setInterval(() => void tick(), HELD_SWEEP_MS);
  g.__gbHeldPayouts.unref?.();
  setTimeout(() => void tick(), 30_000).unref?.();
}
