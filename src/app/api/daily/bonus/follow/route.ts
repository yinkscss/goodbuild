import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { MAX_IMAGE_BYTES, claimFollowBonus } from "@/server/daily-build/follow";
import { limited } from "@/server/daily-build/limit";
import { dailyErrorResponse, followModel, payDeps, readIdentity } from "@/server/daily-build/runtime";

export const maxDuration = 60;

/**
 * The follow-on-X bonus (D209): a screenshot of the @goodbuildit profile showing "Following", as multipart `image`.
 * A cheap vision model reads it; ₦200 is paid once per verified person, at most 3 tries a day. The image is read in
 * memory and never saved. With no AI key configured the claim waits for the owner.
 */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    if (limited(session.user.id)) return NextResponse.json({ error: "rate_limited", message: "Too many tries. Wait a minute." }, { status: 429 });
    // Refuse a big upload before reading it: the body is the picture plus a little form framing.
    if (Number(request.headers.get("content-length") ?? 0) > MAX_IMAGE_BYTES + 64 * 1024) return NextResponse.json({ error: "bad_image", message: "Upload a PNG, JPEG or WebP screenshot under 4 MB." }, { status: 413 });
    const form = await request.formData().catch(() => null);
    const file = form?.get("image");
    const image = file instanceof File && file.size <= MAX_IMAGE_BYTES ? new Uint8Array(await file.arrayBuffer()) : null;
    const db = await getDb();
    try {
      const result = await claimFollowBonus(db, session.user, image, { ...payDeps(), readIdentity, model: followModel() });
      return NextResponse.json(result);
    } catch (error) {
      const r = dailyErrorResponse(error);
      if (r) return NextResponse.json(r.body, { status: r.status });
      throw error;
    }
  } catch (error) {
    return errorResponse(error);
  }
}
