import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { dailyCatalogFor } from "@/server/daily-build/catalog";
import { ngnPerGd } from "@/server/daily-build/price";
import { dailySettings } from "@/server/daily-build/rules";
import { builtToday, dailyStatus } from "@/server/daily-build/service";
import { repaySkippedDays } from "@/server/daily-build/runtime";
import { gdDayStart } from "@/server/credits/free-grants";

/** How long this page waits for the G$ price. The lookup itself may take up to 8 s when the source is slow. */
const PRICE_WAIT_MS = 2_000;

/** The 28-day build for the signed-in person: their progress and the products (D197). */
export async function GET() {
  try {
    const session = await requireSession();
    const db = await getDb();
    // Days skipped by the old day limit (D220) are paid in the background; the next load shows them.
    void repaySkippedDays(db, session.user.id);
    // One moment for the whole answer, so it can't straddle the change of day.
    const now = new Date();
    const status = await dailyStatus(db, session.user.id, now);
    // The naira value of what they've earned (only here, not in every page's top bar) and when the next day opens.
    // A slow or failed price shows no naira value rather than holding up the page.
    const pricing =
      status.enabled && status.earnedGd > 0
        ? Promise.race([ngnPerGd(dailySettings()).catch(() => null), new Promise<null>((resolve) => setTimeout(() => resolve(null), PRICE_WAIT_MS))])
        : Promise.resolve(null);
    const [products, price, built] = await Promise.all([dailyCatalogFor(db, session.user.id), pricing, builtToday(db, now)]);
    const earnedNaira = status.earnedGd === 0 ? 0 : price ? status.earnedGd * price : null;
    const nextOpensAt = new Date(gdDayStart(now).getTime() + 24 * 3_600_000).toISOString();
    return NextResponse.json({ status, products, earnedNaira, nextOpensAt, builtToday: built });
  } catch (error) {
    return errorResponse(error);
  }
}
