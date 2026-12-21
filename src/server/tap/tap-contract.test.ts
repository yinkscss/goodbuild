// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { concat, encodeDeployData, encodeFunctionData, getAddress, parseEventLogs, toFunctionSelector, type Abi, type Address, type Hex } from "viem";

import { LocalChain } from "@/server/deploy/local-chain";
import { compileClaims, compileTap, compileTapTestApp } from "../../../scripts/compile-credits.mjs";

/** GoodBuildTap (D255) on a real EVM with the real compiled bytecode. */
const DEPLOYER = getAddress("0x00000000000000000000000000000000000000a1");
const ALICE = getAddress("0x00000000000000000000000000000000000000b1");
const MALLORY = getAddress("0x00000000000000000000000000000000000000e1");

type Built = { abi: Abi; bytecode: Hex };

describe("GoodBuildTap contract", () => {
  let chain: LocalChain;
  let tapAbi: Abi;
  let appAbi: Abi;
  let legacyAbi: Abi;
  let tap: Address;
  let app: Address;
  let legacy: Address;
  let claims: Address;
  const deploy = async (c: Built, args: unknown[] = []) => chain.receipts.get(await chain.send({ from: DEPLOYER, data: encodeDeployData({ abi: c.abi, bytecode: c.bytecode, args } as never) }))!.contractAddress!;
  const viaTap = async (from: Address, target: Address, data: Hex, value?: bigint) =>
    chain.receipts.get(await chain.send({ from, to: tap, data: encodeFunctionData({ abi: tapAbi, functionName: "tap", args: [target, data] }), value }))!;
  const poke = () => encodeFunctionData({ abi: appAbi, functionName: "poke" });

  beforeAll(async () => {
    chain = await LocalChain.start();
    const t = compileTap() as Built;
    tapAbi = t.abi;
    tap = await deploy(t);
    const a = compileTapTestApp("TapTestApp") as Built;
    appAbi = a.abi;
    app = await deploy(a, [tap]);
    const l = compileTapTestApp("TapLegacyApp") as Built;
    legacyAbi = l.abi;
    legacy = await deploy(l);
    claims = await deploy(compileClaims() as Built);
  }, 120_000);

  it("passes the tap on with the person as the sender, and records it", async () => {
    const r = await viaTap(ALICE, app, poke());
    expect(r.status).toBe("success");
    expect(getAddress(await chain.read<Address>(app, appAbi, "lastSender"))).toBe(ALICE);
    const [log] = parseEventLogs({ abi: tapAbi, eventName: "Tapped", logs: r.logs as never }) as unknown as [{ args: { account: Address; app: Address; selector: Hex } }];
    expect(getAddress(log.args.account)).toBe(ALICE);
    expect(getAddress(log.args.app)).toBe(app);
    expect(log.args.selector).toBe(toFunctionSelector("poke()"));
  });

  it("still works when the person calls the app directly", async () => {
    const r = chain.receipts.get(await chain.send({ from: MALLORY, to: app, data: poke() }))!;
    expect(r.status).toBe("success");
    expect(getAddress(await chain.read<Address>(app, appAbi, "lastSender"))).toBe(MALLORY);
  });

  it("can't be used to pose as someone else", async () => {
    // Mallory adds Alice's address to her own direct call: the app only reads that from the router, so it sees Mallory.
    const spoof = concat([poke(), ALICE]);
    expect(chain.receipts.get(await chain.send({ from: MALLORY, to: app, data: spoof }))!.status).toBe("success");
    expect(getAddress(await chain.read<Address>(app, appAbi, "lastSender"))).toBe(MALLORY);
    // Through the router, the router adds Mallory after Alice's address, and the last 20 bytes win.
    expect((await viaTap(MALLORY, app, spoof)).status).toBe("success");
    expect(getAddress(await chain.read<Address>(app, appAbi, "lastSender"))).toBe(MALLORY);
  });

  it("sends CELO straight on to the app and keeps none", async () => {
    const value = BigInt(5) * BigInt(10) ** BigInt(15);
    expect((await viaTap(ALICE, app, poke(), value)).status).toBe("success");
    expect(await chain.read<bigint>(app, appAbi, "lastValue")).toBe(value);
    expect(await chain.balance(tap)).toBe(BigInt(0));
  });

  it("passes the app's own error back", async () => {
    const r = await viaTap(ALICE, app, encodeFunctionData({ abi: appAbi, functionName: "fail" }));
    expect(r.status).toBe("reverted");
  });

  it("refuses apps that don't trust it, contracts like a token, wallets, and itself", async () => {
    expect(await chain.read<boolean>(tap, tapAbi, "trusts", [app])).toBe(true);
    expect(await chain.read<boolean>(tap, tapAbi, "trusts", [legacy])).toBe(false);
    expect((await viaTap(ALICE, legacy, encodeFunctionData({ abi: legacyAbi, functionName: "poke" }))).status).toBe("reverted");
    expect((await viaTap(ALICE, claims, "0x12345678")).status).toBe("reverted");
    expect((await viaTap(ALICE, ALICE, "0x")).status).toBe("reverted");
    expect((await viaTap(ALICE, tap, poke())).status).toBe("reverted");
  });

  it("has no owner and nothing to call but tap and trusts", () => {
    const fns = tapAbi.filter((x) => x.type === "function").map((x) => ("name" in x ? x.name : "")).sort();
    expect(fns).toEqual(["tap", "trusts"]);
  });
});
