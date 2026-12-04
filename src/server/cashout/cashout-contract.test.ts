// @vitest-environment node
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { encodeDeployData, encodeFunctionData, getAddress, keccak256, parseEventLogs, parseSignature, toHex, type Abi, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

import { LocalChain } from "@/server/deploy/local-chain";
import { CASHOUT_ABI, PERMIT_TYPES, ZERO_PERMIT } from "@/lib/cashout/contract";
import { compileCashout, compileCashoutMock } from "../../../scripts/compile-credits.mjs";

/** GoodBuildCashout (D201) on a real EVM with the real compiled bytecode, against a broker and router stand-in. */
const ADMIN = getAddress("0x00000000000000000000000000000000000000a1");
const alice = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const ALICE = alice.address;
const PAYCREST = getAddress("0x00000000000000000000000000000000000000c7");
const E18 = BigInt(10) ** BigInt(18);
const GD_PER_USDM = BigInt(8800); // G$ per USDm
const USDM_PER_USDC_UNIT = BigInt(1_000_100_000_000); // 1.0001 USDm per USDC, per 1e-6 USDC

type C = { abi: Abi; bytecode: Hex };

describe("GoodBuildCashout contract", () => {
  let chain: LocalChain;
  let cashoutAbi: Abi, tokenAbi: Abi, brokerAbi: Abi, routerAbi: Abi;
  let gd: Address, usdm: Address, usdc: Address, broker: Address, router: Address, cashout: Address;

  const deploy = async (c: C, args: unknown[]) => chain.receipts.get(await chain.send({ from: ADMIN, data: encodeDeployData({ abi: c.abi, bytecode: c.bytecode, args }) }))!.contractAddress!;
  const tx = async (from: Address, to: Address, abi: Abi, fn: string, args: unknown[] = []) => chain.receipts.get(await chain.send({ from, to, data: encodeFunctionData({ abi, functionName: fn, args }) }))!;
  const bal = (token: Address, who: Address) => chain.read<bigint>(token, tokenAbi, "balanceOf", [who]);
  const usdcOut = BigInt(5_000_000); // 5 USDC, what Paycrest asked for
  const usdmMax = (usdcOut * USDM_PER_USDC_UNIT * BigInt(1005)) / BigInt(1000); // quote + 0.5%
  const gdNeeded = (usdmMax * GD_PER_USDM * E18) / E18;
  const maxGdIn = (gdNeeded * BigInt(102)) / BigInt(100);
  const ref = keccak256(toHex("order-1"));
  const cash = (from: Address, over: Partial<{ maxGdIn: bigint; usdmMax: bigint; usdcOut: bigint; payTo: Address }> = {}, permit: typeof ZERO_PERMIT | { value: bigint; deadline: bigint; v: number; r: Hex; s: Hex } = ZERO_PERMIT) =>
    tx(from, cashout, cashoutAbi, "cashOut", [over.maxGdIn ?? maxGdIn, over.usdmMax ?? usdmMax, over.usdcOut ?? usdcOut, over.payTo ?? PAYCREST, ref, permit]);

  beforeAll(async () => {
    chain = await LocalChain.start();
    const token = compileCashoutMock("MockPermitToken") as C;
    tokenAbi = token.abi;
    gd = await deploy(token, ["GoodDollar", 18]);
    usdm = await deploy(token, ["USDm", 18]);
    usdc = await deploy(token, ["USDC", 6]);
    const b = compileCashoutMock("MockBroker") as C;
    brokerAbi = b.abi;
    broker = await deploy(b, [GD_PER_USDM * E18]);
    const r = compileCashoutMock("MockRouter") as C;
    routerAbi = r.abi;
    router = await deploy(r, [USDM_PER_USDC_UNIT]);
    const c = compileCashout() as C;
    cashoutAbi = c.abi;
    cashout = await deploy(c, [ADMIN, gd, usdm, usdc, broker, getAddress("0x00000000000000000000000000000000000000e1"), keccak256(toHex("gd/usdm")), router, 100]);
  });

  beforeEach(async () => {
    await tx(ADMIN, gd, tokenAbi, "mint", [ALICE, maxGdIn * BigInt(10)]);
  });

  it("matches the ABI the app uses", () => {
    for (const item of CASHOUT_ABI) if ("name" in item) expect(cashoutAbi.some((a) => "name" in a && a.name === item.name && a.type === item.type)).toBe(true);
  });

  it("pays exactly what Paycrest asked for, returns the unused G$ and keeps nothing", async () => {
    await tx(ALICE, gd, tokenAbi, "approve", [cashout, maxGdIn]);
    const before = await bal(gd, ALICE);
    const paidBefore = await bal(usdc, PAYCREST);
    const r = await cash(ALICE);
    expect(r.status).toBe("success");
    expect((await bal(usdc, PAYCREST)) - paidBefore).toBe(usdcOut);
    const spent = before - (await bal(gd, ALICE));
    // Spent only what the swaps needed: the USDm bought, less the USDm the second hop didn't use (swapped back).
    const usdmUsed = usdcOut * USDM_PER_USDC_UNIT;
    expect(spent).toBe((usdmUsed * GD_PER_USDM * E18) / E18);
    for (const t of [gd, usdm, usdc]) expect(await bal(t, cashout)).toBe(BigInt(0));
    const [log] = parseEventLogs({ abi: CASHOUT_ABI, eventName: "CashedOut", logs: r.logs as never });
    expect(log.args).toMatchObject({ account: ALICE, orderRef: ref, gdIn: spent, usdcOut, payTo: PAYCREST });
  });

  it("works from a signed permit, with no approve transaction", async () => {
    await tx(ALICE, gd, tokenAbi, "approve", [cashout, 0]);
    const nonce = await chain.read<bigint>(gd, [...tokenAbi], "nonces", [ALICE]);
    const deadline = BigInt(2) ** BigInt(40);
    const value = BigInt(2) ** BigInt(255);
    const sig = await alice.signTypedData({ domain: { name: "GoodDollar", version: "1", chainId: 1, verifyingContract: gd }, types: PERMIT_TYPES, primaryType: "Permit", message: { owner: ALICE, spender: cashout, value, nonce, deadline } });
    const { v, r, s } = parseSignature(sig);
    const res = await cash(ALICE, {}, { value, deadline, v: Number(v), r, s });
    expect(res.status).toBe("success");
    // The unlimited allowance only ever lets Alice's own cash outs pull from Alice, so the next one needs no permit.
    expect((await cash(ALICE)).status).toBe("success");
  });

  it("reverts and spends nothing when G$ got dearer than the quote allowed", async () => {
    await tx(ALICE, gd, tokenAbi, "approve", [cashout, maxGdIn]);
    const before = await bal(gd, ALICE);
    await tx(ADMIN, broker, brokerAbi, "setPrice", [GD_PER_USDM * E18 * BigInt(2)]);
    expect((await cash(ALICE)).status).toBe("reverted");
    expect(await bal(gd, ALICE)).toBe(before);
    await tx(ADMIN, broker, brokerAbi, "setPrice", [GD_PER_USDM * E18]);
  });

  it("reverts when USDC got dearer than the USDm buffer", async () => {
    await tx(ALICE, gd, tokenAbi, "approve", [cashout, maxGdIn]);
    await tx(ADMIN, router, routerAbi, "setRate", [USDM_PER_USDC_UNIT * BigInt(2)]);
    expect((await cash(ALICE)).status).toBe("reverted");
    await tx(ADMIN, router, routerAbi, "setRate", [USDM_PER_USDC_UNIT]);
  });

  it("returns leftover USDm as USDm when it can't be swapped back", async () => {
    await tx(ALICE, gd, tokenAbi, "approve", [cashout, maxGdIn]);
    await tx(ADMIN, broker, brokerAbi, "setFailSwapIn", [true]);
    const usdmBefore = await bal(usdm, ALICE);
    expect((await cash(ALICE)).status).toBe("success");
    expect((await bal(usdm, ALICE)) - usdmBefore).toBe(usdmMax - usdcOut * USDM_PER_USDC_UNIT);
    expect(await bal(usdm, cashout)).toBe(BigInt(0));
    await tx(ADMIN, broker, brokerAbi, "setFailSwapIn", [false]);
  });

  it("refuses a re-entrant call", async () => {
    await tx(ALICE, gd, tokenAbi, "approve", [cashout, maxGdIn]);
    await tx(ADMIN, router, routerAbi, "setReenter", [cashout]);
    expect((await cash(ALICE)).status).toBe("reverted");
    await tx(ADMIN, router, routerAbi, "setReenter", ["0x0000000000000000000000000000000000000000"]);
  });

  it("refuses empty amounts and a zero pay-to address", async () => {
    await tx(ALICE, gd, tokenAbi, "approve", [cashout, maxGdIn]);
    expect((await cash(ALICE, { usdcOut: BigInt(0) })).status).toBe("reverted");
    expect((await cash(ALICE, { payTo: "0x0000000000000000000000000000000000000000" })).status).toBe("reverted");
  });

  it("only the admin can pause, and a pause stops cash outs", async () => {
    await tx(ALICE, gd, tokenAbi, "approve", [cashout, maxGdIn]);
    expect((await tx(ALICE, cashout, cashoutAbi, "setPaused", [true])).status).toBe("reverted");
    expect((await tx(ADMIN, cashout, cashoutAbi, "setPaused", [true])).status).toBe("success");
    expect((await cash(ALICE)).status).toBe("reverted");
    expect((await tx(ADMIN, cashout, cashoutAbi, "setPaused", [false])).status).toBe("success");
    expect((await cash(ALICE)).status).toBe("success");
    expect((await tx(ALICE, cashout, cashoutAbi, "setAdmin", [ALICE])).status).toBe("reverted");
  });
});
