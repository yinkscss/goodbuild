/**
 * How much one tap cashes out (D201): the G$ balance's naira value, less a margin for the exchange's exit fee, the swap
 * and Paycrest's fee, rounded down to ₦100. Pure, so the sheet and the server agree.
 */
export const CASHOUT_MARGIN = 0.9;

export function cashableNaira(balanceNaira: number): number {
  if (!(balanceNaira > 0)) return 0;
  return Math.floor((balanceNaira * CASHOUT_MARGIN) / 100) * 100;
}

/** The smallest G$ balance, in whole naira, whose cashable amount reaches `minNaira`. */
export function balanceNeededNaira(minNaira: number): number {
  return Math.ceil((Math.ceil(minNaira / 100) * 100) / CASHOUT_MARGIN);
}
