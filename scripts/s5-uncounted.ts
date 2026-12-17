/**
 * Read-only weekly count of GoodDollar-verified people the GoodData S5 dashboard can't see (D244). Reads the registered
 * addresses of FlowState project 189, every transaction on them since 1 Nov 2026 from Blockscout, and our verified users,
 * then prints the gap and last week's check-in reports. Writes nothing. Run against production with its DATABASE_URL:
 *
 *   pnpm s5:uncounted
 *   pnpm s5:uncounted -- --json
 */
import { getDb } from "../src/server/db/client";
import {
  S5_COUNCIL,
  S5_PROJECT_ID,
  S5_START,
  buildUncountedReport,
  countedWallets,
  formatUncounted,
  loadCheckInSummary,
  loadVerifiedPeople,
  type ChainTx,
} from "../src/server/reports/s5-uncounted";

const BLOCKSCOUT = "https://celo.blockscout.com/api";
const PAGE = 1000;
const MAX_PAGES = 50;

async function registeredAddresses(): Promise<string[]> {
  const url = `https://flowstate.network/api/flow-council/applications/public?chainId=42220&councilId=${S5_COUNCIL}`;
  const body = (await (await fetch(url)).json()) as { applications?: { project_id: number; project_addresses?: string }[] };
  const ours = body.applications?.find((a) => a.project_id === S5_PROJECT_ID);
  const list = (ours?.project_addresses ?? "").split("|").map((a) => a.trim()).filter((a) => /^0x[0-9a-fA-F]{40}$/.test(a));
  if (!list.length) throw new Error(`FlowState lists no addresses for project ${S5_PROJECT_ID}`);
  return list;
}

/** Every transaction to or from `address` since the season started, oldest first, a page at a time. */
async function transactions(address: string): Promise<ChainTx[]> {
  const start = Math.floor(S5_START.getTime() / 1000);
  const all: ChainTx[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = `${BLOCKSCOUT}?module=account&action=txlist&address=${address}&sort=asc&page=${page}&offset=${PAGE}&start_timestamp=${start}`;
    const body = (await (await fetch(url)).json()) as { result?: ChainTx[] | string };
    const rows = Array.isArray(body.result) ? body.result : [];
    all.push(...rows);
    if (rows.length < PAGE) return all;
  }
  throw new Error(`${address} has more than ${MAX_PAGES * PAGE} transactions; raise MAX_PAGES`);
}

async function main() {
  const addresses = await registeredAddresses();
  const txs = (await Promise.all(addresses.map(transactions))).flat();
  const db = await getDb();
  const report = buildUncountedReport(await loadVerifiedPeople(db), countedWallets(txs, addresses), await loadCheckInSummary(db));
  console.log(process.argv.includes("--json") ? JSON.stringify(report, null, 2) : `Registered addresses: ${addresses.length}, transactions read: ${txs.length}\n\n${formatUncounted(report)}`);
  process.exit(0);
}

main().catch((e) => {
  console.error(`s5 uncounted report failed: ${(e as Error).message}`);
  process.exit(1);
});
