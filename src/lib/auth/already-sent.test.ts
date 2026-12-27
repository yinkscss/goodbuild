import { createWalletClient, custom, encodeFunctionData, erc20Abi, type Hex } from "viem";
import { celo } from "viem/chains";
import { describe, expect, it, vi } from "vitest";

import { classifyDeployError } from "@/lib/deploy/errors";
import { withdrawErrorMessage } from "@/lib/deploy/withdraw";
import { AlreadySentError, findSentTx, isRawWalletError, sendOrFindSent, sentBefore, type SentTxReader } from "./already-sent";
import { walletTransactionError } from "./wallet-transactions";

const me = "0x00000000000000000000000000000000000000aa" as const;
const target = "0xA04392D4a10e8DD58F5D98210dfce56a6b2D0361" as const;
const HASH = `0x${"1".repeat(64)}` as Hex;
const OTHER = `0x${"2".repeat(64)}` as Hex;
/** Word for word what Magic answered on 27 Dec 2026. */
const MAGIC = "Magic RPC Error: [-32603] Error forwarded from node, already known, undefined";

/** A real viem client over a wallet that refuses the send, so viem wraps the error exactly as it does in the app. */
function refusing(message: string) {
  const sent = vi.fn();
  const client = createWalletClient({
    account: me,
    chain: celo,
    transport: custom({
      request: async ({ method }: { method: string }) => {
        if (method === "eth_chainId") return "0xa4ec";
        if (method === "eth_sendTransaction") sent();
        throw Object.assign(new Error(message), { code: -32603 });
      },
    }, { retryCount: 0 }),
  });
  return { client, sent };
}

type Tx = { hash: Hex; from: string; to: string | null; input: string; value: bigint; nonce: number };
/** A chain whose wallet had nonce 7 before `txs`, each in its own block, and `waiting` more not mined yet. */
function chain(txs: Array<{ block: number; tx: Tx }>, head: number | (() => number) = 1000, waiting = 0) {
  const getBlock = vi.fn(async ({ blockNumber }: { blockNumber: bigint }) => ({ transactions: txs.filter((t) => BigInt(t.block) === blockNumber).map((t) => t.tx) }));
  const reader: SentTxReader = {
    getBlockNumber: async () => BigInt(typeof head === "number" ? head : head()),
    getTransactionCount: async (q) => 7 + txs.filter((t) => t.tx.from.toLowerCase() === me && ("blockTag" in q || BigInt(t.block) <= q.blockNumber)).length + ("blockTag" in q ? waiting : 0),
    getBlock,
  };
  return { reader, getBlock };
}
const mine = (over: Partial<Tx> = {}): Tx => ({ hash: HASH, from: me, to: target.toLowerCase(), input: "0x1234", value: BigInt(0), nonce: 7, ...over });
const request = { from: me, to: target, data: "0x1234" as Hex, nonce: 7 };
const quick = { waitMs: 150, pollMs: 5 };

async function failure(message: string) {
  const { client } = refusing(message);
  return client.sendTransaction({ to: target, data: "0x1234", gas: BigInt(1) }).then(() => null, (e: unknown) => e);
}

describe("a transaction the wallet had already sent (D272)", () => {
  it("tells 'already known' apart from a real 'nonce too low', which viem labels the same", async () => {
    const known = await failure(MAGIC);
    expect((known as Error).message).toContain("lower than the current nonce");
    expect(sentBefore(known)).toBe("known");
    expect(sentBefore(await failure("nonce too low: next nonce 8, tx nonce 7"))).toBe("nonce_low");
    expect(sentBefore(await failure("insufficient funds for gas * price + value"))).toBeNull();
    expect(sentBefore(undefined)).toBeNull();
  });

  it("returns the hash of the transaction on Celo, and asks the wallet only once", async () => {
    const { client, sent } = refusing(MAGIC);
    const { reader, getBlock } = chain([{ block: 998, tx: mine() }]);
    const hash = await sendOrFindSent(() => client.sendTransaction({ to: target, data: "0x1234", gas: BigInt(1) }), () => reader, () => request, quick);
    expect(hash).toBe(HASH);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(getBlock).toHaveBeenCalledTimes(1);
  });

  it("does the same for a contract write", async () => {
    const { client } = refusing(MAGIC);
    const args = [target, BigInt(5)] as const;
    const data = encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args });
    const { reader } = chain([{ block: 999, tx: mine({ input: data }) }]);
    const hash = await sendOrFindSent(() => client.writeContract({ address: target, abi: erc20Abi, functionName: "transfer", args, gas: BigInt(1) }), () => reader, () => ({ ...request, data }), quick);
    expect(hash).toBe(HASH);
  });

  it("waits for a transaction that isn't in a block yet", async () => {
    let head = 1000;
    const { reader } = chain([{ block: 1003, tx: mine() }], () => head++);
    expect((await findSentTx(reader, request, { startedAt: Date.now(), waitMs: 5_000, pollMs: 0 })).hash).toBe(HASH);
  });

  it("skips the wallet's other transactions in the same window", async () => {
    const { reader } = chain([{ block: 996, tx: mine({ hash: OTHER, input: "0x4e71d92d" }) }, { block: 998, tx: mine({ nonce: 8 }) }]);
    expect((await findSentTx(reader, { ...request, nonce: 8 }, { startedAt: Date.now(), ...quick })).hash).toBe(HASH);
  });

  it.each([
    ["other calldata", { input: "0x9999" }],
    ["another target", { to: me }],
    ["another amount", { value: BigInt(1) }],
  ])("never takes a transaction with %s for this one", async (_name, over) => {
    const { reader } = chain([{ block: 998, tx: mine(over) }]);
    expect(await findSentTx(reader, request, { startedAt: Date.now(), ...quick })).toEqual({ hash: null, looked: true, twin: false });
  });

  it("ignores the same call made before this send began", async () => {
    const { reader } = chain([{ block: 900, tx: mine() }]);
    expect(await findSentTx(reader, request, { startedAt: Date.now(), ...quick })).toEqual({ hash: null, looked: true, twin: false });
  });

  it("says it was sent, with no calldata, when it can't be found", async () => {
    const { client } = refusing(MAGIC);
    const error = await sendOrFindSent(() => client.sendTransaction({ to: target, data: "0x1234", gas: BigInt(1) }), () => chain([]).reader, () => request, quick).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AlreadySentError);
    expect((error as Error).message).not.toMatch(/0x|nonce|nothing/i);
    expect(isRawWalletError(error)).toBe(false);
    expect(walletTransactionError(error, "minipay")).toContain("MP-SENT");
    expect(classifyDeployError(error).message).toBe((error as Error).message);
  });

  it("passes on a real nonce error, and any other error untouched", async () => {
    const low = await failure("nonce too low");
    await expect(sendOrFindSent(() => Promise.reject(low), () => chain([]).reader, () => request, quick)).rejects.toBe(low);
    const other = await failure("User rejected the request.");
    const reader = vi.fn(() => chain([]).reader);
    await expect(sendOrFindSent(() => Promise.reject(other), reader, () => request, quick)).rejects.toBe(other);
    expect(reader).not.toHaveBeenCalled();
  });

  it("doesn't call a used nonce unsent when Celo couldn't be read", async () => {
    const low = await failure("nonce too low");
    const down: SentTxReader = { ...chain([]).reader, getBlockNumber: async () => { throw new Error("fetch failed"); } };
    await expect(sendOrFindSent(() => Promise.reject(low), () => down, () => request, quick)).rejects.toBeInstanceOf(AlreadySentError);
  });

  it("doesn't read 'unknown transaction type' as 'known transaction'", async () => {
    expect(sentBefore(await failure("unknown transaction type"))).toBeNull();
    expect(sentBefore(await failure("known transaction: abc"))).toBe("known");
  });

  it.each([
    ["mined just before this send", 997, 1000],
    ["still waiting when this send began", 1003, 1000],
  ])("never takes the same call under another nonce, %s, for this one", async (_name, block, start) => {
    let head = start;
    const { reader } = chain([{ block, tx: mine({ nonce: 7 }) }], () => head++);
    const error = await sendOrFindSent(() => Promise.reject(new Error("nonce too low")), () => reader, () => ({ ...request, nonce: 8 }), quick).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AlreadySentError);
  });

  it("can't call anything this send without knowing its nonce", async () => {
    const { reader } = chain([{ block: 998, tx: mine() }]);
    expect(await findSentTx(reader, { ...request, nonce: undefined }, { startedAt: Date.now(), ...quick })).toEqual({ hash: null, looked: true, twin: true });
  });

  it("gives up on time when a read never answers", async () => {
    const stuck: SentTxReader = { ...chain([]).reader, getTransactionCount: () => new Promise(() => undefined) };
    const began = Date.now();
    await expect(sendOrFindSent(() => Promise.reject(new Error("already known")), () => stuck, () => request, quick)).rejects.toBeInstanceOf(AlreadySentError);
    expect(Date.now() - began).toBeLessThan(2_000);
  });

  it("treats Magic's own errors as raw, and says a withdrawal may be on its way", () => {
    expect(isRawWalletError(new Error("Magic RPC Error: [-32603] nope"))).toBe(true);
    expect(isRawWalletError(new Error("Switch back to the wallet you signed in with."))).toBe(false);
    expect(withdrawErrorMessage(new AlreadySentError(null))).not.toMatch(/nothing moved/i);
  });

  describe("a used nonce, when the same call is on Celo", () => {
    const after = (message: string, tx: Parameters<typeof findSentTx>[1]) =>
      sendOrFindSent(() => Promise.reject(new Error(message)), () => chain([{ block: 998, tx: mine() }]).reader, () => tx, quick).catch((e: unknown) => e);

    it("stays unsure when the wallet may have picked another nonce than the one we read", async () => {
      expect(await after("nonce too low", request)).toBeInstanceOf(AlreadySentError);
    });
    it("goes by the nonce the node names over the one we read", async () => {
      expect(await after("nonce too low: next nonce 8, tx nonce 7", { ...request, nonce: 5 })).toBe(HASH);
      expect(await after("nonce too low: next nonce 8, tx nonce 6", request)).toBeInstanceOf(AlreadySentError);
    });
    it("accepts it when the wallet was told which nonce to use", async () => {
      expect(await after("nonce too low", { ...request, nonceFixed: true })).toBe(HASH);
    });
  });

  it("passes on a used nonce when ours couldn't be read but no such call is on Celo", async () => {
    const low = new Error("nonce too low");
    await expect(sendOrFindSent(() => Promise.reject(low), () => chain([]).reader, () => ({ ...request, nonce: undefined }), quick)).rejects.toBe(low);
  });

  it("stays unsure on 'already known' when the wallet has a newer transaction waiting, which may be this send", async () => {
    const first = chain([{ block: 998, tx: mine() }], 1000, 1).reader;
    await expect(sendOrFindSent(() => Promise.reject(new Error(MAGIC)), () => first, () => request, quick)).rejects.toBeInstanceOf(AlreadySentError);
  });

  it("stays unsure on 'already known' when Celo can't say whether something newer is waiting", async () => {
    const { reader } = chain([{ block: 998, tx: mine() }]);
    const partly: SentTxReader = { ...reader, getTransactionCount: async (q) => { if ("blockTag" in q) throw new Error("fetch failed"); return reader.getTransactionCount(q); } };
    await expect(sendOrFindSent(() => Promise.reject(new Error(MAGIC)), () => partly, () => request, quick)).rejects.toBeInstanceOf(AlreadySentError);
  });
});
