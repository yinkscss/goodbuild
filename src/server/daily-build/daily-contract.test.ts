// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { encodeDeployData, encodeFunctionData, getAddress, keccak256, parseEventLogs, toHex, zeroAddress, type Abi, type Address, type Hex } from "viem";

import { LocalChain } from "@/server/deploy/local-chain";
import { compileClaims, compileDaily } from "../../../scripts/compile-credits.mjs";
import { DAILY_ABI, predictDeploy } from "./contract";

/** GoodBuildDaily (D197) on a real EVM with the real compiled bytecode. */
const ADMIN = getAddress("0x00000000000000000000000000000000000000a1");
const ALICE = getAddress("0x00000000000000000000000000000000000000b1");
const BOB = getAddress("0x00000000000000000000000000000000000000b2");

describe("GoodBuildDaily contract", () => {
  let chain: LocalChain;
  let abi: Abi;
  let daily: Address;
  let product: Hex;
  const call = async (from: Address, fn: string, args: unknown[] = []) => chain.receipts.get(await chain.send({ from, to: daily, data: encodeFunctionData({ abi, functionName: fn, args }) }))!;

  beforeAll(async () => {
    const c = compileDaily() as { abi: Abi; bytecode: Hex };
    abi = c.abi;
    // Any contract with no constructor arguments stands in for a day's product.
    product = (compileClaims() as { bytecode: Hex }).bytecode;
    chain = await LocalChain.start();
    daily = chain.receipts.get(await chain.send({ from: ADMIN, data: encodeDeployData({ abi, bytecode: c.bytecode, args: [ADMIN] }) }))!.contractAddress!;
  });

  it("matches the ABI the server and app use", () => {
    for (const item of DAILY_ABI) expect(abi.some((a) => "name" in a && a.name === item.name && a.type === item.type)).toBe(true);
  });

  it("records a day with no deploy, from the sender", async () => {
    const r = await call(ALICE, "complete", [2, "0x", keccak256(toHex("x"))]);
    expect(r.status).toBe("success");
    const [log] = parseEventLogs({ abi: DAILY_ABI, eventName: "DayCompleted", logs: r.logs as never });
    expect(log.args).toMatchObject({ account: ALICE, day: 2, deployed: zeroAddress });
  });

  it("deploys the day's product with CREATE2 at the predicted address, bound to the sender", async () => {
    const salt = keccak256(toHex("day-3"));
    const predicted = await chain.read<Address>(daily, abi, "predict", [ALICE, product, salt]);
    // The server works the address out the same way, so it can check the event without trusting the browser.
    expect(predictDeploy(daily, ALICE, product, salt)).toBe(getAddress(predicted));
    const r = await call(ALICE, "complete", [3, product, salt]);
    expect(r.status).toBe("success");
    const [log] = parseEventLogs({ abi: DAILY_ABI, eventName: "DayCompleted", logs: r.logs as never });
    expect(getAddress(log.args.deployed)).toBe(getAddress(predicted));
    expect((await chain.code(predicted)).length).toBeGreaterThan(2);
    // Bob using the same salt gets his own address, not a clash with Alice's.
    const bob = await chain.read<Address>(daily, abi, "predict", [BOB, product, salt]);
    expect(bob).not.toBe(predicted);
    expect((await call(BOB, "complete", [3, product, salt])).status).toBe("success");
    // The same sender and salt twice can't deploy twice.
    expect((await call(ALICE, "complete", [3, product, salt])).status).toBe("reverted");
  });

  it("refuses day 0 and days past 28", async () => {
    expect((await call(ALICE, "complete", [0, "0x", keccak256(toHex("a"))])).status).toBe("reverted");
    expect((await call(ALICE, "complete", [29, "0x", keccak256(toHex("b"))])).status).toBe("reverted");
  });

  it("only the admin can pause, and a pause stops completions", async () => {
    expect((await call(ALICE, "setPaused", [true])).status).toBe("reverted");
    expect((await call(ADMIN, "setPaused", [true])).status).toBe("success");
    expect((await call(ALICE, "complete", [5, "0x", keccak256(toHex("c"))])).status).toBe("reverted");
    expect((await call(ADMIN, "setPaused", [false])).status).toBe("success");
    expect((await call(ALICE, "complete", [5, "0x", keccak256(toHex("c"))])).status).toBe("success");
  });

  it("hands the admin role on only from the admin", async () => {
    expect((await call(BOB, "setAdmin", [BOB])).status).toBe("reverted");
    expect((await call(ADMIN, "setAdmin", [BOB])).status).toBe("success");
    expect(await chain.read(daily, abi, "admin")).toBe(BOB);
  });
});
