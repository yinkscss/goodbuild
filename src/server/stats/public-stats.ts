import "server-only";

import { and, count, countDistinct, desc, eq, gte, isNotNull, isNull, max, sql } from "drizzle-orm";

import { CELO_MAINNET_ID } from "@/config/gooddollar";
import type { Db } from "@/server/db/client";
import { dailyCompletions } from "@/server/db/daily-build-schema";
import { contractActivity, contractUpgrades, deployments } from "@/server/db/deploy-schema";
import { onchainCreditEvents } from "@/server/db/onchain-credits-schema";
import { publications } from "@/server/db/publish-schema";
import { projects, turnJobs, users } from "@/server/db/schema";

/**
 * The public numbers behind /stats and /stats.json (D91). Counts only: no wallets, emails, user ids or
 * money amounts (owner's call, 11 Nov 2026). On-chain figures are Celo mainnet only, so every one of
 * them can be checked on Celoscan from the addresses and transaction hashes listed here.
 */
export interface PublicStats {
  generatedAt: string;
  /** `signedIn*` comes from `users.last_seen_at`, which only moves at sign-in. */
  users: { total: number; newLast7Days: number; newLast30Days: number; signedInLast7Days: number; signedInLast30Days: number; goodIdVerified: number };
  /** Sign-ups per week, oldest first, always `SIGNUP_WEEKS` long (weeks start Monday, UTC). */
  signupsByWeek: Array<{ weekStart: string; signups: number }>;
  /** Finished build turns (planning turns are left out); `buildsFailed` ended in an error. */
  builds: { projects: number; buildsFinished: number; buildsFailed: number };
  /** People (not projects) at each step, so the drop between steps reads directly (D213). */
  funnel: { signedUp: number; startedProject: number; finishedBuild: number; deployed: number; liveApp: number };
  /**
   * Did people come back (D213)? "Active" is starting a build or plan, deploying a contract, or finishing a
   * 28-day day. `cameBack` counts people active again 7 or more days after they signed up, among those who
   * signed up at least 7 days ago (`eligible`). A cohort is `complete` once its whole week is 7+ days old.
   */
  retention: {
    eligible: number;
    cameBack: number;
    cohorts: Array<{ weekStart: string; signups: number; cameBack: number; complete: boolean }>;
  };
  apps: { live: number };
  mainnet: {
    chainId: number;
    contracts: number;
    contractsSourceChecked: number;
    transactions: { total: number; deploys: number; upgrades: number; creditPurchases: number };
    /**
     * Use of the apps' own contracts, read from Celoscan (D213): successful transactions sent straight to them,
     * not counting each deploy. `byOthers` leaves out the wallet that deployed the contract. `wallets` is summed
     * per contract, so one wallet using two apps counts twice. Null until the first read.
     */
    appUsage: {
      contractsChecked: number;
      transactions: number;
      byOthers: { transactions: number; wallets: number; contractsUsed: number };
      atLeast: boolean;
      checkedAt: string;
    } | null;
  };
  /** Newest first. Every mainnet contract, capped at `CONTRACT_LIST_LIMIT`. */
  contracts: Array<{ name: string; address: string; txHash: string; sourceChecked: boolean; deployedAt: string; usedByOthers: number | null }>;
  /** Newest first. Every live app, no cap (no unpublished apps, no takedowns). */
  liveApps: Array<{ name: string; slug: string; publishedAt: string }>;
  /** The on-chain activity registry (D156), once deployed and switched on. Null until REGISTRY_ADDRESS is set. */
  registry: { chainId: number; address: string } | null;
}

export const SIGNUP_WEEKS = 12;
export const CONTRACT_LIST_LIMIT = 1000;

const DAY = 86_400_000;

/** Monday 00:00 UTC of the week holding `d`. */
export function weekStartUtc(d: Date): Date {
  const day = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day));
}

const n = (rows: Array<{ n: number | string | null }>) => Number(rows[0]?.n ?? 0);

export async function loadPublicStats(db: Db, now = new Date()): Promise<PublicStats> {
  const since7 = new Date(now.getTime() - 7 * DAY);
  const since30 = new Date(now.getTime() - 30 * DAY);
  const firstWeek = new Date(weekStartUtc(now).getTime() - (SIGNUP_WEEKS - 1) * 7 * DAY);
  const live = and(isNull(publications.unpublishedAt), isNull(publications.disabledAt));
  const mainnetDeploys = eq(deployments.chainId, CELO_MAINNET_ID);

  const [
    usersTotal,
    new7,
    new30,
    active7,
    active30,
    verified,
    signupRows,
    projectCount,
    buildsDone,
    liveCount,
    contractCount,
    checkedCount,
    deployTxs,
    upgradeRows,
    creditTxs,
    contractRows,
    appRows,
  ] = await Promise.all([
    db.select({ n: count() }).from(users),
    db.select({ n: count() }).from(users).where(gte(users.createdAt, since7)),
    db.select({ n: count() }).from(users).where(gte(users.createdAt, since30)),
    db.select({ n: count() }).from(users).where(gte(users.lastSeenAt, since7)),
    db.select({ n: count() }).from(users).where(gte(users.lastSeenAt, since30)),
    db.select({ n: count() }).from(users).where(isNotNull(users.verifiedAt)),
    db
      .select({ createdAt: users.createdAt })
      .from(users)
      .where(gte(users.createdAt, firstWeek)),
    db.select({ n: count() }).from(projects),
    db.select({ n: count() }).from(turnJobs).where(and(eq(turnJobs.status, "done"), eq(turnJobs.mode, "build"))),
    db.select({ n: count() }).from(publications).where(live),
    db.select({ n: countDistinct(sql`lower(${deployments.address})`) }).from(deployments).where(mainnetDeploys),
    db
      .select({ n: countDistinct(sql`lower(${deployments.address})`) })
      .from(deployments)
      .where(and(mainnetDeploys, eq(deployments.verifyStatus, "verified"))),
    // A contract behind a proxy took two transactions to deploy: its code, then the proxy (D33).
    db
      .select({ n: sql<number>`count(distinct lower(${deployments.txHash})) + count(${deployments.proxy})` })
      .from(deployments)
      .where(mainnetDeploys),
    // Each upgrade is two transactions: the new code, then the switch. Both hashes are stored.
    db.select({ n: count() }).from(contractUpgrades).where(eq(contractUpgrades.chainId, CELO_MAINNET_ID)),
    db.select({ n: countDistinct(sql`lower(${onchainCreditEvents.txHash})`) }).from(onchainCreditEvents).where(eq(onchainCreditEvents.chainId, CELO_MAINNET_ID)),
    db
      .select({
        name: deployments.contractName,
        address: deployments.address,
        txHash: deployments.txHash,
        verifyStatus: deployments.verifyStatus,
        createdAt: deployments.createdAt,
      })
      .from(deployments)
      .where(mainnetDeploys)
      .orderBy(desc(deployments.createdAt), desc(deployments.id))
      .limit(CONTRACT_LIST_LIMIT),
    db
      .select({ name: projects.name, slug: publications.slug, publishedAt: publications.publishedAt })
      .from(publications)
      .innerJoin(projects, eq(publications.projectId, projects.id))
      .where(live)
      .orderBy(desc(publications.publishedAt), desc(publications.id)),
  ]);

  const [failedBuilds, withProject, withBuild, withDeploy, withLive, activityRows, userRows, lastTurn, lastDeploy, lastDaily] = await Promise.all([
    db.select({ n: count() }).from(turnJobs).where(and(eq(turnJobs.status, "error"), eq(turnJobs.mode, "build"))),
    db.select({ n: countDistinct(projects.ownerId) }).from(projects),
    db.select({ n: countDistinct(turnJobs.userId) }).from(turnJobs).where(and(eq(turnJobs.status, "done"), eq(turnJobs.mode, "build"))),
    db.select({ n: countDistinct(deployments.userId) }).from(deployments),
    db.select({ n: countDistinct(projects.ownerId) }).from(publications).innerJoin(projects, eq(publications.projectId, projects.id)).where(live),
    db
      .select({
        address: contractActivity.address,
        transactions: contractActivity.transactions,
        otherTransactions: contractActivity.otherTransactions,
        otherWallets: contractActivity.otherWallets,
        capped: contractActivity.capped,
        checkedAt: contractActivity.checkedAt,
      })
      .from(contractActivity)
      .where(eq(contractActivity.chainId, CELO_MAINNET_ID)),
    db.select({ id: users.id, createdAt: users.createdAt }).from(users),
    db.select({ userId: turnJobs.userId, at: max(turnJobs.createdAt) }).from(turnJobs).groupBy(turnJobs.userId),
    db.select({ userId: deployments.userId, at: max(deployments.createdAt) }).from(deployments).groupBy(deployments.userId),
    db.select({ userId: dailyCompletions.userId, at: max(dailyCompletions.createdAt) }).from(dailyCompletions).groupBy(dailyCompletions.userId),
  ]);

  // Latest activity per person, from any of the three sources.
  const lastActive = new Map<string, number>();
  for (const r of [...lastTurn, ...lastDeploy, ...lastDaily]) {
    if (!r.at) continue;
    const t = new Date(r.at).getTime();
    if (t > (lastActive.get(r.userId) ?? 0)) lastActive.set(r.userId, t);
  }
  const cameBackOf = (u: { id: string; createdAt: Date }) => (lastActive.get(u.id) ?? 0) >= new Date(u.createdAt).getTime() + 7 * DAY;
  const eligibleUsers = userRows.filter((u) => new Date(u.createdAt).getTime() <= now.getTime() - 7 * DAY);
  const cohortMap = new Map<number, { signups: number; cameBack: number }>();
  for (let i = 0; i < SIGNUP_WEEKS; i++) cohortMap.set(firstWeek.getTime() + i * 7 * DAY, { signups: 0, cameBack: 0 });
  for (const u of userRows) {
    const c = cohortMap.get(weekStartUtc(new Date(u.createdAt)).getTime());
    if (!c) continue;
    c.signups++;
    if (cameBackOf(u)) c.cameBack++;
  }

  const activityByAddress = new Map(activityRows.map((a) => [a.address, a]));
  const appUsage = activityRows.length
    ? {
        contractsChecked: activityRows.length,
        transactions: activityRows.reduce((t, a) => t + a.transactions, 0),
        byOthers: {
          transactions: activityRows.reduce((t, a) => t + a.otherTransactions, 0),
          wallets: activityRows.reduce((t, a) => t + a.otherWallets, 0),
          contractsUsed: activityRows.filter((a) => a.otherTransactions > 0).length,
        },
        atLeast: activityRows.some((a) => a.capped),
        checkedAt: new Date(Math.max(...activityRows.map((a) => new Date(a.checkedAt).getTime()))).toISOString(),
      }
    : null;

  const buckets = new Map<number, number>();
  for (let i = 0; i < SIGNUP_WEEKS; i++) buckets.set(firstWeek.getTime() + i * 7 * DAY, 0);
  for (const r of signupRows) {
    const key = weekStartUtc(new Date(r.createdAt)).getTime();
    if (buckets.has(key)) buckets.set(key, (buckets.get(key) ?? 0) + 1);
  }

  const deploys = n(deployTxs);
  const upgrades = n(upgradeRows) * 2;
  const creditPurchases = n(creditTxs);

  // (chain, address) is unique in `deployments`, so each row is one contract.
  const contracts = contractRows.map((c) => ({
      name: c.name,
      address: c.address,
      txHash: c.txHash,
      sourceChecked: c.verifyStatus === "verified",
      deployedAt: new Date(c.createdAt).toISOString(),
      usedByOthers: activityByAddress.get(c.address.toLowerCase())?.otherTransactions ?? null,
    }));

  return {
    generatedAt: now.toISOString(),
    users: {
      total: n(usersTotal),
      newLast7Days: n(new7),
      newLast30Days: n(new30),
      signedInLast7Days: n(active7),
      signedInLast30Days: n(active30),
      goodIdVerified: n(verified),
    },
    signupsByWeek: [...buckets].map(([t, signups]) => ({ weekStart: new Date(t).toISOString().slice(0, 10), signups })),
    builds: { projects: n(projectCount), buildsFinished: n(buildsDone), buildsFailed: n(failedBuilds) },
    funnel: { signedUp: n(usersTotal), startedProject: n(withProject), finishedBuild: n(withBuild), deployed: n(withDeploy), liveApp: n(withLive) },
    retention: {
      eligible: eligibleUsers.length,
      cameBack: eligibleUsers.filter(cameBackOf).length,
      cohorts: [...cohortMap].map(([t, c]) => ({ weekStart: new Date(t).toISOString().slice(0, 10), ...c, complete: t + 14 * DAY <= now.getTime() })),
    },
    apps: { live: n(liveCount) },
    mainnet: {
      chainId: CELO_MAINNET_ID,
      contracts: n(contractCount),
      contractsSourceChecked: n(checkedCount),
      transactions: { total: deploys + upgrades + creditPurchases, deploys, upgrades, creditPurchases },
      appUsage,
    },
    contracts,
    liveApps: appRows.map((a) => ({ name: a.name, slug: a.slug, publishedAt: new Date(a.publishedAt).toISOString() })),
    registry: /^0x[0-9a-fA-F]{40}$/.test(process.env.REGISTRY_ADDRESS ?? "") ? { chainId: CELO_MAINNET_ID, address: process.env.REGISTRY_ADDRESS as string } : null,
  };
}
