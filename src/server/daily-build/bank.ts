import "server-only";

import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { owed as owedFriends, payReferral, REFERRAL_KIND, referralPaySettings } from "@/server/ambassador/pay";
import { LEVEL_HALF_PARTS } from "@/lib/streak-levels";
import { alertWalletLow } from "@/server/alerts/wallet-low";
import { ALERT_BEFORE_MS, lagosDay, lagosTime } from "@/server/alerts/words";
import { gdDayKey } from "@/server/credits/free-grants";
import type { Db } from "@/server/db/client";
import { dailyBanks, dailyBankSettings, dailyRewards, type DailyBank, type DailyBankSettings } from "@/server/db/daily-build-schema";
import { users } from "@/server/db/schema";

import {
  BANK_EMPTY,
  BANK_GRACE_MINUTES,
  BANK_PENDING,
  BANK_SHARE,
  bankFor,
  bankOn,
  bankSettings,
  bankShare,
  bankWindow,
  expectedBuilders,
  gdWei,
  evenOut,
  heldRows,
  inPot,
  levelDaysOf,
  onTimeBuilders,
  potAimGd,
  potNeed,
  potPlan,
  rolloverGd,
  shareOf,
  splitReady,
  totalHalfParts,
  TYPICAL_PAYOUT_GAS,
  unsentShares,
  upcomingBankDay,
  wholeGd,
} from "./bank-store";
import { payKeyed } from "./bonus";
import { growGate, WAITING_FRIENDS } from "./grow";
import { rewardFeeWei } from "./payout";
import { walletOutboxEnabled } from "./reward-wallet-outbox";
import { addDays, dailySettings, graceDays, type DailySettings } from "./rules";
import { justSentWei, OWED_REASONS, payDay, unminedPayouts, type PayDeps } from "./service";

/**
 * The daily reward bank (D261). The owner sets how much G$ goes in; everyone who builds from 1:00 to 2:30 p.m. Lagos
 * shares it by streak level (D264). One tick a minute, in the only process with the rewards key:
 *   1. opens the day's bank with what the wallet really holds, and lets it grow (never shrink) until 2:30;
 *   2. a few minutes after 2:30, splits it once and fixes every share;
 *   3. sends the shares, then days held from before the bank, then a little of the older debts each day.
 * Every step can be cut off by a restart and picked up by the next tick.
 */
const ZERO = BigInt(0);
export const PAYBACK_KIND = "payback";
const LIVE = ["claimed", "signed", "confirmed", "needs_review"];
const lock = (t: Db) => t.execute(sql`select pg_advisory_xact_lock(hashtext('daily-rewards'))`);

// ---------------------------------------------------------------- what the wallet needs

export interface BankFunding {
  /** The bank being funded: the open one, or the next. */
  bankDay: string | null;
  bankGd: number;
  /** The pot for Level 5 and up (D267): what this one takes, and what paying everyone in full would. */
  potGd: number;
  potFullGd: number;
  /** Whole G$, rounded up, that each part needs. */
  heldGd: number;
  heldPeople: number;
  sharesGd: number;
  sharesCount: number;
  paybackGd: number;
  walletGd: number;
  walletCelo: number;
  /** What is missing for all of it. 0 when the wallet covers it. */
  addGd: number;
  addCelo: number;
  /** G$ the bank and the pot could have now, once what comes before it is taken out. */
  readyGd: number;
  /** What is still owed from before the bank: ₦100s and friend rewards. */
  debtNaira: number;
  builders: number;
}

/** What everyone held from before the bank is owed, in G$, at this price. Slightly high: the UBI part isn't taken off. */
async function heldNeed(db: Db, price: number): Promise<{ gd: number; people: number }> {
  const rows = await heldRows(db);
  if (!rows.length) return { gd: 0, people: 0 };
  // A held day also carries that person's older ₦100s when it is paid (D258).
  const carried = await db
    .select({ naira: sql<number>`coalesce(sum(${dailyRewards.naira}), 0)::int` })
    .from(dailyRewards)
    .where(and(eq(dailyRewards.kind, "day"), eq(dailyRewards.status, "skipped"), inArray(dailyRewards.error, OWED_REASONS), inArray(dailyRewards.root, [...new Set(rows.map((r) => r.root))])));
  const fixed = rows.reduce((sum, r) => sum + wholeGd(BigInt(r.wei)), 0);
  const naira = rows.filter((r) => BigInt(r.wei) === ZERO).reduce((sum, r) => sum + r.naira, 0) + (carried[0]?.naira ?? 0);
  return { gd: fixed + (price > 0 ? Math.ceil(naira / price) : 0), people: rows.length };
}

async function debts(db: Db) {
  const [hundreds] = await db
    .select({ naira: sql<number>`coalesce(sum(${dailyRewards.naira}), 0)::int`, people: sql<number>`count(distinct ${dailyRewards.root})::int` })
    .from(dailyRewards)
    .where(and(eq(dailyRewards.kind, "day"), eq(dailyRewards.status, "skipped"), inArray(dailyRewards.error, OWED_REASONS)));
  const friends = (await owedFriends(db, undefined, 5_000)).length;
  return { naira: hundreds.naira + friends * referralPaySettings().naira, payments: hundreds.people + friends };
}

/** The one place that works out what the rewards wallet needs: the owner's screen, the alert and the opening all use it. */
export async function bankFunding(db: Db, deps: Pick<PayDeps, "signer" | "chain" | "price" | "env">, now: Date): Promise<BankFunding | null> {
  if (!deps.signer || !deps.chain.balances) return null;
  const s = dailySettings(deps.env ?? process.env);
  const settings = await bankSettings(db);
  const price = (await deps.price(s)) ?? Number(settings?.lastNgnPerGd ?? 0);
  // Read first, so a payout landing meanwhile is counted twice at worst, never missed.
  const justSent = await justSentWei(db, deps);
  const [b, fees, pending] = await Promise.all([deps.chain.balances(deps.signer.address), deps.chain.fees(), unminedPayouts(db, deps)]);
  const [held, shares, debt, builders] = [await heldNeed(db, price), await unsentShares(db), await debts(db), await expectedBuilders(db)];
  const today = gdDayKey(now);
  const current = await bankFor(db, today);
  const open = current?.state === "open" ? current : null;
  const bankDay = open ? today : await upcomingBankDay(db, settings, now);
  const potSet = open ? (open.potOn ? Math.max(settings?.potGd ?? 0, open.potTargetGd) : 0) : (settings?.potGd ?? 0);
  // Without a price nobody knows the naira amounts in G$: ask for the owner's whole pot.
  const potFullGd = bankDay ? (price > 0 ? await potNeed(db, bankDay, price, s) : potSet) : 0;
  const potGd = Math.max(open?.potTargetGd ?? 0, Math.min(potSet, potFullGd));
  const bankGd = open ? open.targetGd : (settings?.bankGd ?? 100_000) + (await rolloverGd(db));
  // What already went to old rewards today isn't asked for again.
  const paybackLeft = Math.max(0, (settings?.paybackGd ?? 20_000) - Math.floor(await paidBackToday(db, today)));
  const paybackGd = Math.min(paybackLeft, price > 0 ? Math.ceil(debt.naira / price) : 0);
  const walletGd = Math.max(0, wholeGd(b.gdWei - pending.gdWei - justSent));
  const sharesGd = wholeGd(shares.wei);
  const need = held.gd + sharesGd + bankGd + potGd + paybackGd;
  const perPay = price > 0 && debt.payments > 0 ? debt.naira / debt.payments / price : 0;
  const payouts = held.people + shares.count + builders + (perPay > 0 ? Math.ceil(paybackGd / perPay) : 0);
  // Every payout's own fee, plus the larger amount Celo wants to see in the wallet for the last one.
  const celoWei = fees.maxFeePerGas * TYPICAL_PAYOUT_GAS * BigInt(payouts) + rewardFeeWei(fees) + (pending.maxFeeWei??ZERO);
  const addCeloWei = celoWei > b.celoWei ? celoWei - b.celoWei : ZERO;
  return {
    bankDay,
    bankGd,
    potGd,
    potFullGd,
    heldGd: held.gd,
    heldPeople: held.people,
    sharesGd,
    sharesCount: shares.count,
    paybackGd,
    walletGd,
    walletCelo: Number(b.celoWei) / 1e18,
    addGd: Math.max(0, need - walletGd),
    addCelo: Math.ceil((Number(addCeloWei) / 1e18) * 10) / 10,
    readyGd: Math.max(0, walletGd - held.gd - sharesGd),
    debtNaira: debt.naira,
    builders,
  };
}

// ---------------------------------------------------------------- open and split

/** Open today's bank, or let an open one grow to what has been added since. It never goes down. */
async function openOrGrow(db: Db, settings: DailyBankSettings, today: string, deps: PayDeps, now: Date): Promise<DailyBank | null> {
  const initialFunding=walletOutboxEnabled()?null:await bankFunding(db,deps,now);
  if(!walletOutboxEnabled()&&!initialFunding)return bankFor(db,today);
  return db.transaction(async (raw) => {
    const t = raw as unknown as Db;
    await lock(t);
    const f=walletOutboxEnabled()?await bankFunding(t,deps,now):initialFunding;
    if(!f)return bankFor(t,today);
    const bank = await bankFor(t, today);
    if (bank?.state === "split") return bank;
    if (!bank) {
      const target = settings.bankGd + (await rolloverGd(t));
      const potOn = settings.potGd > 0;
      const potTargetGd = potOn && f.bankDay === today ? f.potGd : 0;
      const [fundedGd, potFundedGd] = splitReady(f.readyGd, target, potTargetGd);
      const [row] = await t.insert(dailyBanks).values({ gdDay: today, targetGd: target, fundedGd, levels: true, potOn, potTargetGd, potFundedGd }).returning();
      return row;
    }
    const target = Math.max(bank.targetGd, settings.bankGd);
    const potTarget = bank.potOn ? Math.max(bank.potTargetGd, f.bankDay === today ? f.potGd : 0) : 0;
    // Only money beyond what both already hold is shared out, so neither ever goes down.
    const [more, morePot] = splitReady(f.readyGd - bank.fundedGd - bank.potFundedGd, target - bank.fundedGd, potTarget - bank.potFundedGd);
    if (target === bank.targetGd && potTarget === bank.potTargetGd && !more && !morePot) return bank;
    return (await t.update(dailyBanks).set({ targetGd: target, fundedGd: bank.fundedGd + more, potTargetGd: potTarget, potFundedGd: bank.potFundedGd + morePot }).where(eq(dailyBanks.gdDay, today)).returning())[0];
  });
}

/**
 * Split a closed bank, once. In one transaction under the payouts' lock: everyone who built in time gets a row with their
 * own fixed G$, by streak level (D264), and the bank is marked split. A Grow day still waiting for friends keeps its share aside (D259).
 */
export async function splitBank(db: Db, gdDay: string, price: number, s: DailySettings, env: Record<string, string | undefined>): Promise<DailyBank | null> {
  return db.transaction(async (raw) => {
    const t = raw as unknown as Db;
    await lock(t);
    const bank = await bankFor(t, gdDay);
    if (!bank || bank.state === "split") return bank;
    const people = await onTimeBuilders(t, gdDay, s);
    // Level 5 and up are paid from their own pot (D267); everyone else shares the bank.
    const potPeople = people.filter((c) => inPot(bank, levelDaysOf(c)));
    const sharing = people.filter((c) => !inPot(bank, levelDaysOf(c)));
    const potNeedGd = potPeople.reduce((sum, c) => sum + potAimGd(levelDaysOf(c), price, s), 0);
    // With levels (D264), `share` is a Level 1 share and each person's own is worked out from their streak that day.
    const halfParts = bank.levels ? totalHalfParts(sharing) : 0;
    const funds = potNeedGd > 0 ? evenOut(bank.fundedGd, bank.potFundedGd, halfParts, potNeedGd, price, s) : { bankGd: bank.fundedGd, potGd: bank.potFundedGd };
    const share = bank.levels ? shareOf(funds.bankGd, halfParts, price, s, LEVEL_HALF_PARTS[0]) : shareOf(bank.fundedGd, sharing.length, price, s);
    const fixed = { ...bank, fundedGd: funds.bankGd, potFundedGd: funds.potGd, potNeedGd, halfParts, shareGd: share, shareNaira: Math.round(share * price), ngnPerGd: String(price) };
    let given = 0;
    for (const c of people) {
      const mine = bankShare(fixed, levelDaysOf(c), s);
      if (!inPot(bank, levelDaysOf(c))) given += mine.gd;
      const key = `daily-reward:${c.root}:${c.gdDay}`;
      const [row] = await t.select().from(dailyRewards).where(eq(dailyRewards.idempotencyKey, key)).limit(1);
      if (row && !(row.status === "skipped" && (row.error === BANK_PENDING || row.error === WAITING_FRIENDS))) continue;
      const error = mine.gd <= 0 ? BANK_EMPTY : (await growGate(t, c, env)).waits ? WAITING_FRIENDS : BANK_SHARE;
      const values = { naira: mine.naira, amountWei: gdWei(mine.gd).toString(), ngnPerGd: String(price), error };
      if (row) await t.update(dailyRewards).set(values).where(eq(dailyRewards.id, row.id));
      else await t.insert(dailyRewards).values({ idempotencyKey: key, completionId: c.id, userId: c.userId, root: c.root, gdDay: c.gdDay, wallet: c.wallet, status: "skipped", ...values });
    }
    // Only a real remainder rolls over (the ₦500 limit, or nobody built); the few G$ lost to rounding just stay in the wallet.
    const left = funds.bankGd - given;
    const rollover = left >= Math.max(1, sharing.length) ? left : 0;
    const [done] = await t
      .update(dailyBanks)
      .set({ state: "split", fundedGd: funds.bankGd, potFundedGd: funds.potGd, builders: sharing.length, potBuilders: potPeople.length, potNeedGd, shareGd: fixed.shareGd, shareNaira: fixed.shareNaira, halfParts, ngnPerGd: fixed.ngnPerGd, rolloverGd: rollover, splitAt: new Date() })
      .where(eq(dailyBanks.gdDay, gdDay))
      .returning();
    return done;
  });
}

// ---------------------------------------------------------------- the owner's alert

/** Ask from 9:00 a.m. Lagos on the day, again every 2 hours while it is short. */
const ALERT_AGAIN_MS = 2 * 3_600_000;
const n = (v: number) => v.toLocaleString("en-US");

/** A day someone can be at Level 5 or higher and the owner's amount doesn't cover them (D285). `capGd` 0 = not set. */
export interface PotGap {
  opensAt: Date;
  needGd: number;
  people: number;
  capGd: number;
}

/** The first such day out of this bank's and the next one's: the amount has to be saved before that bank opens. */
export async function potGap(db: Db, settings: DailyBankSettings, bankDay: string, price: number, s: DailySettings, env: Record<string, string | undefined> = process.env): Promise<PotGap | null> {
  const warning = { firstOpenDay: addDays(bankDay, -1), grace: graceDays(env) };
  for (const day of [bankDay, addDays(bankDay, 1)]) {
    // The previous bank day has not closed yet during this morning check. Tomorrow can be three builds away.
    const plan = await potPlan(db, day, price, s, warning);
    if (plan.gd > settings.potGd) return { opensAt: bankWindow(day, s).opensAt, needGd: plan.gd, people: plan.people, capGd: settings.potGd };
  }
  return null;
}

/** What the owner has to do before the bank opens: the exact amounts, then what they are for. */
export function fundingMessage(f: BankFunding, o: { address: string; opensAt: Date; now: Date; gap?: PotGap | null; env?: Record<string, string | undefined> }): string {
  const link = `https://${(o.env ?? process.env).APP_DOMAIN || "goodbuildit.xyz"}/hackathon/admin/reward-bank`;
  const short = f.addGd > 0 || f.addCelo > 0;
  const by = `before ${lagosTime(o.opensAt)} today (${lagosDay(o.opensAt)}, Nigeria time)`;
  const uses = [
    f.heldGd > 0 && `${n(f.heldGd)} G$ for ${f.heldPeople} ${f.heldPeople === 1 ? "person" : "people"} paid first`,
    f.sharesGd > 0 && `${n(f.sharesGd)} G$ set aside for ${f.sharesCount} ${f.sharesCount === 1 ? "reward" : "rewards"} earned but not sent yet`,
    `${n(f.bankGd)} G$ for today's bank`,
    f.potGd > 0 && `${n(f.potGd)} G$ for Level 5 and up`,
    f.paybackGd > 0 && `${n(f.paybackGd)} G$ for older rewards still owed (today's part)`,
  ].filter(Boolean);
  const parts = short
    ? [
        `GoodBuild: top up the rewards wallet ${by}.`,
        `${[f.addGd > 0 && `Add ${n(f.addGd)} G$`, f.addCelo > 0 && `Add ${f.addCelo} CELO for payout fees`].filter(Boolean).join("\n")}\nto ${o.address}`,
        `At ${lagosTime(o.now)} it had ${n(f.walletGd)} G$ and ${f.walletCelo.toFixed(2)} CELO. It needs:\n${uses.map((u) => `- ${u}`).join("\n")}`,
      ]
    : [];
  if (o.gap) {
    const { gap } = o;
    const when = gap.opensAt.getTime() === o.opensAt.getTime() ? `today (${lagosDay(gap.opensAt)})` : `on ${lagosDay(gap.opensAt)}`;
    const who = `${gap.people} ${gap.people === 1 ? "builder" : "builders"} could be at Level 5 or higher ${when} and would need up to ${n(gap.needGd)} G$`;
    const what = gap.capGd > 0 ? `Level 5 and up is set too low. ${who}, but it is set to ${n(gap.capGd)} G$, so each would get less.` : `Level 5 and up is not set. ${who}. Until you set an amount, they are paid as Level 4 from the bank.`;
    parts.push(`${short ? "" : "GoodBuild: "}${what}`, `Set it before ${lagosTime(gap.opensAt)} ${when}. The wallet then needs up to ${n(gap.needGd - gap.capGd)} G$ more${short ? ", which is not in the amount above" : ""}.`);
  }
  return [...parts, `Live numbers: ${link}`].join("\n\n");
}

async function alertIfShort(db: Db, settings: DailyBankSettings, f: BankFunding, price: number, deps: PayDeps, now: Date): Promise<void> {
  if (!deps.alert || !deps.signer || !f.bankDay) return;
  const env = deps.env ?? process.env;
  const s = dailySettings(env);
  const opensAt = bankWindow(f.bankDay, s).opensAt;
  const from = opensAt.getTime() - ALERT_BEFORE_MS;
  if (now.getTime() < from || now.getTime() >= opensAt.getTime()) return;
  const last = settings.lastAlertAt?.getTime() ?? 0;
  const short = f.addGd > 0 || f.addCelo > 0;
  if (short && now.getTime() - last < ALERT_AGAIN_MS) return;
  // A settings warning has its own durable slot; it must never consume the actual funding alert cooldown.
  if (!short && last >= from) return;
  const gap = await potGap(db, settings, f.bankDay, price, s, env);
  if (!short && !gap) return;
  const message = fundingMessage(f, { address: deps.signer.address, opensAt, now, gap, env });
  if (!short) {
    await alertWalletLow(db, { wallet: "level5_settings", low: true, message, send: deps.alert, now });
    return;
  }
  const sent = await deps.alert(message).catch(() => false);
  if (sent !== false) await db.update(dailyBankSettings).set({ lastAlertAt: now }).where(eq(dailyBankSettings.id, 1));
}

// ---------------------------------------------------------------- paying

/** Send fixed shares, first built first. Stops at the first that doesn't land, and carries on at the next tick. */
export async function payShares(db: Db, deps: PayDeps, limit = 200): Promise<{ paid: number; stopped: string | null }> {
  const rows = await db
    .select({ completionId: dailyRewards.completionId })
    .from(dailyRewards)
    .where(and(eq(dailyRewards.kind, "day"), eq(dailyRewards.status, "skipped"), eq(dailyRewards.error, BANK_SHARE)))
    .orderBy(asc(dailyRewards.gdDay), asc(dailyRewards.createdAt))
    .limit(limit);
  let paid = 0;
  for (const r of rows) {
    const result = await payDay(db, r.completionId!, deps);
    if (result.status !== "confirmed") return { paid, stopped: result.reason ?? result.status };
    paid++;
  }
  return { paid, stopped: null };
}

/** G$ of older debts already paid this GoodDollar day. */
async function paidBackToday(db: Db, gdDay: string): Promise<number> {
  const rows = await db.select({ wei: dailyRewards.amountWei }).from(dailyRewards).where(and(inArray(dailyRewards.kind, [PAYBACK_KIND, REFERRAL_KIND]), eq(dailyRewards.gdDay, gdDay), inArray(dailyRewards.status, LIVE)));
  return wholeGd(rows.reduce((sum, r) => sum + BigInt(r.wei), ZERO));
}

/**
 * What was owed before the bank, a little each day (D261): people's ₦100s first, all of one person's in one payment,
 * then friend rewards earned before friend pay stopped. Never more than the day's pay-back amount, never from the bank.
 */
export async function payBack(db: Db, settings: DailyBankSettings, deps: PayDeps, now: Date, limit = 5): Promise<{ paid: number; stopped: string | null }> {
  const s = dailySettings(deps.env ?? process.env);
  const today = gdDayKey(now);
  const price = await deps.price(s);
  if (!price) return { paid: 0, stopped: "no_price" };
  let left = settings.paybackGd - (await paidBackToday(db, today));
  let paid = 0;
  /** The most naira one payment can carry and still fit the payout maximum. */
  const most = Math.min(s.stipendMaxNaira, Math.floor(s.payoutMaxGd * price));
  const people = await db
    .select({ root: dailyRewards.root, userId: dailyRewards.userId, wallet: users.wallet, first: sql<string>`min(${dailyRewards.createdAt})` })
    .from(dailyRewards)
    .innerJoin(users, eq(users.id, dailyRewards.userId))
    .where(and(eq(dailyRewards.kind, "day"), eq(dailyRewards.status, "skipped"), inArray(dailyRewards.error, OWED_REASONS), sql`not exists (select 1 from daily_rewards p where p.idempotency_key = 'payback:' || ${dailyRewards.root} || ':' || ${today})`))
    .groupBy(dailyRewards.root, dailyRewards.userId, users.wallet)
    .orderBy(sql`min(${dailyRewards.createdAt})`)
    .limit(limit);
  for (const p of people) {
    const rows = await db.select({ id: dailyRewards.id, naira: dailyRewards.naira }).from(dailyRewards).where(and(eq(dailyRewards.root, p.root), eq(dailyRewards.kind, "day"), eq(dailyRewards.status, "skipped"), inArray(dailyRewards.error, OWED_REASONS))).orderBy(asc(dailyRewards.createdAt));
    const ids: string[] = [];
    let naira = 0;
    for (const r of rows) {
      if (naira + r.naira > most) break;
      naira += r.naira;
      ids.push(r.id);
    }
    if (!ids.length) continue;
    if (naira / price > left) return { paid, stopped: "payback_day_limit" };
    const r = await payKeyed(
      db,
      {
        user: { id: p.userId, wallet: p.wallet },
        root: p.root,
        kind: PAYBACK_KIND,
        key: `payback:${p.root}:${today}`,
        naira,
        gdDay: today,
        // Checked again under the lock: a held day paid a moment ago may already have carried them.
        precheck: async (t) => ((await t.select({ id: dailyRewards.id }).from(dailyRewards).where(and(inArray(dailyRewards.id, ids), inArray(dailyRewards.error, OWED_REASONS)))).length === ids.length ? null : "changed"),
        onSigned: async (t) => void (await t.update(dailyRewards).set({ error: "stipend_paid" }).where(inArray(dailyRewards.id, ids))),
      },
      deps,
    );
    if (r.reason === "changed") continue;
    if (r.status !== "confirmed") return { paid, stopped: r.reason ?? r.status };
    left -= r.amountGd;
    paid++;
  }
  if (paid >= limit) return { paid, stopped: null };
  for (const e of await owedFriends(db, undefined, limit * 4)) {
    if (paid >= limit) break;
    if (referralPaySettings(deps.env ?? process.env).naira / price > left) return { paid, stopped: "payback_day_limit" };
    const r = await payReferral(db, e.id, deps, { payback: true });
    // One inviter's daily maximum or missing face check is about that person only.
    if (r.reason === "referral_daily_max" || r.reason === "inviter_not_verified" || r.reason === "in_payout") continue;
    if (r.status !== "confirmed") return { paid, stopped: r.reason ?? r.status };
    left -= r.amountGd;
    paid++;
  }
  return { paid, stopped: null };
}

// ---------------------------------------------------------------- one tick

export interface BankTick {
  on: boolean;
  bank: DailyBank | null;
  sharesPaid: number;
  paidBack: number;
}

/** Everything the bank does by itself, safe to run every minute. Held days are paid between the shares and the pay-back. */
export async function bankTick(db: Db, deps: PayDeps, payHeld: () => Promise<{ stopped: string | null }>): Promise<BankTick> {
  const now = deps.now ?? new Date();
  const env = deps.env ?? process.env;
  const s = dailySettings(env);
  const settings = await bankSettings(db);
  if (!settings?.startDay) {
    await payHeld();
    return { on: false, bank: null, sharesPaid: 0, paidBack: 0 };
  }
  const live = await deps.price(s);
  if (live) await db.update(dailyBankSettings).set({ lastNgnPerGd: String(live) }).where(eq(dailyBankSettings.id, 1));
  const price = live ?? Number(settings.lastNgnPerGd ?? 0);

  const today = gdDayKey(now);
  let bank: DailyBank | null = null;
  if (bankOn(settings, today)) {
    // Opened late (the server was down)? Still opened with what the wallet holds, then split: nobody who built is lost.
    const closes = bankWindow(today, s).closesAt.getTime();
    bank = now.getTime() < closes || !(await bankFor(db, today)) ? await openOrGrow(db, settings, today, deps, now) : await bankFor(db, today);
  }
  // Any bank past its time, including yesterday's if the server was down over the split.
  for (const b of await db.select().from(dailyBanks).where(eq(dailyBanks.state, "open")).orderBy(asc(dailyBanks.gdDay))) {
    if (now.getTime() < bankWindow(b.gdDay, s).closesAt.getTime() + BANK_GRACE_MINUTES * 60_000 || !(price > 0)) continue;
    const done = await splitBank(db, b.gdDay, price, s, env);
    if (b.gdDay === today) bank = done;
  }

  const f = await bankFunding(db, deps, now);
  if (f) {
    // The wallet's money beyond both targets still counts as the bank's, so a bigger bank shows it at once.
    const [part, potReady] = splitReady(f.readyGd, f.bankGd, f.potGd);
    const bankReady = Math.max(part, f.readyGd - potReady);
    await db.update(dailyBankSettings).set({ readyGd: bankReady, potReadyGd: potReady, potNeedGd: f.potGd, readyAt: now }).where(eq(dailyBankSettings.id, 1));
    await alertIfShort(db, settings, f, price, deps, now);
  }

  const shares = await payShares(db, deps, 20);
  if (shares.stopped) return { on: true, bank, sharesPaid: shares.paid, paidBack: 0 };
  const held = await payHeld();
  // Older debts wait until nobody is held, and start on the first bank day.
  const back = held.stopped === null && bankOn(settings, today) && !(await heldRows(db)).length ? await payBack(db, settings, deps, now) : { paid: 0 };
  return { on: true, bank, sharesPaid: shares.paid, paidBack: back.paid };
}

// ---------------------------------------------------------------- the owner's button

export const MAX_BANK_GD = 2_000_000;

/**
 * Set the amount every bank from the next one holds, and the pot for Level 5 and up (D267) when it is given. The first
 * time, it also starts the bank at the next 1:00 p.m.
 */
export async function setBank(db: Db, bankGd: number, by: string, now = new Date(), potGd?: number): Promise<DailyBankSettings> {
  for (const gd of [bankGd, potGd ?? 0]) if (!Number.isInteger(gd) || gd < 0 || gd > MAX_BANK_GD) throw new Error("bad_amount");
  const pot = potGd === undefined ? {} : { potGd };
  const first = addDays(gdDayKey(now), 1);
  const [row] = await db
    .insert(dailyBankSettings)
    .values({ id: 1, startDay: first, bankGd, ...pot, updatedBy: by.toLowerCase(), updatedAt: now })
    .onConflictDoUpdate({ target: dailyBankSettings.id, set: { bankGd, ...pot, startDay: sql`coalesce(${dailyBankSettings.startDay}, ${first})`, updatedBy: by.toLowerCase(), updatedAt: now } })
    .returning();
  return row;
}
