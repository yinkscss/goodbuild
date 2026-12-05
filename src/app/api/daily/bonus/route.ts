import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { claimVoteBonus } from "@/server/daily-build/bonus";
import { limited } from "@/server/daily-build/limit";
import { dailyErrorResponse, payDeps, readIdentity } from "@/server/daily-build/runtime";

export const maxDuration = 60;

/**
 * Claim the hackathon vote bonus (D209), checked against the vote the server recorded, never against anything the
 * client says. Once per verified person. (The follow-on-X bonus is /api/daily/bonus/follow.)
 */
export async function POST() {
  try {
    const session = await requireSession();
    if (limited(session.user.id)) return NextResponse.json({ error: "rate_limited", message: "Too many tries. Wait a minute." }, { status: 429 });
    const db = await getDb();
    try {
      const result = await claimVoteBonus(db, session.user, { ...payDeps(), readIdentity });
      return NextResponse.json(result);
    } catch (error) {
      const r = dailyErrorResponse(error);
      if (r) return NextResponse.json(r.body, { status: r.status });
      throw error;
    }
  } catch (error) {
    return errorResponse(error);
  }
}
