import { NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { dailyErrorResponse, readIdentity, startEditFor } from "@/server/daily-build/runtime";
import { startDay } from "@/server/daily-build/service";

const body = z.object({ day: z.number().int().min(1).max(28), changes: z.record(z.string(), z.string().max(200)).default({}) });

/** Start today's product: a project holding the finished product, and the builder's edit if any part changed. */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    const db = await getDb();
    try {
      const started = await startDay(db, session.user, parsed.data, { readIdentity, startEdit: startEditFor(db, session.user.id) });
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
