import { getAddress, keccak256, encodeAbiParameters, encodePacked, parseEventLogs, type Address, type Hex } from "viem";

/** GoodBuildDaily (D197): the ABI the server and the app use. The source is contracts/GoodBuildDaily.sol. */
export const DAILY_ABI = [
  { type: "function", name: "complete", stateMutability: "nonpayable", inputs: [{ name: "day", type: "uint16" }, { name: "creationCode", type: "bytes" }, { name: "salt", type: "bytes32" }], outputs: [{ name: "deployed", type: "address" }] },
  { type: "function", name: "predict", stateMutability: "view", inputs: [{ name: "account", type: "address" }, { name: "creationCode", type: "bytes" }, { name: "salt", type: "bytes32" }], outputs: [{ type: "address" }] },
  { type: "function", name: "paused", stateMutability: "view", inputs: [], outputs: [{ type: "bool" }] },
  { type: "event", name: "DayCompleted", inputs: [{ name: "account", type: "address", indexed: true }, { name: "day", type: "uint16", indexed: true }, { name: "deployed", type: "address", indexed: false }] },
] as const;

/** A completion must be this many blocks deep before anyone is paid for it, like a payment (GB-13). */
export const COMPLETION_CONFIRMATIONS = 3;

/** Where GoodBuildDaily lives on a chain: `DAILY_CONTRACT_42220`. Null until the owner deploys it. */
export function dailyContractAddress(chainId: number, env: Record<string, string | undefined> = process.env): Address | null {
  const v = env[`DAILY_CONTRACT_${chainId}`]?.trim();
  return v && /^0x[0-9a-fA-F]{40}$/.test(v) ? getAddress(v) : null;
}

/** Where `complete(day, code, salt)` from `account` deploys: the contract's own `predict`, worked out here. */
export function predictDeploy(daily: Address, account: Address, creationCode: Hex, salt: Hex): Address {
  const bound = keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [account, salt]));
  const hash = keccak256(encodePacked(["bytes1", "address", "bytes32", "bytes32"], ["0xff", daily, bound, keccak256(creationCode)]));
  return getAddress(`0x${hash.slice(-40)}`);
}

export interface Completion {
  account: Address;
  day: number;
  deployed: Address | null;
  blockNumber: bigint;
  at: Date;
  pending: boolean;
}

type ReceiptClient = {
  getTransactionReceipt(a: { hash: Hex }): Promise<{ status: string; blockNumber: bigint; logs: { address: string; topics: readonly Hex[]; data: Hex }[] }>;
  getBlockNumber(): Promise<bigint>;
  getBlock(a: { blockNumber: bigint }): Promise<{ timestamp: bigint }>;
};

/** How hard `readCompletion` tries before it says "still confirming". Tests pass `delayMs: 0`. */
export interface ReadOptions {
  attempts?: number;
  delayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}
const nap = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const notFound = (error: unknown) => /not be found|not found|unknown transaction/i.test(String((error as Error).message ?? "")) || ["BlockNotFoundError", "TransactionReceiptNotFoundError"].includes((error as Error).name);

/**
 * Runs a read that a lagging node answers with "not found", a few times with a growing pause. The public RPC is
 * load-balanced and one node is often a block or two behind the one that gave the receipt (viem's fallback only fails
 * over on transport errors, never on a missing block). Returns "missing" when every try says not found.
 */
async function untilFound<T>(read: () => Promise<T>, o: ReadOptions): Promise<T | "missing"> {
  const attempts = Math.max(1, o.attempts ?? 4);
  for (let i = 0; i < attempts; i++) {
    try {
      return await read();
    } catch (error) {
      if (!notFound(error)) throw error;
      if (i < attempts - 1) await (o.sleep ?? nap)((o.delayMs ?? 400) * (i + 1));
    }
  }
  return "missing";
}

/** Reads a `DayCompleted` from a transaction receipt; null when the transaction is not a successful completion. */
export async function readCompletion(client: ReceiptClient, daily: Address, txHash: Hex, opts: ReadOptions = {}): Promise<Completion | "pending" | null> {
  // A node that hasn't seen it yet: "still confirming", never "try again" (that would cost a second fee).
  const receipt = await untilFound(() => client.getTransactionReceipt({ hash: txHash }), opts);
  if (receipt === "missing") return "pending";
  if (receipt.status !== "success") return null;
  const logs = parseEventLogs({ abi: DAILY_ABI, eventName: "DayCompleted", logs: receipt.logs.filter((l) => l.address.toLowerCase() === daily.toLowerCase()) as never });
  const log = logs[0];
  if (!log) return null;
  // A node a block or two behind the one that gave the receipt: still confirming, not a failure.
  const block = await untilFound(() => client.getBlock({ blockNumber: receipt.blockNumber }), opts);
  if (block === "missing") return "pending";
  const deep = (await client.getBlockNumber()) - receipt.blockNumber >= BigInt(COMPLETION_CONFIRMATIONS);
  const deployed = log.args.deployed && !/^0x0{40}$/i.test(log.args.deployed) ? getAddress(log.args.deployed) : null;
  return { account: getAddress(log.args.account), day: Number(log.args.day), deployed, blockNumber: receipt.blockNumber, at: new Date(Number(block.timestamp) * 1000), pending: !deep };
}

type LogClient = {
  getBlockNumber(): Promise<bigint>;
  getLogs(a: { address: Address; event: (typeof DAILY_ABI)[number]; args: { account: Address }; fromBlock: bigint; toBlock: bigint }): Promise<Array<{ transactionHash: Hex | null; blockNumber: bigint | null; args: { day?: number | bigint } }>>;
};

export interface FoundCompletion {
  txHash: Hex;
  day: number;
  blockNumber: bigint;
}

/** Celo makes a block about every second; the margin covers a slower patch. */
const BLOCKS_PER_SECOND = 1.25;
const MAX_LOOKBACK_BLOCKS = BigInt(150_000);

/**
 * A person's `DayCompleted` events on the daily contract since a time, newest first. Used when a completion was sent but
 * never counted (the page was closed, a node lagged): the chain still has it. `account` is indexed, so the node does the
 * filtering. The range is chunked, and a range the RPC refuses is halved, because public nodes cap `eth_getLogs`.
 */
export async function findCompletions(client: LogClient, daily: Address, account: Address, since: Date, now: Date = new Date(), chunk = 25_000): Promise<FoundCompletion[]> {
  const event = DAILY_ABI.find((x) => x.type === "event")!;
  const head = await client.getBlockNumber();
  const seconds = Math.max(60, Math.ceil((now.getTime() - since.getTime()) / 1000));
  let lookback = BigInt(Math.ceil(seconds * BLOCKS_PER_SECOND) + 600);
  if (lookback > MAX_LOOKBACK_BLOCKS) lookback = MAX_LOOKBACK_BLOCKS;
  const floor = head > lookback ? head - lookback : BigInt(0);
  const out: FoundCompletion[] = [];
  const one = BigInt(1);
  let to = head;
  let size = BigInt(chunk);
  let refusals = 0;
  while (to >= floor) {
    const from = to - size + one > floor ? to - size + one : floor;
    try {
      const logs = await client.getLogs({ address: daily, event, args: { account }, fromBlock: from, toBlock: to });
      for (const l of logs) if (l.transactionHash) out.push({ txHash: l.transactionHash, day: Number(l.args.day), blockNumber: l.blockNumber ?? BigInt(0) });
      if (from === floor) break;
      to = from - one;
      refusals = 0;
    } catch (error) {
      // Too wide for this node: try a smaller range. Three refusals in a row at the smallest size is a real failure.
      if (size > BigInt(2_000)) size = size / BigInt(2);
      else if (++refusals >= 3) throw error;
    }
  }
  return out.sort((a, b) => (a.blockNumber === b.blockNumber ? 0 : a.blockNumber > b.blockNumber ? -1 : 1));
}
