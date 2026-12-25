import "server-only";

import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";

import type { Db } from "@/server/db/client";
import { deployments } from "@/server/db/deploy-schema";
import { githubAccounts, githubAttempts, githubRepos } from "@/server/db/github-schema";
import { publications } from "@/server/db/publish-schema";
import { projectFiles, projects } from "@/server/db/schema";
import { publishedAppsDomain } from "@/lib/published-host";
import { createCommit, createRef, createRepo, createTree, getBranchHead, getRepo, getViewer, GithubApiError, isFirstCommit, moveBranch, setDefaultBranch } from "./api";
import { decryptToken } from "./crypto";
import { buildTree, repoName, type RepoFacts } from "./tree";

export interface GithubLink {
  fullName: string;
  url: string;
  branch: string;
  status: "synced" | "syncing" | "diverged" | "error";
  error: string | null;
  lastVersion: number | null;
  syncedAt: string | null;
  autoSync: boolean;
  /** A push that began a long time ago and never finished: the process was probably restarted. Safe to try again. */
  stale: boolean;
}

/**
 * Longer than any live push can take: every GitHub request times out after 30 s (api.ts) and a push makes at most five,
 * so a push still "syncing" after this has lost its process, and trying again is safe.
 */
const STALE_AFTER_MS = 5 * 60_000;

export type GithubRepoRow = typeof githubRepos.$inferSelect;

export function toLink(row: GithubRepoRow): GithubLink {
  return {
    fullName: row.fullName,
    url: `https://github.com/${row.fullName}`,
    branch: row.branch,
    status: row.status,
    error: row.error,
    lastVersion: row.lastVersion,
    syncedAt: row.syncedAt ? row.syncedAt.toISOString() : null,
    autoSync: row.autoSync,
    stale: row.status === "syncing" && !!row.syncingSince && Date.now() - row.syncingSince.getTime() > STALE_AFTER_MS,
  };
}

/** The person's token, and the sealed value it came from, so a 401 can drop exactly that account row and no newer one. */
async function tokenFor(db: Db, userId: string): Promise<{ token: string; enc: string } | null> {
  const [account] = await db.select().from(githubAccounts).where(eq(githubAccounts.userId, userId)).limit(1);
  const token = account ? decryptToken(account.tokenEnc) : null;
  return account && token ? { token, enc: account.tokenEnc } : null;
}

/** GitHub refused a token: forget it, unless the person has connected again since (a newer token must survive an old request's 401). */
async function dropRefusedAccount(db: Db, userId: string, enc: string) {
  await db.delete(githubAccounts).where(and(eq(githubAccounts.userId, userId), eq(githubAccounts.tokenEnc, enc)));
}

/** One GitHub operation at a time per project, so an automatic push, a manual one and an unlink never interleave (D96). */
const locks = new Map<string, Promise<unknown>>();
function exclusive<T>(projectId: string, fn: () => Promise<T>): Promise<T> {
  const next = (locks.get(projectId) ?? Promise.resolve()).catch(() => undefined).then(fn);
  locks.set(projectId, next);
  void next
    .finally(() => {
      if (locks.get(projectId) === next) locks.delete(projectId);
    })
    .catch(() => undefined);
  return next;
}

/**
 * Write sync state, but only onto the link this run started with. The link id changes whenever a project is unlinked
 * and linked again, so a push that outlives its link (in any process: the lock above is per process) can't write
 * its commit and version onto the next link, even one to a repository with the same name.
 */
async function setState(db: Db, link: GithubRepoRow, patch: Partial<typeof githubRepos.$inferInsert>) {
  await db.update(githubRepos).set(patch).where(and(eq(githubRepos.projectId, link.projectId), eq(githubRepos.linkId, link.linkId)));
}

/** What a person should read when GitHub refuses. */
function explain(error: unknown): { message: string; lostAccess: boolean } {
  if (error instanceof GithubApiError) {
    if (error.status === 401) return { message: "GitHub no longer accepts GoodBuild's access. Connect GitHub again.", lostAccess: true };
    if (error.status === 403) return { message: `GitHub refused (${error.message}). Check that GoodBuild still has access, then try again.`, lostAccess: false };
    if (error.status === 404) return { message: "The repository isn't there any more, or GoodBuild can't see it.", lostAccess: false };
    return { message: `GitHub said: ${error.message}`, lostAccess: false };
  }
  return { message: "Couldn't reach GitHub. We'll try again after your next change.", lostAccess: false };
}

export interface SyncOptions {
  /** Go on top of changes made on GitHub. */
  overwrite?: boolean;
  /** Push even when GitHub already has this version, so a repository made before the start command and README links gets them (D266). */
  refresh?: boolean;
}

/**
 * Push the project's current files to the linked repository as one new commit on top of the branch (D96).
 * One way, and never a force push: if the branch has commits GoodBuild didn't write, nothing is pushed and
 * the link is marked `diverged` until the person chooses `overwrite`, which still adds a commit on top, so
 * their history stays on GitHub.
 */
export function syncProject(db: Db, projectId: string, opts: SyncOptions = {}): Promise<GithubLink | null> {
  return exclusive(projectId, () => syncLocked(db, projectId, opts));
}

/** Stop syncing a project. Waits for a push in flight in this process; one in another process is cut off by the link id instead. The repository stays on GitHub. */
export function unlinkProject(db: Db, projectId: string): Promise<void> {
  return exclusive(projectId, async () => {
    await db.delete(githubRepos).where(eq(githubRepos.projectId, projectId));
  });
}

/** The live link and the newest mainnet contract, for the README. */
async function repoFacts(db: Db, projectId: string): Promise<RepoFacts> {
  const [[live], [contract]] = await Promise.all([
    db.select({ slug: publications.slug }).from(publications).where(and(eq(publications.projectId, projectId), isNull(publications.unpublishedAt), isNull(publications.disabledAt))).limit(1),
    db.select({ name: deployments.contractName, address: deployments.address }).from(deployments).where(and(eq(deployments.projectId, projectId), eq(deployments.chainId, 42220))).orderBy(desc(deployments.blockNumber)).limit(1),
  ]);
  return { url: live ? `https://${live.slug}.${publishedAppsDomain()}` : null, contract: contract ?? null };
}

async function syncLocked(db: Db, projectId: string, opts: SyncOptions): Promise<GithubLink | null> {
  const [link] = await db.select().from(githubRepos).where(eq(githubRepos.projectId, projectId)).limit(1);
  if (!link) return null;
  const credentials = await tokenFor(db, link.userId);
  if (!credentials) {
    await setState(db, link, { status: "error", error: "GitHub isn't connected. Connect GitHub again." });
    return toLink({ ...link, status: "error", error: "GitHub isn't connected. Connect GitHub again." });
  }
  const [project] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!project) return null;
  const { token, enc } = credentials;
  let stage: "read" | "write" | "move" = "read";
  let parent: string | null = null;
  try {
    const head = await getBranchHead(token, link.fullName, link.branch);
    if (!head) throw new GithubApiError(404, "branch not found");
    parent = head.commitSha;
    // A commit we made and moved the branch to, whose result we then failed to record, is ours.
    const known = link.pendingSha && head.commitSha === link.pendingSha ? link.pendingSha : link.lastCommitSha;
    if (known && head.commitSha !== known && !opts.overwrite) {
      const error = `${link.branch} on GitHub has changes GoodBuild didn't make. Sync is paused so nothing of yours is overwritten.`;
      await setState(db, link, { status: "diverged", error });
      return toLink({ ...link, status: "diverged", error });
    }
    if (link.status === "synced" && known === head.commitSha && link.lastVersion === project.currentVersion && !opts.overwrite && !opts.refresh) return toLink(link);

    await setState(db, link, { status: "syncing", error: null, syncingSince: new Date() });
    const rows = await db.select().from(projectFiles).where(eq(projectFiles.projectId, projectId));
    const files = Object.fromEntries(rows.map((r) => [r.path, r.content]));
    const { tree } = buildTree(files, project.name, await repoFacts(db, projectId));
    stage = "write";
    const created = await createTree(token, link.fullName, tree);
    const message = `GoodBuild v${project.currentVersion}${opts.overwrite ? " (replaces changes made on GitHub)" : ""}`;
    const commit = await createCommit(token, link.fullName, { message, tree: created.sha, parent: head.commitSha });
    // Written before the branch moves, so if the move lands but recording it fails, the next sync still knows the commit is ours.
    await setState(db, link, { pendingSha: commit.sha });
    stage = "move";
    await moveBranch(token, link.fullName, link.branch, commit.sha);
    const done = { status: "synced" as const, error: null, lastCommitSha: commit.sha, pendingSha: null, syncingSince: null, lastVersion: project.currentVersion, syncedAt: new Date() };
    await setState(db, link, done);
    return toLink({ ...link, ...done });
  } catch (error) {
    // GitHub answers 409 or 422 when the branch can't be fast-forwarded. Only call it someone else's push
    // when the move was what failed and the branch has really moved on since we read it: a 422 from the
    // tree or commit (validation, abuse limits) is not a divergence, and "Replace" couldn't fix it.
    if (stage === "move" && error instanceof GithubApiError && (error.status === 409 || error.status === 422)) {
      const now = await getBranchHead(token, link.fullName, link.branch).catch(() => null);
      if (now && now.commitSha !== parent) {
        const message = `${link.branch} on GitHub changed while GoodBuild was syncing. Sync is paused so nothing of yours is overwritten.`;
        await setState(db, link, { status: "diverged", error: message });
        return toLink({ ...link, status: "diverged", error: message });
      }
    }
    const { message, lostAccess } = explain(error);
    if (lostAccess) await dropRefusedAccount(db, link.userId, enc);
    await setState(db, link, { status: "error", error: message });
    return toLink({ ...link, status: "error", error: message });
  }
}

export class LinkError extends Error {
  constructor(
    readonly code: "not_connected" | "already_linked" | "github_failed",
    message: string,
  ) {
    super(message);
  }
}

/** How long GitHub takes to write its first commit. */
const FIRST_PUSH_MS = 30_000;

const NOT_READY = "GitHub made your repository but isn't ready to take your code yet. Try again in a minute.";

/** GitHub was busy, slow or refusing for now: it said nothing about the repository itself. */
const passing = (error: unknown) => !(error instanceof GithubApiError) || error.status >= 500 || error.status === 429 || error.status === 403;

/** The commit a new repository starts from. GitHub can take a moment to write it, so ask a few times. */
async function firstHead(token: string, fullName: string, branch: string) {
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise((t) => setTimeout(t, 500 * i));
    const head = await getBranchHead(token, fullName, branch).catch(() => null);
    if (head) return head;
  }
  return null;
}

/**
 * The repository an earlier try made for this app but stopped before linking (a restart between the two steps), so this try
 * goes on with it instead of making another. Only the very one GitHub said it made for this app, by its id, and only while
 * nothing was pushed to it since and it holds just GitHub's first commit. Anything else is left alone, whatever its name,
 * and the app gets another name. The commit it was checked at comes back too: linking must start from that very one, so a push
 * that lands a moment later counts as the owner's and pauses the sync. When GitHub can't say right now, this throws and keeps
 * the note, so the next try still finds the repository instead of making a second one.
 */
async function unfinishedRepo(db: Db, token: string, projectId: string, ownerId: number) {
  const [attempt] = await db.select().from(githubAttempts).where(eq(githubAttempts.projectId, projectId)).limit(1);
  if (!attempt) return null;
  try {
    const repo = await getRepo(token, attempt.fullName);
    if (repo.private || repo.owner.id !== ownerId || String(repo.id) !== attempt.repoId) return null;
    // Written so that a missing or unreadable time also means "touched".
    if (!(Date.parse(repo.pushed_at) <= Date.parse(repo.created_at) + FIRST_PUSH_MS)) return null;
    const head = await getBranchHead(token, repo.full_name, repo.default_branch);
    if (!head && Date.now() - Date.parse(repo.created_at) < 2 * FIRST_PUSH_MS) throw new LinkError("github_failed", NOT_READY);
    return head && (await isFirstCommit(token, repo.full_name, head.commitSha)) ? { repo, head } : null;
  } catch (error) {
    if (error instanceof LinkError) throw error;
    if (passing(error)) throw new LinkError("github_failed", "GitHub isn't answering right now. Try again in a minute.");
    return null;
  }
}

/** Create a public repository for the project in the person's GitHub, link it and push the first version. */
export function createAndLink(db: Db, userId: string, projectId: string): Promise<GithubLink> {
  return exclusive(projectId, () => createLocked(db, userId, projectId));
}

async function createLocked(db: Db, userId: string, projectId: string): Promise<GithubLink> {
  const [existing] = await db.select().from(githubRepos).where(eq(githubRepos.projectId, projectId)).limit(1);
  if (existing) throw new LinkError("already_linked", "This app already has a GitHub repository.");
  const credentials = await tokenFor(db, userId);
  if (!credentials) throw new LinkError("not_connected", "Connect GitHub first.");
  const { token, enc } = credentials;
  const [project] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!project) throw new LinkError("github_failed", "Project not found.");
  // The token may have been revoked on GitHub since it was saved.
  let viewer: Awaited<ReturnType<typeof getViewer>>;
  try {
    viewer = await getViewer(token);
  } catch (error) {
    if (error instanceof GithubApiError && error.status === 401) {
      await dropRefusedAccount(db, userId, enc);
      throw new LinkError("not_connected", "GitHub no longer accepts GoodBuild's access. Connect GitHub again.");
    }
    throw new LinkError("github_failed", explain(error).message);
  }

  const description = `${project.name}, built with GoodBuild`;
  const unfinished = await unfinishedRepo(db, token, projectId, viewer.id);
  let repo: { full_name: string; default_branch: string } | null = unfinished?.repo ?? null;
  /** The links that already had the name before GitHub gave it to us as new. */
  let stale: string[] = [];
  for (let attempt = 0; attempt < 6 && !repo; attempt++) {
    const name = attempt < 5 ? repoName(project.name, attempt) : `${repoName(project.name)}-${Math.random().toString(36).slice(2, 6)}`;
    stale = (await db.select({ linkId: githubRepos.linkId }).from(githubRepos).where(sql`lower(${githubRepos.fullName}) = ${`${viewer.login}/${name}`.toLowerCase()}`)).map((l) => l.linkId);
    let made: Awaited<ReturnType<typeof createRepo>>;
    try {
      made = await createRepo(token, { name, description });
    } catch (error) {
      // 422 is "name already exists on this account" (or a name GitHub won't take): try the next one.
      if (error instanceof GithubApiError && error.status === 422) continue;
      throw new LinkError("github_failed", explain(error).message);
    }
    const note = { fullName: made.full_name, repoId: String(made.id) };
    await db.insert(githubAttempts).values({ projectId, ...note }).onConflictDoUpdate({ target: githubAttempts.projectId, set: note });
    repo = made;
  }
  if (!repo) throw new LinkError("github_failed", "GitHub wouldn't take any repository name for this app.");

  // Without the commit it starts from, a sync couldn't tell the owner's changes from ours. Stop, and keep the note above: the
  // next try goes on with this same repository.
  const head = unfinished?.head ?? (await firstHead(token, repo.full_name, repo.default_branch));
  if (!head) throw new LinkError("github_failed", NOT_READY);
  // People can choose another default branch name for new repositories ("master"). The promise to them is
  // `main`, so make it, and make it the default, in this repository GoodBuild just created. If that fails,
  // keep syncing the default branch the repository has; the dialog shows the branch name it uses.
  let branch = repo.default_branch;
  if (branch !== "main") {
    try {
      await createRef(token, repo.full_name, "main", head.commitSha);
      await setDefaultBranch(token, repo.full_name, "main");
      branch = "main";
    } catch (error) {
      console.error("github: couldn't switch the new repository to main", error instanceof Error ? error.message : error);
    }
  }
  const fullName = repo.full_name;
  const lost = new Error("the link is taken");
  const linked = await db.transaction(async (tx) => {
    // GitHub gave us this name as new, so a link that had it before points at a repository that was deleted or renamed.
    // A link made since is someone's working one: it stays, and the insert below finds the name taken.
    if (stale.length) await tx.delete(githubRepos).where(and(inArray(githubRepos.linkId, stale), ne(githubRepos.projectId, projectId)));
    const rows = await tx
      .insert(githubRepos)
      .values({ projectId, userId, fullName, ownerId: String(viewer.id), branch, lastCommitSha: head.commitSha, status: "syncing", syncingSince: new Date() })
      .onConflictDoNothing()
      .returning({ id: githubRepos.projectId });
    // Nothing was linked, so undo the deletion above as well: the other app keeps its link and its settings.
    if (!rows.length) throw lost;
    await tx.delete(githubAttempts).where(eq(githubAttempts.projectId, projectId));
    return true;
  }).catch((error: unknown) => {
    if (error !== lost) throw error;
    return false;
  });
  if (!linked) {
    await db.delete(githubAttempts).where(eq(githubAttempts.projectId, projectId));
    // Another server linked this app, or this repository, in the meantime. The app's own link wins; a repository that
    // belongs to another app is left alone, and with the note of the attempt gone, the next go takes another name.
    const [mine] = await db.select({ id: githubRepos.projectId }).from(githubRepos).where(eq(githubRepos.projectId, projectId)).limit(1);
    if (mine) throw new LinkError("already_linked", "This app already has a GitHub repository.");
    if (unfinished) return createLocked(db, userId, projectId);
    throw new LinkError("github_failed", "GitHub gave that name to another app. Try again.");
  }
  const link = await syncLocked(db, projectId, {});
  const [row] = await db.select().from(githubRepos).where(eq(githubRepos.projectId, projectId)).limit(1);
  return link ?? toLink(row!);
}

const running = new Map<string, Promise<void>>();
const again = new Set<string>();

/**
 * Called after a new version is saved. Never throws and never waits: a build must not fail or slow down
 * because GitHub is down. Runs of one project are serialized, and changes that arrive during a run cause
 * one more run, which reads the latest files.
 */
export function requestGithubSync(db: Db, projectId: string): void {
  if (running.has(projectId)) {
    again.add(projectId);
    return;
  }
  const run = (async () => {
    try {
      const [link] = await db.select({ autoSync: githubRepos.autoSync, status: githubRepos.status }).from(githubRepos).where(eq(githubRepos.projectId, projectId)).limit(1);
      if (!link?.autoSync || link.status === "diverged") return;
      await syncProject(db, projectId);
    } catch (error) {
      console.error("github sync failed", error instanceof Error ? error.message : error);
    } finally {
      running.delete(projectId);
      if (again.delete(projectId)) requestGithubSync(db, projectId);
    }
  })();
  running.set(projectId, run);
}

/**
 * Repositories of this person's apps that belong to a GitHub account other than `viewer`. Reconnecting as someone
 * else would leave them unable to sync. Compared by account id, which survives a rename; a link without one
 * (none are made now) falls back to the owner name.
 */
export async function linksOwnedByOthers(db: Db, userId: string, viewer: { id: number | string; login: string }): Promise<string[]> {
  const rows = await db.select({ fullName: githubRepos.fullName, ownerId: githubRepos.ownerId }).from(githubRepos).where(eq(githubRepos.userId, userId));
  return rows
    .filter((r) => (r.ownerId ? r.ownerId !== String(viewer.id) : r.fullName.split("/")[0]?.toLowerCase() !== viewer.login.toLowerCase()))
    .map((r) => r.fullName);
}
