import { NextResponse } from "next/server";

import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { MAX_IMAGE_BYTES } from "@/server/daily-build/follow";
import { claimShareBonus } from "@/server/daily-build/share";
import { limited } from "@/server/daily-build/limit";
import { dailyErrorResponse, followModel, payDeps, readIdentity } from "@/server/daily-build/runtime";

export const maxDuration = 60;

/**
 * The share-on-X bonus (D216): a screenshot of today's published X post about the person's 28-day build that tags
 * @goodbuildit, as multipart `image`. ₦75 once per GoodDollar day, at most 3 tries a day. The same vision check and
 * owner review as the follow bonus.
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
      const result = await claimShareBonus(db, session.user, image, { ...payDeps(), readIdentity, model: followModel() });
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
