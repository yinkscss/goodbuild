// @vitest-environment node
import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

import { createTestDb, type Db } from "@/server/db/client";
import { balances, messages, projects, turnJobs, usageEvents, users } from "@/server/db/schema";

let db: Db;
let session: { user: { id: string; wallet: string } } | null = null;
vi.mock("@/server/db/client", async (original) => ({ ...(await original<typeof import("@/server/db/client")>()), getDb: async () => db }));
vi.mock("@/server/jobs", () => ({ kickWorker: () => undefined }));
vi.mock("@/server/auth/http", async (original) => {
  const real = await original<typeof import("@/server/auth/http")>();
  const { AuthError } = await import("@/server/auth/errors");
  return {
    ...real,
    requireSession: async () => {
      if (!session) throw new AuthError("unauthenticated");
      return session;
    },
  };
});

import { CAP_MESSAGE } from "@/server/credits/cap";
import { postLedgerEntry } from "@/server/credits/ledger";
import { POST } from "./route";

/** Uses the D28/D30 free allowances, kept as the FREE_POLICY=legacy off switch (D123). */
process.env.FREE_POLICY = "legacy";


const send = (id: string, body: object) => POST(new Request(`http://localhost:3000/api/projects/${id}/turns`, { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id }) } as never);

describe("POST turns", () => {
  let userId: string;
  let projectId: string;

  beforeEach(async () => {
    db = await createTestDb();
    const wallet = `0x${randomUUID().replaceAll("-", "")}`;
    const [u] = await db.insert(users).values({ wallet }).returning({ id: users.id });
    userId = u.id;
    session = { user: { id: userId, wallet } };
    const [p] = await db.insert(projects).values({ ownerId: userId, name: "P", chainId: 11142220, currentVersion: 1 }).returning({ id: projects.id });
    projectId = p.id;
  });

  const useUpFree = () => db.insert(usageEvents).values({ userId, callId: randomUUID(), model: "m", inputTokens: 1, outputTokens: 1, providerCostMicro: 0, chargedMicro: 200_000, markupBps: 2500 });

  it("queues a free build as before", async () => {
    const res = await send(projectId, { prompt: "Build it" });
    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body).toMatchObject({ status: "queued" });
    const [job] = await db.select().from(turnJobs).where(eq(turnJobs.id, body.jobId));
    expect([job.funding, job.holdMicro]).toEqual(["free", 0]);
  });

  it("validates the public choice, requires owner authentication, and saves Fast on the job", async () => {
    expect((await send(projectId, { prompt: "Build it", modelMode: "expert" })).status).toBe(400);
    vi.stubEnv("AI_CREDITS_SONNET_ENABLED", "");
    try {
      expect((await send(projectId, { prompt: "Build it", modelMode: "advanced" })).status).toBe(409);
      expect(await db.select().from(turnJobs)).toHaveLength(0);
    } finally { vi.unstubAllEnvs(); }
    const originalSession = session;
    session = null;
    expect((await send(projectId, { prompt: "Build it", modelMode: "fast" })).status).toBe(401);
    session = originalSession;
    const res = await send(projectId, { prompt: "Build it", modelMode: "fast" });
    expect(res.status).toBe(202);
    const body = await res.json();
    const [message] = await db.select().from(messages).where(eq(messages.id, body.messageId));
    expect(message.meta?.modelMode).toBe("fast");
  });

  it("idempotently replays a lost recovery acknowledgement without a duplicate job or hold", async () => {
    await useUpFree();
    await postLedgerEntry(db, {userId,kind:"deposit",amountMicro:5_000_000,idempotencyKey:"recovery-topup"});
    const key = randomUUID();
    const payload = {prompt:"Build the saved request",modelMode:"fast",admissionKey:key};
    const first = await send(projectId,payload);
    expect(first.status).toBe(202);
    const original = await first.json();
    // Even if the person selects Auto on their second explicit attempt, a lost response must not
    // silently schedule a second job at another tier. The first admitted job owns that key.
    const again = await send(projectId,{...payload,modelMode:"auto"});
    expect(again.status).toBe(202);
    expect(await again.json()).toEqual(original);
    expect(await db.select().from(turnJobs)).toHaveLength(1);
    const [m] = await db.select().from(messages).where(eq(messages.id,original.messageId));
    expect(m.meta?.modelMode).toBe("fast");
    const [balance] = await db.select().from(balances).where(eq(balances.userId,userId));
    expect(balance.reservedMicro).toBe(1_000_000);
    expect((await send(projectId,{...payload,prompt:"Different request"})).status).toBe(409);
    expect((await send(projectId,{...payload,modelMode:"advanced"})).status).toBe(400);
    expect((await send(projectId,{...payload,userMessageId:original.messageId})).status).toBe(400);
    expect((await db.select().from(turnJobs)).length).toBe(1);
    const secondKey = randomUUID();
    const [a,b] = await Promise.all([send(projectId,{...payload,admissionKey:secondKey}),send(projectId,{...payload,admissionKey:secondKey})]);
    expect(a.status).toBe(202);
    expect(b.status).toBe(202);
    expect(await a.json()).toEqual(await b.json());
    expect(await db.select().from(turnJobs)).toHaveLength(2);
    const [afterConcurrent] = await db.select().from(balances).where(eq(balances.userId,userId));
    expect(afterConcurrent.reservedMicro).toBe(2_000_000);

    // A different owner/project using the same client UUID gets a different namespaced message.
    const wallet = `0x${randomUUID().replaceAll("-","")}`;
    const [other] = await db.insert(users).values({wallet}).returning({id:users.id});
    const [otherProject] = await db.insert(projects).values({ownerId:other.id,name:"Other",chainId:11142220,currentVersion:1}).returning({id:projects.id});
    session={user:{id:other.id,wallet}};
    expect((await send(projectId,payload)).status).toBe(404);
    const otherResult = await send(otherProject.id,payload);
    expect(otherResult.status).toBe(202);
    expect((await otherResult.json()).messageId).not.toBe(original.messageId);
    expect(await db.select().from(turnJobs)).toHaveLength(3);
  });

  it("refuses at the free limit with the same 402 as before, and queues nothing", async () => {
    await useUpFree();
    const res = await send(projectId, { prompt: "Build it" });
    expect(res.status).toBe(402);
    expect(await res.json()).toEqual({ error: "free_limit", message: CAP_MESSAGE });
    expect(await db.select().from(turnJobs)).toEqual([]);
  });

  it("with credit, the same request queues a paid build and sets aside part of the balance", async () => {
    await useUpFree();
    await postLedgerEntry(db, { userId, kind: "deposit", amountMicro: 5_000_000, idempotencyKey: "topup:1" });
    const res = await send(projectId, { prompt: "Build it" });
    expect(res.status).toBe(202);
    const [job] = await db.select().from(turnJobs);
    expect([job.funding, job.holdMicro]).toEqual(["paid", 1_000_000]);
    const [b] = await db.select().from(balances).where(eq(balances.userId, userId));
    expect([b.balanceMicro, b.reservedMicro]).toEqual([5_000_000, 1_000_000]);
  });
});

describe("POST turns: first-message ideas and button ids (D175)", () => {
  let userId: string;
  let projectId: string;
  beforeEach(async () => {
    db = await createTestDb();
    const wallet = `0x${randomUUID().replaceAll("-", "")}`;
    const [u] = await db.insert(users).values({ wallet }).returning({ id: users.id });
    userId = u.id;
    session = { user: { id: userId, wallet } };
    const [p] = await db.insert(projects).values({ ownerId: userId, name: "P", chainId: 11142220, currentVersion: 0 }).returning({ id: projects.id });
    projectId = p.id;
  });
  const queueFirst = async (content: string) => (await db.insert(messages).values({ projectId, role: "user", content, status: "queued" }).returning({ id: messages.id }))[0].id;

  it("answers the landing page's vague first message with ideas, no job, and the same on a double submit", async () => {
    const first = await queueFirst("i want to build a gooddollar app");
    for (let i = 0; i < 2; i++) {
      const res = await send(projectId, { mode: "build", userMessageId: first });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ messageId: first, status: "answered" });
    }
    expect(await db.select().from(turnJobs)).toEqual([]);
    const replies = (await db.select().from(messages).where(eq(messages.projectId, projectId))).filter((m) => m.role === "assistant");
    expect(replies).toHaveLength(1);
    expect((replies[0].meta?.suggestions as string[]).length).toBe(3);
  });

  it("queues a concrete first message as before", async () => {
    const first = await queueFirst("A G$ tip jar for my blog");
    const res = await send(projectId, { mode: "build", userMessageId: first });
    expect(res.status).toBe(202);
  });

  it("saves the button id, and recognises an old client's button text", async () => {
    const res = await send(projectId, { mode: "build", prompt: "Fix the remaining errors from the last build." });
    expect(res.status).toBe(202);
    const { messageId } = await res.json();
    const [m] = await db.select().from(messages).where(eq(messages.id, messageId));
    expect(m.meta?.turnAction).toBe("repair");
    // A repair never plans first, even on a project with no version yet.
    expect(m.meta?.intake).toBeUndefined();
  });

  it("rejects an unknown action id", async () => {
    const res = await send(projectId, { mode: "build", prompt: "Start building", action: "launch_rockets" });
    expect(res.status).toBe(400);
  });
});
