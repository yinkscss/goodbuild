import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { dailyCatalogFor } from "@/server/daily-build/catalog";
import { dailyStatus } from "@/server/daily-build/service";

/** The 28-day build for the signed-in person: their progress and the products (D197). */
export async function GET() {
  try {
    const session = await requireSession();
    const db = await getDb();
    return NextResponse.json({ status: await dailyStatus(db, session.user.id), products: await dailyCatalogFor(db, session.user.id) });
  } catch (error) {
    return errorResponse(error);
  }
}
