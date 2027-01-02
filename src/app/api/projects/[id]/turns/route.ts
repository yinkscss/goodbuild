import { NextResponse } from "next/server";
import { z } from "zod";

import { claudeCreditsConfig } from "@/server/agent/ai-credits";
import { MODEL_MODES } from "@/lib/model-modes";
import { PROMPT_MAX_LENGTH } from "@/lib/prompt";
import { errorResponse, requireSession } from "@/server/auth/http";
import { getDb } from "@/server/db/client";
import { kickWorker } from "@/server/jobs";
import { readGoodIdentityOnCelo } from "@/server/goodid";
import { startTurn } from "@/server/jobs/jobs";
import { dbAssetStore } from "@/server/agent/asset-store";
import { shouldPlanFirst } from "@/server/agent/plan-first";
import { getOwnedProject } from "@/server/projects";
import { answerWithIdeas } from "@/server/agent/first-ideas";
import { TURN_ACTIONS, actionFromText } from "@/lib/turn-actions";

const body = z
  .object({
    mode: z.enum(["build", "plan"]).default("build"),
    prompt: z.string().trim().min(1).max(PROMPT_MAX_LENGTH).optional(),
    userMessageId: z.string().uuid().optional(),
    admissionKey: z.string().uuid().optional(),
    /** "Skip, just build it" while the questions are still being written. */
    buildFromIntake: z.boolean().optional(),
    skipPlan: z.boolean().optional(),
    continueDelivery: z.boolean().optional(),
    /** D190: thinking on for this message (the brain pill in the composer). Off by default, for speed. */
    think: z.boolean().optional(),
    modelMode: z.enum(MODEL_MODES).optional(),
    /** The canned button this send came from (D175). Old clients send none: their button texts are recognised. */
    action: z.enum(TURN_ACTIONS).optional(),
    /** Files attached in the composer since the last message: they show in this message's bubble. */
    assetIds: z.array(z.string().uuid()).max(50).optional(),
  })
  .refine((b) => b.prompt || b.userMessageId, { message: "prompt or userMessageId is required" })
  .refine((b) => !b.admissionKey || Boolean(b.prompt && !b.userMessageId && b.mode === "build" && (b.modelMode === "auto" || b.modelMode === "fast")), { message: "admissionKey is for a new explicit recovery build" });

/**
 * Queue an agent turn (P18). The prompt is saved as a queued user message and a job is created;
 * a background worker runs it. The response carries the job id; stream its events from
 * GET /api/projects/[id]/turns/[jobId]/events. Follow-ups queue behind a running turn.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/projects/[id]/turns">) {
  try {
    const session = await requireSession();
    const { id } = await ctx.params;
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });

    const db = await getDb();
    const owned = await getOwnedProject(db, id, session.user.id);
    if (!owned) return NextResponse.json({ error: "not_found" }, { status: 404 });
    if (parsed.data.userMessageId && !owned.messages.some((m) => m.id === parsed.data.userMessageId && m.role === "user")) {
      return NextResponse.json({ error: "message_not_found" }, { status: 404 });
    }
    const { skipPlan, mode, prompt, userMessageId } = parsed.data;
    if (parsed.data.modelMode === "advanced" && (!claudeCreditsConfig("sonnet") || mode !== "build" || !owned.project.currentVersion)) throw new Error("model_mode_unavailable");
    // Only this project's files, and only on a new message (an existing one keeps what it had).
    let assetIds: string[] | undefined;
    if (parsed.data.assetIds && prompt && !userMessageId) {
      const owns = new Set((await dbAssetStore(db).list(id)).map((a) => a.id));
      assetIds = [...new Set(parsed.data.assetIds)].filter((a) => owns.has(a));
    }
    const action = parsed.data.action ?? actionFromText(prompt);
    // A first message that asks what to build, or names nothing to build, gets three ready ideas: no job, no credits (D175).
    if (!parsed.data.admissionKey && !action && mode === "build" && !skipPlan && !parsed.data.assetIds?.length) {
      const text = prompt ?? owned.messages.find((m) => m.id === userMessageId)?.content ?? "";
      const answered = await answerWithIdeas(db, { projectId: id, text, userMessageId });
      if (answered) return NextResponse.json({ messageId: answered, status: "answered" }, { status: 200 });
    }
    // First send plans first (D32), whichever screen it came from: the server decides, not the client.
    const intake = await shouldPlanFirst(db, { projectId: id, userId: session.user.id, prompt, skipPlan, action });
    // The check, the hold and the queueing are one step, under a lock on this user's balance (D49).
    const started = await startTurn(db, { projectId: id, userId: session.user.id, mode: intake ? "plan" : mode, prompt, userMessageId, admissionKey: parsed.data.admissionKey, intake, assetIds, buildFromIntake:parsed.data.buildFromIntake, continueDelivery: parsed.data.continueDelivery, modelMode: parsed.data.modelMode, action, ...(parsed.data.think ? { think: true } : {}) }, process.env, { readIdentity: readGoodIdentityOnCelo });
    if ("refused" in started) return NextResponse.json({ error: started.refused.reason, message: started.refused.message }, { status: 402 });
    const { job } = started;
    kickWorker();
    return NextResponse.json({ jobId: job.id, messageId: job.userMessageId, status: job.status }, { status: 202 });
  } catch (error) {
    if (error instanceof Error && error.message === "idempotency_conflict") return NextResponse.json({ error: "idempotency_conflict", message: "This recovery key already belongs to another request." }, { status: 409 });
    if (error instanceof Error && error.message === "model_mode_unavailable") return NextResponse.json({ error: "model_mode_unavailable", message: "Advanced is unavailable for this request. Select Auto or Fast. Advanced requires an available provider, credits and an existing build." }, { status: 409 });
    return errorResponse(error);
  }
}
