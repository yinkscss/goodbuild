import { NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { DeployError } from "@/server/deploy/service";
import { dailyErrorResponse, dailyTransaction } from "@/server/daily-build/runtime";

export const maxDuration = 60;

const body = z.object({ projectId: z.string().uuid(), wallet: z.enum(["minipay"]).optional() });

/** The day's one transaction (`GoodBuildDaily.complete`), with the product contract compiled into it. */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    const db = await getDb();
    try {
      return NextResponse.json(await dailyTransaction(db, session.user, parsed.data.projectId, { wallet: parsed.data.wallet }));
    } catch (error) {
      if (error instanceof DeployError) return NextResponse.json({ error: error.code, message: error.message }, { status: 422 });
      const r = dailyErrorResponse(error);
      if (r) return NextResponse.json(r.body, { status: r.status });
      throw error;
    }
  } catch (error) {
    return errorResponse(error);
  }
}
