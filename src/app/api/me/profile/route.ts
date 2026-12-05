import { NextResponse } from "next/server";

import { NAME_ERRORS, profilePatchSchema } from "@/lib/profile";
import { profileTooOften, readProfile, saveProfile } from "@/server/account/profile";
import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";

const NO_STORE = { "Cache-Control": "no-store" };
const PICTURE_ERROR = "Pick one of the pictures.";

/** The signed-in person's display name and picture (D204). */
export async function GET() {
  try {
    const session = await requireSession();
    return NextResponse.json(await readProfile(await getDb(), session.user.id), { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Change the name, the picture, or both. A null clears one. Errors come back in plain words. */
export async function PATCH(request: Request) {
  try {
    const session = await requireSession();
    if (profileTooOften(session.user.id)) {
      return NextResponse.json({ error: "slow_down", message: "That's a lot of changes. Try again in a minute." }, { status: 429, headers: NO_STORE });
    }
    const parsed = profilePatchSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      const issue = parsed.error.issues[0]?.message ?? "";
      const known = (Object.values(NAME_ERRORS) as string[]).includes(issue) || issue === PICTURE_ERROR;
      return NextResponse.json({ error: "invalid", message: known ? issue : "That didn't look right. Check it and try again." }, { status: 400, headers: NO_STORE });
    }
    return NextResponse.json(await saveProfile(await getDb(), session.user.id, parsed.data), { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}
