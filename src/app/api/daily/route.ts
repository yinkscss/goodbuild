import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { dailyCatalogFor } from "@/server/daily-build/catalog";
import { ngnPerGd } from "@/server/daily-build/price";
import { dailySettings } from "@/server/daily-build/rules";
import { dailyStatus } from "@/server/daily-build/service";
import { gdDayStart } from "@/server/credits/free-grants";

/** The 28-day build for the signed-in person: their progress and the products (D197). */
export async function GET() {
  try {
    const session = await requireSession();
    const db = await getDb();
    const status = await dailyStatus(db, session.user.id);
    // The naira value of what they've earned (only here, not in every page's top bar) and when the next day opens.
    let earnedNaira: number | null = status.earnedGd === 0 ? 0 : null;
    if (status.enabled && status.earnedGd > 0) {
      const price = await ngnPerGd(dailySettings()).catch(() => null);
      earnedNaira = price ? status.earnedGd * price : null;
    }
    const nextOpensAt = new Date(gdDayStart(new Date()).getTime() + 24 * 3_600_000).toISOString();
    return NextResponse.json({ status, products: await dailyCatalogFor(db, session.user.id), earnedNaira, nextOpensAt });
  } catch (error) {
    return errorResponse(error);
  }
}
