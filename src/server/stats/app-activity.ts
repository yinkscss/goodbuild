import "server-only";

import { asc, eq, sql } from "drizzle-orm";

import { CELO_MAINNET_ID } from "@/config/gooddollar";
import type { Db } from "@/server/db/client";
import { contractActivity, deployments } from "@/server/db/deploy-schema";
import { ETHERSCAN_V2_URL } from "@/server/deploy/celoscan";

type Fetch = typeof fetch;

/** Celoscan's first page. A contract with more than this many transactions is counted as at least this many. */
export const PAGE_SIZE = 1000;
/** Contracts read per run, oldest check first, so every contract is refreshed within a few hours. */
export const BATCH = 20;
/** Gap between calls: Etherscan's free tier allows 5 calls a second. */
const GAP_MS = 300;

export interface ContractCounts {
  transactions: number;
  otherTransactions: number;
  wallets: number;
  otherWallets: number;
  lastTxAt: Date | null;
  capped: boolean;
}

interface TxRow {
  hash?: string;
  from?: string;
  to?: string;
  isError?: string;
  timeStamp?: string;
}

/**
 * Count the successful transactions sent straight to `address`, leaving out its own deploy. Calls that reach it
 * through another contract (an internal call, a token's transferAndCall) aren't seen, so this is a floor.
 * Returns null when Celoscan can't answer, so a failed read never overwrites a good count.
 */
export async function readContractActivity(
  c: { address: string; deployer: string; txHash: string },
  key: string,
  f: Fetch = fetch,
): Promise<ContractCounts | null> {
  const url = `${ETHERSCAN_V2_URL}?chainid=${CELO_MAINNET_ID}&module=account&action=txlist&address=${encodeURIComponent(c.address)}&startblock=0&endblock=latest&page=1&offset=${PAGE_SIZE}&sort=asc&apikey=${encodeURIComponent(key)}`;
  let res: Response;
  try {
    res = await f(url);
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const body = (await res.json().catch(() => null)) as { status?: string; message?: string; result?: unknown } | null;
  if (!body) return null;
  if (body.status !== "1") {
    // An address with no transactions answers status 0 with this message: that is a real zero.
    if (/no transactions found/i.test(body.message ?? "") || (Array.isArray(body.result) && body.result.length === 0)) {
      return { transactions: 0, otherTransactions: 0, wallets: 0, otherWallets: 0, lastTxAt: null, capped: false };
    }
    return null;
  }
  if (!Array.isArray(body.result)) return null;
  const rows = body.result as TxRow[];
  const address = c.address.toLowerCase();
  const deployer = c.deployer.toLowerCase();
  const deployTx = c.txHash.toLowerCase();
  const wallets = new Set<string>();
  let transactions = 0;
  let otherTransactions = 0;
  let last = 0;
  for (const r of rows) {
    if ((r.to ?? "").toLowerCase() !== address) continue;
    if ((r.hash ?? "").toLowerCase() === deployTx) continue;
    if (r.isError === "1") continue;
    const from = (r.from ?? "").toLowerCase();
    transactions++;
    if (from && from !== deployer) otherTransactions++;
    if (from) wallets.add(from);
    last = Math.max(last, Number(r.timeStamp ?? 0) * 1000);
  }
  return {
    transactions,
    otherTransactions,
    wallets: wallets.size,
    otherWallets: [...wallets].filter((w) => w !== deployer).length,
    lastTxAt: last ? new Date(last) : null,
    capped: rows.length >= PAGE_SIZE,
  };
}

/**
 * Refresh the counts for the mainnet contracts checked longest ago (D213). Needs ETHERSCAN_API_KEY; without it
 * nothing is read. Safe to run from several places: each row is a plain upsert by address.
 */
export async function refreshAppActivity(
  db: Db,
  opts: { key?: string; fetch?: Fetch; sleep?: (ms: number) => Promise<void>; batch?: number; now?: Date } = {},
): Promise<{ checked: number; skipped: boolean }> {
  const key = opts.key ?? process.env.ETHERSCAN_API_KEY;
  if (!key) return { checked: 0, skipped: true };
  const f = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const targets = await db
    .select({ address: deployments.address, deployer: deployments.deployer, txHash: deployments.txHash })
    .from(deployments)
    .leftJoin(contractActivity, eq(contractActivity.address, sql`lower(${deployments.address})`))
    .where(eq(deployments.chainId, CELO_MAINNET_ID))
    .orderBy(sql`${contractActivity.checkedAt} asc nulls first`, asc(deployments.createdAt))
    .limit(opts.batch ?? BATCH);

  let checked = 0;
  for (const [i, t] of targets.entries()) {
    if (i) await sleep(GAP_MS);
    const counts = await readContractActivity(t, key, f);
    if (!counts) continue;
    const row = { ...counts, chainId: CELO_MAINNET_ID, address: t.address.toLowerCase(), checkedAt: opts.now ?? new Date() };
    await db.insert(contractActivity).values(row).onConflictDoUpdate({ target: contractActivity.address, set: row });
    checked++;
  }
  return { checked, skipped: false };
}
