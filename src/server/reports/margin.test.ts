// @vitest-environment node
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { createTestDb } from "@/server/db/client";
import { messages, turnJobs, usageEvents } from "@/server/db/schema";
import { signInUser } from "@/server/auth/service";
import { createProjectFromPrompt } from "@/server/projects";
import { postLedgerEntry } from "@/server/credits/ledger";
import { MIN_SAMPLES, pickEstimates, readEstimates } from "@/server/credits/estimates";
import { formatMargin, marginReport } from "./margin";

async function setup() {
  const db = await createTestDb();
  const user = await signInUser(db, { wallet: "0xm1", walletKind: "external", attestation: { ageOk: true, notUsPerson: true } });
  const project = await createProjectFromPrompt(db, user.id, { prompt: "a tip jar", network: "celo-sepolia" });
  return { db, userId: user.id, projectId: project.id };
}

/** A finished turn whose model calls were charged `charged` in total. */
async function turn(s: Awaited<ReturnType<typeof setup>>, opts: { mode?: "build" | "plan"; baseVersion?: number; charged: number; cost?: number; funding?: "paid" | "platform" | "free"; at?: string; status?: "done" | "error" }) {
  const [reply] = await s.db.insert(messages).values({ projectId: s.projectId, role: "assistant", content: "ok", status: "done" }).returning();
  await s.db.insert(turnJobs).values({ projectId: s.projectId, userId: s.userId, mode: opts.mode ?? "build", prompt: "x", userMessageId: randomUUID(), assistantMessageId: reply.id, funding: "free", status: opts.status ?? "done", baseVersion: opts.baseVersion ?? 1, createdAt: new Date(opts.at ?? Date.now()) });
  await s.db.insert(usageEvents).values({ userId: s.userId, projectId: s.projectId, messageId: reply.id, callId: randomUUID(), model: "deepseek-flash", inputTokens: 1, outputTokens: 1, providerCostMicro: opts.cost ?? Math.round(opts.charged / 1.25), chargedMicro: opts.charged, markupBps: 2500, funding: opts.funding ?? "paid", createdAt: new Date(opts.at ?? Date.now()) });
}

describe("real build estimates (D185)", () => {
  it("takes the median and the 90th percentile of finished turns per kind, and leaves out kinds with too little data", async () => {
    const s = await setup();
    for (let i = 1; i <= 20; i++) await turn(s, { charged: i * 10_000 });
    for (let i = 0; i < MIN_SAMPLES - 1; i++) await turn(s, { mode: "plan", charged: 1_000 });
    await turn(s, { charged: 9_000_000, status: "error" });
    const real = await readEstimates(s.db);
    expect(real.edit).toEqual({ typicalMicro: 105_000, highMicro: 181_000, samples: 20 });
    expect(real.plan).toBeUndefined();
    expect(real.first).toBeUndefined();
  });

  it("falls back to the formula per kind, and prices the next part as payments when it is", () => {
    const real = { edit: { typicalMicro: 70_000, highMicro: 210_000, samples: 70 }, payments: { typicalMicro: 90_000, highMicro: 250_000, samples: 30 } };
    const formula = { buildMicro: 740_000, planMicro: 20_000 };
    expect(pickEstimates(real, { firstBuild: false, nextIsPayments: true }, formula)).toEqual({ buildMicro: 70_000, planMicro: 20_000, buildHighMicro: 210_000, nextPartMicro: 90_000 });
    expect(pickEstimates(real, { firstBuild: true, nextIsPayments: false }, formula)).toEqual({ buildMicro: 740_000, planMicro: 20_000, buildHighMicro: 740_000, nextPartMicro: 70_000 });
  });
});

describe("margin report (D185)", () => {
  it("sets charges less refunds against every cost, by who paid, per week", async () => {
    const s = await setup();
    await turn(s, { charged: 125_000, cost: 100_000, funding: "paid", at: "2026-11-24T10:00:00Z" });
    await turn(s, { charged: 0, cost: 40_000, funding: "platform", at: "2026-11-25T10:00:00Z" });
    await postLedgerEntry(s.db, { userId: s.userId, kind: "deposit", amountMicro: 1_000_000, idempotencyKey: `t:${randomUUID()}` });
    const [entry] = (await postLedgerEntry(s.db, { userId: s.userId, kind: "adjust", amountMicro: 25_000, idempotencyKey: `r:${randomUUID()}`, refType: "scope_refund" }).then((p) => [p.entry]));
    expect(entry.amountMicro).toBe(25_000);
    const report = await marginReport(s.db, { weeks: 52, now: new Date() });
    const week = report.weeks.find((w) => w.week === "2026-11-23")!;
    expect(week).toMatchObject({ costPaidMicro: 100_000, costPlatformMicro: 40_000, builds: 2 });
    expect(week.chargedMicro + week.refundedMicro).toBe(125_000);
    expect(formatMargin(report)).toContain("AI margin since");
  });
});
