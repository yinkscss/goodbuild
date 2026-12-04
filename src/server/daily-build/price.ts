import type { DailySettings } from "./rules";

/**
 * Naira per G$, live (CoinGecko's simple price, no key). A price outside the settings' band is refused, the last good
 * price is reused for up to an hour when the source is down, and the configured fallback is used only if there has
 * never been a good price. No price at all means no payout that day, never a guess.
 */
const FRESH_MS = 10 * 60_000;
const STALE_MS = 60 * 60_000;
let last: { value: number; at: number } | null = null;

export function resetPriceCache() {
  last = null;
}

export async function ngnPerGd(s: DailySettings, deps: { fetch?: typeof fetch; now?: () => number } = {}): Promise<number | null> {
  const now = (deps.now ?? Date.now)();
  if (last && now - last.at < FRESH_MS) return last.value;
  try {
    const res = await (deps.fetch ?? fetch)("https://api.coingecko.com/api/v3/simple/price?ids=gooddollar&vs_currencies=ngn", { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) throw new Error(`price ${res.status}`);
    const value = Number(((await res.json()) as { gooddollar?: { ngn?: number } }).gooddollar?.ngn);
    if (!(value >= s.minNgnPerGd && value <= s.maxNgnPerGd)) throw new Error(`price ${value} outside ${s.minNgnPerGd}-${s.maxNgnPerGd}`);
    last = { value, at: now };
    return value;
  } catch (error) {
    console.warn("[daily-build] G$ price unavailable:", (error as Error).message);
    if (last && now - last.at < STALE_MS) return last.value;
    return s.fallbackNgnPerGd > 0 ? s.fallbackNgnPerGd : null;
  }
}
