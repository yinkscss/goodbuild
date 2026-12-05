// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { encodeFunctionData, parseUnits } from "viem";
import { eq } from "drizzle-orm";

import { GOODDOLLAR_MAINNET } from "@/config/gooddollar";
import { CELO_CHAIN_ID, GOODCASH_ROUTER, TRANSFER_AND_CALL_ABI, encodeOrderData } from "@/lib/goodcash/cashout";
import { MIGRATIONS, testBackends, type TestDatabase } from "@/server/credits/test-backends";
import { cashoutAccounts, streakCashouts } from "@/server/db/daily-build-schema";
import { users } from "@/server/db/schema";
import { cashOutApi, goodCashConfig, type GcCashOut } from "@/server/goodcash/client";
import { cashOutErrorResponse } from "@/app/api/cashout/_errors";
import { GoodCashError } from "@/server/goodcash/client";
import { applyWebhook, quote, saveAccount, savedAccount, start, status, summary, StreakCashOutError } from "./goodcash";
import { cashOutProvider } from "./provider";

vi.mock("@/server/daily-build/price", () => ({ ngnPerGd: async () => 0.15 }));

let database: TestDatabase;
beforeAll(async () => {
  database = await testBackends()[0].open();
  await database.migrate(MIGRATIONS);
}, 120000);
afterAll(async () => {
  delete process.env.GOODCASH_SECRET_KEY;
  await database?.close();
});
beforeEach(() => {
  process.env.GOODCASH_SECRET_KEY = "gc_sk_live_test";
});

const addr = () => `0x${randomUUID().replaceAll("-", "").padEnd(40, "0")}` as `0x${string}`;
const PAY_TO = "0x1111111111111111111111111111111111111111" as const;
const config = { ...goodCashConfig(), secretKey: "gc_sk_live_test" };

async function person(withBank = true) {
  const [u] = await database.db.insert(users).values({ wallet: addr(), goodidRoot: addr(), verifiedAt: new Date() }).returning();
  if (withBank) await database.db.insert(cashoutAccounts).values({ userId: u.id, institution: "058", institutionName: "GTBank", accountIdentifier: "0123456789", accountName: "ADA OBI", provider: "goodcash" });
  return u;
}

interface Over { amountWei?: bigint; payTo?: `0x${string}`; token?: string; value?: string; wallet?: string; deadlineS?: number; extra?: string; routerOut?: string }
/** A GoodCash order as its API returns it, with knobs to make it wrong. */
function order(id: string, wallet: string, amountG: number, over: Over = {}) {
  const wei = over.amountWei ?? parseUnits(String(amountG), 18);
  const inner = encodeOrderData({ route: 0, minOut: BigInt(100), deadline: BigInt(over.deadlineS ?? Math.floor(Date.now() / 1000) + 900), payTo: over.payTo ?? PAY_TO, payAmount: BigInt(90), ref: `0x${"00".repeat(32)}` });
  const data = encodeFunctionData({ abi: TRANSFER_AND_CALL_ABI, functionName: "transferAndCall", args: [GOODCASH_ROUTER, wei, inner] }) + (over.extra ?? "");
  return {
    object: "cashout", id, mode: "live", status: "awaiting_signature", wallet: over.wallet ?? wallet, amountG: String(amountG), receive: { naira: 6281.4, minimumNaira: 770 },
    fees: [
      { type: "gooddollar_contribution", label: "GoodDollar exit contribution", percent: 10, amountG: "5200", naira: 798 },
      { type: "goodcash_fee", label: "GoodCash fee", percent: 1, amountG: "520", naira: 72 },
    ],
    transaction: { chainId: CELO_CHAIN_ID, to: over.token ?? GOODDOLLAR_MAINNET, data, value: over.value ?? "0x0" },
    order: { router: over.routerOut ?? GOODCASH_ROUTER, payTo: PAY_TO, payAmount: "90", amountWei: wei.toString(), minOut: "100", validUntil: new Date(Date.now() + 900_000).toISOString() },
  };
}

/** A fake GoodCash HTTP server behind the real client: same idempotency key gives the same order. */
function server(over: Over = {}, opts: { limits?: { minimumG: number; maximumG: number; feePercent: number }; createError?: { status: number; code: string; message: string }[] } = {}) {
  const byKey = new Map<string, ReturnType<typeof order>>();
  const orders = new Map<string, Record<string, unknown>>();
  const calls: Array<{ path: string; method: string; headers: Record<string, string>; body: Record<string, unknown> | null }> = [];
  const errors = [...(opts.createError ?? [])];
  const f = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url));
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>));
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ path: u.pathname, method: init?.method ?? "GET", headers, body });
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
    if (u.pathname === "/v1/limits") return json(opts.limits ?? { minimumG: 5050, maximumG: 200000, feePercent: 11 });
    if (u.pathname === "/v1/network-fee") return json({ feeCelo: 0.001, needCelo: 0.002, haveCelo: 1, enough: true });
    if (u.pathname === "/v1/banks") return json({ data: [{ code: "058", name: "GTBank" }] });
    if (u.pathname === "/v1/banks/verify") return json({ accountName: "ADA OBI" });
    if (u.pathname === "/v1/quote") return json({ object: "quote", amountG: u.searchParams.get("amountG"), receive: { naira: 6281.4, minimumNaira: 770 }, feePercent: 11, fees: order("x", "0x", 1).fees, minimumG: 5050, enough: true, nairaPerDollar: 1500, expiresAt: new Date(Date.now() + 60_000).toISOString() });
    if (u.pathname === "/v1/cashouts" && init?.method === "POST") {
      const next = errors.shift();
      if (next) return json({ error: { code: next.code, message: next.message } }, next.status);
      const key = headers["idempotency-key"];
      let o = byKey.get(key);
      if (!o) {
        o = order(randomUUID(), String(body?.wallet), Number(body?.amountG), over);
        byKey.set(key, o);
        orders.set(o.id, o);
      }
      return json(o, 201);
    }
    const m = /^\/v1\/cashouts\/([^/]+)(\/transaction)?$/.exec(u.pathname);
    if (m) {
      const o = orders.get(m[1]);
      if (!o) return json({ error: { code: "not_found", message: "nope" } }, 404);
      if (m[2]) {
        o.status = "sent";
        o.txHash = (JSON.parse(String(init?.body)) as { txHash: string }).txHash;
      }
      return json(o);
    }
    return json({ error: { code: "not_found", message: "nope" } }, 404);
  });
  const api = {
    limits: () => cashOutApi.limits(config, f as never),
    banks: () => cashOutApi.banks(config, f as never),
    verify: (b: string, a: string) => cashOutApi.verify(b, a, config, f as never),
    quote: (a: string) => cashOutApi.quote(a, config, f as never),
    networkFee: (w: string) => cashOutApi.networkFee(w, config, f as never),
    create: (b: Parameters<typeof cashOutApi.create>[0], k: string) => cashOutApi.create(b, k, config, f as never),
    reportTx: (id: string, h: string) => cashOutApi.reportTx(id, h, config, f as never),
    get: (id: string) => cashOutApi.get(id, config, f as never),
  };
  return { api, calls, orders };
}
const rich = { gdBalance: async () => parseUnits("100000", 18) };
const input = (over: Partial<{ amountG: number; feePercentShown: number; attemptKey: string }> = {}) => ({ amountG: 52_000, feePercentShown: 11, attemptKey: "attempt-key-1", ...over });
const deps = (s: ReturnType<typeof server>, over = {}) => ({ api: s.api, reader: rich, sleep: async () => {}, ...over });

it("starts a cash out: idempotency key and reference per attempt, the quote's fee percent goes back, only the last four digits are kept", async () => {
  const u = await person();
  const s = server();
  const r = await start(database.db, u, input(), deps(s));
  expect(r.cashOut).toMatchObject({ status: "awaiting_signature", step: "sending", naira: 6281, bankName: "GTBank", accountName: "ADA OBI", last4: "6789", amountG: 52_000 });
  const create = s.calls.find((c) => c.path === "/v1/cashouts")!;
  expect(create.headers["idempotency-key"]).toBe("gb_attempt-key-1");
  expect(create.body).toMatchObject({ wallet: u.wallet, amountG: "52000", partnerRef: "gb_attempt-key-1", feePercentShown: 11, recipient: { bankCode: "058", accountNumber: "0123456789", accountName: "ADA OBI" } });
  expect(JSON.stringify(await database.db.select().from(streakCashouts))).not.toContain("0123456789");
  expect(r.transaction.to).toBe(GOODDOLLAR_MAINNET);
  expect(r.fees).toHaveLength(2);
});

it("the same attempt key gives the same cash out (never a duplicate); a new key is a new attempt", async () => {
  const u = await person();
  const s = server();
  const a = await start(database.db, u, input(), deps(s));
  const b = await start(database.db, u, input(), deps(s));
  expect(b.cashOut.id).toBe(a.cashOut.id);
  expect(await database.db.select().from(streakCashouts).where(eq(streakCashouts.userId, u.id))).toHaveLength(1);
  const c = await start(database.db, u, input({ attemptKey: "attempt-key-2" }), deps(s));
  expect(c.cashOut.id).not.toBe(a.cashOut.id);
  expect(s.calls.filter((x) => x.path === "/v1/cashouts" && x.method === "POST").map((x) => x.headers["idempotency-key"])).toEqual(["gb_attempt-key-1", "gb_attempt-key-1", "gb_attempt-key-2"]);
});

it.each([
  ["a different amount", { amountWei: parseUnits("1", 18) }],
  ["another payout address than the order says (router decodes to a different pay-to)", { payTo: "0x2222222222222222222222222222222222222222" as const }],
  ["a different token", { token: "0x3333333333333333333333333333333333333333" }],
  ["CELO sent along", { value: "0x1" }],
  ["extra bytes after the call", { extra: "00" }],
  ["an order for another wallet", { wallet: "0x4444444444444444444444444444444444444444" }],
  ["a deadline already passed", { deadlineS: 1_000 }],
])("refuses a transaction with %s, answers in plain words and saves nothing", async (_name, over) => {
  const u = await person();
  const s = server(over as never);
  await expect(start(database.db, u, input(), deps(s))).rejects.toMatchObject({ code: "unsafe", message: expect.stringMatching(/stopped it/) });
  expect(await database.db.select().from(streakCashouts).where(eq(streakCashouts.userId, u.id))).toHaveLength(0);
});

it("holds a second cash out while one is on its way, and lets a never-signed one go", async () => {
  const u = await person();
  const s = server();
  const a = await start(database.db, u, input(), deps(s));
  // Signed in the wallet (GoodCash says sent): blocked.
  s.orders.get((await database.db.select().from(streakCashouts).where(eq(streakCashouts.id, a.cashOut.id)))[0].goodcashId)!.status = "sent";
  await expect(start(database.db, u, input({ attemptKey: "attempt-key-9" }), deps(s))).rejects.toMatchObject({ code: "in_progress" });
  // The unsigned attempt of another person is never in the way.
  const other = await person();
  await expect(start(database.db, other, input({ attemptKey: "attempt-key-8" }), deps(s))).resolves.toBeTruthy();
});

it("a cancelled wallet prompt does not block the next try", async () => {
  const u = await person();
  const s = server();
  await start(database.db, u, input(), deps(s));
  await expect(start(database.db, u, input({ attemptKey: "attempt-key-3" }), deps(s))).resolves.toBeTruthy();
});

it("checks the minimum (GoodCash's and the streak's naira floor), the maximum and the balance before asking GoodCash", async () => {
  const u = await person();
  const s = server();
  // 0.15 ₦/G$ and the default ₦1,000 floor: 6,667 G$ beats GoodCash's 5,050.
  await expect(start(database.db, u, input({ amountG: 5_100 }), deps(s))).rejects.toMatchObject({ code: "amount_too_small" });
  await expect(start(database.db, u, input({ amountG: 300_000 }), deps(s, { reader: { gdBalance: async () => parseUnits("1000000", 18) } }))).rejects.toMatchObject({ code: "amount_too_large" });
  await expect(start(database.db, u, input(), deps(s, { reader: { gdBalance: async () => parseUnits("100", 18) } }))).rejects.toMatchObject({ code: "insufficient_balance" });
  expect(s.calls.some((c) => c.path === "/v1/cashouts" && c.method === "POST")).toBe(false);
  await expect(start(database.db, await person(false), input(), deps(s))).rejects.toMatchObject({ code: "bad_account" });
});

it("turns GoodCash's errors into our own sentences: the provider's message and name never reach the person", async () => {
  const u = await person();
  const cases: Array<[string, number, RegExp]> = [
    ["not_verified", 403, /face check/],
    ["fee_mismatch", 409, /fees changed/],
    ["price_unavailable", 503, /paused/],
    ["cashout_paused", 503, /paused/],
    ["amount_too_small", 400, /smallest amount/],
    ["bank_account_not_found", 400, /couldn't find that account/],
    ["rate_limited", 429, /Too many/],
  ];
  for (const [code, status, text] of cases) {
    const s = server({}, { createError: [{ status, code, message: `GoodCash says: ${code} raw words about GoodCash and Paycrest` }] });
    const e = await start(database.db, u, input({ attemptKey: `attempt-${code}` }), deps(s)).then(() => { throw new Error("expected a refusal"); }, (x: StreakCashOutError) => x);
    expect(e).toBeInstanceOf(StreakCashOutError);
    expect(e.message).toMatch(text);
    expect(e.message).not.toMatch(/goodcash|paycrest|raw words/i);
    expect(e.code).toBe(code);
    const res = cashOutErrorResponse(e)!;
    expect(JSON.stringify(await res.json())).not.toMatch(/goodcash|paycrest|raw words/i);
  }
  // A raw GoodCashError (any route) is translated the same way.
  const res = cashOutErrorResponse(new GoodCashError("bad_request", "GoodCash has paused things", 400, "cashout_paused"))!;
  expect(res.status).toBe(422);
  expect(JSON.stringify(await res.json())).not.toMatch(/goodcash/i);
});

it("waits and resends the same request with the same key on idempotency_in_progress", async () => {
  const u = await person();
  const s = server({}, { createError: [{ status: 409, code: "idempotency_in_progress", message: "wait" }] });
  const sleep = vi.fn(async () => {});
  const r = await start(database.db, u, input({ attemptKey: "attempt-retry" }), deps(s, { sleep }));
  expect(r.cashOut.status).toBe("awaiting_signature");
  expect(sleep).toHaveBeenCalledTimes(1);
  const keys = s.calls.filter((c) => c.path === "/v1/cashouts" && c.method === "POST").map((c) => c.headers["idempotency-key"]);
  expect(keys).toEqual(["gb_attempt-retry", "gb_attempt-retry"]);
});

it("moves with GoodCash's status and webhooks: Sending, Converting, Paid; paid never goes back; unknown ids are ignored", async () => {
  const u = await person();
  const s = server();
  const a = await start(database.db, u, input(), deps(s));
  const [row] = await database.db.select().from(streakCashouts).where(eq(streakCashouts.id, a.cashOut.id));
  const hash = `0x${"ab".repeat(32)}`;
  s.api.reportTx(row.goodcashId, hash);
  expect(await status(database.db, u.id, a.cashOut.id, deps(s))).toMatchObject({ status: "sent", step: "converting", txHash: hash });
  const event = (st: string, extra: Partial<GcCashOut> = {}) => ({ id: row.goodcashId, mode: "live", status: st, wallet: u.wallet, amountG: "52000", txHash: hash, ...extra }) as GcCashOut;
  expect(await applyWebhook(database.db, event("processing"))).toBe(true);
  expect(await status(database.db, u.id, a.cashOut.id, { api: { get: async () => { throw new Error("down"); } } as never })).toMatchObject({ step: "converting" });
  await applyWebhook(database.db, event("paid", { paidAt: new Date().toISOString(), receive: { naira: 6280 } }));
  expect(await status(database.db, u.id, a.cashOut.id, deps(s))).toMatchObject({ status: "paid", step: "paid", naira: 6280 });
  await applyWebhook(database.db, event("processing"));
  await applyWebhook(database.db, event("failed"));
  expect((await database.db.select().from(streakCashouts).where(eq(streakCashouts.id, a.cashOut.id)))[0].status).toBe("paid");
  expect(await applyWebhook(database.db, event("paid", { id: randomUUID() }))).toBe(false);
  // Someone else's cash out is not theirs to read.
  expect(await status(database.db, (await person()).id, a.cashOut.id, deps(s))).toBeNull();
});

it("a refunded or failed cash out ends there, and shows in its own step", async () => {
  const u = await person();
  const s = server();
  const a = await start(database.db, u, input(), deps(s));
  const [row] = await database.db.select().from(streakCashouts).where(eq(streakCashouts.id, a.cashOut.id));
  await applyWebhook(database.db, { id: row.goodcashId, mode: "live", status: "refunded", wallet: u.wallet, amountG: "52000" } as GcCashOut);
  expect(await status(database.db, u.id, a.cashOut.id, deps(s))).toMatchObject({ status: "refunded", step: "refunded" });
  await applyWebhook(database.db, { id: row.goodcashId, mode: "live", status: "processing", wallet: u.wallet, amountG: "52000" } as GcCashOut);
  expect((await database.db.select().from(streakCashouts).where(eq(streakCashouts.id, a.cashOut.id)))[0].status).toBe("refunded");
});

it("the summary reads the minimum live and says when cash out opens", async () => {
  const u = await person();
  const s = server();
  const low = await summary(database.db, u, { api: s.api, reader: { gdBalance: async () => parseUnits("4170", 18) } });
  // 1,000 / 0.15 = 6,667 G$ is higher than GoodCash's 5,050.
  expect(low).toMatchObject({ provider: "goodcash", open: true, minimumG: 6_667, openAtNaira: 1_001, balanceGd: 4_170, defaultAmountG: 4_170, networkFeeOk: true });
  // GoodCash's own minimum wins when it is higher.
  const high = await summary(database.db, u, { api: server({}, { limits: { minimumG: 9_000, maximumG: 200_000, feePercent: 11 } }).api, reader: rich });
  expect(high).toMatchObject({ minimumG: 9_000, openAtNaira: 1_350, defaultAmountG: 100_000 });
  // Capped at the most GoodCash allows at once.
  const capped = await summary(database.db, u, { api: server({}, { limits: { minimumG: 5_050, maximumG: 20_000, feePercent: 11 } }).api, reader: rich });
  expect(capped.defaultAmountG).toBe(20_000);
});

it("the summary hands back a cash out that is on its way so the sheet follows it", async () => {
  const u = await person();
  const s = server();
  const a = await start(database.db, u, input(), deps(s));
  expect((await summary(database.db, u, { api: s.api, reader: rich })).active).toBeNull();
  await database.db.update(streakCashouts).set({ status: "processing" }).where(eq(streakCashouts.id, a.cashOut.id));
  expect((await summary(database.db, u, { api: s.api, reader: rich })).active).toMatchObject({ id: a.cashOut.id, step: "converting" });
});

it("keeps one bank per person per provider: a Paycrest bank is not a GoodCash bank", async () => {
  const u = await person(false);
  await database.db.insert(cashoutAccounts).values({ userId: u.id, institution: "GTBINGLA", institutionName: "GTBank", accountIdentifier: "0123456789", accountName: "ADA OBI", provider: "paycrest" });
  expect(await savedAccount(database.db, u.id)).toBeNull();
  const s = server();
  await expect(saveAccount(database.db, u.id, { institution: "058", institutionName: "GTBank", accountIdentifier: "12" }, { api: s.api })).rejects.toMatchObject({ code: "bad_account" });
  expect(await saveAccount(database.db, u.id, { institution: "058", institutionName: "GTBank", accountIdentifier: "0123456789" }, { api: s.api })).toMatchObject({ accountName: "ADA OBI", last4: "6789" });
  expect(await savedAccount(database.db, u.id)).toMatchObject({ institution: "058" });
});

it("quotes whole G$ only, in naira with each fee line", async () => {
  const s = server();
  expect(await quote(52_000, { api: s.api })).toMatchObject({ amountG: 52_000, naira: 6281, feePercent: 11, enough: true });
  expect((await quote(52_000, { api: s.api })).fees.map((f) => f.label)).toEqual(["GoodDollar exit contribution (10%)", "Service fee (1%)"]);
  await expect(quote(1.5, { api: s.api })).rejects.toMatchObject({ code: "bad_amount" });
});

it("the provider switch defaults to GoodCash and only an explicit paycrest turns it back", () => {
  expect(cashOutProvider({})).toBe("goodcash");
  expect(cashOutProvider({ CASHOUT_PROVIDER: "goodcash" })).toBe("goodcash");
  expect(cashOutProvider({ CASHOUT_PROVIDER: " Paycrest " })).toBe("paycrest");
  expect(cashOutProvider({ CASHOUT_PROVIDER: "nonsense" })).toBe("goodcash");
});
