import "server-only";

import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getAddress, keccak256, toHex, type Address, type Hex } from "viem";

import { GOODDOLLAR_MAINNET } from "@/config/gooddollar";
import { checkpoint } from "@/server/agent/store";
import { DAILY_BUILDS, dailyBuildById } from "@/server/agent/daily-builds";
import type { DailyBuild } from "@/server/agent/daily-builds/types";
import { templateById, templateFiles } from "@/server/agent/contract-templates";
import { kitById, withKit } from "@/server/agent/kits/index";
import { starterFiles } from "@/server/agent/template";
import { gdDayKey, gdDayStart, type GoodIdentity } from "@/server/credits/free-grants";
import type { Db } from "@/server/db/client";
import { appSettings } from "@/server/db/settings-schema";
import { dailyCompletions, dailyRewards } from "@/server/db/daily-build-schema";
import { deployments } from "@/server/db/deploy-schema";
import { messages, projects, users } from "@/server/db/schema";
import type { DeployPlan } from "@/server/deploy/service";

import { NAME_SLOT } from "./names";
import { chooseName } from "./naming";
import { personalise } from "./rename";
import { DAILY_ABI, dailyContractAddress, predictDeploy, type Completion } from "./contract";
import { signGdTransfer, type RewardChain, type RewardSigner } from "./payout";
import { dailyBuildEnabled, dailySettings, liveStreak, nairaFor, nextProductDay, nextStreak, topUpGd, type DailySettings } from "./rules";

/**
 * The 28-day build (D196, D197). The chain decides: a day counts only after the person's own `GoodBuildDaily.complete`
 * transaction is read from Celo, and a reward is paid only for a counted day. Off unless DAILY_BUILD=on; payouts have
 * their own switch, the `daily_rewards` app setting, which is off until set to "on".
 */

type Env = Record<string, string | undefined>;
export const CHAIN_ID = 42220;
export const DAILY_TEMPLATE_PREFIX = "daily:";
export const REWARDS_SWITCH = "daily_rewards";

export type DailyErrorCode = "off" | "not_verified" | "expired" | "not_found" | "wrong_day" | "done_today" | "finished" | "no_contract" | "bad_product" | "pending" | "no_completion" | "tx_used" | "mismatch";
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

/** The words the builder gets when a person changed some highlighted parts: what to change, and the only files it may touch. */
export function changePrompt(build: DailyBuild, changes: Record<string, string>, slotFiles: Record<string, string> = {}, name = build.name): string | null {
  // The name is applied in code before the first version is saved (D202), so it never needs the builder.
  const changed = build.slots.filter((s) => s.key !== NAME_SLOT && typeof changes[s.key] === "string" && changes[s.key].trim() && changes[s.key].trim() !== s.default);
  if (!changed.length) return null;
  const files = [...new Set(changed.flatMap((s) => s.files.map((f) => slotFiles[f] ?? f)))];
  return [
    `This is "${name}", day ${build.day} of GoodBuild's 28-day build. The product is finished and tested: keep everything else exactly as it is.`,
    `Make only these changes, editing only ${files.join(", ")}:`,
    ...changed.map((s) => `- ${s.label}: "${changes[s.key].trim().slice(0, 200)}". ${s.prompt}`),
  ].join("\n");
}

async function settingOn(db: Db, key: string): Promise<boolean> {
  try {
    const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, key)).limit(1);
    return row?.value === "on";
  } catch {
    return false;
  }
}

async function verifiedRoot(db: Db, user: { id: string; wallet: string }, readIdentity: (w: Address) => Promise<GoodIdentity>, now: Date): Promise<string> {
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

export interface DailyStatus {
  enabled: boolean;
  verified: boolean;
  rewardsOn: boolean;
  streak: number;
  /** The product to build next (1-28), or null after day 28. */
  nextDay: number | null;
  doneToday: boolean;
  /** Naira the next day is worth. */
  todayNaira: number;
  /** G$ paid so far, in whole G$. */
  earnedGd: number;
  cashOutMinNaira: number;
  completed: Array<{ day: number; projectId: string | null; gdDay: string; deployed: string | null }>;
}

export async function dailyStatus(db: Db, userId: string, now = new Date(), env: Env = process.env): Promise<DailyStatus> {
  const s = dailySettings(env);
  const [u] = await db.select({ root: users.goodidRoot }).from(users).where(eq(users.id, userId)).limit(1);
  const root = u?.root?.toLowerCase() ?? null;
  const today = gdDayKey(now);
  const rows = root ? await db.select().from(dailyCompletions).where(eq(dailyCompletions.root, root)).orderBy(desc(dailyCompletions.createdAt)) : [];
  const last = rows[0] ?? null;
  const streak = liveStreak(last, today);
  const paid = root ? await db.select({ wei: dailyRewards.amountWei }).from(dailyRewards).where(and(eq(dailyRewards.root, root), eq(dailyRewards.status, "confirmed"))) : [];
  const earnedWei = paid.reduce((sum, r) => sum + BigInt(r.wei), BigInt(0));
  return {
    enabled: dailyBuildEnabled(env),
    verified: Boolean(root),
    rewardsOn: await settingOn(db, REWARDS_SWITCH),
    streak,
    nextDay: nextProductDay(last ? Math.max(...rows.map((r) => r.day)) : null),
    doneToday: last?.gdDay === today,
    todayNaira: nairaFor(nextStreak(last, today), s),
    earnedGd: Number(earnedWei / BigInt(10) ** BigInt(18)),
    cashOutMinNaira: s.cashOutMinNaira,
    completed: rows.map((r) => ({ day: r.day, projectId: r.projectId, gdDay: r.gdDay, deployed: r.deployed })),
  };
}

// ---------------------------------------------------------------- start a day

export interface StartDeps {
  readIdentity: (wallet: Address) => Promise<GoodIdentity>;
  /** Queues the builder's turn for the changed parts (the normal turn pipeline). */
  startEdit?: (projectId: string, prompt: string) => Promise<{ jobId: string } | { refused: string }>;
  now?: Date;
  env?: Env;
}

/**
 * Start today's product: a new mainnet project holding the finished product as version 1. If the person changed any
 * highlighted part, the builder's turn edits only those parts' files; if that turn fails, version 1 is still the
 * project, so the day can be shipped unedited.
 */
export async function startDay(db: Db, user: { id: string; wallet: string }, input: { day: number; changes: Record<string, string> }, deps: StartDeps) {
  const env = deps.env ?? process.env;
  const now = deps.now ?? new Date();
  if (!dailyBuildEnabled(env)) throw new DailyError("off", "The 28-day build isn't open yet.");
  const root = await verifiedRoot(db, user, deps.readIdentity, now);
  void root;
  const status = await dailyStatus(db, user.id, now, env);
  if (status.doneToday) throw new DailyError("done_today", "You've built today. Come back tomorrow for the next one.");
  if (status.nextDay === null) throw new DailyError("finished", "You've finished all 28 days.");
  if (input.day !== status.nextDay) throw new DailyError("wrong_day", `Your next build is day ${status.nextDay}.`);
  const build = productForDay(input.day);
  if (!build) throw new DailyError("not_found", "That day isn't ready yet. Check back soon.");

  // Each person's own name for the day, and the contract renamed to match, so nobody ships the same name twice (D202).
  const chosen = await chooseName(db, user.id, build, input.changes[NAME_SLOT]);
  const mine = personalise(build, assembleProduct(build), chosen);

  const [project] = await db
    .insert(projects)
    .values({ ownerId: user.id, name: chosen.name, templateId: `${DAILY_TEMPLATE_PREFIX}${build.id}`, chainId: CHAIN_ID, status: "draft" })
    .returning();
  await checkpoint(db, { projectId: project.id, files: mine.files, summary: `Day ${build.day}: ${chosen.name}, as designed` });
  await db.insert(messages).values({ projectId: project.id, role: "system", content: `Day ${build.day} of the 28-day build: ${chosen.name}. ${build.tagline}`, status: "done" });

  const prompt = changePrompt(build, input.changes, mine.slotFiles, chosen.name);
  let jobId: string | null = null;
  let note: string | null = null;
  if (prompt && deps.startEdit) {
    const r = await deps.startEdit(project.id, prompt);
    if ("jobId" in r) jobId = r.jobId;
    else note = r.refused;
  }
  return { projectId: project.id, jobId, note, name: chosen.name, slug: chosen.slug, contractName: mine.contract?.to ?? null };
}

// ---------------------------------------------------------------- prepare the one transaction

export interface PrepareDeps {
  prepareDeploy: (projectId: string, wallet: string) => Promise<DeployPlan>;
  env?: Env;
}

export interface DailyTx {
  to: Address;
  day: number;
  creationCode: Hex;
  salt: Hex;
  predicted: Address | null;
  contractName: string | null;
  plan: DeployPlan | null;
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
  const salt = keccak256(toHex(`${project.id}:${project.currentVersion}`));
  const hasContracts = Boolean(build.contract) || Object.keys(build.files).some((p) => p.startsWith("contracts/") && p.endsWith(".sol"));
  if (!hasContracts) return { to, day: build.day, creationCode: "0x", salt, predicted: null, contractName: null, plan: null };
  const plan = await deps.prepareDeploy(project.id, user.wallet);
  const roots = plan.steps.filter((s) => !plan.steps.some((o) => o.dependsOn.includes(s.name)) || plan.steps.length === 1);
  const step = plan.steps.length === 1 ? plan.steps[0] : roots.find((s) => s.dependsOn.length === 0 && Object.keys(s.args).length === 0);
  if (!step || Object.keys(step.args).length) throw new DailyError("bad_product", "This product's contract can't be deployed in one step. Tell support.");
  const creationCode = step.bytecode;
  return { to, day: build.day, creationCode, salt, predicted: predictDeploy(to, getAddress(user.wallet), creationCode, salt), contractName: step.name, plan };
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
  if (!done || done.account.toLowerCase() !== user.wallet.toLowerCase() || done.day !== build.day) throw new DailyError("no_completion", "We couldn't find your build on Celo. Try again.");
  const today = gdDayKey(now);
  if (gdDayKey(done.at) !== today || done.at < gdDayStart(now)) throw new DailyError("wrong_day", "That build was for another day.");

  // A product contract must be exactly the code GoodBuild compiled for this project, at the address CREATE2 gives it.
  const tx = await deps.prepare(project.id);
  if (tx.predicted && (!done.deployed || done.deployed !== tx.predicted)) throw new DailyError("mismatch", "That transaction didn't deploy this product.");

  const completion = await db.transaction(async (raw) => {
    const t = raw as unknown as Db;
    await t.execute(sql`select pg_advisory_xact_lock(hashtext(${`daily:${root}`}))`);
    const used = await t.select({ id: dailyCompletions.id }).from(dailyCompletions).where(eq(dailyCompletions.txHash, input.txHash.toLowerCase())).limit(1);
    if (used.length) throw new DailyError("tx_used", "That build was already counted.");
    const last = await lastCompletion(t, root);
    if (last?.gdDay === today) throw new DailyError("done_today", "You've built today. Come back tomorrow for the next one.");
    const streak = nextStreak(last, today);
    const [row] = await t
      .insert(dailyCompletions)
      .values({ userId: user.id, root, gdDay: today, day: build.day, projectId: project.id, wallet: user.wallet.toLowerCase(), txHash: input.txHash.toLowerCase(), deployed: done.deployed?.toLowerCase() ?? null, streak })
      .returning();
    if (tx.predicted && tx.plan && tx.contractName) {
      const step = tx.plan.steps.find((s) => s.name === tx.contractName)!;
      await t.insert(deployments).values({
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
        compilerVersion: tx.plan.compilerVersion,
        evmVersion: tx.plan.evmVersion,
        sourceHash: tx.plan.sourceHash,
        abi: step.abi as unknown[],
      } as typeof deployments.$inferInsert);
    }
    await t.update(projects).set({ status: "deployed" } as Partial<typeof projects.$inferInsert>).where(eq(projects.id, project.id));
    return row;
  });
  return { completion, naira: nairaFor(completion.streak, dailySettings(env)) };
}

// ---------------------------------------------------------------- payouts

export interface PayDeps {
  signer: RewardSigner | null;
  chain: RewardChain;
  price: (s: DailySettings) => Promise<number | null>;
  env?: Env;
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
  const key = `daily-reward:${c.root}:${c.gdDay}`;
  const naira = nairaFor(c.streak, s);

  const prepared = await db.transaction(async (raw) => {
    const t = raw as unknown as Db;
    // One lock for every payout: one nonce sequence for the rewards wallet, and the day cap is counted exactly.
    await t.execute(sql`select pg_advisory_xact_lock(hashtext('daily-rewards'))`);
    const [existing] = await t.select().from(dailyRewards).where(eq(dailyRewards.idempotencyKey, key)).limit(1);
    if (existing) return { row: existing, fresh: false };
    const skip = async (reason: string, ngn = "0") => {
      const [row] = await t.insert(dailyRewards).values({ idempotencyKey: key, completionId: c.id, userId: c.userId, root: c.root, gdDay: c.gdDay, wallet: c.wallet, naira, amountWei: "0", ngnPerGd: ngn, status: "skipped", error: reason }).returning();
      return { row, fresh: false };
    };
    if (!(await settingOn(t, REWARDS_SWITCH))) return skip("rewards_off");
    if (!deps.signer) return skip("no_rewards_key");
    const price = await deps.price(s);
    if (!price) return skip("no_price");
    const gd = topUpGd(naira, price, s);
    if (gd <= 0) return skip("covered_by_ubi", String(price));
    const sent = await t.select({ wei: dailyRewards.amountWei }).from(dailyRewards).where(and(eq(dailyRewards.gdDay, c.gdDay), inArray(dailyRewards.status, ["claimed", "signed", "confirmed", "needs_review"])));
    const wei = BigInt(gd) * BigInt(10) ** BigInt(18);
    const dayTotal = sent.reduce((sum, r) => sum + BigInt(r.wei), BigInt(0));
    if (dayTotal + wei > BigInt(s.dayCapGd) * BigInt(10) ** BigInt(18)) return skip("day_cap", String(price));
    // The nonce: after anything this wallet already signed, and never below what the chain has seen.
    const [maxRow] = await t.select({ n: sql<number | null>`max(${dailyRewards.nonce})` }).from(dailyRewards);
    const nonce = Math.max(await deps.chain.pendingNonce(deps.signer.address), (maxRow?.n ?? -1) + 1);
    const rawTx = await signGdTransfer(deps.signer, deps.chain, { token: GOODDOLLAR_MAINNET, to: getAddress(c.wallet), amountWei: wei, nonce });
    const [row] = await t.insert(dailyRewards).values({ idempotencyKey: key, completionId: c.id, userId: c.userId, root: c.root, gdDay: c.gdDay, wallet: c.wallet, naira, amountWei: wei.toString(), ngnPerGd: String(price), status: "signed", nonce, rawTx }).returning();
    return { row, fresh: true };
  });

  const row = prepared.row;
  const amountGd = Number(BigInt(row.amountWei) / BigInt(10) ** BigInt(18));
  if (row.status === "skipped") return { status: "skipped", amountGd: 0, reason: row.error ?? undefined };
  if (row.status === "confirmed") return { status: "confirmed", amountGd, txHash: row.txHash ?? undefined };
  if (row.status === "needs_review") return { status: "needs_review", amountGd };
  return sendSigned(db, row.id, deps);
}

/** Broadcast (or re-broadcast) a saved payout and record what the chain says. */
export async function sendSigned(db: Db, rewardId: string, deps: Pick<PayDeps, "chain">): Promise<PayResult> {
  const [row] = await db.select().from(dailyRewards).where(eq(dailyRewards.id, rewardId)).limit(1);
  if (!row?.rawTx) throw new DailyError("not_found", "No signed payout.");
  const amountGd = Number(BigInt(row.amountWei) / BigInt(10) ** BigInt(18));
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
