import { NextResponse } from "next/server";

import { cashoutContract } from "@/lib/cashout/contract";
import { errorResponse, requireSession } from "@/server/auth/http";
import { cashableNaira } from "@/server/cashout/amounts";
import { summary as goodCashSummary } from "@/server/cashout/goodcash";
import { cashOutProvider } from "@/server/cashout/provider";
import { savedAccount, viemCashoutReader } from "@/server/cashout/one-tap";
import { paycrestEnabled } from "@/server/cashout/paycrest";
import { getDb } from "@/server/db/client";
import { ngnPerGd } from "@/server/daily-build/price";
import { dailySettings } from "@/server/daily-build/rules";
import { jaraEnabled } from "@/server/partners/jara";

/**
 * What the cash-out sheet shows before the tap (D201): the saved bank, the G$ in naira and the amount one tap sends.
 * `airtime` says whether to offer airtime for G$ (D203); it is decided here at runtime, not baked into the build.
 */
export async function GET() {
  try {
    const session = await requireSession();
    if (cashOutProvider() === "goodcash") {
      // D210: the amount is in G$, the minimum is GoodCash's (read live) and the sheet gets the open cash out, if any.
      const sum = await goodCashSummary(await getDb(), { id: session.user.id, wallet: session.user.wallet });
      return NextResponse.json({ ...sum, airtime: jaraEnabled() }, { headers: { "Cache-Control": "no-store" } });
    }
    const s = dailySettings();
    const open = paycrestEnabled() && Boolean(cashoutContract());
    const [account, balance, price] = await Promise.all([
      savedAccount(await getDb(), session.user.id),
      viemCashoutReader().gdBalance(session.user.wallet as `0x${string}`).catch(() => null),
      ngnPerGd(s),
    ]);
    const gd = balance === null ? null : Number(balance / BigInt(10) ** BigInt(14)) / 10_000;
    const value = gd !== null && price ? Math.floor(gd * price) : null;
    return NextResponse.json(
      { provider: "paycrest", open, account, balanceGd: gd, balanceNaira: value, ngnPerGd: price, airtime: jaraEnabled(), cashable: value === null ? 0 : cashableNaira(value), minNaira: s.cashOutMinNaira },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
