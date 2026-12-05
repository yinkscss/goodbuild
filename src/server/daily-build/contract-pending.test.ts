import { describe, expect, it } from "vitest";
import { encodeAbiParameters, encodeEventTopics } from "viem";

import { DAILY_ABI, findCompletions, readCompletion } from "./contract";

const daily = "0xA04392D4a10e8DD58F5D98210dfce56a6b2D0361" as const;
const account = "0x000000000000000000000000000000000000bEEF" as const;

function completionLog() {
  const event = DAILY_ABI.find((x) => x.type === "event" && x.name === "DayCompleted") as Extract<(typeof DAILY_ABI)[number], { type: "event" }>;
  const indexed = event.inputs.filter((i) => "indexed" in i && i.indexed);
  const plain = event.inputs.filter((i) => !("indexed" in i && i.indexed));
  const values: Record<string, unknown> = { account, day: 2, deployed: "0x000000000000000000000000000000000000c0de", salt: `0x${"2".repeat(64)}`, codeHash: `0x${"3".repeat(64)}` };
  const pick = (i: { name?: string; type: string }) => values[i.name ?? ""] ?? (i.type.startsWith("uint") ? BigInt(0) : i.type === "address" ? account : i.type === "bool" ? false : `0x${"0".repeat(64)}`);
  const topics = encodeEventTopics({ abi: [event], eventName: "DayCompleted", args: Object.fromEntries(indexed.map((i) => [i.name, pick(i)])) as never });
  const data = encodeAbiParameters(plain as never, plain.map(pick) as never);
  return { address: daily, topics, data, blockNumber: BigInt(10), logIndex: 0, transactionIndex: 0, transactionHash: `0x${"1".repeat(64)}`, blockHash: `0x${"4".repeat(64)}`, removed: false };
}

describe("readCompletion", () => {
  it("treats a block the node hasn't caught up to as still confirming, not a failure", async () => {
    const client = {
      getTransactionReceipt: async () => ({ status: "success", blockNumber: BigInt(10), logs: [completionLog()] }),
      getBlock: async () => {
        const e = new Error('Block at number "10" could not be found.');
        e.name = "BlockNotFoundError";
        throw e;
      },
      getBlockNumber: async () => BigInt(9),
    };
    expect(await readCompletion(client as never, daily, `0x${"1".repeat(64)}`, { delayMs: 0 })).toBe("pending");
  });

  it("tries a lagging node again before saying pending, and counts once it has caught up", async () => {
    let blocks = 0;
    let receipts = 0;
    const client = {
      getTransactionReceipt: async () => {
        if (++receipts < 2) throw Object.assign(new Error("Transaction receipt could not be found."), { name: "TransactionReceiptNotFoundError" });
        return { status: "success", blockNumber: BigInt(10), logs: [completionLog()] };
      },
      getBlock: async () => {
        if (++blocks < 3) throw Object.assign(new Error('Block at number "10" could not be found.'), { name: "BlockNotFoundError" });
        return { timestamp: BigInt(1_800_000_000) };
      },
      getBlockNumber: async () => BigInt(20),
    };
    const sleeps: number[] = [];
    const r = await readCompletion(client as never, daily, `0x${"1".repeat(64)}`, { sleep: async (ms) => void sleeps.push(ms) });
    expect(r).toMatchObject({ day: 2, pending: false });
    expect(receipts).toBe(2);
    expect(blocks).toBe(3);
    expect(sleeps.length).toBe(3);
  });

  it("still throws on an error that isn't a missing block", async () => {
    const client = { getTransactionReceipt: async () => { throw new Error("HTTP request failed"); }, getBlock: async () => ({ timestamp: BigInt(1) }), getBlockNumber: async () => BigInt(1) };
    await expect(readCompletion(client as never, daily, `0x${"1".repeat(64)}`, { delayMs: 0 })).rejects.toThrow("HTTP request failed");
  });
});

describe("findCompletions", () => {
  const log = (block: number, day: number) => ({ transactionHash: `0x${block.toString(16).padStart(64, "0")}` as `0x${string}`, blockNumber: BigInt(block), args: { day } });
  it("lists the person's completions newest first across chunks", async () => {
    const all = [log(100_000, 2), log(130_000, 2), log(190_000, 2)];
    const client = {
      getBlockNumber: async () => BigInt(200_000),
      getLogs: async (a: { fromBlock: bigint; toBlock: bigint }) => all.filter((l) => l.blockNumber >= a.fromBlock && l.blockNumber <= a.toBlock),
    };
    const found = await findCompletions(client as never, daily, account, new Date(Date.now() - 24 * 3600_000), new Date(), 25_000);
    expect(found.map((f) => f.blockNumber)).toEqual([BigInt(190_000), BigInt(130_000), BigInt(100_000)]);
  });

  it("halves a range the node refuses and still finds everything", async () => {
    const all = [log(199_000, 2)];
    const sizes: number[] = [];
    const client = {
      getBlockNumber: async () => BigInt(200_000),
      getLogs: async (a: { fromBlock: bigint; toBlock: bigint }) => {
        const size = Number(a.toBlock - a.fromBlock) + 1;
        sizes.push(size);
        if (size > 8_000) throw new Error("query exceeds max block range");
        return all.filter((l) => l.blockNumber >= a.fromBlock && l.blockNumber <= a.toBlock);
      },
    };
    const found = await findCompletions(client as never, daily, account, new Date(Date.now() - 3600_000), new Date(), 25_000);
    expect(found).toHaveLength(1);
    expect(Math.min(...sizes)).toBeLessThanOrEqual(8_000);
  });

  it("gives up when even the smallest range is refused", async () => {
    const client = { getBlockNumber: async () => BigInt(200_000), getLogs: async () => { throw new Error("rate limited"); } };
    await expect(findCompletions(client as never, daily, account, new Date(Date.now() - 3600_000))).rejects.toThrow("rate limited");
  });
});
