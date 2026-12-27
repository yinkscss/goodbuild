/**
 * Read-only: airtime orders by wallet, order id (pa_...) or payment hash (D271). Run against production with its DATABASE_URL:
 *
 *   pnpm airtime:orders 0xWALLET
 */
import { getDb } from "../src/server/db/client";
import { findAirtimeOrders } from "../src/server/partners/airtime-orders";

async function main() {
  const query = process.argv.slice(2).find((a) => a !== "--");
  if (!query) throw new Error("Give a wallet, an order id or a payment hash.");
  const rows = await findAirtimeOrders(await getDb(), query);
  if (!rows.length) console.log("No airtime orders found. Orders made before D271 shipped aren't saved.");
  for (const r of rows) {
    const state = r.status === "done" ? "delivered" : r.status === "refunded" ? "refunded" : r.closedAt ? "never paid" : r.paidAt ? `paid, waiting on Jara (${r.status})` : "not paid yet";
    console.log(`${r.createdAt.toISOString()}  ${r.id}  ₦${r.naira} ${r.network} ${r.phoneMasked}  ${BigInt(r.gdWei) / BigInt(10) ** BigInt(18)} G$  ${state}`);
    if (r.txHash) console.log(`  payment ${r.txHash}`);
    if (r.refundHash) console.log(`  refund  ${r.refundHash}`);
    if (r.note) console.log(`  note    ${r.note}`);
  }
}

main().then(() => process.exit(0), (e) => { console.error((e as Error).message); process.exit(1); });
