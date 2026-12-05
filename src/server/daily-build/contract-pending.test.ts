import { describe, expect, it } from "vitest";
import { encodeAbiParameters, encodeEventTopics } from "viem";

import { DAILY_ABI, readCompletion } from "./contract";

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
    expect(await readCompletion(client as never, daily, `0x${"1".repeat(64)}`)).toBe("pending");
  });
});
