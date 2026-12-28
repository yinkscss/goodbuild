// @vitest-environment node
// D271: airtime orders are saved and followed until Jara delivers or refunds them, even with the page closed.
import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { encodeEventTopics, toEventSelector, type Hex } from "viem";

vi.mock("server-only", () => ({}));

import { JARA_PAID_EVENT, orderRefOf } from "@/lib/airtime";
import { signInUser } from "@/server/auth/service";
import { createTestDb, type Db } from "@/server/db/client";
import { airtimeOrders } from "@/server/db/daily-build-schema";

import { STUCK_AFTER_MS, UNPAID_CLOSE_MS, findAirtimeOrders, recordAirtimeOrder, startAirtimeSweep, sweepAirtimeOrders, viemAirtimeChain, type AirtimeSweepDeps } from "./airtime-orders";
import { JaraError, type JaraOrder } from "./jara";

const TX = `0x${"ab".repeat(32)}` as Hex;
const WALLET = `0x7d${(randomUUID() + randomUUID()).replaceAll("-", "").slice(0, 38)}` as Hex;
const T0 = new Date("2026-12-26T21:00:00.000Z");
const at = (ms: number) => new Date(T0.getTime() + ms);
const MIN = 60_000;
let db: Db;
let userId: string;

const order = (over: Partial<JaraOrder> = {}): JaraOrder => ({
  id: "pa_1", status: "quoted", network: "mtn", phone: "0803•••567", amountNgn: 200, gd: "1360", gdWei: "1360000000000000000000", payTo: "0x00000000000000000000000000000000000000aa",
  payer: WALLET, token: "0x62B8B11039FcfE5aB0C56E502b1C372A3d2a9c7A", expiresAt: at(15 * MIN).toISOString(), txHash: null, refundHash: null, explorerUrl: null, message: null, ...over,
});
const row = async (id = "pa_1") => (await db.select().from(airtimeOrders).where(eq(airtimeOrders.id, id)))[0];

function deps(over: { paid?: boolean | Error; tx?: Hex | null; status?: Partial<JaraOrder>; confirm?: Partial<JaraOrder> | Error; alert?: boolean } = {}) {
  const d = {
    chain: {
      paid: vi.fn(async () => { if (over.paid instanceof Error) throw over.paid; return over.paid ?? true; }),
      payTx: vi.fn(async () => (over.tx === undefined ? TX : over.tx)),
    },
    status: vi.fn(async (id: string) => order({ id, ...over.status })),
    confirm: vi.fn(async (id: string, txHash: Hex) => { if (over.confirm instanceof Error) throw over.confirm; return order({ id, status: "done", txHash, ...over.confirm }); }),
    alert: vi.fn(async (text: string) => Boolean(text) && (over.alert ?? true)),
  };
  return d satisfies AirtimeSweepDeps;
}

beforeAll(async () => {
  db = await createTestDb();
  userId = (await signInUser(db, { wallet: WALLET, walletKind: "external", attestation: { ageOk: true, notUsPerson: true } })).id;
}, 120_000);
beforeEach(async () => {
  await db.delete(airtimeOrders);
});

describe("recordAirtimeOrder", () => {
  it("saves the order under the lowercased wallet and finds it by wallet, id or payment", async () => {
    await recordAirtimeOrder(db, userId, order({ payer: `0x${WALLET.slice(2).toUpperCase()}` }), T0);
    await recordAirtimeOrder(db, userId, order({ status: "paid", txHash: TX }), at(MIN));
    expect(await row()).toMatchObject({ wallet: WALLET, status: "paid", txHash: TX, paidAt: at(MIN), closedAt: null, orderRef: orderRefOf("pa_1") });
    for (const q of [WALLET.toUpperCase().replace("0X", "0x"), "pa_1", TX]) expect((await findAirtimeOrders(db, q)).map((r) => r.id)).toEqual(["pa_1"]);
    expect(await findAirtimeOrders(db, "0xother")).toEqual([]);
  });

  it("never moves an order backwards when a late answer comes in", async () => {
    await recordAirtimeOrder(db, userId, order(), T0);
    await recordAirtimeOrder(db, userId, order({ status: "submitted", txHash: TX }), at(MIN));
    await recordAirtimeOrder(db, userId, order({ status: "quoted" }), at(2 * MIN));
    expect((await row()).status).toBe("submitted");
    await recordAirtimeOrder(db, userId, order({ status: "done", txHash: TX }), at(3 * MIN));
    await recordAirtimeOrder(db, userId, order({ status: "paid" }), at(4 * MIN));
    expect(await row()).toMatchObject({ status: "done", closedAt: at(3 * MIN), txHash: TX });
  });

  it("opens an order closed as unpaid again when Jara turns out to hold its payment", async () => {
    await recordAirtimeOrder(db, userId, order({ status: "expired" }), T0);
    await db.update(airtimeOrders).set({ closedAt: at(MIN), note: "never paid" });
    await recordAirtimeOrder(db, userId, order({ status: "refund_pending", txHash: TX }), at(2 * MIN));
    expect(await row()).toMatchObject({ status: "refund_pending", closedAt: null, note: null });
  });
});

describe("sweepAirtimeOrders", () => {
  it("page closed after paying: finds the payment on Celo, tells Jara and records the delivery", async () => {
    await recordAirtimeOrder(db, userId, order(), T0);
    const d = deps();
    expect((await sweepAirtimeOrders(db, d, at(MIN))).checked).toBe(0); // the browser goes first
    await sweepAirtimeOrders(db, d, at(3 * MIN));
    expect(d.confirm).toHaveBeenCalledExactlyOnceWith("pa_1", TX);
    expect(await row()).toMatchObject({ status: "done", txHash: TX, closedAt: at(3 * MIN) });
    expect((await sweepAirtimeOrders(db, d, at(60 * MIN))).checked).toBe(0);
  });

  it("expired but paid: still tells Jara, then follows it to the refund", async () => {
    await recordAirtimeOrder(db, userId, order({ status: "expired" }), T0);
    await sweepAirtimeOrders(db, deps({ status: { status: "expired" }, confirm: { status: "refund_pending" } }), at(20 * MIN));
    expect(await row()).toMatchObject({ status: "refund_pending", closedAt: null });
    const later = deps({ status: { status: "refunded", txHash: TX, refundHash: "0xrefund" } });
    await sweepAirtimeOrders(db, later, at(22 * MIN));
    expect(later.confirm).not.toHaveBeenCalled();
    expect(await row()).toMatchObject({ status: "refunded", refundHash: "0xrefund", closedAt: at(22 * MIN) });
  });

  it("never paid: asks Jara nothing, and closes only a day after the price ran out", async () => {
    await recordAirtimeOrder(db, userId, order(), T0);
    const d = deps({ paid: false });
    await sweepAirtimeOrders(db, d, at(3 * MIN));
    expect((await row()).closedAt).toBeNull();
    const end = at(15 * MIN + UNPAID_CLOSE_MS + MIN);
    await sweepAirtimeOrders(db, d, end);
    expect(await row()).toMatchObject({ closedAt: end, note: "never paid" });
    expect(d.status).not.toHaveBeenCalled();
    expect(d.confirm).not.toHaveBeenCalled();
    expect(d.alert).not.toHaveBeenCalled();
  });

  it("keeps the order open when Celo can't be read, however old it is", async () => {
    await recordAirtimeOrder(db, userId, order(), T0);
    await sweepAirtimeOrders(db, deps({ paid: new Error("rpc down") }), at(3 * UNPAID_CLOSE_MS));
    expect(await row()).toMatchObject({ closedAt: null, note: "rpc down" });
  });

  it("keeps trying a payment Jara refuses, and tells the owner once with what Jara needs", async () => {
    await recordAirtimeOrder(db, userId, order(), T0);
    const d = deps({ confirm: new JaraError("bad_request", "no match", 400) });
    await sweepAirtimeOrders(db, d, at(3 * MIN));
    await sweepAirtimeOrders(db, d, at(6 * MIN));
    expect(d.confirm).toHaveBeenCalledTimes(2);
    expect(d.alert).not.toHaveBeenCalled();
    await sweepAirtimeOrders(db, d, at(4 * MIN + STUCK_AFTER_MS));
    await sweepAirtimeOrders(db, d, at(60 * MIN));
    expect(d.alert).toHaveBeenCalledTimes(1);
    const text = d.alert.mock.calls[0][0];
    for (const part of [WALLET, TX, "pa_1", "1,360 G$", "Jara 400: no match"]) expect(text).toContain(part);
    expect((await row()).closedAt).toBeNull();
  });

  it("tries the alert again when Telegram refuses it", async () => {
    await recordAirtimeOrder(db, userId, order({ status: "submitted", txHash: TX }), T0);
    const stuck = { status: { status: "submitted" as const, txHash: TX } };
    expect((await sweepAirtimeOrders(db, deps({ ...stuck, alert: false }), at(31 * MIN))).alerted).toBe(0);
    expect((await sweepAirtimeOrders(db, deps(stuck), at(32 * MIN))).alerted).toBe(1);
  });

  it("a worker that stops while sending doesn't lose the alert: the next one sends it", async () => {
    await recordAirtimeOrder(db, userId, order({ status: "submitted", txHash: TX }), T0);
    const status = { status: "submitted" as const, txHash: TX };
    let sending = () => {};
    const started = new Promise<void>((resolve) => { sending = resolve; });
    const dies = deps({ status });
    dies.alert.mockImplementation(() => { sending(); return new Promise<boolean>(() => {}); });
    void sweepAirtimeOrders(db, dies, at(31 * MIN));
    await started;
    expect(await row()).toMatchObject({ alertedAt: null, alertClaimedAt: at(31 * MIN) });
    const next = deps({ status });
    await sweepAirtimeOrders(db, next, at(33 * MIN)); // still held by the first
    expect(next.alert).not.toHaveBeenCalled();
    await sweepAirtimeOrders(db, next, at(37 * MIN));
    await sweepAirtimeOrders(db, next, at(60 * MIN));
    expect(next.alert).toHaveBeenCalledTimes(1);
    expect((await row()).alertedAt).toEqual(at(37 * MIN));
  });

  it("many stuck orders: every one is reported once, in messages Telegram won't cut", async () => {
    const ids = Array.from({ length: 12 }, (_, i) => `pa_${i}_${randomUUID()}`);
    for (const id of ids) await recordAirtimeOrder(db, userId, order({ id, status: "submitted", txHash: TX }), T0);
    const d = deps({ status: { status: "submitted", txHash: TX, message: "x".repeat(300) } });
    for (let i = 0; i < 5; i++) await sweepAirtimeOrders(db, d, at((31 + i) * MIN));
    const texts = d.alert.mock.calls.map(([t]) => t);
    for (const t of texts) expect(t.length).toBeLessThan(4000);
    for (const id of ids) expect(texts.filter((t) => t.includes(id))).toHaveLength(1);
  });

  it("two sweeps at once check and alert an order once", async () => {
    await recordAirtimeOrder(db, userId, order({ status: "submitted", txHash: TX }), T0);
    const d = deps({ status: { status: "submitted", txHash: TX } });
    const both = await Promise.all([sweepAirtimeOrders(db, d, at(40 * MIN)), sweepAirtimeOrders(db, d, at(40 * MIN))]);
    expect(both.reduce((n, r) => n + r.checked, 0)).toBe(1);
    expect(d.alert).toHaveBeenCalledTimes(1);
  });
});

describe("startAirtimeSweep", () => {
  it("runs with JARA_PARTNER=off, and not at all without a key", () => {
    const getDb = vi.fn(async () => { throw new Error("stop here"); });
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.useFakeTimers();
    vi.stubEnv("JARA_PARTNER_KEY", "");
    startAirtimeSweep(getDb, async () => true);
    expect(getDb).not.toHaveBeenCalled();
    vi.stubEnv("JARA_PARTNER_KEY", "k");
    vi.stubEnv("JARA_PARTNER", "off");
    startAirtimeSweep(getDb, async () => true);
    expect(getDb).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });
});

describe("viemAirtimeChain", () => {
  it("reads the event JaraPartnerPay really emits", () => {
    // topic0 of a real payment on Celo (26 Dec 2026).
    expect(toEventSelector(JARA_PAID_EVENT)).toBe("0x606160394df2742a67735645b7e783304d61d2dbc5b550e8c6acfaf27b6291d7");
    expect(encodeEventTopics({ abi: [JARA_PAID_EVENT], args: { orderId: orderRefOf("pa_1") } })[1]).toBe(orderRefOf("pa_1"));
  });

  it("searches from before the price was made up to now, in small steps", async () => {
    const getLogs = vi.fn(async (a: { fromBlock: bigint; toBlock: bigint }) => (a.toBlock === BigInt(100_000) ? [{ transactionHash: TX }] : []));
    const client = { getBlock: async () => ({ number: BigInt(100_000), timestamp: BigInt(at(0).getTime() / 1000) }), getLogs };
    expect(await viemAirtimeChain(client as never).payTx("pa_1", WALLET, at(-120 * MIN))).toBe(TX);
    expect(getLogs.mock.calls.map(([a]) => [a.fromBlock, a.toBlock])).toEqual([[BigInt(91_000), BigInt(95_999)], [BigInt(96_000), BigInt(100_000)]]);
  });
});
