import { after, NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { getOwnedProject } from "@/server/projects";
import { getParticipant, ownEntry, saveEntry, saveParticipant, CommunityError } from "@/server/hackathon/community";
import { payHackathonBonusAfterEntry } from "@/server/daily-build/runtime";
import { publishedAppUrl, publishedAppsDomain } from "@/lib/published-host";
import { effectiveHost } from "@/server/edge";
import { publications } from "@/server/db/publish-schema";

const bodySchema = z.object({ projectId: z.uuid() });
const headers = { "Cache-Control": "no-store" };

/** Add a builder's own GoodBuild app to the hackathon using details already saved with the build. */
export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return NextResponse.json({ message: "Choose one of your GoodBuild apps." }, { status: 400, headers });

    const db = await getDb();
    const owned = await getOwnedProject(db, body.data.projectId, session.user.id);
    if (!owned) return NextResponse.json({ message: "That app isn't in your GoodBuild account." }, { status: 404, headers });

    let participant = await getParticipant(db, session.user.id);
    if (!participant && session.user.email) {
      participant = await saveParticipant(db, session.user, { email: session.user.email });
    }
    if (!participant) {
      return NextResponse.json({ message: "Add a contact email in your hackathon signup first." }, { status: 400, headers });
    }

    const existing = await ownEntry(db, session.user.id);
    const firstPrompt = owned.messages.find((message) => message.role === "user")?.content.trim() ?? "";
    const pitch = (firstPrompt || `${owned.project.name}, built with GoodBuild.`).slice(0, 160).trim();
    const [publication] = await db.select({ slug: publications.slug })
      .from(publications)
      .where(and(
        eq(publications.projectId, owned.project.id),
        isNull(publications.unpublishedAt),
        isNull(publications.disabledAt),
      ))
      .limit(1);
    const liveUrl = existing?.liveUrl || (publication
      ? publishedAppUrl(publication.slug, effectiveHost(request.headers), publishedAppsDomain())
      : "");

    const entry = await saveEntry(db, session.user, {
      alias: existing?.alias ?? session.user.displayName?.trim() ?? "GoodBuild builder",
      title: owned.project.name,
      pitch: pitch || `${owned.project.name}, built with GoodBuild.`,
      liveUrl,
      sourceUrl: existing?.sourceUrl ?? "",
    });

    try {
      // Adding a build's +₦15 reward happens after the response and never blocks the submission.
      after(() => payHackathonBonusAfterEntry(db, session.user));
    } catch {
      void payHackathonBonusAfterEntry(db, session.user);
    }
    return NextResponse.json(entry, { headers });
  } catch (error) {
    if (error instanceof CommunityError) {
      return NextResponse.json({ message: error.message }, { status: error.status, headers });
    }
    return errorResponse(error);
  }
}
