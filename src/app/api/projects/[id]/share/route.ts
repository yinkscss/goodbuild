import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { ShareError, shareProject, shareStatus, stopSharing } from "@/server/share";

const headers = { "Cache-Control": "no-store, private" };

function shareErrorResponse(error: unknown) {
  if (error instanceof ShareError) return NextResponse.json({ error: error.code }, { status: error.status, headers });
  return errorResponse(error);
}

/** The project's share link, or null when it isn't shared (D238). Owner only. */
export async function GET(_request: Request, ctx: RouteContext<"/api/projects/[id]/share">) {
  try {
    const session = await requireSession();
    const { id } = await ctx.params;
    return NextResponse.json({ share: await shareStatus(await getDb(), id, session.user.id) }, { headers });
  } catch (error) {
    return shareErrorResponse(error);
  }
}

/** Share the newest saved version, or move an existing link to it. */
export async function POST(_request: Request, ctx: RouteContext<"/api/projects/[id]/share">) {
  try {
    const session = await requireSession();
    const { id } = await ctx.params;
    return NextResponse.json({ share: await shareProject(await getDb(), id, session.user.id) }, { headers });
  } catch (error) {
    return shareErrorResponse(error);
  }
}

/** Stop sharing: the link stops working. */
export async function DELETE(_request: Request, ctx: RouteContext<"/api/projects/[id]/share">) {
  try {
    const session = await requireSession();
    const { id } = await ctx.params;
    await stopSharing(await getDb(), id, session.user.id);
    return NextResponse.json({ share: null }, { headers });
  } catch (error) {
    return shareErrorResponse(error);
  }
}
