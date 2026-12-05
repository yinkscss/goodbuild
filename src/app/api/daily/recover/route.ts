import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { dailyErrorResponse, recoverAndPay } from "@/server/daily-build/runtime";

export const maxDuration = 120;

/**
 * Count a day whose transaction is on Celo but was never counted (the page closed, a node lagged, an error), by finding
 * it from the person's wallet. Safe to call any time and any number of times: it counts nothing twice.
 * `counted` is true once the day is counted (by this call or an earlier one); a call that counted it also carries the
 * reward, like /complete. `pending` means the transaction is found but not deep enough yet: ask again in a few seconds.
 */
export async function POST() {
  try {
    const session = await requireSession();
    const db = await getDb();
    try {
      const r = await recoverAndPay(db, session.user);
      if (r.state === "counted") return NextResponse.json({ counted: true, ...r.reply });
      return NextResponse.json({ counted: r.state === "already", pending: r.state === "pending" });
    } catch (error) {
      const r = dailyErrorResponse(error);
      if (r) return NextResponse.json(r.body, { status: r.status });
      throw error;
    }
  } catch (error) {
    return errorResponse(error);
  }
}
