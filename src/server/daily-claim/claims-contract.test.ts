// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { encodeDeployData, encodeFunctionData, getAddress, keccak256, toBytes, type Abi, type Address, type Hex } from "viem";

import { LocalChain } from "@/server/deploy/local-chain";
import { compileClaims } from "../../../scripts/compile-credits.mjs";
import { DAILY_KIND, readCheckInFrom } from "./service";

/** GoodBuildClaims on a real EVM running the real compiled bytecode: what our server reads is what the contract emits. */
const ALICE = getAddress("0x00000000000000000000000000000000000000b1");

describe("GoodBuildClaims and readCheckInFrom", () => {
  let chain: LocalChain;
  let claims: Address;
  let abi: Abi;
  beforeAll(async () => {
    const c = compileClaims() as { abi: Abi; bytecode: Hex };
    abi = c.abi;
    chain = await LocalChain.start();
    claims = chain.receipts.get(await chain.send({ from: ALICE, data: encodeDeployData({ abi, bytecode: c.bytecode }) }))!.contractAddress!;
  });

  const claim = (kind: Hex) => chain.send({ from: ALICE, to: claims, data: encodeFunctionData({ abi, functionName: "claim", args: [kind] }) });
  /** A node that has the chain's receipts, a head five blocks on, and the block's time. */
  const node = (head = 5, timestamp = 1_750_000_000) =>
    ({
      getTransactionReceipt: async ({ hash }: { hash: Hex }) => {
        const r = chain.receipts.get(hash);
        if (!r) throw new Error("The Transaction could not be found");
        return r as never;
      },
      getBlockNumber: async () => chain.receipts.get([...chain.receipts.keys()].at(-1)!)!.blockNumber + BigInt(head),
      getBlock: async () => ({ timestamp: BigInt(timestamp) }),
    }) as never;

  it("reads the sender and day from a real `daily` claim", async () => {
    const hash = await claim(DAILY_KIND);
    const out = await readCheckInFrom(node(), claims, hash);
    expect(out?.account.toLowerCase()).toBe(ALICE.toLowerCase());
    expect(out?.at.toISOString()).toBe(new Date(1_750_000_000_000).toISOString());
    expect(out?.pending).toBe(false);
  });
  it("is still confirming until the transaction is three blocks deep", async () => {
    const hash = await claim(DAILY_KIND);
    expect((await readCheckInFrom(node(1), claims, hash))?.pending).toBe(true);
  });
  it("ignores a refill or welcome check-in, and a contract that is not ours", async () => {
    const refill = await claim(keccak256(toBytes("refill")));
    expect(await readCheckInFrom(node(), claims, refill)).toBeNull();
    const daily = await claim(DAILY_KIND);
    expect(await readCheckInFrom(node(), getAddress("0x00000000000000000000000000000000000000c1"), daily)).toBeNull();
  });
  it("calls an unseen transaction pending, so the person is never asked to check in twice", async () => {
    expect(await readCheckInFrom(node(), claims, `0x${"ab".repeat(32)}` as Hex)).toMatchObject({ pending: true });
  });
});
