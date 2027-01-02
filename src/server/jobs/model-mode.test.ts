// @vitest-environment node
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createTestDb } from "@/server/db/client";
import { messages, projects, turnJobs } from "@/server/db/schema";
import { signInUser } from "@/server/auth/service";
import { createProjectFromPrompt } from "@/server/projects";
import { canStartPaidBuild } from "@/server/credits/cap";
import { headroomMicro } from "@/server/credits/holds";
import { postLedgerEntry } from "@/server/credits/ledger";
import { withClaudeCredits } from "@/server/agent/ai-credits";
import { ModelUnavailableError, type ModelClient } from "@/server/agent/model";
import { scriptedModel } from "@/server/agent/fake-model";
import { runTurn } from "@/server/agent/runner";
import { claimJob, jobContext, startTurn } from "./jobs";

const enabled = {
  FREE_POLICY: "verified",
  AI_CREDITS_BASE_URL: "http://gateway/v1",
  AI_CREDITS_SONNET_ENABLED: "1",
  AI_CREDITS_SONNET_API_KEY: "synthetic",
  AI_CREDITS_SONNET_VERIFIED_PEER: "1234567890123456789012345678901234567890",
};
async function fixture() {
  const db = await createTestDb();
  const user = await signInUser(db, { wallet: "0xabc", walletKind: "external", attestation: { ageOk: true, notUsPerson: true } });
  const project = await createProjectFromPrompt(db, user.id, { prompt: "A club page", network: "celo-sepolia" });
  return { db, args: { userId: user.id, projectId: project.id, mode: "build" as const, prompt: "Make it green" } };
}
describe("request quality admission and persistence", { timeout: 60_000 }, () => {
  it("requires ownership, a configured route, established build and credit funding", async () => {
    const { db, args } = await fixture();
    const advanced = { ...args, modelMode: "advanced" as const };
    await expect(startTurn(db, advanced, enabled)).rejects.toThrow("model_mode_unavailable");
    await db.update(projects).set({ currentVersion: 1 }).where(eq(projects.id, args.projectId));
    await expect(startTurn(db, advanced, { ...enabled, AI_CREDITS_SONNET_ENABLED: "" })).rejects.toThrow("model_mode_unavailable");
    await expect(startTurn(db, { ...advanced, mode: "plan" }, enabled)).rejects.toThrow("model_mode_unavailable");
    expect(await startTurn(db, advanced, enabled)).toHaveProperty("refused");
    expect(await canStartPaidBuild(db, args, enabled)).toBe(false);
    await expect(startTurn(db, { ...advanced, userId: "00000000-0000-4000-8000-000000000002" }, enabled)).rejects.toThrow("project_not_found");
    expect(await db.select().from(turnJobs)).toHaveLength(0);
    await postLedgerEntry(db, { userId: args.userId, kind: "deposit", amountMicro: 5_000_000, idempotencyKey: "fixture" });
    // Exempt user must not silently spend platform funds in advanced mode.
    await expect(startTurn(db, advanced, { ...enabled, UNCAPPED_WALLETS: "0xabc" })).rejects.toThrow("model_mode_unavailable");
    expect(await canStartPaidBuild(db, args, enabled)).toBe(true);
    expect(await canStartPaidBuild(db, args, { ...enabled, UNCAPPED_WALLETS: "0xabc" })).toBe(false);
    const started = await startTurn(db, advanced, enabled);
    if (!("job" in started)) throw Error("Expected admitted credit build");
    expect(started.job.funding).toBe("paid");
    expect(started.job.holdMicro).toBeGreaterThan(0);
    const [msg] = await db.select().from(messages).where(eq(messages.id, started.job.userMessageId));
    expect(msg.meta?.modelMode).toBe("advanced");
    const claimed = await claimJob(db, "advanced-fixture");
    if (!claimed) throw Error("Job not claimed");
    const model = scriptedModel([{text:"Done"}]);
    const ctx = await jobContext(db, claimed, "advanced-fixture", new AbortController().signal);
    await runTurn({db, model:model.client, job:ctx}, {projectId:args.projectId,userId:args.userId,mode:"build",userMessageId:claimed.userMessageId},()=>{});
    expect(model.requests.some(r => r.tier === "strong" && r.strictClaude)).toBe(true);
    expect(model.requests.filter(r => r.strictClaude).every(r => r.tier === "strong")).toBe(true);
  });

  it("Advanced does not borrow the legacy overdraft for an unaffordable strong call", async () => {
    const {db,args} = await fixture();
    await db.update(projects).set({ currentVersion: 1 }).where(eq(projects.id, args.projectId));
    await postLedgerEntry(db, { userId: args.userId, kind: "deposit", amountMicro: 1, idempotencyKey: "tiny-fixture" });
    const started = await startTurn(db, { ...args, modelMode: "advanced" }, { ...enabled, PAID_MIN_START_MICRO: "1" });
    if (!("job" in started)) throw Error("Expected admitted tiny credit build");
    expect(await db.transaction(tx => headroomMicro(tx as unknown as typeof db, started.job.id, {overdraft:false}))).toBe(1);
    const claimed = await claimJob(db, "tiny-fixture");
    if (!claimed) throw Error("Job not claimed");
    const model = scriptedModel([{text:"Would have cost money"}]);
    const ctx = await jobContext(db, claimed, "tiny-fixture", new AbortController().signal);
    const record = await runTurn({db, model:model.client, job:ctx}, {projectId:args.projectId,userId:args.userId,mode:"build",userMessageId:claimed.userMessageId},()=>{});
    expect(model.requests.filter(r => r.strictClaude)).toHaveLength(0);
    expect(record.paused === "credits" || record.error?.includes("credits ran out")).toBe(true);
  });

  it("does not re-ask or switch providers after a partial routed response in Auto", async () => {
    const {db, args} = await fixture();
    const started = await startTurn(db, args, { FREE_POLICY: "legacy" });
    if (!("job" in started)) throw Error("Expected admitted build");
    const claimed = await claimJob(db, "interrupted-fixture");
    if (!claimed) throw Error("Job not claimed");
    let routed = 0, direct = 0;
    const route: ModelClient = { async *stream() { routed++; yield { type: "text", delta: "Partial" }; throw new ModelUnavailableError("synthetic network break"); } };
    const firstPass = scriptedModel([
      {tools:[{name:"set_plan",args:{summary:"A club",steps:["Write the page"]}}]},
      {tools:[{name:"create_file",args:{path:"src/App.tsx",content:'import { Missing } from "./Missing"; export default function App(){return <main><Missing /></main>}'}}]},
      {text:"Done"},
    ]);
    const fallback: ModelClient = { async *stream(req) {
      if (req.tier === "strong") direct++;
      yield* firstPass.client.stream(req);
    } };
    // Use a routed provider on the first strong text call in the real runner.
    const model = withClaudeCredits(route, fallback, { until: 0 });
    const ctx = await jobContext(db, claimed, "interrupted-fixture", new AbortController().signal);
    await runTurn({db, model, job:ctx}, {projectId:args.projectId,userId:args.userId,mode:"build",userMessageId:claimed.userMessageId},()=>{});
    expect(routed).toBe(1);
    expect(direct).toBe(0);
  });

  it("runs explicit Fast through real runner, including the strong fix steps, without changing funding", async () => {
    const {db,args} = await fixture();
    const started = await startTurn(db, { ...args, modelMode: "fast" }, { FREE_POLICY: "legacy" });
    if (!("job" in started)) throw Error("Expected admitted Fast build");
    const claimed = await claimJob(db, "fixture");
    if (!claimed) throw Error("Job not claimed");
    const model = scriptedModel([{tools:[{name:"set_plan",args:{summary:"Green club",steps:["Edit page"]}}]},{tools:[{name:"create_file",args:{path:"src/App.tsx",content:"export default function App(){return <main>Club</main>}"}}]},{text:"Done"}]);
    const ctx = await jobContext(db, claimed, "fixture", new AbortController().signal);
    await runTurn({db, model:model.client, job:ctx}, {projectId:args.projectId,userId:args.userId,mode:"build",userMessageId:claimed.userMessageId},()=>{});
    expect(model.requests.length).toBeGreaterThan(0);
    expect(model.requests.every(r => r.tier === "cheap" && !r.strictClaude)).toBe(true);
    const [finished] = await db.select().from(turnJobs).where(eq(turnJobs.id, claimed.id));
    expect(finished.setup?.modelMode).toBe("fast");
    expect(finished.funding).toBe(started.job.funding);
  });
});
