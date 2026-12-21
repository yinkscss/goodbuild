// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { createCustomCommon, Hardfork, Mainnet } from "@ethereumjs/common";
import { createEVM } from "@ethereumjs/evm";
import { bytesToHex, createAddressFromString, createZeroAddress, hexToBytes } from "@ethereumjs/util";
import { decodeFunctionResult, encodeFunctionData, getAddress, getContractAddress, type Abi, type Address, type Hex } from "viem";

vi.mock("server-only", () => ({}));

import { goodBuildContextFile, templateById, templateFiles } from "@/server/agent/contract-templates";
import { guardrailIssues } from "@/server/agent/checks";
import { compileForDeploy } from "@/server/deploy/compile";
import { compileTap } from "../../../scripts/compile-credits.mjs";

/**
 * D255 end to end on a chain with Celo's id (42220): GoodBuildTap's code at its mainnet address, and a real contract
 * built on a GoodBuild template. A tap through GoodBuildTap is the person; a direct call is the caller; another chain
 * trusts nobody.
 */
const TAP = getAddress("0x3b13ccd124366de0320ed336c402c0ead5e145ed");
const ALICE = getAddress("0x00000000000000000000000000000000000000b1");
const BOB = getAddress("0x00000000000000000000000000000000000000b2");
const DEPLOYER = getAddress("0x00000000000000000000000000000000000000a1");
const GAS = BigInt(30_000_000);

const POLL = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GoodPoll} from "./goodbuild/GoodPoll.sol";

contract ClassVote is GoodPoll {
    constructor() GoodPoll(true, msg.sender) {}
}
`;

async function chain(chainId: number) {
  const evm = await createEVM({ common: createCustomCommon({ chainId }, Mainnet, { hardfork: Hardfork.Cancun }) });
  const block = { header: { number: BigInt(1), coinbase: createZeroAddress(), timestamp: BigInt(1_800_000_000), difficulty: BigInt(0), prevRandao: new Uint8Array(32), gasLimit: GAS, baseFeePerGas: undefined, slotNumber: BigInt(0), getBlobGasPrice: () => undefined } };
  const run = async (from: Address, to: Address | undefined, data: Hex) => {
    const r = await evm.runCall({ block: block as never, caller: createAddressFromString(from), origin: createAddressFromString(from), to: to ? createAddressFromString(to) : undefined, data: hexToBytes(data), gasLimit: GAS, skipBalance: true });
    return { ok: !r.execResult.exceptionError, out: bytesToHex(r.execResult.returnValue) as Hex, created: r.createdAddress?.toString() as Address | undefined };
  };
  return { evm, run };
}

describe("a GoodBuild template contract through GoodBuildTap (D255)", () => {
  it("sees the person on Celo, the caller when called directly, and trusts nobody elsewhere", async () => {
    const files = { "contracts/ClassVote.sol": POLL, ...templateFiles(templateById("poll")!), ...goodBuildContextFile() };
    const compiled = await compileForDeploy(files, "paris");
    expect(compiled.ok, JSON.stringify((compiled as { errors?: unknown }).errors)).toBe(true);
    if (!compiled.ok) return;
    const art = compiled.artifacts.find((a) => a.name === "ClassVote")!;
    const tap = compileTap() as { abi: Abi; bytecode: Hex };

    for (const chainId of [42220, 11142220]) {
      const { evm, run } = await chain(chainId);
      // GoodBuildTap's logic at its mainnet address (the proxy forwards to this exact code).
      const made = await run(DEPLOYER, undefined, tap.bytecode);
      const tapCode = await evm.stateManager.getCode(createAddressFromString(made.created!));
      await evm.stateManager.putCode(createAddressFromString(TAP), tapCode);
      const poll = (await run(DEPLOYER, undefined, art.bytecode)).created!;
      const read = async (fn: string, args: unknown[] = []) => decodeFunctionResult({ abi: art.abi, functionName: fn, data: (await run(BOB, poll, encodeFunctionData({ abi: art.abi, functionName: fn, args } as never))).out } as never);
      const create = encodeFunctionData({ abi: art.abi, functionName: "createPoll", args: ["Best lunch?", 2, BigInt(1_900_000_000)] } as never);
      const viaTap = await run(ALICE, TAP, encodeFunctionData({ abi: tap.abi, functionName: "tap", args: [poll, create] }));

      if (chainId === 42220) {
        expect(await read("isTrustedForwarder", [TAP])).toBe(true);
        expect(viaTap.ok).toBe(true);
        // Bob calls directly: he is Bob, and can't pass himself off as Alice by adding her address.
        const vote = encodeFunctionData({ abi: art.abi, functionName: "vote", args: [BigInt(1), 1] } as never);
        expect((await run(BOB, poll, `${vote}${ALICE.slice(2)}` as Hex)).ok).toBe(true);
        expect(await read("hasVoted", [BigInt(1), BOB])).toBe(true);
        expect(await read("hasVoted", [BigInt(1), ALICE])).toBe(false);
        // Alice taps through GoodBuildTap: the poll records Alice, never GoodBuildTap.
        expect((await run(ALICE, TAP, encodeFunctionData({ abi: tap.abi, functionName: "tap", args: [poll, vote] }))).ok).toBe(true);
        expect(await read("hasVoted", [BigInt(1), ALICE])).toBe(true);
        expect(await read("hasVoted", [BigInt(1), TAP])).toBe(false);
        // A second tap from Alice is her second vote, refused like a direct one.
        expect((await run(ALICE, TAP, encodeFunctionData({ abi: tap.abi, functionName: "tap", args: [poll, vote] }))).ok).toBe(false);
      } else {
        // Not Celo mainnet: GoodBuildTap is trusted by nobody, so a tap is refused and nothing changes.
        expect(await read("isTrustedForwarder", [TAP])).toBe(false);
        expect(viaTap.ok).toBe(false);
      }
      void getContractAddress;
    }
  }, 120_000);

  it("the build refuses msg.sender for 'who is calling' in a contract built on a template", async () => {
    const bad = POLL.replace("constructor() GoodPoll(true, msg.sender) {}", "constructor() GoodPoll(true, msg.sender) {}\n    mapping(address => uint256) public hits;\n    function hit() external { hits[msg.sender] += 1; }");
    const files = { "contracts/ClassVote.sol": bad, ...templateFiles(templateById("poll")!), ...goodBuildContextFile() };
    const compiled = await compileForDeploy(files, "paris");
    expect(compiled.ok).toBe(false);
    expect(JSON.stringify((compiled as { errors: string[] }).errors)).toMatch(/_msgSender\(\)/);
    void guardrailIssues;
  }, 120_000);
});
