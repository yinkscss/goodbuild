import "server-only";

import { getDb } from "@/server/db/client";
import { sendTelegram } from "@/server/support/ticket";

import { loadRewardSigner, viemRewardChain } from "./payout";
import { ngnPerGd } from "./price";
import { repayAllHeld } from "./service";

const HELD_SWEEP_MS = 5 * 60 * 1000;
const g = globalThis as { __gbHeldPayouts?: ReturnType<typeof setInterval> };

/**
 * Pay held 28-day build days every 5 minutes, so a top-up of the rewards wallet pays everyone waiting without them
 * coming back (D232). Starts only in a process that has the rewards key (the web server), once per process.
 */
export function startHeldPayoutSweep(): void {
  if (g.__gbHeldPayouts) return;
  const signer = loadRewardSigner();
  if (!signer) return;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const deps = { signer, chain: viemRewardChain(), price: ngnPerGd, alert: (text: string) => sendTelegram(text, process.env, fetch) };
      const r = await repayAllHeld(await getDb(), deps);
      if (r.paid) console.log(`[daily-build] paid ${r.paid} held day(s)${r.stopped ? `, stopped: ${r.stopped}` : ""}`);
    } catch (error) {
      console.error("[daily-build] held payout sweep failed:", (error as Error).message);
    } finally {
      running = false;
    }
  };
  g.__gbHeldPayouts = setInterval(() => void tick(), HELD_SWEEP_MS);
  g.__gbHeldPayouts.unref?.();
  setTimeout(() => void tick(), 30_000).unref?.();
}
