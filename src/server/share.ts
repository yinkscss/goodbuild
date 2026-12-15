import "server-only";

import { randomBytes } from "node:crypto";
import { and, count, countDistinct, desc, eq, gt, inArray, isNotNull, isNull, sql } from "drizzle-orm";

import { GOODDOLLAR_MAINNET, goodDollarAddress } from "@/config/gooddollar";
import { NETWORKS } from "@/config/networks";
import { MANIFEST_PATH } from "@/lib/deploy/manifest";
import { withCurrentWalletHelpers } from "@/server/agent/wallet-template";
import type { Db } from "@/server/db/client";
import { upgradeableProjects } from "@/server/db/deploy-schema";
import { publications } from "@/server/db/publish-schema";
import { buildDeliveries, messages, projectAssets, projectFiles, projectShares, projects, users, versions, type Project, type ProjectShare } from "@/server/db/schema";
import { withDeployedAddresses } from "@/server/deploy/addresses";
import { chainIdFor, getOwnedProject } from "@/server/projects";

/**
 * Share and remix (D238). An owner shares a saved version of a project behind a random link; anyone
 * signed in can remix it into a copy of their own. A remix copies the app's files and its logo and
 * pictures, nothing else: no chat, memory, design references, deployments, addresses, app data,
 * publication or GitHub link. It costs nothing and never runs the AI.
 */

/** Uploads that ship inside the app. Design references are the owner's own material and stay private. */
const SHIPPED_ASSET_KINDS = ["logo", "image"] as const;

/** daily-build/service.ts's DAILY_TEMPLATE_PREFIX, kept here so this module doesn't load the 28-day build (a test checks they match). */
export const DAILY_PREFIX = "daily:";

/** Remixes one person can make a day: enough to explore, not enough to flood the database. */
export const REMIXES_PER_DAY = 20;

export class ShareError extends Error {
  constructor(
    readonly code: "not_found" | "nothing_to_share" | "own_project" | "too_many" | "busy",
    readonly status: number,
  ) {
    super(code);
  }
}

/** A link code: 12 random url-safe characters, never derived from the project or the owner. */
export function newShareCode(): string {
  return randomBytes(9).toString("base64url");
}

export function isShareCode(code: string): boolean {
  return /^[A-Za-z0-9_-]{12}$/.test(code);
}

/** An app an admin took down (publications.disabled_at) can't be shared, shown or remixed. */
async function takenDown(db: Db, projectId: string): Promise<boolean> {
  const [row] = await db.select({ id: publications.id }).from(publications).where(and(eq(publications.projectId, projectId), isNotNull(publications.disabledAt))).limit(1);
  return Boolean(row);
}

/**
 * The uploads a link shares: those recorded when the owner shared, that still exist and still ship in the app.
 * Later uploads stay private like later edits; deleting an upload, or making it a design reference, takes it out.
 */
async function sharedAssets(db: Db, projectId: string, assetIds: string[]) {
  if (!assetIds.length) return [];
  return db
    .select()
    .from(projectAssets)
    .where(and(eq(projectAssets.projectId, projectId), inArray(projectAssets.kind, [...SHIPPED_ASSET_KINDS]), inArray(projectAssets.id, assetIds)));
}

/** What goes with the shared files, frozen when the owner shares: the network, the contract mode and the uploads. */
async function snapshotOf(db: Db, project: Project): Promise<Pick<ProjectShare, "chainId" | "upgradeable" | "assetIds">> {
  const [upgradeable] = await db.select({ id: upgradeableProjects.projectId }).from(upgradeableProjects).where(eq(upgradeableProjects.projectId, project.id)).limit(1);
  const assets = await db
    .select({ id: projectAssets.id })
    .from(projectAssets)
    .where(and(eq(projectAssets.projectId, project.id), inArray(projectAssets.kind, [...SHIPPED_ASSET_KINDS])));
  return { chainId: project.chainId, upgradeable: Boolean(upgradeable), assetIds: assets.map((a) => a.id) };
}

/** How many people have remixed the project, across all its links (a person's second copy doesn't count). */
async function remixCountOf(db: Db, projectId: string): Promise<number> {
  const [{ n }] = await db.select({ n: countDistinct(projects.ownerId) }).from(projects).where(eq(projects.remixOfProjectId, projectId));
  return n;
}

const ADDRESS = /0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g;

/**
 * Wallet addresses written into the app's contracts or deploy plan. A remix keeps them, so a contract could still
 * name the original builder as its owner: the remix note tells the remixer to change them before they deploy.
 * GoodBuild's own contract templates and the G$ token don't count.
 */
export function fixedAddressesIn(files: Record<string, string>): string[] {
  const found = new Set<string>();
  // The G$ token on mainnet, and GoodBuild's test G$ on Celo Sepolia when one is set.
  const tokens = new Set([GOODDOLLAR_MAINNET, goodDollarAddress(NETWORKS["celo-sepolia"].chainId)].filter((a): a is NonNullable<typeof a> => Boolean(a)).map((a) => a.toLowerCase()));
  for (const [path, content] of Object.entries(files)) {
    const contract = path.startsWith("contracts/") && path.endsWith(".sol") && !path.startsWith("contracts/goodbuild/");
    if (!contract && path !== MANIFEST_PATH) continue;
    for (const text of path === MANIFEST_PATH ? manifestStrings(content) : [content]) {
      for (const m of text.matchAll(ADDRESS)) {
        const a = m[0].toLowerCase();
        if (!tokens.has(a) && !/^0x0{40}$/.test(a)) found.add(m[0]);
      }
    }
  }
  return [...found];
}

/** The deploy plan's text values as the deploy reads them (JSON escapes decoded), or the raw text if it isn't valid JSON. */
function manifestStrings(content: string): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return [content];
  }
  // A loop, not recursion: a deeply nested plan must not overflow the stack and fail the remix.
  const out: string[] = [];
  const stack: unknown[] = [parsed];
  while (stack.length) {
    const v = stack.pop();
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) for (let i = v.length - 1; i >= 0; i--) stack.push(v[i]);
    else if (v && typeof v === "object") {
      const values = Object.values(v);
      for (let i = values.length - 1; i >= 0; i--) stack.push(values[i]);
    }
  }
  return out;
}

export interface ShareStatus {
  code: string;
  /** The version the link shows. */
  versionNumber: number;
  /** The project's newest version: when it is newer, the owner can update the link. */
  currentVersion: number;
  remixCount: number;
}

async function liveShare(db: Db, projectId: string) {
  const [row] = await db.select().from(projectShares).where(and(eq(projectShares.projectId, projectId), isNull(projectShares.stoppedAt))).limit(1);
  return row ?? null;
}

/** The live link of a remix's original, so the credit can point at it. Null once it stops being shared or is taken down. */
export async function originalShareCode(db: Db, originalId: string | null): Promise<string | null> {
  if (!originalId) return null;
  const share = await liveShare(db, originalId);
  return share && !(await takenDown(db, originalId)) ? share.code : null;
}

/** The link still works: shared, not stopped, not taken down. Checked on every request for a shared preview. */
export async function shareIsLive(db: Db, code: string): Promise<boolean> {
  if (!isShareCode(code)) return false;
  const [row] = await db.select({ projectId: projectShares.projectId }).from(projectShares).where(and(eq(projectShares.code, code), isNull(projectShares.stoppedAt))).limit(1);
  return Boolean(row) && !(await takenDown(db, row.projectId));
}

/** The owner's view of their project's link, or null when it isn't shared. */
export async function shareStatus(db: Db, projectId: string, ownerId: string): Promise<ShareStatus | null> {
  const owned = await getOwnedProject(db, projectId, ownerId);
  if (!owned) throw new ShareError("not_found", 404);
  const row = await liveShare(db, projectId);
  if (!row) return null;
  return { code: row.code, versionNumber: row.versionNumber, currentVersion: owned.project.currentVersion, remixCount: await remixCountOf(db, projectId) };
}

/** One share change at a time per project, so a link never moves back to an older version or revives after a stop. */
function lockProject(t: Db, projectId: string) {
  return t.execute(sql`select pg_advisory_xact_lock(hashtext(${`share:${projectId}`}))`);
}

/**
 * Share the project's newest saved version. Already shared: the same link moves to the newest version.
 * A project with nothing built yet has nothing to share.
 */
export async function shareProject(db: Db, projectId: string, ownerId: string): Promise<ShareStatus> {
  if (!(await getOwnedProject(db, projectId, ownerId))) throw new ShareError("not_found", 404);
  return db.transaction(async (raw) => {
    const t = raw as unknown as Db;
    await lockProject(t, projectId);
    // Read under the lock: a later request always sees a version at least as new as an earlier one.
    const [project] = await t.select().from(projects).where(eq(projects.id, projectId)).limit(1);
    if (!project) throw new ShareError("not_found", 404);
    const version = project.currentVersion;
    if (version < 1) throw new ShareError("nothing_to_share", 409);
    if (await takenDown(t, projectId)) throw new ShareError("not_found", 404);
    const snapshot = await snapshotOf(t, project);
    const existing = await liveShare(t, projectId);
    const [row] = existing
      ? await t
          .update(projectShares)
          .set({ versionNumber: version, ...snapshot, updatedAt: sql`now()` })
          .where(and(eq(projectShares.code, existing.code), isNull(projectShares.stoppedAt)))
          .returning()
      : await t.insert(projectShares).values({ code: newShareCode(), projectId, versionNumber: version, ...snapshot }).returning();
    if (!row) throw new ShareError("busy", 409);
    return { code: row.code, versionNumber: row.versionNumber, currentVersion: version, remixCount: await remixCountOf(t, projectId) };
  });
}

/** Stop sharing: the link stops working at once, its preview included. Sharing again makes a new link. Returns the stopped codes, so their cached link previews can be dropped. */
export async function stopSharing(db: Db, projectId: string, ownerId: string): Promise<string[]> {
  if (!(await getOwnedProject(db, projectId, ownerId))) throw new ShareError("not_found", 404);
  return db.transaction(async (raw) => {
    const t = raw as unknown as Db;
    await lockProject(t, projectId);
    const stopped = await t
      .update(projectShares)
      .set({ stoppedAt: sql`now()` })
      .where(and(eq(projectShares.projectId, projectId), isNull(projectShares.stoppedAt)))
      .returning({ code: projectShares.code });
    return stopped.map((s) => s.code);
  });
}

/** What anyone with the link may see. Never the owner's email, wallet, chat or files. */
export interface SharedProject {
  code: string;
  name: string;
  /** The owner's chosen display name (D204), or null when they haven't set one. */
  creator: string | null;
  remixOf: { name: string; creator: string | null; code: string | null } | null;
  remixCount: number;
  /** The published app's subdomain, when it is live. */
  publishedSlug: string | null;
  isGame: boolean;
  sharedAt: Date;
  /** The viewer owns it (they can't remix their own project; they open it instead). */
  ownProjectId: string | null;
}

/** A live link's public view, or null for an unknown or stopped link. */
export async function loadShared(db: Db, code: string, viewerId?: string | null): Promise<SharedProject | null> {
  if (!isShareCode(code)) return null;
  const [row] = await db
    .select({ share: projectShares, project: projects, creator: users.displayName })
    .from(projectShares)
    .innerJoin(projects, eq(projects.id, projectShares.projectId))
    .innerJoin(users, eq(users.id, projects.ownerId))
    .where(and(eq(projectShares.code, code), isNull(projectShares.stoppedAt)))
    .limit(1);
  if (!row) return null;
  const { share, project } = row;
  if (await takenDown(db, project.id)) return null;
  const [pub] = await db
    .select({ slug: publications.slug })
    .from(publications)
    .where(and(eq(publications.projectId, project.id), isNull(publications.unpublishedAt), isNull(publications.disabledAt)))
    .limit(1);
  const [delivery] = await db.select({ plan: buildDeliveries.plan }).from(buildDeliveries).where(eq(buildDeliveries.projectId, project.id)).limit(1);
  const remixOf: SharedProject["remixOf"] = project.remixOfName
    ? { name: project.remixOfName, creator: project.remixOfCreator, code: await originalShareCode(db, project.remixOfProjectId) }
    : null;
  return {
    code: share.code,
    name: project.name,
    creator: row.creator,
    remixOf,
    remixCount: await remixCountOf(db, project.id),
    publishedSlug: pub?.slug ?? null,
    isGame: delivery?.plan.displayKind === "game",
    sharedAt: share.updatedAt,
    ownProjectId: viewerId && viewerId === project.ownerId ? project.id : null,
  };
}

/** What a link preview in a chat app shows (D239): only what the share page shows anyone, signed out. */
export interface ShareCard {
  name: string;
  creator: string | null;
  isGame: boolean;
}

/** A live link's preview card, or null for an unknown, stopped or taken-down link. */
export async function loadShareCard(db: Db, code: string): Promise<ShareCard | null> {
  const shared = await loadShared(db, code, null);
  return shared ? { name: shared.name, creator: shared.creator, isGame: shared.isGame } : null;
}

/** The shared version's files, for the share page's preview, built for the network they were shared on. Null for an unknown, stopped or taken-down link. */
export async function sharedVersion(db: Db, code: string): Promise<{ project: Pick<Project, "id" | "name" | "chainId">; files: Record<string, string>; assetIds: string[] } | null> {
  if (!isShareCode(code)) return null;
  const [row] = await db
    .select({ id: projects.id, name: projects.name, chainId: projectShares.chainId, files: versions.files, assetIds: projectShares.assetIds })
    .from(projectShares)
    .innerJoin(projects, eq(projects.id, projectShares.projectId))
    .innerJoin(versions, and(eq(versions.projectId, projectShares.projectId), eq(versions.number, projectShares.versionNumber)))
    .where(and(eq(projectShares.code, code), isNull(projectShares.stoppedAt)))
    .limit(1);
  if (!row || (await takenDown(db, row.id))) return null;
  const { files, assetIds, ...project } = row;
  const assets = await sharedAssets(db, project.id, assetIds);
  return { project, files, assetIds: assets.map((a) => a.id) };
}

/**
 * Copy the shared version into a new project of the remixer's. Contract address maps start empty, so the
 * copy never points at the original's contracts: the remixer deploys their own from their own wallet.
 * The network is the original's only when the remixer may use mainnet (D50); otherwise Celo Sepolia.
 */
export async function remixShared(db: Db, code: string, remixer: { id: string }, opts: { mainnetAllowed?: boolean; now?: Date } = {}): Promise<{ id: string; name: string }> {
  if (!isShareCode(code)) throw new ShareError("not_found", 404);
  const now = opts.now ?? new Date();
  return db.transaction(async (raw) => {
    const t = raw as unknown as Db;
    // One remix at a time per person: the daily limit can't be raced past.
    await t.execute(sql`select pg_advisory_xact_lock(hashtext(${`remix:${remixer.id}`}))`);
    const [row] = await t
      .select({ share: projectShares, project: projects, creator: users.displayName })
      .from(projectShares)
      .innerJoin(projects, eq(projects.id, projectShares.projectId))
      .innerJoin(users, eq(users.id, projects.ownerId))
      .where(and(eq(projectShares.code, code), isNull(projectShares.stoppedAt)))
      .limit(1);
    if (!row) throw new ShareError("not_found", 404);
    const { share, project: original } = row;
    if (await takenDown(t, original.id)) throw new ShareError("not_found", 404);
    if (original.ownerId === remixer.id) throw new ShareError("own_project", 409);

    // The database clock, which also stamps the copies (a test may fix the time).
    const since = opts.now ? new Date(opts.now.getTime() - 24 * 60 * 60 * 1000) : sql`now() - interval '24 hours'`;
    const [{ n }] = await t
      .select({ n: count() })
      .from(projects)
      .where(and(eq(projects.ownerId, remixer.id), isNotNull(projects.remixOfName), gt(projects.createdAt, since)));
    if (n >= REMIXES_PER_DAY) throw new ShareError("too_many", 429);

    const [version] = await t
      .select({ files: versions.files })
      .from(versions)
      .where(and(eq(versions.projectId, original.id), eq(versions.number, share.versionNumber)))
      .limit(1);
    if (!version) throw new ShareError("not_found", 404);

    // The network the files were shared on, not wherever the original has moved since.
    const network = share.chainId === NETWORKS.celo.chainId ? "celo" : "celo-sepolia";
    const chainId = chainIdFor(network, opts.mainnetAllowed);
    const files = withCurrentWalletHelpers(withDeployedAddresses(version.files, {}), chainId);
    const creator = row.creator;

    const [copy] = await t
      .insert(projects)
      .values({
        ownerId: remixer.id,
        name: original.name,
        // A 28-day project's template id would make the copy count as a daily build (bonuses, repairs): a remix is a normal project.
        templateId: original.templateId?.startsWith(DAILY_PREFIX) ? null : original.templateId,
        chainId,
        status: "ready",
        currentVersion: 1,
        remixOfProjectId: original.id,
        remixOfName: original.name,
        remixOfCreator: creator,
      })
      .returning();
    const rows = Object.entries(files).map(([path, content]) => ({ projectId: copy.id, path, content }));
    if (rows.length) await t.insert(projectFiles).values(rows);
    // Not through checkpoint(): a copy isn't a newly generated app in GoodBuild's on-chain registry (D156).
    await t.insert(versions).values({ projectId: copy.id, number: 1, summary: `Remixed from ${original.name}`, files });

    // No build plan (build_deliveries): its goal and parts come from the owner's own request, and a plan row would
    // make the remixer's next change run as one of the original's parts. Without one, a change is an ordinary edit.
    // Upgradeable contracts are written differently (D33): the copy keeps the setting the files were shared with, so they deploy the same way.
    if (share.upgradeable) await t.insert(upgradeableProjects).values({ projectId: copy.id });

    const assets = await sharedAssets(t, original.id, share.assetIds);
    const copiedAssets = assets.length
      ? await t
          .insert(projectAssets)
          .values(
            assets.map((a) => ({
              projectId: copy.id,
              name: a.name,
              kind: a.kind,
              mime: a.mime,
              bytes: a.bytes,
              size: a.size,
              width: a.width,
              height: a.height,
              palette: a.palette,
              description: a.description,
              createdAt: now,
            })),
          )
          .returning({ id: projectAssets.id })
      : [];

    const by = creator ? ` by ${creator}` : "";
    const fixed = fixedAddressesIn(files);
    const warning = fixed.length
      ? ` Its contracts have ${fixed.length === 1 ? "a wallet address" : `${fixed.length} wallet addresses`} written in (${fixed.map((a) => `${a.slice(0, 6)}…${a.slice(-4)}`).join(", ")}), which may be the original builder's. Ask GoodBuild to change ${fixed.length === 1 ? "it" : "them"} to yours before you deploy.`
      : "";
    const [note] = await t
      .insert(messages)
      .values({
        projectId: copy.id,
        role: "system",
        content: `Remixed from “${original.name}”${by}. This copy is yours: ask for any change in the chat, then deploy it from your own wallet. The original isn't affected.${warning}`,
        status: "done",
        // assetIds: the copied pictures belong to the app already, so they don't wait above the prompt box.
        meta: { kind: "remix", from: original.name, creator, assetIds: copiedAssets.map((a) => a.id), ...(fixed.length ? { fixedAddresses: fixed } : {}) },
        createdAt: new Date(now.getTime() + 1),
      })
      .returning({ id: messages.id });
    if (copiedAssets.length) await t.update(projectAssets).set({ attachedAt: note.id }).where(inArray(projectAssets.id, copiedAssets.map((a) => a.id)));
    return { id: copy.id, name: copy.name };
  });
}

/** Remix credit for each published app slug, for the hackathon list: slug → the original's name. */
export async function remixOriginsBySlug(db: Db, slugs: string[]): Promise<Map<string, { name: string; creator: string | null }>> {
  const out = new Map<string, { name: string; creator: string | null }>();
  if (!slugs.length) return out;
  const rows = await db
    .select({ slug: publications.slug, name: projects.remixOfName, creator: projects.remixOfCreator })
    .from(publications)
    .innerJoin(projects, eq(projects.id, publications.projectId))
    .where(and(inArray(publications.slug, slugs), isNotNull(projects.remixOfName)))
    .orderBy(desc(publications.publishedAt));
  for (const r of rows) if (r.name && !out.has(r.slug)) out.set(r.slug, { name: r.name, creator: r.creator });
  return out;
}
