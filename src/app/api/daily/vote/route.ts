import { NextResponse } from "next/server";
import { z } from "zod";

import { FLOWSTATE_CHAIN_ID } from "@/lib/flowstate/config";
import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { recordDailyVote } from "@/server/daily-build/vote";
import { publicClientFor } from "@/server/deploy/service";

const body = z.object({ id: z.string().uuid(), txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/) });

/** The browser reports the vote it signed (D208). Only an audit record: it changes nothing about the day or its reward. */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    const result = await recordDailyVote(await getDb(), session.user, { id: parsed.data.id, txHash: parsed.data.txHash as `0x${string}` }, publicClientFor(FLOWSTATE_CHAIN_ID));
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
