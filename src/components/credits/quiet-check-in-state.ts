import type { AuthApi } from "@/lib/auth/types";

/** What this device remembers about the check-in (D240, D276), per wallet. */

/** "Not now", on the card or the quiet notice: neither asks again for a week. */
export const SNOOZE_KEY = "goodbuild:check-in-snoozed:";
export const SNOOZE_MS = 7 * 24 * 3_600_000;
/** The quiet check-in was tried. If it failed, the card asks instead, and it tries again after a day. */
export const TRIED_KEY = "goodbuild:check-in-tried:";
const RETRY_MS = 24 * 3_600_000;

function within(key: string, wallet: string, ms: number) {
  try {
    return Date.now() - Number(window.localStorage.getItem(key + wallet) ?? 0) < ms;
  } catch {
    return false;
  }
}

/** Returns whether it was really saved: something that sends by itself must not run if it can't remember that it did. */
export function remember(key: string, wallet: string): boolean {
  try {
    window.localStorage.setItem(key + wallet, String(Date.now()));
    return window.localStorage.getItem(key + wallet) !== null;
  } catch {
    return false; // Private mode.
  }
}

export const snoozed = (wallet: string) => within(SNOOZE_KEY, wallet, SNOOZE_MS);
export const quietTried = (wallet: string) => within(TRIED_KEY, wallet, RETRY_MS);
export const quietBlocked = (wallet: string) => snoozed(wallet) || quietTried(wallet);

/**
 * Pages where the quiet check-in may run: ones for looking around. Anywhere the wallet may be asked to pay, vote, build or
 * deploy is left out, so it can't get in the way. Not on this list means no.
 */
const QUIET_PAGES = /^\/(home|((apps|showcase|templates|stats|blog|docs)(\/.*)?))\/?$/;

/** Can the quiet check-in run here? If not, the card asks instead, so nobody is left with neither. */
export function quietCanRun(auth: Pick<AuthApi, "user" | "wallet">, path: string | null): boolean {
  const { user, wallet } = auth;
  // The wallet itself must be back too, or sending would have to ask the person to reconnect.
  return Boolean(user?.verified && user.walletKind === "embedded" && wallet?.kind === "embedded" && wallet.address.toLowerCase() === user.wallet.toLowerCase() && QUIET_PAGES.test(path ?? ""));
}
