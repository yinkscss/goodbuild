import "server-only";

import type { Address } from "viem";

import { cashOutWeekOn } from "@/lib/cashout/cashout-week";
import { minimumGFor } from "@/lib/cashout/streak-goodcash";
import { dailySettings } from "@/server/daily-build/rules";
import { ngnPerGd } from "@/server/daily-build/price";
import { cashOutApi, cashOutMode, GoodCashError } from "@/server/goodcash/client";
import type { GoodIdentity } from "@/server/credits/free-grants";
import { readGoodIdentityOnCelo } from "@/server/goodid";
import { cashOutProvider } from "./provider";
import { viemCashoutReader, type ChainReader } from "./one-tap";

/**
 * Can this person cash out right now (D227)? Asked on every streak page and Home load, so it calls GoodCash as little as
 * it can: nothing after Cash Out Week, nothing for an empty wallet, GoodCash's limits from a short shared cache, and one
 * quote only when the balance clears the minimum. The balance is always read fresh, so the line after a reward sees the
 * reward. Any doubt (GoodCash busy, price missing, an error) answers no: the nudge is never shown on a guess.
 */

type Env = Record<string, string | undefined>;
type Limits = { minimumG: number; maximumG: number };
export interface NudgeDeps {
  api?: Pick<typeof cashOutApi, "limits" | "quote">;
  reader?: Pick<ChainReader, "gdBalance">;
  env?: Env;
  now?: () => number;
  price?: () => Promise<number | null>;
  mode?: () => "live" | "test" | null;
  readIdentity?: (wallet: Address) => Promise<GoodIdentity>;
}

const LIMITS_TTL_MS = 5 * 60_000;
let limitsCache: { at: number; value: Limits } | null = null;
/** For tests. */
export const resetNudgeCache = () => void (limitsCache = null);

async function cachedLimits(api: NonNullable<NudgeDeps["api"]>, now: number): Promise<Limits> {
  if (limitsCache && now - limitsCache.at < LIMITS_TTL_MS) return limitsCache.value;
  const value = await api.limits();
  limitsCache = { at: now, value };
  return value;
}

export async function canCashOut(user: { wallet: string }, deps: NudgeDeps = {}): Promise<boolean> {
  const env = deps.env ?? process.env;
  const now = (deps.now ?? Date.now)();
  if (!cashOutWeekOn(now)) return false;
  if (cashOutProvider(env) !== "goodcash" || (deps.mode ?? cashOutMode)() === null) return false;
  const api = deps.api ?? cashOutApi;
  try {
    const wei = await (deps.reader ?? viemCashoutReader()).gdBalance(user.wallet as Address);
    const balanceG = Number(wei / BigInt(10) ** BigInt(18));
    if (balanceG <= 0) return false;
    const limits = await cachedLimits(api, now);
    const s = dailySettings(env);
    const price = await (deps.price ?? (() => ngnPerGd(s)))().catch(() => null);
    const minimum = minimumGFor(limits.minimumG, s.cashOutMinNaira, price);
    if (balanceG < minimum) return false;
    // GoodCash decides: a quote for what one tap would send. amount_too_small (or any other refusal) means no card.
    // A quote can succeed and still be too small to pay out after fees (`enough: false`): the sheet would refuse it.
    const amountG = Math.min(balanceG, Math.floor(limits.maximumG));
    const q = await api.quote(String(amountG));
    return q.enough !== false;
  } catch (e) {
    if (!(e instanceof GoodCashError) || e.gcCode !== "amount_too_small") console.warn(`[cashout nudge] answered no: ${(e as Error).message}`);
    return false;
  }
}

/**
 * What the card and the reward line need: whether to show at all, and whether the ₦300 sentence is true for this person.
 * Verification is read live from GoodDollar's identity contract (a face check that has run out doesn't count), and only
 * when the card will show. Unknown expiry counts as verified, as everywhere else in GoodBuild; a failed read doesn't.
 */
export async function nudge(user: { wallet: string }, deps: NudgeDeps = {}): Promise<{ canCashOut: boolean; bonus: boolean }> {
  const can = await canCashOut(user, deps);
  if (!can) return { canCashOut: false, bonus: false };
  const now = (deps.now ?? Date.now)();
  const id = await (deps.readIdentity ?? readGoodIdentityOnCelo)(user.wallet as Address).catch(() => null);
  const bonus = Boolean(id?.root) && (!id?.expiresAt || id.expiresAt.getTime() > now);
  return { canCashOut: true, bonus };
}
