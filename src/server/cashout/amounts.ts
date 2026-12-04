/**
 * How much one tap cashes out (D199): the G$ balance's naira value, less a margin for the exchange's exit fee, the swap
 * and Paycrest's fee, rounded down to ₦100. Pure, so the sheet and the server agree.
 */
export const CASHOUT_MARGIN = 0.9;

export function cashableNaira(balanceNaira: number): number {
  if (!(balanceNaira > 0)) return 0;
  return Math.floor((balanceNaira * CASHOUT_MARGIN) / 100) * 100;
}
