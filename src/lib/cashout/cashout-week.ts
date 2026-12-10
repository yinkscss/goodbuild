/**
 * GoodCash's Cash Out Week (D227): a person whose first ever GoodCash cash out happens before the end gets ₦300 extra in
 * G$, once per GoodDollar-verified person, paid by GoodCash automatically after the cash out. GoodBuild only nudges: the
 * card, the line after a streak reward and the network-fee help all switch off by themselves at the end.
 */

/** 15 Dec 2026, 23:59:59 in Lagos. */
export const CASH_OUT_WEEK_ENDS = "2026-12-15T22:59:59Z";
const ENDS_MS = Date.parse(CASH_OUT_WEEK_ENDS);

export const cashOutWeekOn = (now?: number) => (now ?? Date.now()) <= ENDS_MS;

export const GOODCASH_URL = "https://goodcash.xyz";

/** The owner's copy, word for word. The ₦300 sentence is only for GoodDollar-verified people. */
export const NUDGE = {
  card: "Cash out your streak G$ to your bank.",
  bonus: "First cash out this week gets ₦300 extra.",
  button: "Cash out",
  afterReward: "Your G$ can go to your bank now. Cash out with GoodCash.",
  networkFee: "You need a little CELO for the network fee. This week GoodCash pays it for you at",
  poweredBy: "Powered by GoodCash",
} as const;

/** The card's sentence: the ₦300 only for verified people, and only before the end. */
export function nudgeText(verified: boolean, now?: number): string {
  return verified && cashOutWeekOn(now) ? `${NUDGE.card} ${NUDGE.bonus}` : NUDGE.card;
}

/**
 * True when the wallet itself said it can't pay the network fee. Only for wallets that pay fees in CELO: MiniPay pays them
 * in USDT, USDC or USDm and has its own message (MP-FEE).
 */
export function walletLacksCelo(error: unknown, miniPay: boolean): boolean {
  if (miniPay) return false;
  const parts: string[] = [];
  let e: unknown = error;
  for (let i = 0; e && i < 4; i++) {
    const v = e as { shortMessage?: unknown; message?: unknown; details?: unknown; cause?: unknown };
    for (const t of [v.shortMessage, v.message, v.details]) if (typeof t === "string") parts.push(t);
    e = v.cause;
  }
  const text = parts.join(" ").toLowerCase();
  return text.includes("insufficient funds") || text.includes("gas required exceeds");
}
