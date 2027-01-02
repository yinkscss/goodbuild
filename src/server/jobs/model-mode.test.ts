// @vitest-environment node
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createTestDb } from "@/server/db/client";
import { messages, projects, turnJobs } from "@/server/db/schema";
import { signInUser } from "@/server/auth/service";
import { createProjectFromPrompt } from "@/server/projects";
import { canStartPaidBuild } from "@/server/credits/cap";
import { postLedgerEntry } from "@/server/credits/ledger";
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
