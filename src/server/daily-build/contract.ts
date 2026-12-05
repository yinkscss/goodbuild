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

/** Reads a `DayCompleted` from a transaction receipt; null when the transaction is not a successful completion. */
export async function readCompletion(client: ReceiptClient, daily: Address, txHash: Hex): Promise<Completion | "pending" | null> {
  let receipt;
  try {
    receipt = await client.getTransactionReceipt({ hash: txHash });
  } catch (error) {
    // A node that hasn't seen it yet: "still confirming", never "try again" (that would cost a second fee).
    if (["not be found", "not found", "unknown transaction"].some((m) => String((error as Error).message ?? "").toLowerCase().includes(m))) return "pending";
    throw error;
  }
  if (receipt.status !== "success") return null;
  const logs = parseEventLogs({ abi: DAILY_ABI, eventName: "DayCompleted", logs: receipt.logs.filter((l) => l.address.toLowerCase() === daily.toLowerCase()) as never });
  const log = logs[0];
  if (!log) return null;
  let block;
  try {
    block = await client.getBlock({ blockNumber: receipt.blockNumber });
  } catch (error) {
    // A node a block or two behind the one that gave the receipt: still confirming, not a failure.
    if (/block.*(not be found|not found)/i.test(String((error as Error).message ?? "")) || (error as Error).name === "BlockNotFoundError") return "pending";
    throw error;
  }
  const deep = (await client.getBlockNumber()) - receipt.blockNumber >= BigInt(COMPLETION_CONFIRMATIONS);
  const deployed = log.args.deployed && !/^0x0{40}$/i.test(log.args.deployed) ? getAddress(log.args.deployed) : null;
  return { account: getAddress(log.args.account), day: Number(log.args.day), deployed, blockNumber: receipt.blockNumber, at: new Date(Number(block.timestamp) * 1000), pending: !deep };
}
