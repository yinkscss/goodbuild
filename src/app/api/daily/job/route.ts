import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { turnJobs } from "@/server/db/schema";

/** Where the builder's edit for today's product is: queued | running | done | error | stopped | cancelled. */
export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const jobId = new URL(request.url).searchParams.get("jobId") ?? "";
    if (!/^[0-9a-f-]{36}$/i.test(jobId)) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
    const db = await getDb();
    const [job] = await db.select({ status: turnJobs.status }).from(turnJobs).where(and(eq(turnJobs.id, jobId), eq(turnJobs.userId, session.user.id))).limit(1);
    if (!job) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({ status: job.status }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
