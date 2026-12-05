import "server-only";

import { and, desc, eq, inArray } from "drizzle-orm";
import { parseUnits, type Address } from "viem";

import { checkCashOutTx, isFinalStatus, type CashOutOrder, type CashOutTx } from "@/lib/goodcash/cashout";
import { minimumGFor, openAtNaira, plainCashOutError, quoteView, stepForGoodCash, type QuoteView } from "@/lib/cashout/streak-goodcash";
import type { Db } from "@/server/db/client";
import { cashoutAccounts, streakCashouts, type StreakCashout } from "@/server/db/daily-build-schema";
import { dailySettings } from "@/server/daily-build/rules";
import { ngnPerGd } from "@/server/daily-build/price";
import { cashOutApi, cashOutMode, GoodCashError, type GcCashOut } from "@/server/goodcash/client";
import { viemCashoutReader, type ChainReader } from "./one-tap";

/**
 * The 28-day build's cash out through GoodCash (D207; reuses D179's client, `checkCashOutTx` and webhook). The person's
 * own wallet signs ONE `G$.transferAndCall(GoodCashRouterV2, amount, data)`; GoodCash's router swaps, pays the bank and
 * returns any surplus. GoodBuild holds nothing. The server checks the transaction before it leaves for the browser, and
 * the browser checks it again against the amount it asked for.
 */

type Api = typeof cashOutApi;
type Env = Record<string, string | undefined>;
export interface Deps { api?: Api; reader?: Pick<ChainReader, "gdBalance">; env?: Env; sleep?: (ms: number) => Promise<void>; now?: () => number }

/** A plain-words failure. `code` is ours (or GoodCash's own code, which the browser may act on, e.g. `not_verified`). */
export class StreakCashOutError extends Error {
  constructor(message: string, readonly code: string = "cash_out", readonly status = 422) {
    super(message);
  }
}

/** Turns anything GoodCash threw into one of our own sentences. GoodCash's raw message is never forwarded. */
export function plainError(e: unknown): StreakCashOutError {
  if (e instanceof StreakCashOutError) return e;
  if (e instanceof GoodCashError) {
    if (e.code === "not_configured") return new StreakCashOutError("Cash out opens soon.", "off", 503);
    const code = e.gcCode;
    const unavailable = e.code === "unavailable";
    return new StreakCashOutError(plainCashOutError(code, unavailable ? "Cash out is busy right now. Try again in a minute." : undefined), code ?? (unavailable ? "unavailable" : "cash_out"), unavailable ? 503 : code === "not_verified" ? 403 : 422);
  }
  throw e;
}

/** An unsigned attempt blocks a new one for this long (GoodCash orders close after about 15 minutes). */
const OPEN_ATTEMPT_MS = 20 * 60_000;
const ATTEMPT_KEY = /^[A-Za-z0-9_-]{8,48}$/;
export const isAttemptKey = (k: string) => ATTEMPT_KEY.test(k);
const UNSAFE = "Something didn't look right with this cash out, so we stopped it. Nothing was sent. Please try again.";

export function cashOutView(r: StreakCashout) {
  return { id: r.id, status: r.status, step: stepForGoodCash(r.status), amountG: Number(r.amountG), naira: r.naira, bankName: r.bankName, accountName: r.accountName, last4: r.accountLast4, txHash: r.txHash };
}
export type StreakCashOutView = ReturnType<typeof cashOutView>;

// ── The saved bank (cashout_accounts, shared with the Paycrest path but only used when its provider matches) ────────

export async function savedAccount(db: Db, userId: string) {
  const [row] = await db.select().from(cashoutAccounts).where(and(eq(cashoutAccounts.userId, userId), eq(cashoutAccounts.provider, "goodcash"))).limit(1);
  return row ? { institution: row.institution, institutionName: row.institutionName, last4: row.accountIdentifier.slice(-4), accountName: row.accountName } : null;
}

/** GoodCash's name check, then keep the bank for every later cash out. */
export async function saveAccount(db: Db, userId: string, input: { institution: string; institutionName: string; accountIdentifier: string }, deps: Deps = {}) {
  if (!/^\d{10}$/.test(input.accountIdentifier)) throw new StreakCashOutError("A Nigerian account number has 10 digits.", "bad_account");
  let accountName: string | undefined;
  try {
    accountName = (await (deps.api ?? cashOutApi).verify(input.institution, input.accountIdentifier)).accountName?.trim();
  } catch (e) {
    const err = plainError(e);
    throw err.code === "bank_account_not_found" || err.code === "cash_out" ? new StreakCashOutError("We couldn't find that account. Check the bank and the number.", "bad_account") : err;
  }
  if (!accountName) throw new StreakCashOutError("We couldn't find that account. Check the bank and the number.", "bad_account");
  const row = { userId, institution: input.institution, institutionName: input.institutionName.slice(0, 80), accountIdentifier: input.accountIdentifier, accountName, provider: "goodcash", updatedAt: new Date() };
  await db.insert(cashoutAccounts).values(row).onConflictDoUpdate({ target: cashoutAccounts.userId, set: { ...row } });
  return { institution: row.institution, institutionName: row.institutionName, last4: row.accountIdentifier.slice(-4), accountName };
}

export async function listBanks(deps: Deps = {}) {
  try {
    return (await (deps.api ?? cashOutApi).banks()).map((b) => ({ code: b.code, name: b.name }));
  } catch (e) {
    throw plainError(e);
  }
}

// ── What the sheet shows before the tap ────────────────────────────────────────────────────────────────────────────

const wholeG = (wei: bigint) => wei / BigInt(10) ** BigInt(18);

export async function summary(db: Db, user: { id: string; wallet: string }, deps: Deps = {}) {
  const env = deps.env ?? process.env;
  const api = deps.api ?? cashOutApi;
  const s = dailySettings(env);
  const open = cashOutMode() !== null;
  const [account, price, balanceWei, active] = await Promise.all([
    savedAccount(db, user.id),
    ngnPerGd(s).catch(() => null),
    (deps.reader ?? viemCashoutReader()).gdBalance(user.wallet as Address).catch(() => null),
    activeCashOut(db, user.id),
  ]);
  let limits: { minimumG: number; maximumG: number } | null = null;
  let networkFee: { enough: boolean } | null = null;
  if (open) {
    [limits, networkFee] = await Promise.all([api.limits().catch(() => null), api.networkFee(user.wallet).then((f) => ({ enough: f.enough })).catch(() => null)]);
  }
  const whole = balanceWei === null ? null : Number(wholeG(balanceWei));
  const minimumG = limits ? minimumGFor(limits.minimumG, s.cashOutMinNaira, price) : null;
  const maximumG = limits ? Math.floor(limits.maximumG) : null;
  return {
    provider: "goodcash" as const,
    open: open && limits !== null,
    account,
    balanceGd: whole,
    balanceNaira: whole !== null && price ? Math.floor(whole * price) : null,
    ngnPerGd: price,
    minimumG,
    maximumG,
    /** The G$ one tap sends: the whole balance, within the most GoodCash allows at once. */
    defaultAmountG: whole === null || maximumG === null ? 0 : Math.min(whole, maximumG),
    /** "Cash out opens at ₦X". */
    openAtNaira: minimumG === null ? null : openAtNaira(minimumG, price),
    networkFeeOk: networkFee ? networkFee.enough : true,
    active: active ? cashOutView(active) : null,
    cashOutMinNaira: s.cashOutMinNaira,
  };
}

/** The latest cash out whose G$ has gone (or is going), so reopening the sheet follows it instead of offering a second one. */
async function activeCashOut(db: Db, userId: string) {
  const [row] = await db.select().from(streakCashouts).where(and(eq(streakCashouts.userId, userId), inArray(streakCashouts.status, ["sent", "processing"]))).orderBy(desc(streakCashouts.createdAt)).limit(1);
  return row ?? null;
}

/** GoodCash's quote for `amountG`: the naira the bank gets and each fee line. */
export async function quote(amountG: number, deps: Deps = {}): Promise<QuoteView> {
  if (!Number.isInteger(amountG) || amountG <= 0) throw new StreakCashOutError("Enter a whole number of G$.", "bad_amount");
  try {
    return quoteView(await (deps.api ?? cashOutApi).quote(String(amountG)));
  } catch (e) {
    throw plainError(e);
  }
}

// ── Starting a cash out ────────────────────────────────────────────────────────────────────────────────────────────

export interface StartInput { amountG: number; feePercentShown: number; attemptKey: string }
export interface Started { cashOut: StreakCashOutView; fees: QuoteView["fees"]; transaction: CashOutTx; order: CashOutOrder; testMode: boolean }

export async function start(db: Db, user: { id: string; wallet: string }, input: StartInput, deps: Deps = {}): Promise<Started> {
  const api = deps.api ?? cashOutApi;
  const mode = cashOutMode();
  if (!mode) throw new StreakCashOutError("Cash out opens soon.", "off", 503);
  if (!ATTEMPT_KEY.test(input.attemptKey)) throw new StreakCashOutError("Something went wrong. Try again.", "bad_request", 400);
  if (!Number.isInteger(input.amountG) || input.amountG <= 0) throw new StreakCashOutError("Enter a whole number of G$.", "bad_amount");
  const [account] = await db.select().from(cashoutAccounts).where(and(eq(cashoutAccounts.userId, user.id), eq(cashoutAccounts.provider, "goodcash"))).limit(1);
  if (!account) throw new StreakCashOutError("Add your bank first.", "bad_account");

  // One cash out at a time per person. A G$ transfer that is on its way blocks; an unsigned one is released after its time.
  const rows = await db.select().from(streakCashouts).where(eq(streakCashouts.userId, user.id)).orderBy(desc(streakCashouts.createdAt)).limit(10);
  const now = (deps.now ?? Date.now)();
  const attempt = `gb_${input.attemptKey}`;
  const onItsWay = "Your last cash out is still on its way. You can start another once it lands.";
  if (rows.some((r) => r.status === "sent" || r.status === "processing")) throw new StreakCashOutError(onItsWay, "in_progress", 409);
  // An earlier attempt that was never signed (a cancelled wallet prompt): GoodCash's view decides. If it was in fact
  // signed it blocks; otherwise it is let go, because an unsigned order moves no G$.
  const unsigned = rows.filter((r) => r.status === "awaiting_signature" && now - r.createdAt.getTime() < OPEN_ATTEMPT_MS);
  for (const open of unsigned) {
    const gc = await api.get(open.goodcashId).catch(() => null);
    const latest = gc ? await applyGoodCash(db, open, gc) : open;
    if (latest.status === "sent" || latest.status === "processing" || latest.status === "paid") throw new StreakCashOutError(onItsWay, "in_progress", 409);
  }

  const balance = await (deps.reader ?? viemCashoutReader()).gdBalance(user.wallet as Address).catch(() => null);
  const amountWei = parseUnits(String(input.amountG), 18);
  if (balance === null) throw new StreakCashOutError("Cash out is busy right now. Try again in a minute.", "unavailable", 503);
  if (balance < amountWei) throw new StreakCashOutError("You don't have that much G$ in your wallet. Try a smaller amount.", "insufficient_balance");

  let limits: { minimumG: number; maximumG: number };
  try {
    limits = await api.limits();
  } catch (e) {
    throw plainError(e);
  }
  const s = dailySettings(deps.env ?? process.env);
  const price = await ngnPerGd(s).catch(() => null);
  const min = minimumGFor(limits.minimumG, s.cashOutMinNaira, price);
  if (input.amountG < min) throw new StreakCashOutError(`The least you can cash out right now is ${min.toLocaleString("en-US")} G$.`, "amount_too_small");
  if (input.amountG > limits.maximumG) throw new StreakCashOutError(`The most you can cash out at once is ${Math.floor(limits.maximumG).toLocaleString("en-US")} G$.`, "amount_too_large");

  const body = {
    wallet: user.wallet,
    amountG: String(input.amountG),
    recipient: { bankCode: account.institution, accountNumber: account.accountIdentifier, accountName: account.accountName },
    partnerRef: attempt,
    feePercentShown: input.feePercentShown,
  };
  let created;
  try {
    created = await createWithRetry(api, body, attempt, deps);
  } catch (e) {
    throw plainError(e);
  }
  // The order must be for this wallet and this amount, and the transaction must be exactly the one transfer we expect.
  const check = created.wallet.toLowerCase() === user.wallet.toLowerCase() && Number(created.amountG) === input.amountG
    ? checkCashOutTx(created.transaction, created.order, amountWei, { testMode: mode === "test" })
    : { ok: false as const, reason: "wrong_order" };
  if (!check.ok) {
    console.error(`[streak cashout] refused GoodCash transaction ${created.id}: ${check.reason}`);
    throw new StreakCashOutError(UNSAFE, "unsafe", 422);
  }
  const naira = Math.floor(created.receive?.naira ?? 0);
  const [existing] = await db.select().from(streakCashouts).where(eq(streakCashouts.goodcashId, created.id));
  if (existing && existing.userId !== user.id) throw new StreakCashOutError(UNSAFE, "unsafe", 422);
  const [inserted] = existing
    ? [existing]
    : await db.insert(streakCashouts).values({ userId: user.id, wallet: user.wallet, goodcashId: created.id, mode, amountG: String(input.amountG), naira, status: created.status, bankName: account.institutionName, accountName: account.accountName, accountLast4: account.accountIdentifier.slice(-4) }).onConflictDoNothing().returning();
  const row = inserted ?? (await db.select().from(streakCashouts).where(eq(streakCashouts.goodcashId, created.id)))[0];
  return { cashOut: cashOutView(row), fees: (created.fees ?? []).map((f) => ({ key: f.type, label: f.label, naira: typeof f.naira === "number" ? f.naira : null })), transaction: created.transaction, order: created.order, testMode: mode === "test" };
}

/** `idempotency_in_progress` means the same key is still being set up: wait and resend the same request, never a new key. */
async function createWithRetry(api: Api, body: Parameters<Api["create"]>[0], key: string, deps: Deps) {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let i = 0; ; i++) {
    try {
      return await api.create(body, key);
    } catch (e) {
      if (e instanceof GoodCashError && e.gcCode === "idempotency_in_progress" && i < 3) {
        await sleep(2000);
        continue;
      }
      throw e;
    }
  }
}

// ── Status ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Moves our row to GoodCash's view. A paid cash out never goes back; any other final one only moves to paid. */
export async function applyGoodCash(db: Db, row: StreakCashout, gc: Pick<GcCashOut, "status" | "txHash" | "paidAt" | "receive">): Promise<StreakCashout> {
  if (row.status === "paid") return row;
  if (isFinalStatus(row.status) && gc.status !== "paid") return row;
  const txHash = gc.txHash?.toLowerCase() ?? row.txHash;
  if (row.status === gc.status && (row.txHash ?? null) === (txHash ?? null)) return row;
  const naira = Math.floor(gc.receive?.naira ?? row.naira) || row.naira;
  const [next] = await db.update(streakCashouts).set({ status: gc.status, txHash, naira, updatedAt: new Date(), paidAt: gc.status === "paid" ? new Date(gc.paidAt ?? Date.now()) : row.paidAt }).where(eq(streakCashouts.id, row.id)).returning();
  return next ?? row;
}

async function own(db: Db, userId: string, id: string) {
  const [row] = await db.select().from(streakCashouts).where(and(eq(streakCashouts.id, id), eq(streakCashouts.userId, userId)));
  return row ?? null;
}

/** The latest from GoodCash for one of this person's cash outs (works without a webhook). Null when it isn't theirs. */
export async function status(db: Db, userId: string, id: string, deps: Deps = {}) {
  const row = await own(db, userId, id);
  if (!row) return null;
  if (isFinalStatus(row.status)) return cashOutView(row);
  try {
    return cashOutView(await applyGoodCash(db, row, await (deps.api ?? cashOutApi).get(row.goodcashId)));
  } catch {
    return cashOutView(row); // GoodCash is slow: show what we have, the next poll tries again
  }
}

/** The person's wallet has sent the transfer: tell GoodCash which one. */
export async function reportTx(db: Db, userId: string, id: string, txHash: string, deps: Deps = {}) {
  const row = await own(db, userId, id);
  if (!row) return null;
  try {
    return cashOutView(await applyGoodCash(db, row, await (deps.api ?? cashOutApi).reportTx(row.goodcashId, txHash)));
  } catch (e) {
    throw plainError(e);
  }
}

/** From a verified webhook. Unknown ids are not ours. */
export async function applyWebhook(db: Db, gc: GcCashOut) {
  const [row] = await db.select().from(streakCashouts).where(eq(streakCashouts.goodcashId, gc.id));
  if (!row) return false;
  await applyGoodCash(db, row, gc);
  return true;
}
