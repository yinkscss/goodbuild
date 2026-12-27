import type { Address, Hex } from "viem";

/**
 * D272: the wallet sent this transaction, but we couldn't find it on Celo yet. It may still go through, so nothing that
 * catches this may send again or say that nothing was sent. The wallet's own error is in `original`, not `cause`: its
 * message carries the whole calldata, which must not reach a screen or a caller's text matching.
 */
export class AlreadySentError extends Error {
  constructor(readonly original: unknown) {
    super("Your wallet already sent this and Celo is still confirming it. Wait a minute, then check your wallet before you try again.");
    this.name = "AlreadySentError";
  }
}

/** viem's errors put the whole request, calldata included, in `message`, and Magic's are for developers. Never shown to a person. */
export function isRawWalletError(error: unknown): boolean {
  const e = error as { shortMessage?: unknown; message?: unknown } | null | undefined;
  return typeof e?.shortMessage === "string" || (typeof e?.message === "string" && /^Magic (RPC|SDK|Extension)\b/.test(e.message));
}

const KNOWN = /\balready known\b|\bknown transaction\b|\balready imported\b/i;
const NONCE_LOW = /nonce too low/i;

/**
 * What a node said when it refused a transaction it has seen before. viem labels "already known" as "nonce too low", so
 * only the node's own words (`details`, or the message of an error that isn't viem's) are read.
 */
export function sentBefore(error: unknown): "known" | "nonce_low" | null {
  let low = false;
  let e = error as { details?: unknown; message?: unknown; shortMessage?: unknown; cause?: unknown } | null | undefined;
  for (let i = 0; e && typeof e === "object" && i < 8; i++, e = e.cause as typeof e) {
    const text = [e.details, e.shortMessage === undefined ? e.message : undefined].filter((x) => typeof x === "string").join(" ");
    if (KNOWN.test(text)) return "known";
    if (NONCE_LOW.test(text)) low = true;
  }
  return low ? "nonce_low" : null;
}

/** The nonce of the refused transaction, when the node names it ("nonce too low: next nonce 8, tx nonce 7"). */
function refusedNonce(error: unknown): number | undefined {
  let e = error as { details?: unknown; message?: unknown; shortMessage?: unknown; cause?: unknown } | null | undefined;
  for (let i = 0; e && typeof e === "object" && i < 8; i++, e = e.cause as typeof e) {
    const text = [e.details, e.shortMessage === undefined ? e.message : undefined].filter((x) => typeof x === "string").join(" ");
    const found = /\btx nonce:? (\d+)/i.exec(text);
    if (found) return Number(found[1]);
  }
  return undefined;
}

/** The three reads the lookup needs, typed loosely so a Celo client fits. */
export interface SentTxReader {
  getBlockNumber(args: { cacheTime: number }): Promise<bigint>;
  getTransactionCount(args: { address: Address; blockNumber: bigint } | { address: Address; blockTag: "pending" }): Promise<number>;
  getBlock(args: { blockNumber: bigint; includeTransactions: true }): Promise<{ transactions: ReadonlyArray<unknown> }>;
}

export interface SentTx {
  from: Address;
  to?: Address | null;
  data?: Hex;
  value?: bigint;
  /** The nonce this send was to use, read before it began. Without it nothing can be called this send. */
  nonce?: number;
  /** The wallet was told to use this nonce. Otherwise it is our reading of what it would pick, and it may pick another. */
  nonceFixed?: boolean;
}

const ONE = BigInt(1);
/** Blocks looked at from before the send began, for a node or a clock that is slightly behind. */
const MARGIN_BLOCKS = 5;

/**
 * The hash of the transaction the wallet sent since `startedAt`, once it is in a block. Nodes can't be asked for a
 * transaction by its sender, so this finds the block where the wallet's nonce moved (a binary search, a few small
 * reads) and downloads only that block. It must match the request exactly: same sender, target, data, value and nonce.
 * The same call sent a moment earlier has another nonce: that is `twin`, which proves nothing about this send.
 * Celo makes a block a second. `hash` is null when nothing matching was mined in the time allowed.
 * `looked` is false when Celo never answered in full, so "not found" proves nothing.
 */
export async function findSentTx(reader: SentTxReader, tx: SentTx, o: { startedAt: number; waitMs: number; pollMs?: number; now?: () => number; sleep?: (ms: number) => Promise<unknown> }): Promise<{ hash: Hex | null; looked: boolean; twin: boolean }> {
  const now = o.now ?? Date.now;
  const sleep = o.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const same = (a?: string | null, b?: string | null) => (a ?? "").toLowerCase() === (b ?? "").toLowerCase();
  const deadline = now() + o.waitMs;
  /** One read, given up on when the time is up. Throwing also stops the reads that would have followed. */
  const within = async <T>(read: () => Promise<T>): Promise<T> => {
    const left = deadline - now();
    if (left <= 0) throw new Error("out of time");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("out of time")), left); });
    return Promise.race([read(), late]).finally(() => clearTimeout(timer));
  };
  const count = (blockNumber: bigint) => within(() => reader.getTransactionCount({ address: tx.from, blockNumber }));
  /** The last block checked, and the wallet's nonce there. */
  let from: { block: bigint; nonce: number } | null = null;
  let looked = false;
  let twin = false;
  for (;;) {
    try {
      const head = await within(() => reader.getBlockNumber({ cacheTime: 0 }));
      if (!from) {
        const back = BigInt(Math.ceil(Math.max(0, now() - o.startedAt) / 1000) + MARGIN_BLOCKS);
        const block: bigint = head > back ? head - back : BigInt(0);
        from = { block, nonce: await count(block) };
      }
      const nonce = head > from.block ? await count(head) : from.nonce;
      while (from.nonce < nonce) {
        // The first block after `from` where the nonce has moved on.
        let low: bigint = from.block;
        let high: bigint = head;
        while (high - low > ONE) {
          const mid: bigint = (low + high) / BigInt(2);
          if ((await count(mid)) > from.nonce) high = mid;
          else low = mid;
        }
        const { transactions } = await within(() => reader.getBlock({ blockNumber: high, includeTransactions: true }));
        for (const t of transactions as ReadonlyArray<{ hash: Hex; from: string; to?: string | null; input: string; value: bigint; nonce: number }>) {
          if (same(t.from, tx.from) && same(t.to, tx.to) && same(t.input, tx.data ?? "0x") && t.value === (tx.value ?? BigInt(0))) {
            if (t.nonce === tx.nonce) return { hash: t.hash, looked: true, twin };
            twin = true;
          }
        }
        from = { block: high, nonce: await count(high) };
      }
      looked = true;
    } catch {
      // A node that failed or is a block behind: ask again until the time is up.
    }
    if (now() >= deadline) return { hash: null, looked, twin };
    await sleep(Math.min(o.pollMs ?? 2000, Math.max(0, deadline - now())));
  }
}

/**
 * True when nothing from this wallet comes after `nonce`, mined or waiting. If something does, it may be the send we are
 * looking for, and the match only the same call made before it. False when Celo doesn't answer in time.
 */
async function isNewest(reader: SentTxReader, address: Address, nonce: number | undefined): Promise<boolean> {
  if (nonce === undefined) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), 5_000); });
  const next = await Promise.race([reader.getTransactionCount({ address, blockTag: "pending" }).catch(() => null), late]).finally(() => clearTimeout(timer));
  return next !== null && next <= nonce + 1;
}

/** A transaction the node already holds is normally mined within seconds. One refused for its nonce is mined already. */
const WAIT_MS = { known: 45_000, nonce_low: 15_000 } as const;

/**
 * Runs one wallet send. When the node answers that it already has this transaction, the send worked: the wallet
 * broadcast it twice and passed on the second answer. Finds it on Celo and returns its hash as if nothing went wrong.
 * Never sends again.
 */
export async function sendOrFindSent(send: () => Promise<Hex>, reader: () => SentTxReader, tx: () => SentTx, o: { waitMs?: number; pollMs?: number } = {}): Promise<Hex> {
  const startedAt = Date.now();
  try {
    return await send();
  } catch (error) {
    const why = sentBefore(error);
    if (!why) throw error;
    const asked = tx();
    const named = refusedNonce(error);
    const sure = named !== undefined || asked.nonceFixed === true;
    const { hash, looked, twin } = await findSentTx(reader(), named === undefined ? asked : { ...asked, nonce: named }, { startedAt, waitMs: o.waitMs ?? WAIT_MS[why], pollMs: o.pollMs }).catch(() => ({ hash: null, looked: false, twin: false }));
    // Unless the send's own nonce is certain, the match could be the same call made just before it. "Already known" says
    // the node holds this very send, so the match is it when the wallet has nothing newer. A used nonce doesn't say that.
    if (hash && (sure || (why === "known" && (await isNewest(reader(), asked.from, asked.nonce))))) return hash;
    // Celo was read and no such call is there under any nonce, so this holds even when ours is unknown: the nonce was used by something else, so this one never went out. With the same
    // call there under another nonce, we can't tell which of the two the wallet meant.
    if (why === "nonce_low" && looked && !twin && !hash) throw error;
    throw new AlreadySentError(error);
  }
}
