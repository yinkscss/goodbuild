// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { concat, encodeDeployData, encodeFunctionData, getAddress, parseAbi, parseEventLogs, toFunctionSelector, type Abi, type Address, type Hex } from "viem";

import { LocalChain } from "@/server/deploy/local-chain";
import { compileClaims, compileTap, compileTapProxy, compileTapTestApp } from "../../../scripts/compile-credits.mjs";

/** GoodBuildTap (D255) behind its upgradeable proxy, on a real EVM with the real compiled bytecode. */
const OWNER = getAddress("0xf0449277E30CC9063147bfB9Ecdf036BF9d41531");
const PROXY_ADMIN_ABI = parseAbi(["function owner() view returns (address)", "function upgradeAndCall(address proxy, address implementation, bytes data) payable"]);
const ADMIN_CHANGED = parseAbi(["event AdminChanged(address previousAdmin, address newAdmin)"]);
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
  let proxyAdmin: Address;
  let logic: Address;
  const deploy = async (c: Built, args: unknown[] = []) => chain.receipts.get(await chain.send({ from: DEPLOYER, data: encodeDeployData({ abi: c.abi, bytecode: c.bytecode, args } as never) }))!.contractAddress!;
  const viaTap = async (from: Address, target: Address, data: Hex, value?: bigint) =>
    chain.receipts.get(await chain.send({ from, to: tap, data: encodeFunctionData({ abi: tapAbi, functionName: "tap", args: [target, data] }), value }))!;
  const poke = () => encodeFunctionData({ abi: appAbi, functionName: "poke" });

  beforeAll(async () => {
    chain = await LocalChain.start();
    const t = compileTap() as Built;
    tapAbi = t.abi;
    logic = await deploy(t);
    // As on Celo: the gas wallet deploys the proxy, and the owner's wallet owns the upgrade.
    const p = compileTapProxy() as Built;
    const r = chain.receipts.get(await chain.send({ from: DEPLOYER, data: encodeDeployData({ abi: p.abi, bytecode: p.bytecode, args: [logic, OWNER] } as never) }))!;
    tap = r.contractAddress!;
    proxyAdmin = (parseEventLogs({ abi: ADMIN_CHANGED, logs: r.logs as never })[0] as unknown as { args: { newAdmin: Address } }).args.newAdmin;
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

  it("only the owner's wallet can upgrade it, and an upgrade keeps the address apps trust", async () => {
    expect(getAddress(await chain.read<Address>(proxyAdmin, PROXY_ADMIN_ABI, "owner"))).toBe(OWNER);
    const next = await deploy(compileTap() as Built);
    const upgrade = encodeFunctionData({ abi: PROXY_ADMIN_ABI, functionName: "upgradeAndCall", args: [tap, next, "0x"] });
    expect(chain.receipts.get(await chain.send({ from: MALLORY, to: proxyAdmin, data: upgrade }))!.status).toBe("reverted");
    expect(chain.receipts.get(await chain.send({ from: DEPLOYER, to: proxyAdmin, data: upgrade }))!.status).toBe("reverted");
    expect(chain.receipts.get(await chain.send({ from: OWNER, to: proxyAdmin, data: upgrade }))!.status).toBe("success");
    // Apps trusted the proxy's address, so taps keep working after the upgrade.
    expect((await viaTap(ALICE, app, poke())).status).toBe("success");
    expect(getAddress(await chain.read<Address>(app, appAbi, "lastSender"))).toBe(ALICE);
  });

  it("the logic contract on its own is trusted by no app", async () => {
    expect(await chain.read<boolean>(logic, tapAbi, "trusts", [app])).toBe(false);
  });

  it("has nothing to call but tap and trusts", () => {
    const fns = tapAbi.filter((x) => x.type === "function").map((x) => ("name" in x ? x.name : "")).sort();
    expect(fns).toEqual(["tap", "trusts"]);
  });
});
