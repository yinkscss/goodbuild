import { NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { completionReader, dailyErrorResponse, payDeps, prepareFor, readIdentity, tapExtras } from "@/server/daily-build/runtime";
import { completeDay, payDay } from "@/server/daily-build/service";

// The count and the reward come first; publishing the app (a build) and planning the vote follow.
export const maxDuration = 120;

const body = z.object({ projectId: z.string().uuid(), txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/) });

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
      let reward;
      try {
        reward = await payDay(db, done.completion.id, payDeps());
      } catch (error) {
        console.error("[daily-build] payout failed; the day still counts", error);
        reward = { status: "needs_review" as const, amountGd: 0 };
      }
      // After the day is counted and paid, so neither can be held up or undone by what follows (D208). Never throws.
      const extras = await tapExtras(db, session.user, done);
      return NextResponse.json({ streak: done.completion.streak, day: done.completion.day, naira: done.naira, deployed: done.completion.deployed, reward, url: extras.url, vote: extras.vote });
    } catch (error) {
      const r = dailyErrorResponse(error);
      if (r) return NextResponse.json(r.body, { status: r.status });
      throw error;
    }
  } catch (error) {
    return errorResponse(error);
  }
}
