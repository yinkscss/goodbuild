/**
 * Which service pays the streak's cash out (D207). `CASHOUT_PROVIDER=goodcash` (the default) or `paycrest` (the D197/D201
 * path with GoodBuildCashout, kept so we can fall back). Read at request time on the server, never `NEXT_PUBLIC`, so
 * changing it and restarting web is the whole switch. Anything else means goodcash.
 */
export type CashOutProvider = "goodcash" | "paycrest";

export function cashOutProvider(env: Record<string, string | undefined> = process.env): CashOutProvider {
  const v = env.CASHOUT_PROVIDER?.trim().toLowerCase();
  return v === "paycrest" || v === "current" ? "paycrest" : "goodcash";
}
