import { NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { dailyErrorResponse } from "@/server/daily-build/runtime";
import { addToShowcase } from "@/server/daily-build/showcase";

const body = z.object({ projectId: z.string().uuid() });

/** Add a finished day to the 28-day showcase, everything filled in from the project. */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    const db = await getDb();
    try {
      return NextResponse.json({ entry: await addToShowcase(db, session.user, parsed.data.projectId) }, { status: 201 });
    } catch (error) {
      const r = dailyErrorResponse(error);
      if (r) return NextResponse.json(r.body, { status: r.status });
      throw error;
    }
  } catch (error) {
    return errorResponse(error);
  }
}
