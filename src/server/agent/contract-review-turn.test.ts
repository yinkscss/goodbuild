// @vitest-environment node
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { celo } from "viem/chains";

import { signInUser } from "@/server/auth/service";
import { createTestDb, type Db } from "@/server/db/client";
import { messages, turnJobCalls, turnJobs, usageEvents } from "@/server/db/schema";
import { prepareDeploy } from "@/server/deploy/service";
import { claimJob, enqueueTurn, jobContext } from "@/server/jobs/jobs";
import { createProjectFromPrompt } from "@/server/projects";
import { setMainnetMode } from "@/server/settings/mainnet-access";
import { savedContractReview, type ContractReviewer } from "./contract-review";
import { REVIEW_CASES } from "./contract-review.cases";
import { scriptedModel, type ScriptedReply } from "./fake-model";
import { setV1HarnessForTests } from "./harness";
import { ProviderFundsError } from "./model";
import { runTurn } from "./runner";
import { loadFiles } from "./store";
import { LeaseLostError, type LoggedCall } from "./turn-progress";

const BAD = REVIEW_CASES.find((c) => c.id === "seller-releases")!.source;
const GOOD = REVIEW_CASES.find((c) => c.id === "ok-escrow")!.source;
const SOL = "contracts/Escrow.sol";
const APP = 'export default function App() { return <main><h1>Escrow</h1></main>; }\n';
const SPEC = {
  summary: "Pay when the work is done.",
  direction: "Calm and simple.",
  pages: [{ route: "/", purpose: "Deals", elements: ["Deals"] }],
  contracts: [{ name: "Escrow", purpose: "Holds a payment", functions: [{ name: "open", who: "anyone", does: "Pays in" }], invariants: ["Only the buyer releases"] }],
  acceptance: [{ name: "Home loads", needs: "local", steps: [{ goto: "/" }, { expect: { text: "Escrow" } }] }],
};
const write = (path: string, content: string) => ({ name: "create_file", args: { path, content } });
const first = (sol: string): ScriptedReply[] => [{ tools: [{ name: "write_spec", args: SPEC }] }, { tools: [write(SOL, sol)] }, { text: "Written." }, { tools: [write("src/App.tsx", APP)] }, { text: "Your escrow app is ready." }];
const FINDING = '{"findings":[{"contract":"Escrow","function":"release","attack":"The seller calls release before delivering and takes the money.","fix":"Only the buyer.","plain":"A seller could take the money."}]}';
const NOTHING = '{"findings":[]}';

describe("the second reader in a build (D284)", { timeout: 120_000 }, () => {
  let db: Db;
  let userId: string;
  let projectId: string;
  let queuedId: string;
  beforeEach(async () => {
    setV1HarnessForTests(false);
    db = await createTestDb();
    userId = (await signInUser(db, { wallet: "0x1111111111111111111111111111111111111111", walletKind: "external", attestation: { ageOk: true, notUsPerson: true } })).id;
    projectId = (await createProjectFromPrompt(db, userId, { prompt: "An escrow", network: "celo-sepolia" })).id;
    queuedId = (await db.select().from(messages).where(eq(messages.projectId, projectId)))[0].id;
  });
  afterEach(() => setV1HarnessForTests(true));

  const build = async (replies: ScriptedReply[], answers: Array<string | null>) => {
    const asked = vi.fn<ContractReviewer>(async () => answers.shift() ?? null);
    const { client, requests } = scriptedModel(replies);
    const record = await runTurn({ db, model: client, testStrength: false, contractReviewer: asked }, { projectId, userId, mode: "build", userMessageId: queuedId }, () => {});
    return { record, requests, asked, files: await loadFiles(db, projectId), step: (id: string) => record.steps.find((s) => s.id === id) };
  };

  it("has the builder fix what was found, looks again, and leaves nothing open", async () => {
    const r = await build([...first(BAD), { tools: [write(SOL, GOOD)] }, { text: "Fixed." }], [FINDING, NOTHING]);
    expect(r.record.status).toBe("ready");
    expect(r.files[SOL]).toBe(GOOD);
    expect(r.asked).toHaveBeenCalledTimes(2);
    expect(r.asked.mock.calls[0][0]).toContain("msg.sender != d.seller");
    expect(String(r.requests.at(-2)?.messages.at(-1)?.content)).toContain("takes the money");
    expect(r.step("money:fix")).toMatchObject({ status: "done", detail: "fixed, and every check still passes" });
    expect(await savedContractReview(db, projectId, r.files)).toEqual([]);
  });

  it("puts a repair back that breaks the contract, and keeps the report open for the deploy", async () => {
    const r = await build([...first(BAD), { tools: [write(SOL, "contract Escrow {")] }, { text: "Fixed." }], [FINDING]);
    expect(r.record).toMatchObject({ status: "ready", checks: { errors: 0 } });
    expect(r.files[SOL]).toBe(BAD);
    // A new test or another deploy setting doesn't hide it. A changed contract is a new question.
    expect(await savedContractReview(db, projectId, { ...r.files, "contracts/deploy.json": "{}", "contracts/test/New.t.sol": "x" })).toEqual([expect.stringMatching(/^A seller could take the money\.\nEscrow\.release/)]);
    expect(await savedContractReview(db, projectId, { ...r.files, [SOL]: GOOD })).toBeNull();

    await setMainnetMode(db, "everyone", "0x1111111111111111111111111111111111111111");
    const gate = async () => ({ problems: [], custody: [], knownShape: true, exploitTests: "passed" as const });
    await expect(prepareDeploy(db, { projectId, chainId: celo.id, wallet: "0x1111111111111111111111111111111111111111" }, { exploitGate: gate })).rejects.toMatchObject({ code: "open_findings", details: [expect.stringMatching(/^A seller could take the money\.\nEscrow\.release/)] });
  });

  it.each([["nobody answers", null], ["the answer can't be read", "Looks good!"]])("finishes as usual when %s", async (_n, answer) => {
    const r = await build(first(BAD), [answer]);
    expect(r.record.status).toBe("ready");
    expect(r.record.contractReview).toBeUndefined();
    expect(r.step("money")).toMatchObject({ status: "done", detail: "skipped" });
  });

  it("finishes the build when the builder's model stops during the repair", async () => {
    const r = await build([...first(BAD), { fails: new ProviderFundsError("402") }], [FINDING]);
    expect(r.record.status).toBe("ready");
    expect(r.files[SOL]).toBe(BAD);
    expect(r.record.contractReview?.open).toHaveLength(1);
    expect(r.record.steps.filter((s) => s.status === "running")).toEqual([]);
  });

  it("doesn't ask about a contract that holds nobody's money", async () => {
    const counter = "// SPDX-License-Identifier: MIT\npragma solidity ^0.8.24;\ncontract Escrow {\n  uint256 public n;\n  function add() external { n += 1; }\n}\n";
    expect((await build(first(counter), [FINDING])).asked).not.toHaveBeenCalled();
  });
});

/** Every build in this file saves the reviewer's answers in the same list as the model's. */
const isAnswer = (c: LoggedCall) => c.deltas[0]?.startsWith('{"findings"') || (c.tier === "strong" && !c.usage.length);

describe("the second reader after a restart", { timeout: 240_000 }, () => {
  afterEach(() => setV1HarnessForTests(true));

  const start = async () => {
    setV1HarnessForTests(false);
    const db = await createTestDb();
    const userId = (await signInUser(db, { wallet: "0x1111111111111111111111111111111111111111", walletKind: "external", attestation: { ageOk: true, notUsPerson: true } })).id;
    const projectId = (await createProjectFromPrompt(db, userId, { prompt: "An escrow", network: "celo-sepolia" })).id;
    const job = await enqueueTurn(db, { projectId, userId, mode: "build", prompt: "An escrow" });
    return { db, userId, projectId, job };
  };
  type World = Awaited<ReturnType<typeof start>>;
  const run = async ({ db, projectId, userId, job }: World, replies: ScriptedReply[], answers: Array<string | null>, crashAfter?: number) => {
    const owner = `w-${Math.random()}`;
    const claimed = await claimJob(db, owner);
    if (claimed?.id !== job.id) throw new Error("not claimed");
    const ctx = await jobContext(db, claimed, owner, new AbortController().signal);
    let saves = 0;
    const { client, requests } = scriptedModel(replies);
    const asked = vi.fn<ContractReviewer>(async () => answers.shift() ?? null);
    const record = await runTurn(
      { db, model: client, testStrength: false, contractReviewer: asked, job: { ...ctx, commit: async (fn) => {
        const out = await ctx.commit(fn);
        if (++saves === crashAfter) throw new LeaseLostError();
        return out;
      } } },
      { projectId, userId, mode: "build", userMessageId: claimed.userMessageId },
      () => {},
    );
    return { record, saves, requests, asked };
  };

  it.each([["an answer", [FINDING, NOTHING]], ["no answer", [null]]] as Array<[string, Array<string | null>]>)("carries on to the same result from every save point, with %s", async (_n, answers) => {
    const script = answers.length > 1 ? [...first(BAD), { tools: [write(SOL, GOOD)] }, { text: "Fixed." }] : first(BAD);
    const straight = await start();
    const ref = await run(straight, script, [...answers]);
    const files = await loadFiles(straight.db, straight.projectId);
    const billed = (await straight.db.select().from(usageEvents)).length;
    // The review is GoodBuild's cost: only the builder's own calls are billed.
    expect(billed).toBe(script.length);
    const from = Math.max(1, ref.saves - 6);
    for (let crashAfter = from; crashAfter < ref.saves; crashAfter++) {
      const label = `crash after save ${crashAfter}`;
      const w = await start();
      await expect(run(w, script, [...answers], crashAfter), label).rejects.toBeInstanceOf(LeaseLostError);
      await w.db.update(turnJobs).set({ leaseExpiresAt: sql`now() - interval '1 second'` }).where(eq(turnJobs.id, w.job.id));
      const saved = (await w.db.select().from(turnJobCalls).where(eq(turnJobCalls.jobId, w.job.id))).map((r) => r.data as unknown as LoggedCall);
      const reviews = saved.filter(isAnswer).length;
      const again = await run(w, script.slice(saved.length - reviews), answers.slice(reviews));
      expect(again.record.status, label).toBe("ready");
      expect(again.record.contractReview, label).toEqual(ref.record.contractReview);
      expect(await loadFiles(w.db, w.projectId), label).toEqual(files);
      expect(again.asked.mock.calls.length, label).toBe(answers.length - reviews);
      expect(again.requests.length, label).toBe(script.length - (saved.length - reviews));
      expect((await w.db.select().from(usageEvents)).length, label).toBe(billed);
    }
  });
});
