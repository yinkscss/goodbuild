import "server-only";

import { createHash, randomUUID } from "node:crypto";

import { and, desc, eq, gt, gte, inArray, isNull, like, ne, sql } from "drizzle-orm";
import { encodeDeployData, getAddress, keccak256, toHex, type Address, type Hex } from "viem";

import { referencesIn, resolveArgs } from "@/lib/deploy/manifest";
import { publishedAppsDomain } from "@/lib/published-host";
import { newLevelAt, POT_DAYS } from "@/lib/streak-levels";

import { checkpoint, loadFiles, recordUsage } from "@/server/agent/store";
import type { ModelClient } from "@/server/agent/model";
import { typeCheck, typeCheckMode } from "@/server/agent/type-check";
import { DAILY_BUILDS, dailyBuildById } from "@/server/agent/daily-builds";
import type { DailyBuild } from "@/server/agent/daily-builds/types";
import { templateById, templateFiles } from "@/server/agent/contract-templates";
import { kitById, withKit } from "@/server/agent/kits/index";
import { PLATFORM_DIR, starterFiles } from "@/server/agent/template";
import { gdDayKey, gdDayStart, type GoodIdentity } from "@/server/credits/free-grants";
import type { Db } from "@/server/db/client";
import { appSettings } from "@/server/db/settings-schema";
import { dailyCompletions, dailyDraws, dailyFollowClaims, dailyRewards, dailySources } from "@/server/db/daily-build-schema";
import { deployments } from "@/server/db/deploy-schema";
import { publications } from "@/server/db/publish-schema";
import { messages, projects, users, versions } from "@/server/db/schema";
import { syncContractModules, type DeployPlan } from "@/server/deploy/service";

import { BANK_CLOSED, BANK_EMPTY, BANK_LATE, BANK_PENDING, BANK_SHARE, bankFor, bankOn, bankSettings, bankShare, bankView, builtInTime, gdWei, levelDaysOf, setAside, TYPICAL_PAYOUT_GAS, type BankView, type PayClaim } from "./bank-store";
import { NAME_SLOT } from "./names";
import { chooseName } from "./naming";
import { applyDeterministic, applyValue, type SlotOutcome } from "./edits";
import { dailyModuleFiles, writeModuleFiles } from "./contract-modules";
import { manifestContracts, personalise, renamePath } from "./rename";
import { asksFor, rewriteValues, type UsageEvent } from "./slot-ai";
import { contractHash, guardEdits, isContractFile } from "./source";
import { DAILY_ABI, dailyContractAddress, predictDeploy, type Completion } from "./contract";
import { masterFor, pointerDayCode, POINTER_DAY_GAS, POINTER_SETUP, type MasterEntry, type Masters } from "./pointer";
import { checkRewardsWallet, type SendAlert } from "@/server/alerts/wallet-low";
import { rewardFeeWei, type RewardChain, type RewardSigner } from "./payout";
import { prepareDailyTransfer } from "./reward-wallet-bridge";
import { dispatchWalletIntent, walletOutboxEnabled, walletReservations } from "./reward-wallet-outbox";
import { growSettings, WAITING_FRIENDS, growGate } from "./grow";
import { drawProduct, fallbackLine, questTarget, questTypeFor, QUEST_TYPE_LABEL, QUEST_TYPE_LINE, type QuestType } from "./quests";
import { bonusOn, chainDay, dailyBuildEnabled, dailySettings, graceDays, inRewardWindow, liveStreak, nairaFor, nextLevelDays, nextProductDay, nextStreak, rewardWindow, streakSavedByGrace, topUpGd, type DailySettings } from "./rules";

/**
 * The 28-day build (D196, D197). The chain decides: a day counts only after the person's own `GoodBuildDaily.complete`
 * transaction is read from Celo, and a reward is paid only for a counted day. Off unless DAILY_BUILD=on; payouts have
 * their own switch, the `daily_rewards` app setting, which is off until set to "on".
 */

type Env = Record<string, string | undefined>;
export const CHAIN_ID = 42220;
export const DAILY_TEMPLATE_PREFIX = "daily:";
export const REWARDS_SWITCH = "daily_rewards";

export type DailyErrorCode = "off" | "not_verified" | "expired" | "not_found" | "wrong_day" | "done_today" | "finished" | "no_contract" | "bad_product" | "pending" | "no_completion" | "tx_used" | "mismatch" | "deploy_failed" | "name_required" | "not_entered" | "too_many" | "bad_image" | "already_counted" | "not_live" | "github_connect" | "github_failed";
export class DailyError extends Error {
  constructor(
    public code: DailyErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export const productForProject = (templateId: string | null | undefined): DailyBuild | undefined =>
  templateId?.startsWith(DAILY_TEMPLATE_PREFIX) ? dailyBuildById(templateId.slice(DAILY_TEMPLATE_PREFIX.length)) : undefined;

export const productForDay = (day: number): DailyBuild | undefined => DAILY_BUILDS.find((b) => b.day === day);

/** A finished product's files: the starter, its kits, its contract template, then its own files. */
export function assembleProduct(build: DailyBuild, chainId = CHAIN_ID): Record<string, string> {
  let files = starterFiles(chainId);
  for (const id of build.kits) {
    const kit = kitById(id);
    if (kit) files = withKit(files, kit);
  }
  const template = build.contract ? templateById(build.contract) : undefined;
  if (template) Object.assign(files, templateFiles(template));
  return Object.assign(files, build.files);
}

export async function settingOn(db: Db, key: string): Promise<boolean> {
  try {
    const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, key)).limit(1);
    return row?.value === "on";
  } catch {
    return false;
  }
}

export async function verifiedRoot(db: Db, user: { id: string; wallet: string }, readIdentity: (w: Address) => Promise<GoodIdentity>, now: Date): Promise<string> {
  const identity = await readIdentity(user.wallet as Address);
  if (!identity.root) {
    const [row] = await db.select({ verifiedAt: users.verifiedAt }).from(users).where(eq(users.id, user.id)).limit(1);
    throw new DailyError(row?.verifiedAt ? "expired" : "not_verified", row?.verifiedAt ? "Your GoodDollar face check has expired. Renew it to keep building." : "The 28-day build is for GoodDollar-verified people. Do your face check first.");
  }
  if (identity.expiresAt && identity.expiresAt <= now) throw new DailyError("expired", "Your GoodDollar face check has expired. Renew it to keep building.");
  return identity.root.toLowerCase();
}

async function lastCompletion(db: Db, root: string) {
  const [row] = await db.select().from(dailyCompletions).where(eq(dailyCompletions.root, root)).orderBy(desc(dailyCompletions.createdAt)).limit(1);
  return row ?? null;
}

// ---------------------------------------------------------------- status

/** The person's most recent live 28-day app, for the post: its name and address. Null when none is live. */
export async function latestLiveDailyApp(db: Db, userId: string, domain = publishedAppsDomain()): Promise<{ name: string; url: string } | null> {
  const [row] = await db
    .select({ name: projects.name, slug: publications.slug })
    .from(publications)
    .innerJoin(projects, eq(projects.id, publications.projectId))
    .where(and(eq(projects.ownerId, userId), like(projects.templateId, `${DAILY_TEMPLATE_PREFIX}%`), isNull(publications.unpublishedAt), isNull(publications.disabledAt)))
    .orderBy(desc(publications.publishedAt))
    .limit(1);
  return row ? { name: row.name, url: `https://${row.slug}.${domain}` } : null;
}


export interface DailyStatus {
  enabled: boolean;
  verified: boolean;
  rewardsOn: boolean;
  streak: number;
  /** The streak is alive only because of a day GoodBuild failed (D245): show the apology card. */
  streakSaved: boolean;
  /**
   * The product (its catalog number) today's quest builds, or null once the person has built every app (D253, D267). Not the
   * person's own day number: that is `position`. While today is done, the next product isn't drawn yet, so this is 0.
   */
  nextDay: number | null;
  /** The person's own day number (29 and up in their second 28 days) for the build shown now: today's, or the next one once today is done. Null when finished. */
  position: number | null;
  /** Days the person has built so far. */
  daysDone: number;
  /** Today's build was the 28th day in a row, for the first time (D267): the page marks it. */
  reached28Today: boolean;
  /** The level today's build brought them up to (D267), or null. */
  newLevel: number | null;
  /** Today's quest (D253): its type and the plain line for the card. Null when today is done, finished, or not verified. */
  quest: { type: QuestType; label: string; line: string; target: number | null; productId: string; level: 1 | 2 | 3 | null } | null;
  doneToday: boolean;
  /** Naira the next day is worth. */
  todayNaira: number;
  /** G$ paid so far, in whole G$. */
  earnedGd: number;
  /** One-off bonuses (D209) this person has already been paid or has in flight. */
  bonusesClaimed: string[];
  /** Today's hackathon bonus (D209) has been paid or is on its way. */
  hackathonPaidToday: boolean;
  /** A follow screenshot is waiting for the owner (no AI check was available). */
  followPending: boolean;
  /** Today's share-on-X bonus (D216) has been paid or is on its way. */
  sharePaidToday: boolean;
  /** A share screenshot from today is waiting for the owner. */
  sharePending: boolean;
  /** The X post and hackathon bonuses are being paid (D260). */
  shareBonusOn: boolean;
  hackathonBonusOn: boolean;
  /** The live 28-day app the share post is about (the latest), or null when none is live. */
  shareApp: { name: string; url: string } | null;
  cashOutMinNaira: number;
  /**
   * The reward window (D258): today's window (ISO times), or null when the rule is off. A day pays in full only if the
   * build finishes inside it; otherwise the streak counts and ₦`stipendNaira` is added to the next in-window reward.
   */
  window: { opensAt: string; closesAt: string } | null;
  stipendNaira: number;
  /** Naira waiting to be added to this person's next in-window reward, and how many of those were rewards held before D258. */
  owedNaira: number;
  heldBefore: number;
  /** The reward bank to show (D261), or null while days are paid the older way. */
  bank: BankView | null;
  /** Today's build is paid from the bank, so the older amounts and the ₦100s don't apply to it. */
  bankToday: boolean;
  followBonusOn: boolean;
  completed: Array<{ day: number; projectId: string | null; gdDay: string; deployed: string | null }>;
}

export async function dailyStatus(db: Db, userId: string, now = new Date(), env: Env = process.env): Promise<DailyStatus> {
  const s = dailySettings(env);
  const [u] = await db.select({ root: users.goodidRoot }).from(users).where(eq(users.id, userId)).limit(1);
  const root = u?.root?.toLowerCase() ?? null;
  const today = gdDayKey(now);
  const rows = root ? await db.select().from(dailyCompletions).where(eq(dailyCompletions.root, root)).orderBy(desc(dailyCompletions.createdAt)) : [];
  const last = rows[0] ?? null;
  const grace = graceDays(env);
  const streak = liveStreak(last, today, grace);
  const reached28 = rows.some((r) => levelDaysOf(r) >= POT_DAYS);
  const draw = questsOn(env)
    ? await todaysQuest(db, { userId, root, today, rows, doneToday: last?.gdDay === today, now, env })
    : (() => {
        // The old order (D196): one product after another. Kept behind DAILY_QUESTS=off as the way back.
        const nextDay = nextProductDay(rows.map((r) => r.day), DAILY_BUILDS.length);
        // Quest products are numbered past 28, so a person's own day is how many they have built, not the product's number.
        const daysDone = new Set(rows.map((r) => r.day)).size;
        return { nextDay, position: nextDay === null ? null : daysDone + 1, daysDone, quest: null };
      })();
  const paid = root ? await db.select({ wei: dailyRewards.amountWei }).from(dailyRewards).where(and(eq(dailyRewards.root, root), eq(dailyRewards.status, "confirmed"), ne(dailyRewards.kind, "referral"))) : [];
  const earnedWei = paid.reduce((sum, r) => sum + BigInt(r.wei), BigInt(0));
  const owed = root ? await db.select({ naira: dailyRewards.naira, error: dailyRewards.error }).from(dailyRewards).where(and(eq(dailyRewards.root, root), eq(dailyRewards.kind, "day"), eq(dailyRewards.status, "skipped"), inArray(dailyRewards.error, OWED_REASONS))) : [];
  const win = rewardWindow(today, s);
  const bankToday = bankOn(await bankSettings(db), today);
  const bank = await bankView(db, root, s, now, (day) => {
    if (day <= today || last?.gdDay === today) return { streak: nextStreak(last, day, grace), days: nextLevelDays(last, reached28, day, grace), reached28, keep: null };
    // The next day's bank (after midnight), with this day's build still to do: a live streak ends without it.
    return streak > 0 ? { streak: streak + 2, days: levelDaysOf(last!) + 2, reached28, keep: streak } : { streak: 1, days: reached28 ? POT_DAYS : 1, reached28, keep: null };
  });
  return {
    enabled: dailyBuildEnabled(env),
    verified: Boolean(root),
    rewardsOn: await settingOn(db, REWARDS_SWITCH),
    streak,
    streakSaved: streakSavedByGrace(last, today, grace),
    nextDay: draw.nextDay,
    position: draw.position,
    daysDone: draw.daysDone,
    reached28Today: last?.gdDay === today && levelDaysOf(last) === POT_DAYS && !rows.slice(1).some((r) => levelDaysOf(r) >= POT_DAYS),
    newLevel: bank && last?.gdDay === today ? newLevelAt(last.streak, levelDaysOf(last), bank.pot !== null) : null,
    quest: draw.quest,
    doneToday: last?.gdDay === today,
    todayNaira: nairaFor(nextStreak(last, today, grace), s),
    earnedGd: Number(earnedWei / BigInt(10) ** BigInt(18)),
    bonusesClaimed: root ? (await db.select({ kind: dailyRewards.kind }).from(dailyRewards).where(and(eq(dailyRewards.root, root), ne(dailyRewards.kind, "day")))).map((r) => r.kind).filter((k) => k !== "hackathon_post" && k !== "share_x" && k !== "referral" && k !== "payback") : [],
    followPending: root ? Boolean((await db.select({ id: dailyFollowClaims.id }).from(dailyFollowClaims).where(and(eq(dailyFollowClaims.root, root), eq(dailyFollowClaims.kind, "follow_x"), eq(dailyFollowClaims.status, "pending"))).limit(1))[0]) : false,
    sharePaidToday: root ? Boolean((await db.select({ id: dailyRewards.id }).from(dailyRewards).where(eq(dailyRewards.idempotencyKey, `daily-bonus:share_x:${root}:${today}`)).limit(1))[0]) : false,
    sharePending: root
      ? (await db.select({ createdAt: dailyFollowClaims.createdAt }).from(dailyFollowClaims).where(and(eq(dailyFollowClaims.root, root), eq(dailyFollowClaims.kind, "share_x"), eq(dailyFollowClaims.status, "pending")))).some((c) => gdDayKey(c.createdAt) === today)
      : false,
    shareBonusOn: bonusOn("share_x", env),
    hackathonBonusOn: bonusOn("hackathon_post", env),
    shareApp: root ? await latestLiveDailyApp(db, userId) : null,
    hackathonPaidToday: root ? Boolean((await db.select({ id: dailyRewards.id }).from(dailyRewards).where(eq(dailyRewards.idempotencyKey, `daily-bonus:hackathon_post:${root}:${today}`)).limit(1))[0]) : false,
    cashOutMinNaira: s.cashOutMinNaira,
    window: win ? { opensAt: win.opensAt.toISOString(), closesAt: win.closesAt.toISOString() } : null,
    stipendNaira: s.stipendNaira,
    owedNaira: owed.reduce((sum, r) => sum + r.naira, 0),
    heldBefore: owed.filter((r) => r.error === "held_stipend").length,
    bank,
    bankToday,
    followBonusOn: bonusOn("follow_x", env),
    completed: rows.map((r) => ({ day: r.day, projectId: r.projectId, gdDay: r.gdDay, deployed: r.deployed })),
  };
}

/** How many people have built today, one per verified person (D265). */
export async function builtToday(db: Db, now = new Date()): Promise<number> {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(dailyCompletions).where(eq(dailyCompletions.gdDay, gdDayKey(now)));
  return row?.n ?? 0;
}

// ---------------------------------------------------------------- today's quest (D253)

/**
 * Today's quest for a person: their day number sets the type, and the product is drawn at random from the products
 * they haven't built yet, preferring the type's own kind (apps for Ship, games for Play, NFT apps for Own). Drawn once
 * per person per GoodDollar day and stored, so a refresh or a second device never changes it. A day already started
 * before the draw existed (an unfinished daily project from today) keeps its product, so nobody's started day breaks.
 */
/** The random quest draw (D253) is on unless DAILY_QUESTS=off, which puts back the old one-after-another order. */
export const questsOn = (env: Env = process.env) => (env.DAILY_QUESTS ?? process.env.DAILY_QUESTS)?.trim() !== "off";

/** The quest apps (D265) are in the draw unless DAILY_QUEST_APPS=off, which leaves the first 28 products. Days already drawn keep their app. */
export const questAppsOn = (env: Env = process.env) => env.DAILY_QUEST_APPS?.trim() !== "off";

/** D259: Grow pay waits for friends from `DAILY_GROW_FROM` on. */
const growLive = (today: string) => {
  const from = growSettings().from;
  return !!from && today >= from;
};
const GROW_LINE = "Build today's app, then bring verified friends to your apps. Your G$ for today is paid once they join.";

export async function todaysQuest(db: Db, input: { userId: string; root: string | null; today: string; rows: Array<{ day: number }>; doneToday: boolean; now?: Date; env?: Env }) {
  const doneDays = new Set(input.rows.map((r) => r.day));
  const daysDone = doneDays.size;
  // Building goes on past day 28 (D267). It ends only when there is no app left the person hasn't built.
  const finished = DAILY_BUILDS.every((b) => doneDays.has(b.day));
  const position = finished ? null : daysDone + 1;
  // Not verified yet: day 1's preview, nothing stored.
  if (!input.root) return { nextDay: 1, position: 1, daysDone: 0, quest: null };
  if (finished) return { nextDay: null, position: null, daysDone, quest: null };
  if (input.doneToday) return { nextDay: 0, position, daysDone, quest: null };
  const root = input.root;
  const shape = (row: { questType: string; questId: string; productId: string; position: number }) => {
    const product = dailyBuildById(row.productId);
    const type = row.questType as QuestType;
    // D259: once Grow is on, a Grow day asks for verified friends on top of the day's build, whatever product it draws.
    const grow = type === "grow" && growLive(input.today);
    const fallback = row.questId.startsWith("fallback:");
    // A quest app says what it asks itself (D265). A user or vote target is shown only while something counts it.
    const line = grow ? GROW_LINE : fallback ? fallbackLine(type, product) : (product?.mission ?? QUEST_TYPE_LINE[type]);
    return { nextDay: product?.day ?? null, position: row.position, daysDone, quest: { type, label: QUEST_TYPE_LABEL[type], line, target: grow ? questTarget(type, row.position) : null, productId: row.productId, level: fallback ? null : (product?.level ?? null) } };
  };
  const read = async () => (await db.select().from(dailyDraws).where(and(eq(dailyDraws.root, root), eq(dailyDraws.gdDay, input.today))).limit(1))[0] ?? null;
  const stored = await read();
  // A stored draw whose product was built anyway (on another wallet of the same person) is drawn again.
  if (stored && !doneDays.has(dailyBuildById(stored.productId)?.day ?? -1) && dailyBuildById(stored.productId)) return shape(stored);

  const type = questTypeFor(position!);
  const started = await startedToday(db, input.userId, input.today, doneDays, input.now ?? new Date());
  const drawn = started ? { type, product: started } : drawProduct(DAILY_BUILDS, { root, gdDay: input.today, position: position!, doneDays, questApps: questAppsOn(input.env) });
  if (!drawn) return { nextDay: null, position, daysDone, quest: null };
  const values = { root, gdDay: input.today, position: position!, questType: drawn.type, questId: drawn.product.quest === drawn.type ? drawn.product.id : `fallback:${drawn.product.id}`, productId: drawn.product.id };
  if (stored) await db.update(dailyDraws).set(values).where(eq(dailyDraws.id, stored.id));
  else await db.insert(dailyDraws).values(values).onConflictDoNothing();
  return shape((await read()) ?? values);
}

/** The product of an unfinished daily project the person started today, if any: their day is already under way. */
async function startedToday(db: Db, userId: string, today: string, doneDays: Set<number>, now: Date): Promise<DailyBuild | null> {
  const rows = await db.select({ day: dailySources.day, createdAt: dailySources.createdAt }).from(dailySources).where(and(eq(dailySources.userId, userId), gte(dailySources.createdAt, new Date(now.getTime() - 36 * 3600_000)))).orderBy(desc(dailySources.createdAt)).limit(5);
  const row = rows.find((r) => gdDayKey(r.createdAt) === today && !doneDays.has(r.day));
  return row ? (productForDay(row.day) ?? null) : null;
}

// ---------------------------------------------------------------- start a day

export interface StartDeps {
  readIdentity: (wallet: Address) => Promise<GoodIdentity>;
  /** Rewrites a value code couldn't apply as typed (the cheap model). Absent: such a value stays as the product designed it. */
  model?: ModelClient | null;
  /** The fast type check for edited code. Absent: the real one where this server has it (RUN_CHECK), otherwise none. */
  check?: (files: Record<string, string>) => Promise<{ ran: boolean; issues: Array<{ file: string; message: string }> }>;
  now?: Date;
  env?: Env;
}

export interface StartTimings {
  /** ms per step: choosing the name, the rename and code edits, the AI rewrite, the type check, saving. */
  name: number;
  edits: number;
  /** Of `edits`: writing the ABI modules (D212). */
  modules: number;
  ai: number;
  check: number;
  save: number;
  total: number;
}

const changesKeyOf = (changes: Record<string, string>) =>
  createHash("sha256").update(JSON.stringify(Object.entries(changes).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v).sort())).digest("hex").slice(0, 32);

/** The file paths a daily project's edits may touch: the product's slot files at their renamed paths, never anything under contracts/. */
export function allowedSlotFiles(build: Pick<DailyBuild, "slots">, baseline: Record<string, string>, original: Record<string, string>): string[] {
  const from = manifestContracts(original);
  const to = manifestContracts(baseline);
  const map = from.length === 1 && to.length === 1 && from[0] !== to[0] ? (p: string) => renamePath(p, from[0], to[0]) : (p: string) => p;
  return build.slots.flatMap((s) => s.files).map(map).filter((p) => !isContractFile(p));
}

/**
 * Start today's product: a new mainnet project holding the person's version as version 1. Their changes are applied in
 * code (the name by `rename.ts`, colour and text by `edits.ts`): no AI call, so it takes milliseconds (D206). Only a
 * value code can't apply as typed goes to the cheap model, for that one value, within 20 seconds; on a timeout or a
 * failed check the product keeps its designed value and the day still ships. The server stores a hash of every file
 * under `contracts/` here; the deploy service's review gate is waived only for source that still matches it.
 * The same person starting the same day with the same changes gets the same project back, so a retry never makes a second one.
 */
export async function startDay(db: Db, user: { id: string; wallet: string }, input: { day: number; changes: Record<string, string> }, deps: StartDeps) {
  const t0 = performance.now();
  const env = deps.env ?? process.env;
  const now = deps.now ?? new Date();
  if (!dailyBuildEnabled(env)) throw new DailyError("off", "The 28-day build isn't open yet.");
  // The streak starts only once the person has told us what to call them (D204); the browser asks first, this enforces it.
  const [me] = await db.select({ name: users.displayName }).from(users).where(eq(users.id, user.id)).limit(1);
  if (!me?.name?.trim()) throw new DailyError("name_required", "Tell us what to call you first, then start your day.");
  const root = await verifiedRoot(db, user, deps.readIdentity, now);
  void root;
  const status = await dailyStatus(db, user.id, now, env);
  if (status.doneToday) throw new DailyError("done_today", "You've built today. Come back tomorrow for the next one.");
  if (status.nextDay === null) throw new DailyError("finished", "You've built every app we have. More are coming.");
  if (input.day !== status.nextDay) throw new DailyError("wrong_day", "That isn't today's quest. Go back and open today's build.");
  const build = productForDay(input.day);
  if (!build) throw new DailyError("not_found", "That day isn't ready yet. Check back soon.");

  // Each person's own name for the day, and the contract renamed to match, so nobody ships the same name twice (D202).
  const chosen = await chooseName(db, user.id, build, input.changes[NAME_SLOT]);
  const tName = performance.now();
  const changesKey = changesKeyOf({ ...input.changes, [NAME_SLOT]: chosen.name });

  // A retry of the same day with the same changes picks up the project it already made: one transaction, one project.
  const findAgain = async (q: Db) => {
    const [row] = await q
      .select({ id: projects.id, name: projects.name })
      .from(dailySources)
      .innerJoin(projects, eq(projects.id, dailySources.projectId))
      .where(and(eq(dailySources.userId, user.id), eq(dailySources.day, build.day), eq(dailySources.changesKey, changesKey), eq(projects.status, "draft"), sql`${projects.createdAt} > now() - interval '24 hours'`, sql`not exists (select 1 from ${dailyCompletions} where ${dailyCompletions.projectId} = ${projects.id})`))
      .orderBy(desc(projects.createdAt))
      .limit(1);
    return row ?? null;
  };
  const resume = async (again: { id: string; name: string }) => {
    const files = await loadFiles(db, again.id);
    // A project started before D212 and picked up again gets its ABI modules now (saved files only: no new version, so the day's address is unchanged).
    if (!files["src/contracts/index.ts"]?.includes("export *")) {
      const pristine = assembleProduct(build);
      const from = manifestContracts(pristine)[0];
      const to = manifestContracts(files)[0];
      const modules = await dailyModuleFiles(build, pristine, from && to && from !== to ? { from, to } : null).catch(() => ({}));
      await writeModuleFiles(db, again.id, modules);
    }
    return { projectId: again.id, jobId: null, note: null, name: again.name, slug: chosen.slug, contractName: manifestContracts(files)[0] ?? null, resumed: true, edits: [] as SlotOutcome[], timings: null as StartTimings | null };
  };
  const again = await findAgain(db);
  if (again) return resume(again);

  const pristine = assembleProduct(build);
  const mine = personalise(build, pristine, chosen);
  // The ABI modules the front end imports, as the builder would write them after a compile (D212). No compile here: see contract-modules.ts.
  const tModules0 = performance.now();
  const named = { ...mine.files, ...(await dailyModuleFiles(build, pristine, mine.contract)) };
  const modulesMs = performance.now() - tModules0;
  const applied = applyDeterministic(build, named, mine.slotFiles, input.changes);
  let files = applied.files;
  const outcomes = [...applied.outcomes];
  const tEdits = performance.now();

  // Only what code couldn't apply goes to the AI: values only, never a file, never a contract.
  let note: string | null = null;
  const asks = asksFor(build, applied.needsAi, input.changes);
  let aiMs = 0;
  let pendingUsage: UsageEvent[] = [];
  let aiValues: Record<string, string> = {};
  if (asks.length) {
    const tAi = performance.now();
    if (deps.model) {
      const { values, usage } = await rewriteValues(deps.model, asks);
      aiValues = values;
      for (const ask of asks) {
        const next = values[ask.key] !== undefined ? applyValue(build, files, mine.slotFiles, ask.key, values[ask.key]) : null;
        if (next) {
          files = next;
          outcomes.push({ key: ask.key, how: "ai" });
        } else outcomes.push({ key: ask.key, how: "kept", note: "kept as designed" });
      }
      pendingUsage = usage;
    } else for (const ask of asks) outcomes.push({ key: ask.key, how: "kept", note: "kept as designed" });
    aiMs = performance.now() - tAi;
    if (outcomes.some((o) => o.how === "kept")) note = "One of your changes didn't fit, so that part stays as designed.";
  }

  // The fast check: only when code that runs was edited (text slots or an AI value). A name or a colour can't break types.
  const tCheck0 = performance.now();
  const codeEdited = outcomes.some((o) => o.how !== "kept" && o.key !== "accent");
  if (codeEdited) {
    const check = deps.check ?? (typeCheckMode(env as NodeJS.ProcessEnv) === "off" ? null : (f: Record<string, string>) => typeCheck(f, { timeoutMs: 15_000 }));
    const result = check ? await check(files).catch(() => null) : null;
    if (result?.ran && result.issues.length) {
      // Edited code that doesn't check: ship the name and colour only.
      // The colour as it was applied: what the person typed, or the AI's hex when what they typed wasn't one.
      const colour = outcomes.find((o) => o.key === "accent" && o.how !== "kept");
      const hex = colour?.how === "ai" ? aiValues.accent : input.changes.accent;
      files = colour && hex ? (applyValue(build, named, mine.slotFiles, "accent", hex) ?? named) : named;
      for (const o of outcomes) if (o.key !== "accent" && o.how !== "kept") Object.assign(o, { how: "kept", note: "didn't pass the check" });
      note = "One of your changes didn't pass the check, so that part stays as designed.";
    }
  }
  const tCheck = performance.now();

  // One transaction, serialised per person and day: a double tap waits here and then resumes the first one's project,
  // and a project is never left without its shipped-source row (D206).
  const saved = await db.transaction(async (raw) => {
    const t = raw as unknown as Db;
    await t.execute(sql`select pg_advisory_xact_lock(hashtext(${`daily-start:${user.id}:${build.day}`}))`);
    const raced = await findAgain(t);
    if (raced) return { raced };
    const [created] = await t
      .insert(projects)
      .values({ ownerId: user.id, name: chosen.name, templateId: `${DAILY_TEMPLATE_PREFIX}${build.id}`, chainId: CHAIN_ID, status: "draft" })
      .returning();
    await checkpoint(t, { projectId: created.id, files, summary: `Day ${status.position ?? build.day}: ${chosen.name}, as designed` });
    await t.insert(dailySources).values({ projectId: created.id, userId: user.id, day: build.day, contractHash: contractHash(files), changesKey });
    await t.insert(messages).values({ projectId: created.id, role: "system", content: `Day ${status.position ?? build.day} of the 28-day build: ${chosen.name}. ${build.tagline}`, status: "done" });
    return { project: created };
  });
  if (saved.raced) return resume(saved.raced);
  const project = saved.project!;
  if (pendingUsage.length) await recordAiUsage(db, user.id, project.id, pendingUsage).catch(() => undefined);
  const tEnd = performance.now();

  const timings: StartTimings = { name: Math.round(tName - t0), edits: Math.round(tEdits - tName), modules: Math.round(modulesMs), ai: Math.round(aiMs), check: Math.round(tCheck - tCheck0), save: Math.round(tEnd - tCheck), total: Math.round(tEnd - t0) };
  console.info("[daily-build] start", JSON.stringify({ day: build.day, product: build.id, timings, edits: outcomes.map((o) => `${o.key}:${o.how}`) }));
  return { projectId: project.id, jobId: null, note, name: chosen.name, slug: chosen.slug, contractName: mine.contract?.to ?? null, resumed: false, edits: outcomes, timings: timings as StartTimings | null };
}

/** The cheap model's calls for the values code couldn't apply, as GoodBuild's own cost (program funded), never the person's. */
async function recordAiUsage(db: Db, userId: string, projectId: string, usage: UsageEvent[]) {
  for (const u of usage) await recordUsage(db, { userId, projectId, messageId: null, callId: u.callId || randomUUID(), model: u.model, inputTokens: u.inputTokens, outputTokens: u.outputTokens, cachedInputTokens: u.cachedInputTokens, funding: "platform" });
}

// ---------------------------------------------------------------- prepare the one transaction

export interface PrepareDeps {
  prepareDeploy: (projectId: string, wallet: string) => Promise<DeployPlan>;
  env?: Env;
  /** The products' shared masters (D252). Defaults to the recorded list in masters.json. */
  masters?: Masters;
}

export interface DailyTx {
  to: Address;
  day: number;
  creationCode: Hex;
  salt: Hex;
  predicted: Address | null;
  contractName: string | null;
  plan: DeployPlan | null;
  /** Set when the day creates a pointer to this shared master instead of the whole contract (D252). */
  master?: Address | null;
  /** The gas a pointer day takes at most (POINTER_DAY_GAS), for the fee top-up: its code is too small for the size guess. */
  gasHint?: number;
  /** The whole-contract deploy, kept beside a pointer day so a transaction prepared before a master was listed still counts. */
  full?: { creationCode: Hex; predicted: Address } | null;
}

/**
 * The product's creation code with its constructor arguments. Most contracts take the G$ token (`gd_: ${GOODDOLLAR}`),
 * and every product with an owner, publisher or founder takes that wallet (`${DEPLOYER}`) (D206). GoodBuildDaily
 * deploys the product with CREATE2, so `msg.sender` in its constructor is the daily contract, never the person:
 * the person's wallet has to be an argument. `${DEPLOYER}` is filled with `wallet`, the signed-in session's wallet
 * (never a value from the request), which is also the only account whose `complete` call can deploy this exact code
 * at the predicted address. No other reference is allowed in a one-step product.
 */
export function withConstructorArgs(step: DeployPlan["steps"][number], plan: Pick<DeployPlan, "gooddollar" | "chainId">, wallet: Address): Hex {
  const names = Object.keys(step.args);
  if (!names.length) return step.bytecode;
  for (const v of Object.values(step.args)) for (const { ref } of referencesIn(v)) if (!ref || (ref.kind !== "gooddollar" && ref.kind !== "deployer")) throw new DailyError("bad_product", "This product's contract can't be deployed in one step. Tell support.");
  const args = resolveArgs({ name: step.name, args: step.args, dependsOn: step.dependsOn }, step.abi, { deployed: {}, gooddollar: plan.gooddollar, deployer: getAddress(wallet), chainId: plan.chainId });
  return encodeDeployData({ abi: step.abi, bytecode: step.bytecode, args });
}

export const DEPLOY_FAILED = "We couldn't put today's build on Celo just now. Nothing was sent from your wallet and you haven't been charged. Tap Try again; it picks up where it stopped.";

/**
 * A daily project's edits may change only its slots' non-contract files (D206). If anything else differs from version 1,
 * which GoodBuild wrote, it is put back (as a new version, so nothing is lost) before the day's transaction is made.
 */
export async function dropOutOfScopeEdits(db: Db, projectId: string, build: DailyBuild): Promise<string[]> {
  const [source] = await db.select({ id: dailySources.projectId }).from(dailySources).where(eq(dailySources.projectId, projectId)).limit(1);
  if (!source) return [];
  const [first] = await db.select({ files: versions.files }).from(versions).where(and(eq(versions.projectId, projectId), eq(versions.number, 1))).limit(1);
  if (!first) return [];
  const baseline = first.files as Record<string, string>;
  const current = await loadFiles(db, projectId);
  // src/contracts/ is GoodBuild's own (the ABI modules, and the addresses written into them once the day is counted).
  const platform = Object.keys(current).filter((p) => p.startsWith(PLATFORM_DIR));
  const { files, dropped } = guardEdits(baseline, current, [...allowedSlotFiles(build, baseline, assembleProduct(build)), ...platform]);
  if (dropped.length) await checkpoint(db, { projectId, files, summary: `Put back GoodBuild's version of ${dropped.length} file${dropped.length === 1 ? "" : "s"} outside your highlighted parts` });
  return dropped;
}

/** The person's one transaction for the day: `complete(day, code, salt)`, with the product's compiled contract if it has one. */
export async function prepareDay(db: Db, user: { id: string; wallet: string }, projectId: string, deps: PrepareDeps): Promise<DailyTx> {
  const env = deps.env ?? process.env;
  if (!dailyBuildEnabled(env)) throw new DailyError("off", "The 28-day build isn't open yet.");
  const to = dailyContractAddress(CHAIN_ID, env);
  if (!to) throw new DailyError("no_contract", "The 28-day build isn't set up on Celo yet.");
  const [project] = await db.select().from(projects).where(and(eq(projects.id, projectId), eq(projects.ownerId, user.id))).limit(1);
  const build = productForProject(project?.templateId);
  if (!project || !build) throw new DailyError("not_found", "That build isn't part of the 28-day build.");
  await dropOutOfScopeEdits(db, project.id, build);
  const [current] = await db.select({ v: projects.currentVersion }).from(projects).where(eq(projects.id, project.id)).limit(1);
  const salt = keccak256(toHex(`${project.id}:${current?.v ?? project.currentVersion}`));
  const hasContracts = Boolean(build.contract) || Object.keys(build.files).some((p) => p.startsWith("contracts/") && p.endsWith(".sol"));
  if (!hasContracts) return { to, day: chainDay(build.day), creationCode: "0x", salt, predicted: null, contractName: null, plan: null };
  let plan: DeployPlan;
  try {
    plan = await deps.prepareDeploy(project.id, user.wallet);
  } catch (error) {
    // The real reason goes to the log. The person gets a plain message: nothing was sent from their wallet, and trying again is safe.
    console.warn("[daily-build] prepare failed:", project.id, (error as { code?: string }).code, (error as Error).message);
    throw new DailyError("deploy_failed", DEPLOY_FAILED);
  }
  const roots = plan.steps.filter((s) => !plan.steps.some((o) => o.dependsOn.includes(s.name)) || plan.steps.length === 1);
  const step = plan.steps.length === 1 ? plan.steps[0] : roots.find((s) => s.dependsOn.length === 0);
  if (!step || step.dependsOn.length) throw new DailyError("bad_product", "This product's contract can't be deployed in one step. Tell support.");
  const wallet = getAddress(user.wallet);
  const creationCode = withConstructorArgs(step, plan, wallet);
  const full = { creationCode, predicted: predictDeploy(to, wallet, creationCode, salt) };
  // D252: a pointer to the product's shared master, when there is one and this project's contracts are exactly today's
  // template (renamed for the person). Anything else, an older project included, puts the whole contract on Celo as before.
  const pointer = await pointerDay(db, project, build, step.name, deps.masters);
  if (pointer) {
    const code = pointerDayCode(build.id, pointer, wallet);
    return { to, day: chainDay(build.day), creationCode: code, salt, predicted: predictDeploy(to, wallet, code, salt), contractName: step.name, plan, master: pointer.address, full, gasHint: POINTER_DAY_GAS };
  }
  return { to, day: chainDay(build.day), creationCode, salt, predicted: full.predicted, contractName: step.name, plan, master: null, full: null };
}

/** The master a project's day can point to (D252), or null for a whole-contract deploy. */
async function pointerDay(db: Db, project: { id: string; name: string }, build: DailyBuild, contractName: string, masters?: Masters): Promise<MasterEntry | null> {
  if (!POINTER_SETUP[build.id]) return null;
  const template = assembleProduct(build);
  const master = masterFor(build, CHAIN_ID, template, masters);
  if (!master) return null;
  const files = await loadFiles(db, project.id);
  const mine = personalise(build, template, { name: project.name, contractName }).files;
  return contractHash(mine) === contractHash(files) ? master : null;
}

// ---------------------------------------------------------------- count the day, then pay

export interface CompleteDeps {
  readIdentity: (wallet: Address) => Promise<GoodIdentity>;
  readCompletion: (daily: Address, txHash: Hex) => Promise<Completion | "pending" | null>;
  prepare: (projectId: string) => Promise<DailyTx>;
  now?: Date;
  env?: Env;
}

export async function completeDay(db: Db, user: { id: string; wallet: string }, input: { projectId: string; txHash: Hex }, deps: CompleteDeps) {
  const env = deps.env ?? process.env;
  const now = deps.now ?? new Date();
  if (!dailyBuildEnabled(env)) throw new DailyError("off", "The 28-day build isn't open yet.");
  const daily = dailyContractAddress(CHAIN_ID, env);
  if (!daily) throw new DailyError("no_contract", "The 28-day build isn't set up on Celo yet.");
  const root = await verifiedRoot(db, user, deps.readIdentity, now);
  const [project] = await db.select().from(projects).where(and(eq(projects.id, input.projectId), eq(projects.ownerId, user.id))).limit(1);
  const build = productForProject(project?.templateId);
  if (!project || !build) throw new DailyError("not_found", "That build isn't part of the 28-day build.");

  const done = await deps.readCompletion(daily, input.txHash);
  if (done === "pending" || (done && done.pending)) throw new DailyError("pending", "Your build is still confirming on Celo. One moment.");
  if (!done || done.account.toLowerCase() !== user.wallet.toLowerCase() || done.day !== chainDay(build.day)) throw new DailyError("no_completion", "We couldn't find your build on Celo. Try again.");
  const today = gdDayKey(now);
  if (gdDayKey(done.at) !== today || done.at < gdDayStart(now)) throw new DailyError("wrong_day", "That build was for another day.");

  // A product contract must be exactly the code GoodBuild compiled for this project, at the address CREATE2 gives it.
  // By now the transaction is on Celo, so a failed check must not say "nothing was sent" (that's for prepare).
  const tx = await deps.prepare(project.id).catch((error: unknown) => {
    if (error instanceof DailyError && error.code === "deploy_failed") throw new DailyError("deploy_failed", "Your build is on Celo, but we couldn't check it just now. Tap Try again: nothing more is sent from your wallet.");
    throw error;
  });
  // A day prepared before the product's master was listed deployed the whole contract: count that one as it was made.
  const asPointer = Boolean(tx.master) && done.deployed === tx.predicted;
  if (tx.master && !asPointer && tx.full && done.deployed === tx.full.predicted) Object.assign(tx, { creationCode: tx.full.creationCode, predicted: tx.full.predicted, master: null });
  // A product without a contract is never counted by a transaction that deployed one: numbers past 28 share theirs (D265).
  if (!tx.predicted && done.deployed) throw new DailyError("mismatch", "That transaction belongs to another build.");
  if (tx.predicted && (!done.deployed || done.deployed !== tx.predicted)) throw new DailyError("mismatch", "That transaction didn't deploy this product.");

  const completion = await db.transaction(async (raw) => {
    const t = raw as unknown as Db;
    await t.execute(sql`select pg_advisory_xact_lock(hashtext(${`daily:${root}`}))`);
    const used = await t.select({ id: dailyCompletions.id }).from(dailyCompletions).where(eq(dailyCompletions.txHash, input.txHash.toLowerCase())).limit(1);
    if (used.length) throw new DailyError("tx_used", "That build was already counted.");
    const last = await lastCompletion(t, root);
    if (last?.gdDay === today) throw new DailyError("done_today", "You've built today. Come back tomorrow for the next one.");
    const streak = nextStreak(last, today, graceDays(env));
    const [best] = await t.select({ days: sql<number>`coalesce(max(coalesce(${dailyCompletions.levelDays}, ${dailyCompletions.streak})), 0)::int` }).from(dailyCompletions).where(eq(dailyCompletions.root, root));
    const levelDays = nextLevelDays(last, best.days >= POT_DAYS, today, graceDays(env));
    const [row] = await t
      .insert(dailyCompletions)
      .values({ userId: user.id, root, gdDay: today, day: build.day, projectId: project.id, wallet: user.wallet.toLowerCase(), txHash: input.txHash.toLowerCase(), deployed: done.deployed?.toLowerCase() ?? null, streak, levelDays, finishedAt: done.at })
      .returning();
    let deploymentId: string | null = null;
    if (tx.predicted && tx.plan && tx.contractName) {
      const step = tx.plan.steps.find((s) => s.name === tx.contractName)!;
      const [dep] = await t.insert(deployments).values({
        projectId: project.id,
        userId: user.id,
        version: project.currentVersion,
        runId: tx.plan.runId,
        chainId: CHAIN_ID,
        contractName: step.name,
        address: tx.predicted.toLowerCase(),
        deployer: user.wallet.toLowerCase(),
        txHash: input.txHash.toLowerCase(),
        blockNumber: Number(done.blockNumber),
        // The creation code is the compiled bytecode followed by the encoded constructor arguments (withConstructorArgs).
        // A pointer (D252) has no constructor arguments of its own: it records the master it points to instead.
        constructorArgs: tx.master ? "0x" : `0x${tx.creationCode.slice(step.bytecode.length)}`,
        master: tx.master ? tx.master.toLowerCase() : null,
        compilerVersion: tx.plan.compilerVersion,
        evmVersion: tx.plan.evmVersion,
        sourceHash: tx.plan.sourceHash,
        abi: step.abi as unknown[],
      } as typeof deployments.$inferInsert).returning({ id: deployments.id });
      deploymentId = dep?.id ?? null;
    }
    await t.update(projects).set({ status: "deployed" } as Partial<typeof projects.$inferInsert>).where(eq(projects.id, project.id));
    return { row, deploymentId };
  });
  // The person's own contract address goes into the project's ABI modules, so the preview and any later publish point at it (D212).
  if (tx.predicted) await syncContractModules(db, project.id).catch((error: unknown) => console.warn("[daily-build] address sync failed:", project.id, (error as Error).message));
  // `deploymentId`: the product contract's row, for the source verification that runs after the reply (verifyDailyDeployment).
  return { completion: completion.row, deploymentId: completion.deploymentId, naira: nairaFor(completion.row.streak, dailySettings(env)) };
}

// ---------------------------------------------------------------- recover a day that went on-chain but wasn't counted

export interface RecoverDeps extends CompleteDeps {
  /** The person's `DayCompleted` transactions on the daily contract since a time, newest first. */
  findLogs: (daily: Address, account: Address, since: Date) => Promise<Array<{ txHash: Hex; day: number }>>;
}

export type Recovered = { state: "counted"; done: Awaited<ReturnType<typeof completeDay>> } | { state: "already" | "none" | "pending" };

/** Why a transaction can't be this project's day, which is expected while trying each one against each project. */
const NOT_THIS_ONE: DailyErrorCode[] = ["mismatch", "no_completion", "wrong_day", "deploy_failed", "tx_used", "not_found"];

/**
 * A person sent `GoodBuildDaily.complete` but the day wasn't counted (the page was closed, a node lagged, the server
 * errored): the chain still has the transaction, and it can't be sent again for the same product. Finds today's
 * completions for their wallet, newest first, and counts the first one that matches one of their uncounted daily
 * projects (the CREATE2 address checks it, as in `completeDay`). Idempotent: `completeDay` is keyed by the transaction
 * and by the person's day, so a repeat counts nothing twice. Cheap when there is nothing to recover: it asks the chain
 * only when the person has an uncounted daily project from the last two days.
 */
export async function recoverDay(db: Db, user: { id: string; wallet: string }, deps: RecoverDeps): Promise<Recovered> {
  const env = deps.env ?? process.env;
  const now = deps.now ?? new Date();
  if (!dailyBuildEnabled(env)) throw new DailyError("off", "The 28-day build isn't open yet.");
  const daily = dailyContractAddress(CHAIN_ID, env);
  if (!daily) throw new DailyError("no_contract", "The 28-day build isn't set up on Celo yet.");
  await verifiedRoot(db, user, deps.readIdentity, now);
  if ((await dailyStatus(db, user.id, now, env)).doneToday) return { state: "already" };

  const candidates = (
    await db
      .select({ id: projects.id, templateId: projects.templateId })
      .from(projects)
      .where(and(eq(projects.ownerId, user.id), sql`${projects.templateId} like ${`${DAILY_TEMPLATE_PREFIX}%`}`, gt(projects.createdAt, new Date(now.getTime() - 48 * 3600_000)), sql`not exists (select 1 from ${dailyCompletions} where ${dailyCompletions.projectId} = ${projects.id})`))
      .orderBy(desc(projects.createdAt))
      .limit(6)
  ).flatMap((p) => {
    const build = productForProject(p.templateId);
    return build ? [{ id: p.id, day: chainDay(build.day) }] : [];
  });
  if (!candidates.length) return { state: "none" };

  const days = new Set<number>(candidates.map((c) => c.day));
  const logs = (await deps.findLogs(daily, getAddress(user.wallet), gdDayStart(now))).filter((l) => days.has(l.day)).slice(0, 6);
  let pending = false;
  for (const log of logs) {
    for (const project of candidates.filter((c) => c.day === log.day)) {
      try {
        const done = await completeDay(db, user, { projectId: project.id, txHash: log.txHash }, deps);
        return { state: "counted", done };
      } catch (error) {
        if (!(error instanceof DailyError)) throw error;
        if (error.code === "done_today") return { state: "already" };
        if (error.code === "pending") pending = true;
        else if (!NOT_THIS_ONE.includes(error.code)) throw error;
      }
    }
  }
  return { state: pending ? "pending" : "none" };
}

// ---------------------------------------------------------------- payouts

export interface PayDeps {
  signer: RewardSigner | null;
  chain: RewardChain;
  price: (s: DailySettings) => Promise<number | null>;
  /** Tells the owner when the rewards wallet runs low (D209). Absent in tests that don't care. */
  alert?: SendAlert;
  env?: Env;
  /** The time, for tests. */
  now?: Date;
}

/** After a payout: a cheap look at the rewards wallet, and one throttled message to the owner if it is low. Never throws. */
export async function checkRewardsLow(db: Db, deps: Pick<PayDeps, "signer" | "chain" | "alert" | "env">): Promise<void> {
  if (!deps.signer || !deps.chain.balances || !deps.alert) return;
  try {
    // D261: with a bank, the wallet is meant to run down each day. Its own check asks for exactly what the next bank needs.
    if ((await bankSettings(db))?.startDay) return;
    await checkRewardsWallet(db, deps.signer.address, await deps.chain.balances(deps.signer.address), deps.alert, deps.env ?? process.env);
  } catch (error) {
    console.error("[daily-build] rewards balance check failed:", (error as Error).message);
  }
}

/** Skips that are only a wait: the day is paid in place on a later try (D220). */
export const HELD_REASONS = ["day_cap", "wallet_low"];

/**
 * Skips that are owed as a small flat amount, added to the person's next in-window reward (D258): a day built outside
 * the reward window, and a reward held before the window began (migration 0056). Never paid by the held-payout sweep.
 * Once carried, a row's reason becomes `stipend_paid`.
 */
export const OWED_REASONS = ["outside_window", "held_stipend"];

/**
 * True when the rewards wallet can't cover this payout: the G$ itself, or the CELO for its network fee. A payout
 * signed without the fee's CELO is refused by Celo and holds up every later one (8 Dec 2026, D225), so it waits as
 * `wallet_low` instead and is paid on a later try.
 *
 * D241: payouts already signed but not yet mined still need their own G$ and fee CELO when they land, and the balance
 * the chain reports doesn't count them yet. So the check covers them too: this payout's G$ plus theirs, and one fee
 * per payout including this one. 15 Dec 2026: 24 held payouts went out in a minute after a G$ top-up, and payout 867
 * was signed against CELO the one before it then spent. A balance that can't be read now holds the payout as well.
 */
export async function walletShort(deps: Pick<PayDeps, "signer" | "chain" | "now">, wei: bigint, db?: Db, claim: PayClaim = "other"): Promise<boolean> {
  if (!deps.signer || !deps.chain.balances) return false;
  try {
    // D261: what the reward bank has set aside is never this payout's to spend, unless it is a share of that bank.
    const keep = db ? await setAside(db, claim, deps.now ?? new Date()) : { gdWei: BigInt(0), payouts: 0 };
    const justSent = db ? await justSentWei(db, deps) : BigInt(0);
    const [b, fees, pending] = await Promise.all([deps.chain.balances(deps.signer.address), deps.chain.fees(), db ? unminedPayouts(db, deps) : { count: 0, gdWei: BigInt(0) }]);
    if (b.gdWei < wei + pending.gdWei + justSent + keep.gdWei) return true;
    return b.celoWei < ("maxFeeWei" in pending && pending.maxFeeWei!==undefined ? pending.maxFeeWei : rewardFeeWei(fees)*BigInt(pending.count)) + rewardFeeWei(fees) + fees.maxFeePerGas * TYPICAL_PAYOUT_GAS * BigInt(keep.payouts);
  } catch (error) {
    console.warn("[daily-build] rewards balance unreadable, payout held:", (error as Error).message);
    return true;
  }
}

/**
 * G$ sent in the last few seconds. The public node is several machines, and one can still answer with the balance from
 * before the last payout: on 22 Dec 2026 a ₦400 payout was signed against 1,717 G$ and reverted. So a payout confirmed
 * moments ago is counted as if the balance didn't show it yet. That only ever makes the next one wait a little.
 */
export const BALANCE_LAG_MS = 20_000;
export async function justSentWei(db: Db, deps: Pick<PayDeps, "chain"> & Partial<Pick<PayDeps,"signer">>): Promise<bigint> {
  if(walletOutboxEnabled()){if(!deps.signer)throw Error("Reward wallet address unavailable");return (await walletReservations(db,deps.signer.address)).recentGdWei;}
  if (!deps.chain.minedNonce) return BigInt(0); // test chains answer at once
  const rows = await db.select({ amountWei: dailyRewards.amountWei }).from(dailyRewards).where(and(eq(dailyRewards.status, "confirmed"), gt(dailyRewards.confirmedAt, new Date(Date.now() - BALANCE_LAG_MS))));
  return rows.reduce((sum, r) => sum + BigInt(r.amountWei), BigInt(0));
}

/**
 * Signed payouts the chain hasn't mined: their nonce is at or past the wallet's mined count. Without that count
 * (an older chain adapter), every `signed` row counts, which only ever holds a payout back.
 */
export async function unminedPayouts(db: Db, deps: Pick<PayDeps, "signer" | "chain">): Promise<{ count: number; gdWei: bigint; maxFeeWei?:bigint }> {
  if(walletOutboxEnabled()){if(!deps.signer)throw Error("Reward wallet address unavailable");const r=await walletReservations(db,deps.signer.address);return {count:r.unresolved.length,gdWei:r.gdWei-r.recentGdWei,maxFeeWei:r.celoWei};}
  const mined = deps.signer && deps.chain.minedNonce ? await deps.chain.minedNonce(deps.signer.address) : null;
  const where = mined === null ? eq(dailyRewards.status, "signed") : and(eq(dailyRewards.status, "signed"), gte(dailyRewards.nonce, mined));
  const rows = await db.select({ amountWei: dailyRewards.amountWei }).from(dailyRewards).where(where);
  return { count: rows.length, gdWei: rows.reduce((sum, r) => sum + BigInt(r.amountWei), BigInt(0)) };
}

export type PayResult = { status: "confirmed" | "signed" | "skipped" | "needs_review"; amountGd: number; reason?: string; txHash?: string };

/**
 * Pay one counted day. Idempotent: one row per root per GoodDollar day (`daily-reward:<root>:<day>`). The transfer is
 * signed and saved before it is broadcast, so a retry resends the same transaction and can never pay twice.
 */
export async function payDay(db: Db, completionId: string, deps: PayDeps): Promise<PayResult> {
  const env = deps.env ?? process.env;
  const s = dailySettings(env);
  const [c] = await db.select().from(dailyCompletions).where(eq(dailyCompletions.id, completionId)).limit(1);
  if (!c) throw new DailyError("not_found", "No such completed day.");
  // D261: a day paid from a reward bank has its own rules, decided by the day itself, so older held days keep theirs.
  if (bankOn(await bankSettings(db), c.gdDay) || (await bankFor(db, c.gdDay))) return payBankDay(db, c, deps);
  const key = `daily-reward:${c.root}:${c.gdDay}`;
  const naira = nairaFor(c.streak, s);

  const prepared = await db.transaction(async (raw) => {
    const t = raw as unknown as Db;
    // One lock for every payout: one nonce sequence for the rewards wallet.
    await t.execute(sql`select pg_advisory_xact_lock(hashtext('daily-rewards'))`);
    const [existing] = await t.select().from(dailyRewards).where(eq(dailyRewards.idempotencyKey, key)).limit(1);
    // A day the old day limit skipped (D220) is paid now, in place; any other row stands.
    const retry = existing?.status === "skipped" && (HELD_REASONS.includes(existing.error ?? "") || existing.error === WAITING_FRIENDS) ? existing : null;
    if (existing && !retry) return { row: existing, fresh: false };
    const skip = async (reason: string, ngn = "0", value = naira) => {
      // A retry that still can't pay leaves the row as it was, so the next try finds it again.
      if (retry) return { row: retry, fresh: false, short: reason === "wallet_low" };
      const [row] = await t.insert(dailyRewards).values({ idempotencyKey: key, completionId: c.id, userId: c.userId, root: c.root, gdDay: c.gdDay, wallet: c.wallet, naira: value, amountWei: "0", ngnPerGd: ngn, status: "skipped", error: reason }).returning();
      return { row, fresh: false };
    };
    if (!(await settingOn(t, REWARDS_SWITCH))) return skip("rewards_off");
    if (!deps.signer) return skip("no_rewards_key");
    // D259: a Grow day's G$ waits until the builder has brought enough verified friends. Paid by releaseGrowDays; the
    // reward window below then decides the amount, by when the build landed.
    if ((await growGate(t, c, env)).waits) {
      if (retry) return { row: retry, fresh: false };
      const [row] = await t.insert(dailyRewards).values({ idempotencyKey: key, completionId: c.id, userId: c.userId, root: c.root, gdDay: c.gdDay, wallet: c.wallet, naira, amountWei: "0", ngnPerGd: "0", status: "skipped", error: WAITING_FRIENDS }).returning();
      return { row, fresh: false };
    }
    // D258: a build that finished outside the reward window still counts for the streak, and is owed a small flat
    // amount, added to the next in-window reward. Judged by when the build landed on Celo, not when this runs.
    if (!inRewardWindow(c.gdDay, c.finishedAt ?? c.createdAt, s)) {
      if (retry) {
        const [row] = await t.update(dailyRewards).set({ naira: s.stipendNaira, error: "outside_window" }).where(eq(dailyRewards.id, retry.id)).returning();
        return { row, fresh: false };
      }
      return skip("outside_window", "0", s.stipendNaira);
    }
    const price = await deps.price(s);
    if (!price) return skip("no_price");
    // What earlier days are owed (D258), oldest first, up to the most one payout carries. No UBI comes off these.
    const owedRows = await t
      .select({ id: dailyRewards.id, naira: dailyRewards.naira })
      .from(dailyRewards)
      .where(and(eq(dailyRewards.root, c.root), eq(dailyRewards.kind, "day"), eq(dailyRewards.status, "skipped"), inArray(dailyRewards.error, OWED_REASONS), ne(dailyRewards.idempotencyKey, key)))
      .orderBy(dailyRewards.createdAt);
    const carried: string[] = [];
    let owedNaira = 0;
    for (const r of owedRows) {
      if (owedNaira + r.naira > s.stipendMaxNaira) break;
      owedNaira += r.naira;
      carried.push(r.id);
    }
    const gd = topUpGd(naira, price, s) + (owedNaira > 0 ? Math.round(owedNaira / price) : 0);
    if (gd <= 0) return skip("covered_by_ubi", String(price));
    // No day limit over everyone (D220). A wallet that can't cover this waits instead of sending a transfer that
    // would fail on chain, and the owner hears about it on Telegram (checkRewardsLow).
    const wei = BigInt(gd) * BigInt(10) ** BigInt(18);
    if (await walletShort(deps, wei, t, "held")) return skip("wallet_low", String(price));
    // The nonce: after anything this wallet already signed, and never below what the chain has seen.
    const {nonce,rawTx}=await prepareDailyTransfer(t,{key,source:"day",recipient:getAddress(c.wallet),amountWei:wei,claim:"held",now:deps.now??new Date()},{signer:deps.signer,chain:deps.chain});
    const values = { naira: naira + owedNaira, amountWei: wei.toString(), ngnPerGd: String(price), status: "signed", nonce, rawTx, error: null };
    // Carried in this same locked transaction, only now that the payout is signed: a held retry never uses them up.
    if (carried.length) await t.update(dailyRewards).set({ error: "stipend_paid" }).where(inArray(dailyRewards.id, carried));
    const [row] = retry
      ? await t.update(dailyRewards).set(values).where(eq(dailyRewards.id, retry.id)).returning()
      : await t.insert(dailyRewards).values({ idempotencyKey: key, completionId: c.id, userId: c.userId, root: c.root, gdDay: c.gdDay, wallet: c.wallet, ...values }).returning();
    return { row, fresh: true };
  });

  const row = prepared.row;
  const amountGd = Number(BigInt(row.amountWei) / BigInt(10) ** BigInt(18));
  if (row.status === "skipped") {
    // A held retry keeps its own reason (e.g. waiting_friends, D259), but a short wallet still alerts the owner.
    if (row.error === "wallet_low" || ("short" in prepared && prepared.short)) await checkRewardsLow(db, deps);
    return { status: "skipped", amountGd: 0, reason: row.error ?? undefined };
  }
  if (row.status === "confirmed") return { status: "confirmed", amountGd, txHash: row.txHash ?? undefined };
  if (row.status === "needs_review") return { status: "needs_review", amountGd };
  const sent = await sendSigned(db, row.id, deps);
  await checkRewardsLow(db, deps);
  return sent;
}

/**
 * One counted day on a bank day (D261). Built in time: a row that waits for the split, which fixes its G$ (bank.ts).
 * Built outside the window: the streak counts and nothing is owed. Once a row's amount is fixed this sends exactly that,
 * once: the same key, lock and signed-before-sent rule as every payout.
 */
async function payBankDay(db: Db, c: typeof dailyCompletions.$inferSelect, deps: PayDeps): Promise<PayResult> {
  const env = deps.env ?? process.env;
  const s = dailySettings(env);
  const key = `daily-reward:${c.root}:${c.gdDay}`;
  const row = await db.transaction(async (raw) => {
    const t = raw as unknown as Db;
    await t.execute(sql`select pg_advisory_xact_lock(hashtext('daily-rewards'))`);
    const [found] = await t.select().from(dailyRewards).where(eq(dailyRewards.idempotencyKey, key)).limit(1);
    let row = found;
    if (!row) {
      const bank = await bankFor(t, c.gdDay);
      const split = bank?.state === "split" ? bank : null;
      const waits = (await growGate(t, c, env)).waits;
      const share = split ? bankShare(split, levelDaysOf(c), s) : null;
      const fixed = share !== null && share.gd > 0;
      const error = !builtInTime(c, s) ? BANK_CLOSED : split && !fixed ? BANK_EMPTY : waits ? WAITING_FRIENDS : split ? BANK_LATE : BANK_PENDING;
      const owed = fixed && error !== BANK_CLOSED;
      [row] = await t
        .insert(dailyRewards)
        .values({ idempotencyKey: key, completionId: c.id, userId: c.userId, root: c.root, gdDay: c.gdDay, wallet: c.wallet, naira: owed ? share.naira : 0, amountWei: owed ? gdWei(share.gd).toString() : "0", ngnPerGd: owed ? (split?.ngnPerGd ?? "0") : "0", status: "skipped", error })
        .returning();
    }
    if (row.status !== "skipped") return row;
    if (row.error === WAITING_FRIENDS) {
      if ((await growGate(t, c, env)).waits) return row;
      // The friends came before the split: it is an ordinary share now.
      if (BigInt(row.amountWei) === BigInt(0)) return (await t.update(dailyRewards).set({ error: BANK_PENDING }).where(eq(dailyRewards.id, row.id)).returning())[0];
    } else if (row.error !== BANK_SHARE && row.error !== BANK_LATE) return row;
    const wei = BigInt(row.amountWei);
    if (wei <= BigInt(0) || !deps.signer || !(await settingOn(t, REWARDS_SWITCH))) return row;
    if (await walletShort(deps, wei, t, row.error === BANK_LATE ? "held" : "bank")) return row;
    const {nonce,rawTx}=await prepareDailyTransfer(t,{key,source:"day",recipient:getAddress(c.wallet),amountWei:wei,claim:row.error===BANK_LATE?"held":"bank",now:deps.now??new Date()},{signer:deps.signer,chain:deps.chain});
    return (await t.update(dailyRewards).set({ status: "signed", nonce, rawTx, error: null }).where(eq(dailyRewards.id, row.id)).returning())[0];
  });
  const amountGd = Number(BigInt(row.amountWei) / BigInt(10) ** BigInt(18));
  if (row.status === "skipped") return { status: "skipped", amountGd: 0, reason: row.error ?? undefined };
  if (row.status === "signed") return sendSigned(db, row.id, deps);
  return { status: row.status === "confirmed" ? "confirmed" : "needs_review", amountGd, txHash: row.txHash ?? undefined };
}

/** D259: pay this builder's Grow days that were waiting for friends, now that they may have enough. Never throws. */
export async function releaseGrowDays(db: Db, userId: string, deps: PayDeps): Promise<PayResult[]> {
  const rows = await db
    .select({ completionId: dailyRewards.completionId })
    .from(dailyRewards)
    .where(and(eq(dailyRewards.userId, userId), eq(dailyRewards.kind, "day"), eq(dailyRewards.status, "skipped"), eq(dailyRewards.error, WAITING_FRIENDS)))
    .orderBy(dailyRewards.createdAt);
  const results: PayResult[] = [];
  for (const r of rows) {
    if (!r.completionId) continue;
    try {
      results.push(await payDay(db, r.completionId, deps));
    } catch (error) {
      console.error("[daily-build] grow release failed", (error as Error).message);
    }
  }
  return results;
}

/** Pay this person's days that waited on the old day limit or an empty wallet (D220). `payDay` pays the row in place. */
export async function repayCapSkipped(db: Db, userId: string, deps: PayDeps): Promise<PayResult[]> {
  const rows = await db
    .select({ completionId: dailyRewards.completionId })
    .from(dailyRewards)
    .where(and(eq(dailyRewards.userId, userId), eq(dailyRewards.kind, "day"), eq(dailyRewards.status, "skipped"), inArray(dailyRewards.error, HELD_REASONS)));
  const results: PayResult[] = [];
  for (const r of rows) if (r.completionId) results.push(await payDay(db, r.completionId, deps));
  return results;
}

/**
 * Pay everyone's held days, oldest first, without waiting for each person to come back (D232). Run on a timer by the
 * web server, the only process with the rewards key. Stops at the first payout that doesn't land on chain (the wallet
 * is still short, or a transfer is slow), so a short wallet costs one balance read per run and never a stranded nonce.
 */
export async function repayAllHeld(db: Db, deps: PayDeps, opts: { limit?: number } = {}): Promise<{ paid: number; stopped: string | null }> {
  if (!deps.signer) return { paid: 0, stopped: "no_rewards_key" };
  const rows = await db
    .select({ completionId: dailyRewards.completionId })
    .from(dailyRewards)
    .where(and(eq(dailyRewards.kind, "day"), eq(dailyRewards.status, "skipped"), inArray(dailyRewards.error, [...HELD_REASONS, BANK_LATE])))
    .orderBy(dailyRewards.createdAt)
    .limit(opts.limit ?? 100);
  let paid = 0;
  for (const r of rows) {
    if (!r.completionId) continue;
    const result = await payDay(db, r.completionId, deps);
    if (result.status !== "confirmed") return { paid, stopped: result.reason ?? result.status };
    paid++;
  }
  return { paid, stopped: null };
}

/** Broadcast (or re-broadcast) a saved payout and record what the chain says. */
export async function sendSigned(db: Db, rewardId: string, deps: Pick<PayDeps, "chain">): Promise<PayResult> {
  const [row] = await db.select().from(dailyRewards).where(eq(dailyRewards.id, rewardId)).limit(1);
  if (!row?.rawTx) throw new DailyError("not_found", "No signed payout.");
  const amountGd = Number(BigInt(row.amountWei) / BigInt(10) ** BigInt(18));
  if(walletOutboxEnabled()){
    const sent=await dispatchWalletIntent(db,row.idempotencyKey,deps.chain);
    return {status:sent.status==="confirmed"?"confirmed":sent.status==="review"?"needs_review":"signed",amountGd,txHash:sent.hash};
  }
  let hash = row.txHash as Hex | null;
  try {
    hash = await deps.chain.broadcast(row.rawTx as Hex);
  } catch (error) {
    // "already known" / "nonce too low" after a crash: the same signed transaction is already out there.
    if (!hash) hash = keccak256(row.rawTx as Hex);
    console.warn("[daily-build] payout broadcast:", (error as Error).message);
  }
  await db.update(dailyRewards).set({ txHash: hash }).where(eq(dailyRewards.id, row.id));
  for (let i = 0; i < 20; i++) {
    const status = await deps.chain.status(hash!);
    if (status === "success") {
      await db.update(dailyRewards).set({ status: "confirmed", confirmedAt: new Date() }).where(eq(dailyRewards.id, row.id));
      return { status: "confirmed", amountGd, txHash: hash! };
    }
    if (status === "reverted") {
      await db.update(dailyRewards).set({ status: "needs_review", error: "reverted" }).where(eq(dailyRewards.id, row.id));
      return { status: "needs_review", amountGd, txHash: hash! };
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return { status: "signed", amountGd, txHash: hash! };
}

export { DAILY_ABI };
