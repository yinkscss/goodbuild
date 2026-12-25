import "server-only";

import { and, desc, eq, isNotNull, sql } from "drizzle-orm";

import type { Db } from "@/server/db/client";
import { dailyCompletions, dailyGithub } from "@/server/db/daily-build-schema";
import { githubAccounts, githubRepos } from "@/server/db/github-schema";
import { projects } from "@/server/db/schema";
import { branchHasCommit, getRepo, GithubApiError, githubConfig } from "@/server/github/api";
import { decryptToken } from "@/server/github/crypto";
import { createAndLink, LinkError, syncProject } from "@/server/github/sync";

import { DailyError } from "./service";

/**
 * The GitHub challenge (D266): a person puts a daily app's code in a public repository in their own GitHub account.
 * GoodBuild makes the repository and pushes the code (D96), then asks GitHub again and counts it only if the
 * repository is public, belongs to the connected account and holds GoodBuild's commit. It never touches the streak or
 * the G$ rewards.
 */

export interface GithubChallenge {
  /** False when GitHub isn't set up on this server: the card is then hidden. */
  on: boolean;
  connected: boolean;
  login: string | null;
  /** The newest daily app not on GitHub yet, or null. */
  next: { projectId: string; name: string } | null;
  /** Newest first. */
  done: Array<{ projectId: string; name: string; url: string }>;
  /** Daily apps they have built, on GitHub or not. */
  built: number;
  /** How strongly the card asks for the first app: see `askFor`. */
  ask: GithubAsk;
  /** Their newest app on GitHub has no check-in on Celo, as far as their browser told us: the card offers it. */
  unrecorded: boolean;
}

/** "easy": it's there when you want it. "ready": a plain ask. "now": time to do it. */
export type GithubAsk = "easy" | "ready" | "now";

/**
 * Connecting GitHub comes first and asks for nothing else. Then the ask to add an app grows with each day built since
 * connecting, so nobody who has just connected is pushed, however many apps they already have.
 */
export const askFor = (builtSinceConnecting: number): GithubAsk => (builtSinceConnecting >= 3 ? "now" : builtSinceConnecting === 2 ? "ready" : "easy");

export async function githubChallenge(db: Db, userId: string): Promise<GithubChallenge> {
  if (!githubConfig()) return { on: false, connected: false, login: null, next: null, done: [], built: 0, ask: "easy", unrecorded: false };
  const [[account], done, built] = await Promise.all([
    db.select({ login: githubAccounts.login, tokenEnc: githubAccounts.tokenEnc, since: githubAccounts.createdAt }).from(githubAccounts).where(eq(githubAccounts.userId, userId)).limit(1),
    db.select({ projectId: dailyGithub.projectId, name: projects.name, fullName: dailyGithub.fullName, recordedTx: dailyGithub.recordedTx }).from(dailyGithub).innerJoin(projects, eq(projects.id, dailyGithub.projectId)).where(eq(dailyGithub.userId, userId)).orderBy(desc(dailyGithub.createdAt)),
    db.select({ projectId: projects.id, name: projects.name, at: dailyCompletions.createdAt }).from(dailyCompletions).innerJoin(projects, eq(projects.id, dailyCompletions.projectId)).where(and(eq(dailyCompletions.userId, userId), eq(projects.ownerId, userId), isNotNull(dailyCompletions.projectId))).orderBy(desc(dailyCompletions.createdAt)),
  ]);
  const has = new Set(done.map((d) => d.projectId));
  const connected = Boolean(account && decryptToken(account.tokenEnc));
  return {
    on: true,
    connected,
    login: connected ? account.login : null,
    next: built.find((b) => !has.has(b.projectId)) ?? null,
    done: done.map((d) => ({ projectId: d.projectId, name: d.name, url: `https://github.com/${d.fullName}` })),
    built: built.length,
    ask: askFor(connected ? built.filter((b) => b.at > account.since).length : 0),
    unrecorded: done.length > 0 && !done[0].recordedTx,
  };
}

/** Put one built daily app on GitHub, check it there, and count it. Safe to call again: a repeat makes no second repository. */
export async function completeGithubChallenge(db: Db, userId: string, projectId: string): Promise<GithubChallenge> {
  if (!githubConfig()) throw new DailyError("off", "The GitHub challenge isn't open yet.");
  const [built] = await db
    .select({ id: projects.id })
    .from(dailyCompletions)
    .innerJoin(projects, eq(projects.id, dailyCompletions.projectId))
    .where(and(eq(dailyCompletions.userId, userId), eq(projects.ownerId, userId), eq(projects.id, projectId)))
    .limit(1);
  if (!built) throw new DailyError("not_found", "Build a daily app first, then put it on GitHub.");
  const [already] = await db.select({ id: dailyGithub.projectId }).from(dailyGithub).where(eq(dailyGithub.projectId, projectId)).limit(1);
  if (already) return githubChallenge(db, userId);

  const [account] = await db.select().from(githubAccounts).where(eq(githubAccounts.userId, userId)).limit(1);
  const token = account ? decryptToken(account.tokenEnc) : null;
  if (!account || !token) throw new DailyError("github_connect", "Connect GitHub first.");

  const linked = async () => (await db.select().from(githubRepos).where(eq(githubRepos.projectId, projectId)).limit(1))[0] ?? null;
  try {
    if (await linked()) await syncProject(db, projectId, { refresh: true });
    else await createAndLink(db, userId, projectId);
  } catch (error) {
    if (!(error instanceof LinkError)) throw error;
    if (error.code === "not_connected") throw new DailyError("github_connect", error.message);
    // Two taps at once: the other one made the repository, so go on and check it.
    if (error.code !== "already_linked") throw new DailyError("github_failed", error.message);
  }

  const link = await linked();
  // `lastVersion` is written only after GitHub took a commit with the app in it. `lastCommitSha` alone can be the empty
  // first commit GitHub makes with a new repository.
  if (!link?.lastCommitSha || link.lastVersion === null || link.userId !== userId) throw new DailyError("github_failed", link?.error ?? "Your code didn't reach GitHub. Tap to try again.");
  let repo: Awaited<ReturnType<typeof getRepo>>;
  let there: boolean;
  try {
    repo = await getRepo(token, link.fullName);
    there = await branchHasCommit(token, repo.full_name, link.branch, link.lastCommitSha);
  } catch (error) {
    if (error instanceof GithubApiError && error.status === 401) throw new DailyError("github_connect", "GitHub no longer accepts GoodBuild's access. Connect GitHub again.");
    throw new DailyError("github_failed", "We couldn't find your repository on GitHub. Tap to try again.");
  }
  if (repo.private) throw new DailyError("github_failed", "Your repository is private. Make it public on GitHub, then tap again.");
  if (String(repo.owner.id) !== account.githubId) throw new DailyError("github_failed", "That repository belongs to another GitHub account.");
  if (!there) throw new DailyError("github_failed", "Your app’s code isn’t in that repository any more. Open the app, sync it to GitHub, then tap again.");

  await db.insert(dailyGithub).values({ projectId, userId, fullName: repo.full_name, githubId: account.githubId, commitSha: link.lastCommitSha }).onConflictDoNothing();
  return githubChallenge(db, userId);
}

/**
 * Keep the check-in a person's wallet made for one app on GitHub, so the card never asks them to pay for it twice. Apart
 * from the check-in log (D244), which drops reports past a daily cap. The first one stays; sending it again is fine.
 */
export async function recordGithubCheckIn(db: Db, userId: string, projectId: string, txHash: string): Promise<void> {
  const rows = await db
    .update(dailyGithub)
    .set({ recordedTx: sql`coalesce(${dailyGithub.recordedTx}, ${txHash})` })
    .where(and(eq(dailyGithub.projectId, projectId), eq(dailyGithub.userId, userId)))
    .returning({ id: dailyGithub.projectId });
  if (!rows.length) throw new DailyError("not_found", "That app isn’t in your GitHub challenge.");
}
