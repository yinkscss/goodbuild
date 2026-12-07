import { NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { completionReader, dailyErrorResponse, payAndExtras, prepareFor, readIdentity } from "@/server/daily-build/runtime";
import { completeDay } from "@/server/daily-build/service";

// The count and the reward come first; publishing the app (a build) and planning the vote follow.
export const maxDuration = 120;

const body = z.object({ projectId: z.string().uuid(), txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/), wallet: z.enum(["minipay"]).optional() });

/**
 * Count the day from the person's own transaction on Celo, then pay it. A day that counts but isn't paid (rewards off,
 * day cap, no price) still counts; the reply says what happened to the reward.
 */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    const db = await getDb();
    try {
      const done = await completeDay(db, session.user, { projectId: parsed.data.projectId, txHash: parsed.data.txHash as `0x${string}` }, { readIdentity, readCompletion: completionReader, prepare: prepareFor(db, session.user) });
      return NextResponse.json(await payAndExtras(db, session.user, done, { wallet: parsed.data.wallet }));
    } catch (error) {
      const r = dailyErrorResponse(error);
      if (r) return NextResponse.json(r.body, { status: r.status });
      throw error;
    }
  } catch (error) {
    return errorResponse(error);
  }
}
