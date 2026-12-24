import { NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { dailyErrorResponse, readIdentity, recoverAndPay, rewriteModel } from "@/server/daily-build/runtime";
import { startDay } from "@/server/daily-build/service";

export const maxDuration = 120;

const body = z.object({ day: z.number().int().min(1).max(999), changes: z.record(z.string(), z.string().max(200)).default({}) });

/**
 * Start today's product: a project holding the person's version, their changes already applied in code (D206).
 * First it looks for a build that is already on Celo but wasn't counted: a second project and a second transaction would
 * be wasted money, so that day is counted instead (409 `already_counted`), or the person is told it is still confirming
 * (409 `pending`). A failure to look is logged and the start goes on: the browser's own saved transaction covers it.
 */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    const db = await getDb();
    try {
      const recovered = await recoverAndPay(db, session.user).catch((error: unknown) => {
        console.warn("[daily-build] recovery before start failed:", (error as Error).message);
        return null;
      });
      if (recovered?.state === "counted") return NextResponse.json({ error: "already_counted", message: "Your build was already on Celo, so today is counted now.", ...recovered.reply }, { status: 409 });
      if (recovered?.state === "pending") return NextResponse.json({ error: "pending", message: "Your build is still confirming on Celo. One moment." }, { status: 409 });
      const started = await startDay(db, session.user, parsed.data, { readIdentity, model: rewriteModel() });
      return NextResponse.json(started, { status: 201 });
    } catch (error) {
      const r = dailyErrorResponse(error);
      if (r) return NextResponse.json(r.body, { status: r.status });
      throw error;
    }
  } catch (error) {
    return errorResponse(error);
  }
}
