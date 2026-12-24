// @vitest-environment node
// D206: GoodBuildDaily deploys each day's product with CREATE2, so `msg.sender` in a product's constructor is the
// daily contract, not the person. Every product with an owner, publisher or founder takes that wallet as a constructor
// argument, filled by the server from the signed-in wallet. This runs the real flow in a local EVM: the server's
// creation code, deployed through GoodBuildDaily's own `complete` (the source deployed on Celo mainnet), and then the
// person's wallet uses the owner-only functions.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

import { Common, Hardfork, Mainnet } from "@ethereumjs/common";
import { createEVM } from "@ethereumjs/evm";
import { createAddressFromString, createZeroAddress, hexToBytes, bytesToHex } from "@ethereumjs/util";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { decodeFunctionResult, encodeFunctionData, getAddress, parseAbi, type Abi, type Address, type Hex } from "viem";

vi.mock("server-only", () => ({}));

import { GOODDOLLAR_MAINNET } from "@/config/gooddollar";
import { DAILY_BUILDS } from "@/server/agent/daily-builds";
import { checkpoint } from "@/server/agent/store";
import { signInUser } from "@/server/auth/service";
import { createTestDb, type Db } from "@/server/db/client";
import { dailySources } from "@/server/db/daily-build-schema";
import { projects } from "@/server/db/schema";
import { prepareDeploy } from "@/server/deploy/service";
import { setMainnetMode } from "@/server/settings/mainnet-access";

import { DAILY_ABI } from "./contract";
import { personalise } from "./rename";
import { assembleProduct, prepareDay, type DailyTx } from "./service";
import { contractHash } from "./source";

const DAILY = getAddress("0x00000000000000000000000000000000000da11e");
const ENV = { DAILY_BUILD: "on", DAILY_CONTRACT_42220: DAILY };
const WALLET = getAddress("0x7a3000000000000000000000000000000000e41d");
const GUEST = getAddress("0x9e57000000000000000000000000000000000001");
const GAS = BigInt(30_000_000);
const BLOCK = { header: { number: BigInt(1), coinbase: createZeroAddress(), timestamp: BigInt(1_800_000_000), difficulty: BigInt(0), prevRandao: new Uint8Array(32), gasLimit: GAS, baseFeePerGas: undefined, slotNumber: BigInt(0), getBlobGasPrice: () => undefined } };
const G = BigInt(10) ** BigInt(18);
const ERC20 = parseAbi(["function mint(address,uint256)", "function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)"]);

let db: Db;
let user: { id: string; wallet: string };
let dailyRuntime: Hex;
let gdRuntime: Hex;

/** GoodBuildDaily exactly as deployed on Celo mainnet (paris, 200 runs: its runtime code matches the chain byte for byte), and the test G$. */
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

async function chain() {
  const evm = await createEVM({ common: new Common({ chain: Mainnet, hardfork: Hardfork.Cancun }) });
  await evm.stateManager.putCode(createAddressFromString(DAILY), hexToBytes(dailyRuntime));
  await evm.stateManager.putCode(createAddressFromString(GOODDOLLAR_MAINNET), hexToBytes(gdRuntime));
  const send = async (from: Address, to: Address, data: Hex) => {
    const r = await evm.runCall({ block: BLOCK as never, caller: createAddressFromString(from), origin: createAddressFromString(from), to: createAddressFromString(to), data: hexToBytes(data), gasLimit: GAS, skipBalance: true });
    return { ok: !r.execResult.exceptionError, out: bytesToHex(r.execResult.returnValue) as Hex };
  };
  return { evm, send };
}

type Send = Awaited<ReturnType<typeof chain>>["send"];

async function read<T>(send: Send, to: Address, abi: Abi, functionName: string, args: unknown[] = []): Promise<T> {
  const r = await send(GUEST, to, encodeFunctionData({ abi, functionName, args } as never));
  expect(r.ok, `${functionName}()`).toBe(true);
  return decodeFunctionResult({ abi, functionName, data: r.out } as never) as T;
}

async function call(send: Send, from: Address, to: Address, abi: Abi, functionName: string, args: unknown[] = []) {
  return (await send(from, to, encodeFunctionData({ abi, functionName, args } as never))).ok;
}

async function dayTx(buildId: string): Promise<DailyTx> {
  const build = DAILY_BUILDS.find((b) => b.id === buildId)!;
  const mine = personalise(build, assembleProduct(build), { name: `Owner ${build.id}`.slice(0, 28), contractName: "OwnerThing7f3a" });
  const [p] = await db.insert(projects).values({ ownerId: user.id, name: `Owner ${build.id}`, templateId: `daily:${build.id}`, chainId: 42220, status: "draft" }).returning();
  await checkpoint(db, { projectId: p.id, files: mine.files, summary: "owner probe" });
  await db.insert(dailySources).values({ projectId: p.id, userId: user.id, day: build.day, contractHash: contractHash(mine.files), changesKey: randomUUID() });
  return prepareDay(db, user, p.id, { prepareDeploy: (id, wallet) => prepareDeploy(db, { projectId: id, chainId: 42220, wallet }), env: ENV, masters: {} }); // the whole-contract path; pointer days have their own tests (pointer.test.ts)
}

/** Deploys the day's product the way the person does: `complete(day, creationCode, salt)` from their own wallet. */
async function deployed(buildId: string) {
  const tx = await dayTx(buildId);
  const { send } = await chain();
  expect(await call(send, WALLET, DAILY, DAILY_ABI as Abi, "complete", [tx.day, tx.creationCode, tx.salt]), `${buildId}: complete`).toBe(true);
  const app = tx.predicted!;
  const abi = tx.plan!.steps.find((s) => s.name === tx.contractName)!.abi;
  const gd = async (who: Address, amount: bigint) => {
    await call(send, who, GOODDOLLAR_MAINNET, ERC20, "mint", [who, amount]);
    await call(send, who, GOODDOLLAR_MAINNET, ERC20, "approve", [app, amount]);
  };
  const balance = (who: Address) => read<bigint>(send, GOODDOLLAR_MAINNET, ERC20, "balanceOf", [who]);
  return { send, app, abi, gd, balance };
}

beforeAll(async () => {
  vi.stubEnv("MAINNET_DEFAULT_MODE", "everyone");
  ({ daily: dailyRuntime, gd: gdRuntime } = compile());
  db = await createTestDb();
  const u = await signInUser(db, { wallet: WALLET, walletKind: "external", attestation: { ageOk: true, notUsPerson: true } });
  user = { id: u.id, wallet: WALLET };
  await setMainnetMode(db, "everyone", null);
}, 120_000);

describe("the person owns their daily product, deployed through GoodBuildDaily's CREATE2 (D206)", { timeout: 180_000 }, () => {
  it("tip jar: the person's wallet is the publisher and collects the tips; nobody else can", async () => {
    const { send, app, abi, gd, balance } = await deployed("tip-jar");
    expect(await read<Address>(send, app, abi, "publisher")).toBe(WALLET);
    await gd(GUEST, BigInt(25) * G);
    expect(await call(send, GUEST, app, abi, "leaveTip", [BigInt(25) * G, "Thanks for the class"])).toBe(true);
    expect(await call(send, GUEST, app, abi, "collectTips")).toBe(false);
    expect(await call(send, DAILY, app, abi, "collectTips")).toBe(false);
    expect(await call(send, WALLET, app, abi, "collectTips")).toBe(true);
    expect(await balance(WALLET)).toBe(BigInt(25) * G);
  });

  it("staking: the person's wallet starts the rewards", async () => {
    const { send, app, abi, gd } = await deployed("staking");
    expect(await read<Address>(send, app, abi, "publisher")).toBe(WALLET);
    await gd(WALLET, BigInt(1000) * G);
    expect(await call(send, GUEST, app, abi, "startRewards", [BigInt(1000) * G])).toBe(false);
    expect(await call(send, WALLET, app, abi, "startRewards", [BigInt(1000) * G])).toBe(true);
  });

  it("event tickets: the person's wallet checks holders in and takes the sales", async () => {
    const { send, app, abi, gd, balance } = await deployed("event-tickets");
    expect(await read<Address>(send, app, abi, "owner")).toBe(WALLET);
    await gd(GUEST, BigInt(300) * G);
    expect(await call(send, GUEST, app, abi, "mint")).toBe(true);
    expect(await call(send, GUEST, app, abi, "checkIn", [BigInt(1), GUEST])).toBe(false);
    expect(await call(send, WALLET, app, abi, "checkIn", [BigInt(1), GUEST])).toBe(true);
    expect(await call(send, WALLET, app, abi, "withdraw", [WALLET])).toBe(true);
    expect(await balance(WALLET)).toBe(BigInt(300) * G);
  });

  it("member badges: the person's wallet approves reporters, and is on the roster itself", async () => {
    const { send, app, abi } = await deployed("member-badges");
    expect(await read<Address>(send, app, abi, "owner")).toBe(WALLET);
    expect(await read<boolean>(send, app, abi, "approved", [WALLET])).toBe(true);
    expect(await call(send, GUEST, app, abi, "mint")).toBe(false);
    expect(await call(send, WALLET, app, abi, "approveReporter", [GUEST])).toBe(true);
    expect(await call(send, GUEST, app, abi, "mint")).toBe(true);
  });

  it("membership pass: renewals pay the person's wallet, and it withdraws the mint sales", async () => {
    const { send, app, abi, gd, balance } = await deployed("membership-pass");
    expect(await read<Address>(send, app, abi, "owner")).toBe(WALLET);
    await gd(GUEST, BigInt(900) * G);
    expect(await call(send, GUEST, app, abi, "mint")).toBe(true);
    expect(await call(send, GUEST, app, abi, "renew")).toBe(true);
    expect(await balance(WALLET)).toBe(BigInt(450) * G);
    expect(await call(send, WALLET, app, abi, "withdraw", [WALLET])).toBe(true);
    expect(await balance(WALLET)).toBe(BigInt(900) * G);
  });

  it("club treasury: the person's wallet holds the founding votes", async () => {
    const { send, app, abi } = await deployed("club-treasury");
    const votes = await read<Address>(send, app, abi, "token");
    expect(await read<bigint>(send, votes, ERC20, "balanceOf", [WALLET])).toBe(BigInt(100) * G);
    expect(await read<bigint>(send, votes, ERC20, "balanceOf", [DAILY])).toBe(BigInt(0));
  });

  it.each(["crowdfund", "bounty-board", "savings-circle"])("%s: the person's wallet is the publisher", async (id) => {
    const { send, app, abi } = await deployed(id);
    expect(await read<Address>(send, app, abi, "publisher")).toBe(WALLET);
  });

  it("raffle: the person's wallet owns the draw", async () => {
    const { send, app, abi } = await deployed("raffle");
    expect(await read<Address>(send, app, abi, "owner")).toBe(WALLET);
  });

  it("no product sets a role from msg.sender or tx.origin in a constructor, and the wallet is never in the hashed source", async () => {
    for (const build of DAILY_BUILDS.filter((b) => b.contract || b.quest)) {
      const files = assembleProduct(build);
      for (const [p, text] of Object.entries(files)) {
        if (!p.startsWith("contracts/") || p.startsWith("contracts/test/") || p.startsWith("contracts/goodbuild/") || !p.endsWith(".sol")) continue;
        expect(text, `${build.id} ${p}`).not.toMatch(/tx\.origin/);
        for (const ctor of text.match(/constructor\([^)]*\)[^{]*\{[^}]*\}/g) ?? []) {
          // An inner contract made by the product itself (a pot, a pool, a position) is owned by the product: that's intended.
          expect(ctor, `${build.id} ${p}`).not.toMatch(/(publisher|owner|admin|founder)\s*=\s*msg\.sender|approved\[msg\.sender\]|GoodNFT\([^)]*msg\.sender|ClubSeatVotes\(msg\.sender\)/);
        }
        expect(text.toLowerCase(), build.id).not.toContain(WALLET.toLowerCase().slice(2));
      }
    }
  });
});
