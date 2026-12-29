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

export function remember(key: string, wallet: string) {
  try {
    window.localStorage.setItem(key + wallet, String(Date.now()));
  } catch {
    // Private mode: it just asks again next visit.
  }
}

export const snoozed = (wallet: string) => within(SNOOZE_KEY, wallet, SNOOZE_MS);
export const quietTried = (wallet: string) => within(TRIED_KEY, wallet, RETRY_MS);
export const quietBlocked = (wallet: string) => snoozed(wallet) || quietTried(wallet);
