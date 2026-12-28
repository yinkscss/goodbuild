import "server-only";

import { and, asc, desc, eq, inArray, isNull, lte, notInArray, or, sql } from "drizzle-orm";
import { createPublicClient, formatEther, http, type Address, type Hex } from "viem";
import { celo } from "viem/chains";

import { JARA_PAID_EVENT, JARA_PAY_ABI, orderRefOf, paidKeyOf } from "@/lib/airtime";
import type { Db } from "@/server/db/client";
import { airtimeOrders, type AirtimeOrderRow } from "@/server/db/daily-build-schema";

import { JaraError, airtimeStatus, confirmAirtime, jaraConfigured, jaraPayContract, type JaraOrder, type JaraOrderStatus } from "./jara";

/**
 * Our own record of airtime orders, and the sweep that follows them (D271). Before this, the order id lived only in the
 * person's browser: closing the page after paying meant Jara was never told, and nobody could look the order up.
 *
 * The chain decides whether an order was paid (JaraPartnerPay's `paid`), never the browser. Jara decides the rest.
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
/** Jara's end states. `expired` is not one: an order can be expired AND paid, which is the case that gets stuck. */
const FINISHED: JaraOrderStatus[] = ["done", "refunded"];
/** Jara hasn't matched a payment to the order. */
const UNMATCHED: JaraOrderStatus[] = ["quoted", "expired"];
/** The browser confirms first; the worker steps in after this. */
const FIRST_CHECK_MS = 2 * MIN;
/** An order Celo says was never paid is closed this long after its price ran out. */
export const UNPAID_CLOSE_MS = 24 * HOUR;
/** Paid but neither delivered nor refunded after this long: the owner is told. */
export const STUCK_AFTER_MS = 30 * MIN;
/** Orders per tick. Jara allows 120 quotes or confirms per 10 minutes for all of GoodBuild, so leave room for people. */
const PER_TICK = 6;
/** Orders per alert, and characters of each note: Telegram messages are cut at 4,000 characters. The rest go next tick. */
const PER_ALERT = 5;
const ALERT_NOTE = 120;
/** How long one worker holds orders while it sends their alert (Telegram gets 10 seconds). After that they are free again. */
const ALERT_CLAIM_MS = 5 * MIN;
const LOG_CHUNK = BigInt(5_000);

const finished = (s: JaraOrderStatus) => FINISHED.includes(s);
const unmatched = (s: JaraOrderStatus) => UNMATCHED.includes(s);

/** Save what Jara says about an order. Safe to repeat; a late answer never moves an order backwards. */
export async function recordAirtimeOrder(db: Db, userId: string, order: JaraOrder, now = new Date()): Promise<void> {
  const paid = !unmatched(order.status);
  const closedAt = finished(order.status) ? now : null;
  await db
    .insert(airtimeOrders)
    .values({
      id: order.id, orderRef: orderRefOf(order.id), userId, wallet: order.payer.toLowerCase(), network: order.network, phoneMasked: order.phone, naira: order.amountNgn,
      gdWei: order.gdWei, status: order.status, txHash: order.txHash, refundHash: order.refundHash, expiresAt: new Date(order.expiresAt), paidAt: paid ? now : null,
      nextCheckAt: new Date(now.getTime() + FIRST_CHECK_MS), closedAt, createdAt: now, updatedAt: now,
    })
    .onConflictDoUpdate({
      target: airtimeOrders.id,
      set: {
        status: order.status,
        txHash: sql`coalesce(excluded.tx_hash, ${airtimeOrders.txHash})`,
        refundHash: sql`coalesce(excluded.refund_hash, ${airtimeOrders.refundHash})`,
        paidAt: sql`coalesce(${airtimeOrders.paidAt}, excluded.paid_at)`,
        // An order closed as unpaid opens again if Jara turns out to hold its payment.
        ...(paid ? { closedAt, note: null } : {}),
        updatedAt: now,
      },
      setWhere: and(notInArray(airtimeOrders.status, FINISHED), paid ? undefined : inArray(airtimeOrders.status, UNMATCHED)),
    });
}

export interface AirtimeChain {
  /** Whether the order's G$ reached Jara. Throws when Celo can't be read. */
  paid(orderId: string, payer: string): Promise<boolean>;
  /** The transaction that paid the order, or null when it can't be found. */
  payTx(orderId: string, payer: string, expiresAt: Date): Promise<Hex | null>;
}

export function viemAirtimeChain(client = createPublicClient({ chain: celo, transport: http(process.env.CELO_RPC_URL || undefined) })): AirtimeChain {
  return {
    paid: (orderId, payer) => client.readContract({ address: jaraPayContract(), abi: JARA_PAY_ABI, functionName: "paid", args: [paidKeyOf(orderId, payer)] }),
    async payTx(orderId, payer, expiresAt) {
      const head = await client.getBlock();
      // Celo makes a block a second. A price lasts 15 minutes, so the payment can't be much older than its expiry.
      const back = head.timestamp - BigInt(Math.floor(expiresAt.getTime() / 1000)) + BigInt(30 * 60);
      let from = back < BigInt(0) ? head.number : back > head.number ? BigInt(0) : head.number - back;
      for (; from <= head.number; from += LOG_CHUNK) {
        const last = from + LOG_CHUNK - BigInt(1);
        const logs = await client.getLogs({ address: jaraPayContract(), event: JARA_PAID_EVENT, args: { orderId: orderRefOf(orderId), payer: payer.toLowerCase() as Address }, fromBlock: from, toBlock: last < head.number ? last : head.number });
        if (logs[0]) return logs[0].transactionHash;
      }
      return null;
    },
  };
}

export interface AirtimeSweepDeps {
  chain: AirtimeChain;
  status: (id: string) => Promise<JaraOrder>;
  confirm: (id: string, txHash: Hex) => Promise<JaraOrder>;
  alert: (text: string) => Promise<boolean>;
}

/** How long to wait before looking again. A paid order is never given up on, only looked at less often. */
export function nextCheckIn(row: { paidAt: Date | null; expiresAt: Date }, now: Date): number {
  if (!row.paidAt) return now.getTime() < row.expiresAt.getTime() + 10 * MIN ? 2 * MIN : 30 * MIN;
  const age = now.getTime() - row.paidAt.getTime();
  return age < 15 * MIN ? MIN : age < 3 * HOUR ? 5 * MIN : age < 48 * HOUR ? 30 * MIN : 6 * HOUR;
}

async function checkOne(db: Db, row: AirtimeOrderRow, deps: AirtimeSweepDeps, now: Date): Promise<void> {
  const save = (set: Partial<typeof airtimeOrders.$inferInsert>) => db.update(airtimeOrders).set({ ...set, updatedAt: now }).where(and(eq(airtimeOrders.id, row.id), isNull(airtimeOrders.closedAt)));
  let paidAt = row.paidAt;
  try {
    if (!paidAt) {
      if (!(await deps.chain.paid(row.id, row.wallet))) {
        // Only a clear "not paid" from Celo closes an order. A failed read lands in the catch and it stays open.
        const over = now.getTime() > row.expiresAt.getTime() + UNPAID_CLOSE_MS;
        await save(over ? { closedAt: now, note: "never paid" } : { nextCheckAt: new Date(now.getTime() + nextCheckIn(row, now)), note: null });
        return;
      }
      paidAt = now;
      await save({ paidAt });
    }
    let order = await deps.status(row.id);
    if (unmatched(order.status)) {
      const hash = (row.txHash as Hex | null) ?? (await deps.chain.payTx(row.id, row.wallet, row.expiresAt));
      if (!hash) throw new Error("paid on Celo, but its transaction wasn't found");
      await save({ txHash: hash });
      order = await deps.confirm(row.id, hash);
    }
    await recordAirtimeOrder(db, row.userId, order, now);
    await save({ note: order.message?.slice(0, 300) ?? null, nextCheckAt: new Date(now.getTime() + nextCheckIn({ ...row, paidAt }, now)) });
  } catch (error) {
    const note = `${error instanceof JaraError ? `Jara ${error.status}: ` : ""}${(error as Error).message}`.slice(0, 300);
    await save({ note, nextCheckAt: new Date(now.getTime() + Math.max(nextCheckIn({ ...row, paidAt }, now), 2 * MIN)) });
  }
}

export function stuckAlert(rows: AirtimeOrderRow[]): string {
  const one = (r: AirtimeOrderRow) =>
    [`₦${r.naira.toLocaleString("en-US")} ${r.network} airtime for ${r.phoneMasked}, ${Math.ceil(Number(formatEther(BigInt(r.gdWei)))).toLocaleString("en-US")} G$`, `Order: ${r.id} (${r.status})`, `Wallet: ${r.wallet}`, r.txHash ? `Payment: https://celoscan.io/tx/${r.txHash}` : null, r.note ? `Last answer: ${r.note.slice(0, ALERT_NOTE)}` : null].filter(Boolean).join("\n");
  return `Airtime: ${rows.length === 1 ? "1 order was" : `${rows.length} orders were`} paid over 30 minutes ago, with no airtime and no refund yet. Ask Jara to deliver or refund. We keep checking.\n\n${rows.map(one).join("\n\n")}`;
}

/** One pass over the open orders that are due, then one message about any that are stuck. */
export async function sweepAirtimeOrders(db: Db, deps: AirtimeSweepDeps, now = new Date()): Promise<{ checked: number; alerted: number }> {
  const due = await db.select({ id: airtimeOrders.id }).from(airtimeOrders).where(and(isNull(airtimeOrders.closedAt), lte(airtimeOrders.nextCheckAt, now))).orderBy(asc(airtimeOrders.nextCheckAt)).limit(PER_TICK);
  let checked = 0;
  for (const { id } of due) {
    // Taking the row moves its next check on, so a second worker passes over it.
    const [row] = await db.update(airtimeOrders).set({ nextCheckAt: new Date(now.getTime() + 5 * MIN) }).where(and(eq(airtimeOrders.id, id), isNull(airtimeOrders.closedAt), lte(airtimeOrders.nextCheckAt, now))).returning();
    if (!row) continue;
    checked += 1;
    await checkOne(db, row, deps, now);
  }

  // Claimed first so two workers don't both send, and marked as told only once Telegram accepts. A worker that stops in
  // between leaves a claim that runs out: the owner may then get the message twice, but never not at all.
  const stuck = and(isNull(airtimeOrders.closedAt), isNull(airtimeOrders.alertedAt), lte(airtimeOrders.paidAt, new Date(now.getTime() - STUCK_AFTER_MS)), or(isNull(airtimeOrders.alertClaimedAt), lte(airtimeOrders.alertClaimedAt, new Date(now.getTime() - ALERT_CLAIM_MS))));
  const candidates = await db.select({ id: airtimeOrders.id }).from(airtimeOrders).where(stuck).orderBy(asc(airtimeOrders.paidAt)).limit(PER_ALERT);
  if (!candidates.length) return { checked, alerted: 0 };
  const rows = await db.update(airtimeOrders).set({ alertClaimedAt: now }).where(and(stuck, inArray(airtimeOrders.id, candidates.map((c) => c.id)))).returning();
  if (!rows.length) return { checked, alerted: 0 };
  const sent = await deps.alert(stuckAlert(rows)).catch(() => false);
  await db.update(airtimeOrders).set(sent ? { alertedAt: now } : { alertClaimedAt: null }).where(inArray(airtimeOrders.id, rows.map((r) => r.id)));
  return { checked, alerted: sent ? rows.length : 0 };
}

/** Runs the sweep every minute in the worker. Needs only Jara's key: switching airtime off must not strand a payment. */
export function startAirtimeSweep(getDb: () => Promise<Db>, alert: AirtimeSweepDeps["alert"]): void {
  if (!jaraConfigured()) return;
  const deps: AirtimeSweepDeps = { chain: viemAirtimeChain(), status: airtimeStatus, confirm: confirmAirtime, alert };
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const r = await sweepAirtimeOrders(await getDb(), deps);
      if (r.alerted) console.log(`[worker] airtime: told the owner about ${r.alerted} stuck order(s)`);
    } catch (error) {
      console.warn(`[worker] airtime orders: ${(error as Error).message}`);
    } finally {
      running = false;
    }
  };
  setInterval(() => void tick(), MIN).unref();
  void tick();
}

/** For support: a wallet's orders, or one order by its id or payment hash. Newest first. */
export function findAirtimeOrders(db: Db, query: string): Promise<AirtimeOrderRow[]> {
  const q = query.trim();
  return db.select().from(airtimeOrders).where(or(eq(airtimeOrders.wallet, q.toLowerCase()), eq(airtimeOrders.id, q), eq(airtimeOrders.txHash, q.toLowerCase()))).orderBy(desc(airtimeOrders.createdAt)).limit(50);
}
