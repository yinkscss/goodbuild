import { NextResponse } from "next/server";
import { z } from "zod";

import { errorResponse, requireSession } from "@/server/auth/http";
import { completeGithubChallenge, githubChallenge } from "@/server/daily-build/github-challenge";
import { dailyErrorResponse } from "@/server/daily-build/runtime";
import { getDb } from "@/server/db/client";

export const maxDuration = 60;

const headers = { "Cache-Control": "no-store, private" };
const body = z.object({ projectId: z.string().uuid() }).strict();

/** Where the signed-in person is in the GitHub challenge (D266). */
export async function GET() {
  try {
    const session = await requireSession();
    return NextResponse.json(await githubChallenge(await getDb(), session.user.id), { headers });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Put one built daily app in the person's own public repository, check it on GitHub and count it. */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400, headers });
    try {
      return NextResponse.json(await completeGithubChallenge(await getDb(), session.user.id, parsed.data.projectId), { headers });
    } catch (error) {
      const r = dailyErrorResponse(error);
      if (r) return NextResponse.json(r.body, { status: r.status, headers });
      throw error;
    }
  } catch (error) {
    return errorResponse(error);
  }
}
