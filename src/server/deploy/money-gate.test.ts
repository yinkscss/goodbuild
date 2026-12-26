// @vitest-environment node
// D270: the mainnet gate refuses known ways to lose or trap people's money, even when every exploit test is there and
// passes and the functions are called deposit and withdraw. Before D270 this exact pool went straight through.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import type { Hex, PublicClient } from "viem";

import { checkContracts } from "@/server/agent/checks";
import { loadFiles, saveFiles } from "@/server/agent/store";
import { contractModule, starterFiles } from "@/server/agent/template";
import { signInUser } from "@/server/auth/service";
import { createTestDb, type Db } from "@/server/db/client";
import { deployments, deployReviews } from "@/server/db/deploy-schema";
import { projects } from "@/server/db/schema";
import { createProjectFromPrompt } from "@/server/projects";
import type { buildPublishedApp } from "@/server/publish/build";
import { publishApp } from "@/server/publish/service";
import { setMainnetMode } from "@/server/settings/mainnet-access";
import { compileForDeploy } from "./compile";
import { exploitGate } from "./exploit-gate";
import { prepareDeploy, recordDeployment } from "./service";

const HEADER = "// SPDX-License-Identifier: MIT\npragma solidity ^0.8.24;\n";
const POOL = (extra = "") =>
  HEADER +
  `import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract GoodPool is ReentrancyGuard {
    error NotEnough();
    error TransferFailed();
    IERC20 public immutable gd;
    mapping(address => uint256) public balances;
    constructor(IERC20 gd_) { gd = gd_; }

    function deposit(uint256 amount) external nonReentrant {
        balances[msg.sender] += amount;
        if (!gd.transferFrom(msg.sender, address(this), amount)) revert TransferFailed();
    }
    function withdraw(uint256 amount) external nonReentrant {
        if (balances[msg.sender] < amount) revert NotEnough();
        balances[msg.sender] -= amount;
        if (!gd.transfer(msg.sender, amount)) revert TransferFailed();
    }
${extra}}
`;
const FROM_ANYONE = `
    function depositFrom(address payer, uint256 amount) external nonReentrant {
        balances[msg.sender] += amount;
        if (!gd.transferFrom(payer, address(this), amount)) revert TransferFailed();
    }
`;
// What the builder writes: the named tests are all there, and they pass. None of them tries the mistake.
const TESTS =
  HEADER +
  `import {Test, Actor} from "@goodbuild/Test.sol";
import {MockGoodDollar} from "@goodbuild/MockGoodDollar.sol";
import {GoodPool} from "../GoodPool.sol";
contract GoodPoolTest is Test {
    MockGoodDollar gd;
    GoodPool pool;
    Actor alice;
    Actor mallory;
    function setUp() public {
        gd = new MockGoodDollar();
        pool = new GoodPool(gd);
        alice = newActor();
        mallory = newActor();
        gd.mint(address(alice), 1_000e18);
        gd.mint(address(mallory), 1_000e18);
        alice.exec(address(gd), abi.encodeCall(gd.approve, (address(pool), 100e18)));
        alice.exec(address(pool), abi.encodeCall(pool.deposit, (100e18)));
    }
    function testExploitUnauthorizedCall() public { expectRevert(mallory, address(pool), abi.encodeCall(pool.withdraw, (1)), "a stranger has nothing to take"); }
    function testExploitReentrancyOverdraw() public { expectRevert(mallory, address(pool), abi.encodeCall(pool.withdraw, (100e18)), "can't take alice's"); }
    function testExploitDonationInflation() public {
        mallory.exec(address(gd), abi.encodeCall(gd.transfer, (address(pool), 500e18)));
        assertEq(pool.balances(address(alice)), 100e18, "a gift changes nobody's balance");
    }
}
`;
const WALLET = "0x7a3000000000000000000000000000000000e41c";
const project = (pool: string) => ({
  ...starterFiles(),
  "src/App.tsx": "x",
  "contracts/GoodPool.sol": pool,
  "contracts/test/GoodPool.t.sol": TESTS,
  "contracts/deploy.json": JSON.stringify({ contracts: [{ name: "GoodPool", args: { gd_: "${GOODDOLLAR}" } }] }),
  "src/contracts/GoodPool.ts": contractModule("GoodPool", []),
});

let db: Db;
let userId: string;
let projectId: string;

beforeEach(async () => {
  vi.stubEnv("MAINNET_DEFAULT_MODE", "everyone");
  db = await createTestDb();
  userId = (await signInUser(db, { wallet: WALLET, walletKind: "external", attestation: { ageOk: true, notUsPerson: true } })).id;
  await setMainnetMode(db, "everyone", null);
  projectId = (await createProjectFromPrompt(db, userId, { prompt: "a G$ savings pool", network: "celo", mainnetAllowed: true })).id;
});

describe("the mainnet gate and money mistakes (D270)", { timeout: 120_000 }, () => {
  it("refuses a vault-shaped pool whose tests all pass, which the old checks let through", async () => {
    const files = project(POOL(FROM_ANYONE));
    const before = await exploitGate(files, { check: async (...a) => ({ ...(await checkContracts(...a)), money: undefined }) });
    expect(before).toMatchObject({ problems: [], knownShape: true, exploitTests: "passed" });

    const run = vi.fn();
    const now = await exploitGate(files, { run });
    expect(now).toMatchObject({ unsafe: true, exploitTests: "failed", problems: [expect.stringMatching(/GoodPool\.depositFrom: .*approval another person gave/)] });
    expect(run).not.toHaveBeenCalled(); // no test result can change the answer
  });

  it("lets the sound version of the same pool through", async () => {
    expect(await exploitGate(project(POOL()))).toMatchObject({ problems: [], exploitTests: "passed", otherChains: [] });
  });

  it("stops the deploy with a message for the owner, and confirming a review doesn't get past it", async () => {
    await saveFiles(db, projectId, project(POOL(FROM_ANYONE)));
    await expect(prepareDeploy(db, { projectId, chainId: 42220, wallet: WALLET, ownerReviewed: true })).rejects.toMatchObject({ code: "money_at_risk", message: expect.stringMatching(/lose people's money/), details: [expect.stringMatching(/depositFrom/)] });
    expect(await db.select().from(deployReviews)).toEqual([]);
  });

  it("asks the owner about another blockchain even when the contract looks like a vault", async () => {
    await saveFiles(db, projectId, project(POOL("    mapping(address => string) public solanaAddress;\n    function setSolana(string calldata a) external { solanaAddress[msg.sender] = a; }\n")));
    await expect(prepareDeploy(db, { projectId, chainId: 42220, wallet: WALLET })).rejects.toMatchObject({ code: "needs_owner_review", message: expect.stringMatching(/mentions Solana.*can't see or move money on another blockchain/) });
    await expect(prepareDeploy(db, { projectId, chainId: 42220, wallet: WALLET, ownerReviewed: true })).resolves.toBeDefined();
  });

  it("won't record such a contract on the strength of a review from before these checks", async () => {
    await saveFiles(db, projectId, project(POOL(FROM_ANYONE)));
    const compiled = await compileForDeploy(await loadFiles(db, projectId));
    if (!compiled.ok) throw new Error(compiled.errors.join("\n"));
    await db.insert(deployReviews).values({ projectId, chainId: 42220, sourceHash: compiled.sourceHash, wallet: WALLET, exploitTests: "passed", custody: [] });
    const receipt = async () => ({ status: "success", contractAddress: "0x1111111111111111111111111111111111111111", blockNumber: BigInt(1) });
    const client = { waitForTransactionReceipt: receipt, getTransactionReceipt: receipt, getTransaction: async () => ({ from: WALLET, to: null, input: compiled.artifacts[0].bytecode }) } as unknown as PublicClient;
    const input = { projectId, userId, wallet: WALLET, runId: "r1", chainId: 42220, contractName: "GoodPool", txHash: `0x${"cd".repeat(32)}` as Hex, sourceHash: compiled.sourceHash as Hex, evmVersion: compiled.evmVersion };
    await expect(recordDeployment(db, input, { client })).rejects.toMatchObject({ code: "money_at_risk" });
    // Nor one that names another blockchain and that the owner never confirmed.
    await db.delete(deployReviews);
    await expect(recordDeployment(db, input, { client, exploitGate: async () => ({ problems: [], custody: [], knownShape: true, exploitTests: "passed", otherChains: ["Solana"] }) })).rejects.toMatchObject({ code: "not_reviewed" });
  });
});

describe("publishing an app whose contract is already on Celo (D270)", { timeout: 120_000 }, () => {
  const build = vi.fn(async () => [{ path: "index.html", mime: "text/html", bytes: new Uint8Array([1]) }]) as unknown as typeof buildPublishedApp;
  const deployed = async (pool: string | null, i: number) =>
    db.insert(deployments).values({
      projectId, userId, version: 1, runId: "r", chainId: 42220, contractName: "GoodPool", address: `0x${String(i).repeat(40)}`, deployer: WALLET, txHash: `0x${String(i).repeat(64)}`, blockNumber: i,
      compilerVersion: "0.8.28", evmVersion: "cancun", sourceHash: `0x${i}`, abi: [], createdAt: new Date(2026, 0, i), stdJsonInput: pool === null ? null : { sources: { "contracts/GoodPool.sol": { content: pool } } },
    });
  const publish = async () => {
    const [p] = await db.select().from(projects);
    return publishApp(db, p, "good-pool", { build, client: { readContract: vi.fn(async () => { throw new Error("offline"); }) } as never });
  };

  it("reads what was deployed, not the edited files, and allows it again after a sound redeploy", async () => {
    await saveFiles(db, projectId, project(POOL())); // fixed in the editor, not on Celo
    await deployed(POOL(FROM_ANYONE), 1);
    await expect(publish()).rejects.toMatchObject({ code: "money_at_risk", details: [expect.stringMatching(/depositFrom/)] });
    await deployed(POOL(), 2);
    await expect(publish()).resolves.toMatchObject({ live: true });
  });

  it("skips a pointer to one of GoodBuild's shared contracts, and doesn't fall back to an older contract", async () => {
    await saveFiles(db, projectId, project(POOL()));
    await deployed(POOL(FROM_ANYONE), 1);
    await deployed(POOL(), 2);
    await db.update(deployments).set({ master: "0x3333333333333333333333333333333333333333" }).where(eq(deployments.blockNumber, 2));
    await expect(publish()).resolves.toMatchObject({ live: true });
  });

  it("lets a deployment with no stored source through, and says so in the log", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await saveFiles(db, projectId, project(POOL()));
    await deployed(null, 1);
    await expect(publish()).resolves.toMatchObject({ live: true });
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/no stored source/), projectId, "GoodPool");
  });
});
