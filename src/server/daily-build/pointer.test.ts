// @vitest-environment node
// D252: pointer apps. Each product goes on Celo once as a shared master; a person's app day creates a 45-byte pointer to
// it through GoodBuildDaily's own `complete`, set up with their wallet in the same transaction. This runs the real flow
// in a local EVM: the master compiled from the template, the server's pointer creation code, GoodBuildDaily exactly as
// deployed on Celo mainnet, then the person's app used through the pointer.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

import { Common, Hardfork, Mainnet } from "@ethereumjs/common";
import { createEVM, type EVM } from "@ethereumjs/evm";
import { createAddressFromString, createZeroAddress, hexToBytes, bytesToHex } from "@ethereumjs/util";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { decodeFunctionResult, encodeDeployData, encodeFunctionData, getAddress, parseAbi, zeroAddress, type Abi, type Address, type Hex } from "viem";

vi.mock("server-only", () => ({}));

import { GOODDOLLAR_MAINNET } from "@/config/gooddollar";
import { DAILY_BUILDS } from "@/server/agent/daily-builds";
import { checkpoint } from "@/server/agent/store";
import { signInUser } from "@/server/auth/service";
import { createTestDb, type Db } from "@/server/db/client";
import { dailySources } from "@/server/db/daily-build-schema";
import { deployments } from "@/server/db/deploy-schema";
import { projects, users } from "@/server/db/schema";
import { prepareDeploy } from "@/server/deploy/service";
import { setMainnetMode } from "@/server/settings/mainnet-access";
import { loadPublicStats } from "@/server/stats/public-stats";

import { DAILY_ABI, type Completion } from "./contract";
import { isPointerTo, pointerCreationCode, pointerRuntime, pointerTarget, MASTERS, POINTER_DAY_GAS, POINTER_SETUP, type Masters } from "./pointer";
import { bytesForGas, deployGas, estimateDeployFeeWei } from "@/server/gas-grant/deploy-grant";
import { personalise } from "./rename";
import { assembleProduct, completeDay, prepareDay, type DailyTx } from "./service";
import { contractHash } from "./source";
import { verifyDailyDeployment } from "./verify";

const DAILY = getAddress("0x00000000000000000000000000000000000da11e");
const ENV = { DAILY_BUILD: "on", DAILY_CONTRACT_42220: DAILY };
const OWNER = getAddress("0x0b0e000000000000000000000000000000000001");
const GUEST = getAddress("0x9e57000000000000000000000000000000000001");
const GAS = BigInt(30_000_000);
const BLOCK = { header: { number: BigInt(1), coinbase: createZeroAddress(), timestamp: BigInt(1_800_000_000), difficulty: BigInt(0), prevRandao: new Uint8Array(32), gasLimit: GAS, baseFeePerGas: undefined, slotNumber: BigInt(0), getBlobGasPrice: () => undefined } };
const G = BigInt(10) ** BigInt(18);
const ERC20 = parseAbi(["function mint(address,uint256)", "function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)"]);
const SETUP = parseAbi(["function setUp(address publisher_, address pot_)"]);
const POOLED = parseAbi(["function publisher() view returns (address)", "function pot() view returns (address)", "function gd() view returns (address)"]);
const POT = parseAbi(["function token() view returns (address)", "function goalCount() view returns (uint256)"]);
/** The most a pointer app day may cost, all in (the whole contract cost 1.6M to 2.2M). */
const MAX_POINTER_GAS = 450_000;
const NOW = new Date(Date.UTC(2026, 11, 21, 13, 0, 0));
const hash = () => `0x${randomUUID().replaceAll("-", "")}${randomUUID().replaceAll("-", "")}` as Hex;

/** Every pooled app, and three of the quest apps: one that keeps G$, one NFT app and one that sets starting values. All 50 run through a pointer in studio.test.ts. */
const POINTER_IDS = Object.keys(POINTER_SETUP).filter((id) => POINTER_SETUP[id].children.length || ["ajo-ring", "crew-pass", "triple-crown"].includes(id));

let db: Db;
let dailyRuntime: Hex;
let gdRuntime: Hex;

function compile(): { daily: Hex; gd: Hex } {
  const root = process.cwd();
  const sources = {
    "contracts/GoodBuildDaily.sol": readFileSync(path.join(root, "contracts/GoodBuildDaily.sol"), "utf8"),
    "contracts/Gd.sol": 'pragma solidity ^0.8.24;\nimport {MockGoodDollar} from "@goodbuild/MockGoodDollar.sol";\n',
  };
  const settings = { optimizer: { enabled: true, runs: 200 }, evmVersion: "paris", outputSelection: { "*": { "*": ["evm.deployedBytecode.object"] } } };
  const out = JSON.parse(execFileSync(process.execPath, [path.join(root, "scripts/solc-compile.cjs")], { input: JSON.stringify({ sources, settings }), maxBuffer: 64 << 20 }).toString()).output;
  const runtime = (file: string, name: string) => `0x${out.contracts[file][name].evm.deployedBytecode.object}` as Hex;
  return { daily: runtime("contracts/GoodBuildDaily.sol", "GoodBuildDaily"), gd: runtime("@goodbuild/MockGoodDollar.sol", "MockGoodDollar") };
}

/** One chain per test, holding the daily contract, G$, the masters and the pointers. */
async function chain() {
  const evm = await createEVM({ common: new Common({ chain: Mainnet, hardfork: Hardfork.Cancun }) });
  await evm.stateManager.putCode(createAddressFromString(DAILY), hexToBytes(dailyRuntime));
  await evm.stateManager.putCode(createAddressFromString(GOODDOLLAR_MAINNET), hexToBytes(gdRuntime));
  const run = (from: Address, to: Address | null, data: Hex) =>
    evm.runCall({ block: BLOCK as never, caller: createAddressFromString(from), origin: createAddressFromString(from), ...(to ? { to: createAddressFromString(to) } : {}), data: hexToBytes(data), gasLimit: GAS, skipBalance: true });
  const send = async (from: Address, to: Address, data: Hex) => {
    const r = await run(from, to, data);
    return { ok: !r.execResult.exceptionError, out: bytesToHex(r.execResult.returnValue) as Hex, gas: r.execResult.executionGasUsed };
  };
  const create = async (from: Address, code: Hex) => {
    const r = await run(from, null, code);
    expect(r.execResult.exceptionError, "create").toBeUndefined();
    return getAddress(r.createdAddress!.toString());
  };
  const code = async (a: Address) => bytesToHex(await evm.stateManager.getCode(createAddressFromString(a))) as Hex;
  const c = { evm, send, create, code };
  lastChain = c as never;
  return c;
}
type Chain = { evm: EVM; send: (from: Address, to: Address, data: Hex) => Promise<{ ok: boolean; out: Hex; gas: bigint }>; create: (from: Address, code: Hex) => Promise<Address>; code: (a: Address) => Promise<Hex> };

async function read<T>(c: Chain, to: Address, abi: Abi, functionName: string, args: unknown[] = []): Promise<T> {
  const r = await c.send(GUEST, to, encodeFunctionData({ abi, functionName, args } as never));
  expect(r.ok, `${functionName}()`).toBe(true);
  return decodeFunctionResult({ abi, functionName, data: r.out } as never) as T;
}
const call = async (c: Chain, from: Address, to: Address, abi: Abi, functionName: string, args: unknown[] = []) => (await c.send(from, to, encodeFunctionData({ abi, functionName, args } as never))).ok;

/** Gas the whole transaction pays: the base 21,000, its input, and what it ran. */
function txGas(data: Hex, exec: bigint): number {
  let input = 0;
  for (const b of hexToBytes(data)) input += b === 0 ? 4 : 16;
  return 21_000 + input + Number(exec);
}

async function person(tag: string) {
  const wallet = getAddress(`0x7a30${(randomUUID() + randomUUID()).replaceAll("-", "").slice(0, 36)}`);
  const u = await signInUser(db, { wallet, walletKind: "external", attestation: { ageOk: true, notUsPerson: true } });
  const root = getAddress(`0x${randomUUID().replaceAll("-", "").padEnd(40, "1").slice(0, 40)}`);
  await db.update(users).set({ goodidRoot: root.toLowerCase(), displayName: tag }).where(eq(users.id, u.id));
  return { id: u.id, wallet, root };
}

/** A project of this product with these files, as startDay makes it. */
async function project(u: { id: string }, buildId: string, files: Record<string, string>, name: string) {
  const build = DAILY_BUILDS.find((b) => b.id === buildId)!;
  const [p] = await db.insert(projects).values({ ownerId: u.id, name, templateId: `daily:${build.id}`, chainId: 42220, status: "draft" }).returning();
  await checkpoint(db, { projectId: p.id, files, summary: "pointer probe" });
  await db.insert(dailySources).values({ projectId: p.id, userId: u.id, day: build.day, contractHash: contractHash(files), changesKey: randomUUID() });
  return p;
}

/** The product's master, compiled from GoodBuild's template (not a person's renamed copy) and deployed by the owner with no publisher. */
async function deployMaster(c: Chain, buildId: string): Promise<Address> {
  const build = DAILY_BUILDS.find((b) => b.id === buildId)!;
  const owner = await person("owner");
  const p = await project(owner, buildId, assembleProduct(build), `Master ${buildId}`);
  const plan = await prepareDeploy(db, { projectId: p.id, chainId: 42220, wallet: OWNER });
  const step = plan.steps.length === 1 ? plan.steps[0] : plan.steps.find((s) => s.dependsOn.length === 0)!;
  void build;
  // A new deployer each time, so every test's master has its own address.
  const deployer = getAddress(`0x0b0e${(randomUUID() + randomUUID()).replaceAll("-", "").slice(0, 36)}`);
  return c.create(deployer, encodeDeployData({ abi: step.abi as Abi, bytecode: step.bytecode, args: [GOODDOLLAR_MAINNET, zeroAddress] }));
}

const TEMPLATE = parseAbi(["function potTemplate() view returns (address)"]);
let lastChain: Chain;
/** The masters list as the owner's deploy script records it: address, template hash, and the pot template read from the master. */
async function mastersOf(entries: Record<string, Address>, c: Chain = lastChain): Promise<Masters> {
  const out: Masters = { "42220": {} };
  for (const [id, address] of Object.entries(entries)) {
    const pot = await read<Address>(c, address, TEMPLATE as Abi, "potTemplate").catch(() => zeroAddress);
    out["42220"][id] = { address, contractHash: contractHash(assembleProduct(DAILY_BUILDS.find((b) => b.id === id)!)), children: { potTemplate: pot } };
  }
  return out;
}

/** A person's day for this product, prepared by the server like the real one. */
async function personDay(buildId: string, masters: Masters, edit?: (files: Record<string, string>) => Record<string, string>) {
  const build = DAILY_BUILDS.find((b) => b.id === buildId)!;
  const u = await person("Ada");
  const name = `Ada ${build.id}`.slice(0, 28);
  const mine = personalise(build, assembleProduct(build), { name, contractName: `AdaThing${randomUUID().slice(0, 4)}` }).files;
  const p = await project(u, buildId, edit ? edit(mine) : mine, name);
  const tx = await prepareDay(db, u, p.id, { prepareDeploy: (id, wallet) => prepareDeploy(db, { projectId: id, chainId: 42220, wallet }), env: ENV, masters });
  return { u, p, tx, build };
}

async function completeOnChain(c: Chain, wallet: Address, tx: DailyTx) {
  const data = encodeFunctionData({ abi: DAILY_ABI as Abi, functionName: "complete", args: [tx.day, tx.creationCode, tx.salt] });
  const r = await c.send(wallet, DAILY, data);
  expect(r.ok, "complete").toBe(true);
  return txGas(data, r.gas);
}

beforeAll(async () => {
  vi.stubEnv("MAINNET_DEFAULT_MODE", "everyone");
  ({ daily: dailyRuntime, gd: gdRuntime } = compile());
  db = await createTestDb();
  await setMainnetMode(db, "everyone", null);
}, 120_000);

describe("pointer code (D252)", () => {
  it("is the standard 45-byte EIP-1167 proxy, and reads back its master", () => {
    const master = getAddress("0x1111111111111111111111111111111111111111");
    expect(pointerRuntime(master)).toBe(`0x363d3d373d3d3d363d73${"11".repeat(20)}5af43d82803e903d91602b57fd5bf3`);
    expect((pointerRuntime(master).length - 2) / 2).toBe(45);
    expect(pointerTarget(pointerRuntime(master))).toBe(master);
    expect(isPointerTo(pointerRuntime(master), master)).toBe(true);
    expect(pointerTarget("0x6080")).toBeNull();
    expect(pointerCreationCode(master, "0x1234").endsWith(`${pointerRuntime(master).slice(2)}1234`)).toBe(true);
  });
});

describe("masters.json stays in step with the templates (D252)", () => {
  it("every listed master was compiled from today's template, or pointer days quietly go back to full price", () => {
    for (const [chainId, entries] of Object.entries(MASTERS)) {
      for (const [id, entry] of Object.entries(entries)) {
        const build = DAILY_BUILDS.find((b) => b.id === id);
        expect(build && POINTER_SETUP[id], `${chainId} ${id}: not a pointer product`).toBeTruthy();
        expect(entry.contractHash, `${chainId} ${id}: the template changed since its master was deployed; deploy a new master (pnpm daily:masters -- --send)`).toBe(contractHash(assembleProduct(build!)));
        for (const c of POINTER_SETUP[id].children) expect(entry.children?.[c.template], `${chainId} ${id}: ${c.template}`).toMatch(/^0x[0-9a-fA-F]{40}$/);
      }
    }
  });
});

describe("the fee top-up covers a pointer day without an exact estimate (D252)", () => {
  it("the size guess at bytesForGas(POINTER_DAY_GAS) covers the most a pointer day measured, with the 1.3 margin", () => {
    const cap = BigInt(250_000_000_000);
    const plan = { projectId: "p", chainId: 42220, sourceHash: "s", steps: [{ name: "App", bytecodeBytes: bytesForGas(POINTER_DAY_GAS) }], alreadyDeployed: {} };
    expect(estimateDeployFeeWei(plan, cap)).toBeGreaterThanOrEqual((BigInt(302_946) * BigInt(13) * cap) / BigInt(10));
    expect(deployGas(plan)).toBeGreaterThanOrEqual(BigInt(Math.ceil(302_946 * 1.3)));
    // The pointer's own creation code alone would have fallen short.
    const small = { ...plan, steps: [{ name: "App", bytecodeBytes: 420 }] };
    expect(deployGas(small)).toBeLessThan(BigInt(302_946));
  });
});

describe("pointer apps through GoodBuildDaily (D252)", { timeout: 300_000 }, () => {
  it.each(POINTER_IDS)("%s: one cheap transaction makes the person's own working app", async (id) => {
    const c = await chain();
    const master = await deployMaster(c, id);
    const { u, tx } = await personDay(id, await mastersOf({ [id]: master }));
    expect(tx.master).toBe(master);
    expect(tx.gasHint).toBe(POINTER_DAY_GAS);
    const gas = await completeOnChain(c, u.wallet, tx);
    expect(gas).toBeLessThanOrEqual(POINTER_DAY_GAS);
    console.info(`[pointer gas] ${id}: ${gas}`);
    expect(gas).toBeLessThan(MAX_POINTER_GAS);
    expect(isPointerTo(await c.code(tx.predicted!), master)).toBe(true);
    expect(await read<Address>(c, tx.predicted!, POOLED, "publisher")).toBe(u.wallet);
    expect(await read<Address>(c, tx.predicted!, POOLED, "gd")).toBe(GOODDOLLAR_MAINNET);
    if (!POINTER_SETUP[id].children.length) return;
    const pot = await read<Address>(c, tx.predicted!, POOLED, "pot");
    expect(isPointerTo(await c.code(pot), await read<Address>(c, master, TEMPLATE as Abi, "potTemplate"))).toBe(true);
    expect(await read<Address>(c, pot, POT, "token")).toBe(GOODDOLLAR_MAINNET);
    expect(await read<bigint>(c, pot, POT, "goalCount")).toBe(BigInt(1));
  });

  it("tip jar: the person collects the tips through the pointer; nobody else can, and other people's jars stay apart", async () => {
    const c = await chain();
    const master = await deployMaster(c, "tip-jar");
    const masters = await mastersOf({ "tip-jar": master });
    const a = await personDay("tip-jar", masters);
    const b = await personDay("tip-jar", masters);
    await completeOnChain(c, a.u.wallet, a.tx);
    await completeOnChain(c, b.u.wallet, b.tx);
    const abi = a.tx.plan!.steps.find((s) => s.name === a.tx.contractName)!.abi as Abi;
    const jar = a.tx.predicted!;
    expect(await read<Address>(c, jar, POOLED, "pot")).not.toBe(await read<Address>(c, b.tx.predicted!, POOLED, "pot"));
    await call(c, GUEST, GOODDOLLAR_MAINNET, ERC20, "mint", [GUEST, BigInt(25) * G]);
    await call(c, GUEST, GOODDOLLAR_MAINNET, ERC20, "approve", [jar, BigInt(25) * G]);
    expect(await call(c, GUEST, jar, abi, "leaveTip", [BigInt(25) * G, "Thanks for the class"])).toBe(true);
    expect(await call(c, GUEST, jar, abi, "collectTips")).toBe(false);
    expect(await call(c, b.u.wallet, jar, abi, "collectTips")).toBe(false);
    expect(await call(c, DAILY, jar, abi, "collectTips")).toBe(false);
    expect(await call(c, b.u.wallet, b.tx.predicted!, abi, "collectTips")).toBe(false);
    expect(await call(c, a.u.wallet, jar, abi, "collectTips")).toBe(true);
    expect(await read<bigint>(c, GOODDOLLAR_MAINNET, ERC20, "balanceOf", [a.u.wallet])).toBe(BigInt(25) * G);
  });

  it("crowdfund and savings circle get their starting values through the pointer", async () => {
    const c = await chain();
    const fund = await deployMaster(c, "crowdfund");
    const ajo = await deployMaster(c, "savings-circle");
    const masters = await mastersOf({ crowdfund: fund, "savings-circle": ajo });
    const f = await personDay("crowdfund", masters);
    const s = await personDay("savings-circle", masters);
    await completeOnChain(c, f.u.wallet, f.tx);
    await completeOnChain(c, s.u.wallet, s.tx);
    expect(await read<bigint>(c, f.tx.predicted!, parseAbi(["function deadline() view returns (uint256)"]), "deadline")).toBe(BigInt(1_800_000_000 + 14 * 24 * 3600));
    expect(await read<bigint>(c, s.tx.predicted!, parseAbi(["function week() view returns (uint256)"]), "week")).toBe(BigInt(1));
  });

  it("nobody can set up the master, a live pointer, or a standalone app, and the master is no app of its own", async () => {
    const c = await chain();
    const master = await deployMaster(c, "tip-jar");
    const { u, tx } = await personDay("tip-jar", await mastersOf({ "tip-jar": master }));
    await completeOnChain(c, u.wallet, tx);
    expect(await call(c, GUEST, master, SETUP as Abi, "setUp", [GUEST, zeroAddress])).toBe(false);
    expect(await call(c, GUEST, tx.predicted!, SETUP as Abi, "setUp", [GUEST, zeroAddress])).toBe(false);
    expect(await call(c, u.wallet, tx.predicted!, SETUP as Abi, "setUp", [u.wallet, zeroAddress])).toBe(false);
    expect(await read<Address>(c, tx.predicted!, POOLED, "publisher")).toBe(u.wallet);
    expect(await read<Address>(c, master, POOLED, "publisher")).toBe(zeroAddress);
    // A whole-contract app (no master) can't be set up again either.
    const full = await personDay("tip-jar", {});
    console.info(`[pointer gas] tip-jar whole contract: ${await completeOnChain(c, full.u.wallet, full.tx)}`);
    expect(await call(c, GUEST, full.tx.predicted!, SETUP as Abi, "setUp", [GUEST, zeroAddress])).toBe(false);
  });

  it("a pointer to a master with no code is refused, so nothing dead is left on the chain", async () => {
    const c = await chain();
    const nowhere = getAddress("0x00000000000000000000000000000000deadbeef");
    const { u, tx } = await personDay("tip-jar", await mastersOf({ "tip-jar": nowhere }));
    expect(tx.master).toBe(nowhere);
    const data = encodeFunctionData({ abi: DAILY_ABI as Abi, functionName: "complete", args: [tx.day, tx.creationCode, tx.salt] });
    expect((await c.send(u.wallet, DAILY, data)).ok).toBe(false);
  });

  it("deploys the whole contract when there is no master, the master is from an older template, or the project's contracts differ", async () => {
    const c = await chain();
    const master = await deployMaster(c, "tip-jar");
    expect((await personDay("tip-jar", {})).tx.master).toBeNull();
    const stale: Masters = { "42220": { "tip-jar": { address: master, contractHash: "0".repeat(64) } } };
    expect((await personDay("tip-jar", stale)).tx.master).toBeNull();
    const changed = await personDay("tip-jar", await mastersOf({ "tip-jar": master }), (files) => {
      const sol = Object.keys(files).find((p) => p.startsWith("contracts/") && !p.includes("/test/") && !p.includes("/goodbuild/") && p.endsWith(".sol"))!;
      return { ...files, [sol]: `${files[sol]}\n// changed\n` };
    });
    expect(changed.tx.master).toBeNull();
    // A product that isn't a pointer product yet always deploys in full.
    const other = DAILY_BUILDS.find((b) => b.contract && !POINTER_SETUP[b.id])!;
    expect((await personDay(other.id, await mastersOf({}))).tx.master ?? null).toBeNull();
  });
});

describe("counting a pointer day: Contracts on Celo and source checked on /stats stay right (D252)", { timeout: 300_000 }, () => {
  async function countDay(tx: DailyTx, u: { id: string; wallet: Address; root: Address }, p: { id: string }, deployed: Address) {
    const completion = async (): Promise<Completion> => ({ account: u.wallet, day: tx.day, deployed, blockNumber: BigInt(10), at: NOW, pending: false });
    return completeDay(db, u, { projectId: p.id, txHash: hash() }, { readIdentity: async () => ({ root: u.root, expiresAt: null }), readCompletion: completion, prepare: async () => ({ ...tx }), env: ENV, now: NOW });
  }

  it("a pointer day adds one contract and one source-checked contract, the same as a whole-contract day", async () => {
    const c = await chain();
    const master = await deployMaster(c, "tip-jar");
    const { u, p, tx } = await personDay("tip-jar", await mastersOf({ "tip-jar": master }));
    await completeOnChain(c, u.wallet, tx);
    const before = await loadPublicStats(db, NOW);

    const done = await countDay(tx, u, p, tx.predicted!);
    const [row] = await db.select().from(deployments).where(eq(deployments.id, done.deploymentId!));
    expect(row.master).toBe(master.toLowerCase());
    expect(row.address).toBe(tx.predicted!.toLowerCase());
    expect(row.constructorArgs).toBe("0x");

    // Sourcify has the master; the pointer itself is never submitted.
    const asked: string[] = [];
    const sourcify = (async (url: string) => {
      asked.push(String(url));
      return new Response(JSON.stringify({ match: String(url).toLowerCase().includes(master.toLowerCase()) ? "exact_match" : null }), { status: 200 });
    }) as unknown as typeof fetch;
    const out = await verifyDailyDeployment(db, row.id, { fetch: sourcify, pointerCode: async (_chain, address) => c.code(getAddress(address)) });
    expect(out?.verifyStatus).toBe("verified");
    expect(asked.every((u) => u.toLowerCase().includes(master.toLowerCase()) && !u.includes("/verify"))).toBe(true);

    const after = await loadPublicStats(db, NOW);
    expect(after.mainnet.contracts - before.mainnet.contracts).toBe(1);
    expect(after.mainnet.contractsSourceChecked - before.mainnet.contractsSourceChecked).toBe(1);
    expect(after.contracts.find((x) => x.address.toLowerCase() === tx.predicted!.toLowerCase())?.sourceChecked).toBe(true);
  });

  it("stays unchecked while the master isn't verified, or when the address isn't a pointer to that master", async () => {
    const c = await chain();
    const master = await deployMaster(c, "tip-jar");
    const { u, p, tx } = await personDay("tip-jar", await mastersOf({ "tip-jar": master }));
    await completeOnChain(c, u.wallet, tx);
    const done = await countDay(tx, u, p, tx.predicted!);
    const none = (async () => new Response("{}", { status: 404 })) as unknown as typeof fetch;
    expect((await verifyDailyDeployment(db, done.deploymentId!, { fetch: none, pointerCode: async (_c, a) => c.code(getAddress(a)) }))?.verifyStatus).toBe("pending");
    const yes = (async () => new Response(JSON.stringify({ match: "exact_match" }), { status: 200 })) as unknown as typeof fetch;
    expect((await verifyDailyDeployment(db, done.deploymentId!, { fetch: yes, pointerCode: async () => "0x6080604052" }))?.verifyStatus).toBe("failed");
  });

  it("a day prepared before the master was listed still counts as the whole contract it deployed", async () => {
    const c = await chain();
    const master = await deployMaster(c, "tip-jar");
    const { u, p, tx } = await personDay("tip-jar", await mastersOf({ "tip-jar": master }));
    const done = await countDay(tx, u, p, tx.full!.predicted);
    const [row] = await db.select().from(deployments).where(eq(deployments.id, done.deploymentId!));
    expect(row.master).toBeNull();
    expect(row.address).toBe(tx.full!.predicted.toLowerCase());
    expect(row.constructorArgs).not.toBe("0x");
    void c;
  });
});
