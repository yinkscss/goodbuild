// @vitest-environment node
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { signInUser } from "@/server/auth/service";
import { createTestDb, type Db } from "@/server/db/client";
import { messages } from "@/server/db/schema";
import { createProjectFromPrompt } from "@/server/projects";

import { scriptedModel, type ScriptedReply } from "./fake-model";
import { setV1HarnessForTests } from "./harness";
import { ProviderFundsError } from "./model";
import { runTurn } from "./runner";
import { loadFiles } from "./store";
import { lostTests } from "./test-strength";

const HEAD = "// SPDX-License-Identifier: MIT\npragma solidity ^0.8.24;\n";
const COUNTER = `${HEAD}contract Counter {\n  uint256 public count;\n  uint256 public best;\n  function add(uint256 n) external { count += n; }\n  function finish() external { if (count > best) best = count; count = 0; }\n}\n`;
const TEST_FILE = "contracts/test/Counter.t.sol";
const testFile = (body: string) => `${HEAD}import {Test} from "@goodbuild/Test.sol";\nimport {Counter} from "../Counter.sol";\ncontract CounterTest is Test {\n  Counter c;\n  function setUp() public { c = new Counter(); }\n${body}}\n`;
const ADD = `  function testAdd() public { c.add(2); assertEq(c.count(), 2, "added"); }\n`;
const FINISH = `  function testFinish(uint256 n) public { n = bound(n, 1, 1e18); c.add(n); c.finish(); assertEq(c.best(), n, "kept"); }\n`;
const APP = 'export default function App() { return <main><h1>Counter</h1></main>; }\n';

const write = (path: string, content: string) => ({ name: "create_file", args: { path, content } });
const SPEC = {
  summary: "A counter people add to.",
  direction: "Calm and simple.",
  pages: [{ route: "/", purpose: "Count", elements: ["Counter"] }],
  contracts: [{ name: "Counter", purpose: "Counts", functions: [{ name: "add", who: "anyone", does: "Adds" }], invariants: ["The best count is kept"] }],
  acceptance: [{ name: "Home loads", needs: "local", steps: [{ goto: "/" }, { expect: { text: "Counter" } }] }],
};
const change = (test: string): ScriptedReply[] => [{ tools: [{ name: "write_spec", args: SPEC }] }, { tools: [write("contracts/Counter.sol", COUNTER), ...(test ? [write(TEST_FILE, test)] : [])] }, { text: "Counter is written." }, { tools: [write("src/App.tsx", APP)] }, { text: "Built a counter." }];

describe("the contract test pass in a build (D280)", { timeout: 120_000 }, () => {
  let db: Db;
  let userId: string;
  let projectId: string;
  let queuedId: string;

  beforeEach(async () => {
    setV1HarnessForTests(false);
    db = await createTestDb();
    userId = (await signInUser(db, { wallet: "0x1111111111111111111111111111111111111111", walletKind: "external", attestation: { ageOk: true, notUsPerson: true } })).id;
    projectId = (await createProjectFromPrompt(db, userId, { prompt: "A counter", network: "celo-sepolia" })).id;
    const [m] = await db.select().from(messages).where(eq(messages.projectId, projectId));
    queuedId = m.id;
  });
  afterEach(() => setV1HarnessForTests(true));

  const build = async (replies: ScriptedReply[], testStrength = true) => {
    const { client, requests } = scriptedModel(replies);
    const record = await runTurn({ db, model: client, testStrength }, { projectId, userId, mode: "build", userMessageId: queuedId }, () => {});
    return { record, requests, files: await loadFiles(db, projectId), step: (id: string) => record.steps.find((s) => s.id === id) };
  };

  it("asks the builder for the tests that are missing, once, and keeps them", async () => {
    const { record, requests, files, step } = await build([...change(testFile(ADD)), { tools: [write(TEST_FILE, testFile(ADD + FINISH))] }, { text: "Added." }]);
    expect(record.status).toBe("ready");
    expect(String(requests.at(-2)?.messages.at(-1)?.content)).toContain("no passing test calls finish() successfully");
    expect(files[TEST_FILE]).toContain("testFinish");
    expect(step("strength")?.detail).toBe("1 gap found");
    expect(step("strength:fix")).toMatchObject({ status: "done", detail: "added, and they all pass" });
  });

  it("puts everything back when a new test fails, and the build still finishes", async () => {
    const wrong = FINISH.replace("c.best(), n,", "c.best(), n + 1,");
    const { record, files, step } = await build([...change(testFile(ADD)), { tools: [write(TEST_FILE, testFile(ADD + wrong))] }, { text: "Added." }]);
    expect(record.status).toBe("ready");
    expect(record.checks).toEqual({ errors: 0, warnings: 0 });
    expect(files[TEST_FILE]).toBe(testFile(ADD));
    expect(step("strength:fix")?.detail).toMatch(/left as it was/);
  });

  it("keeps the finished build when the model stops working half-way through the extra step", async () => {
    const wrong = FINISH.replace("c.best(), n,", "c.best(), n + 1,");
    const { record, files, step } = await build([...change(testFile(ADD)), { tools: [write(TEST_FILE, testFile(ADD + wrong))] }, { fails: new ProviderFundsError("402 Insufficient Balance") }]);
    expect(record).toMatchObject({ status: "ready", checks: { errors: 0, warnings: 0 } });
    expect(files[TEST_FILE]).toBe(testFile(ADD));
    expect(step("strength:fix")).toMatchObject({ status: "done", detail: expect.stringMatching(/cut short/) });
    expect(record.steps.filter((s) => s.status === "running")).toEqual([]);
  });

  it("puts everything back when a test was taken away", async () => {
    const { files } = await build([...change(testFile(ADD)), { tools: [write(TEST_FILE, testFile(FINISH))] }, { text: "Added." }]);
    expect(files[TEST_FILE]).toBe(testFile(ADD));
  });

  it("asks nothing when nothing is missing", async () => {
    const full = await build(change(testFile(ADD + FINISH)));
    expect(full.step("strength")?.detail).toBe("nothing is missing");
    expect(full.requests).toHaveLength(5);
  });
  it("doesn't ask for tests in a small contract on the test network", async () => {
    expect((await build(change(""))).step("strength")).toBeUndefined();
  });
  it("can be turned off", async () => {
    expect((await build(change(testFile(ADD)), false)).step("strength")).toBeUndefined();
  });

  it("knows which tests are gone", () => {
    expect(lostTests({ [TEST_FILE]: testFile(ADD + FINISH) }, { "contracts/test/Other.t.sol": testFile(ADD) })).toEqual(["testFinish"]);
    // Commented out is gone, and so is one of two suites that share a name.
    expect(lostTests({ [TEST_FILE]: testFile(ADD + FINISH) }, { [TEST_FILE]: testFile(`${ADD}/* ${FINISH} */`) })).toEqual(["testFinish"]);
    expect(lostTests({ [TEST_FILE]: testFile(ADD), "contracts/test/Other.t.sol": testFile(ADD) }, { [TEST_FILE]: testFile(ADD) })).toEqual(["testAdd"]);
  });
});
