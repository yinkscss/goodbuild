import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { growStatus } from "@/server/daily-build/grow";

/** D258: the builder's Grow quest: verified friends so far, the next target, G$ waiting for friends, and their apps to share. */
export async function GET() {
  try {
    const session = await requireSession();
    return NextResponse.json(await growStatus(await getDb(), session.user.id), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
