import "server-only";

import { randomBytes } from "node:crypto";
import { and, count, desc, eq, gt, inArray, isNotNull, isNull, sql } from "drizzle-orm";

import { NETWORKS } from "@/config/networks";
import { withCurrentWalletHelpers } from "@/server/agent/wallet-template";
import type { Db } from "@/server/db/client";
import { upgradeableProjects } from "@/server/db/deploy-schema";
import { publications } from "@/server/db/publish-schema";
import { buildDeliveries, messages, projectAssets, projectFiles, projectShares, projects, users, versions, type Project } from "@/server/db/schema";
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

/** The live link of a remix's original, so the credit can point at it. Null once it stops being shared. */
export async function originalShareCode(db: Db, originalId: string | null): Promise<string | null> {
  return originalId ? ((await liveShare(db, originalId))?.code ?? null) : null;
}

/** The owner's view of their project's link, or null when it isn't shared. */
export async function shareStatus(db: Db, projectId: string, ownerId: string): Promise<ShareStatus | null> {
  const owned = await getOwnedProject(db, projectId, ownerId);
  if (!owned) throw new ShareError("not_found", 404);
  const row = await liveShare(db, projectId);
  if (!row) return null;
  return { code: row.code, versionNumber: row.versionNumber, currentVersion: owned.project.currentVersion, remixCount: row.remixCount };
}

/**
 * Share the project's newest saved version. Already shared: the same link moves to the newest version.
 * A project with nothing built yet has nothing to share.
 */
export async function shareProject(db: Db, projectId: string, ownerId: string): Promise<ShareStatus> {
  const owned = await getOwnedProject(db, projectId, ownerId);
  if (!owned) throw new ShareError("not_found", 404);
  const version = owned.project.currentVersion;
  if (version < 1) throw new ShareError("nothing_to_share", 409);
  const existing = await liveShare(db, projectId);
  if (existing) {
    await db.update(projectShares).set({ versionNumber: version, updatedAt: new Date() }).where(eq(projectShares.code, existing.code));
    return { code: existing.code, versionNumber: version, currentVersion: version, remixCount: existing.remixCount };
  }
  try {
    const [row] = await db.insert(projectShares).values({ code: newShareCode(), projectId, versionNumber: version }).returning();
    return { code: row.code, versionNumber: version, currentVersion: version, remixCount: 0 };
  } catch (error) {
    // A double tap: the other request made the link first.
    const raced = await liveShare(db, projectId);
    if (raced) return { code: raced.code, versionNumber: raced.versionNumber, currentVersion: version, remixCount: raced.remixCount };
    throw error;
  }
}

/** Stop sharing: the link stops working at once. Sharing again makes a new link. */
export async function stopSharing(db: Db, projectId: string, ownerId: string): Promise<void> {
  const owned = await getOwnedProject(db, projectId, ownerId);
  if (!owned) throw new ShareError("not_found", 404);
  await db.update(projectShares).set({ stoppedAt: new Date() }).where(and(eq(projectShares.projectId, projectId), isNull(projectShares.stoppedAt)));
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
  const [pub] = await db
    .select({ slug: publications.slug })
    .from(publications)
    .where(and(eq(publications.projectId, project.id), isNull(publications.unpublishedAt), isNull(publications.disabledAt)))
    .limit(1);
  const [delivery] = await db.select({ plan: buildDeliveries.plan }).from(buildDeliveries).where(eq(buildDeliveries.projectId, project.id)).limit(1);
  let remixOf: SharedProject["remixOf"] = null;
  if (project.remixOfName) {
    const original = project.remixOfProjectId ? await liveShare(db, project.remixOfProjectId) : null;
    remixOf = { name: project.remixOfName, creator: project.remixOfCreator, code: original?.code ?? null };
  }
  return {
    code: share.code,
    name: project.name,
    creator: row.creator,
    remixOf,
    remixCount: share.remixCount,
    publishedSlug: pub?.slug ?? null,
    isGame: delivery?.plan.displayKind === "game",
    sharedAt: share.updatedAt,
    ownProjectId: viewerId && viewerId === project.ownerId ? project.id : null,
  };
}

/** The shared version's files, for the share page's preview. Null for an unknown or stopped link. */
export async function sharedVersion(db: Db, code: string): Promise<{ project: Pick<Project, "id" | "name" | "chainId">; files: Record<string, string> } | null> {
  if (!isShareCode(code)) return null;
  const [row] = await db
    .select({ id: projects.id, name: projects.name, chainId: projects.chainId, files: versions.files })
    .from(projectShares)
    .innerJoin(projects, eq(projects.id, projectShares.projectId))
    .innerJoin(versions, and(eq(versions.projectId, projectShares.projectId), eq(versions.number, projectShares.versionNumber)))
    .where(and(eq(projectShares.code, code), isNull(projectShares.stoppedAt)))
    .limit(1);
  if (!row) return null;
  const { files, ...project } = row;
  return { project, files };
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
    if (original.ownerId === remixer.id) throw new ShareError("own_project", 409);

    const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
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

    const network = original.chainId === NETWORKS.celo.chainId ? "celo" : "celo-sepolia";
    const chainId = chainIdFor(network, opts.mainnetAllowed);
    const files = withCurrentWalletHelpers(withDeployedAddresses(version.files, {}), chainId);
    const creator = row.creator;

    const [copy] = await t
      .insert(projects)
      .values({
        ownerId: remixer.id,
        name: original.name,
        templateId: original.templateId,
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

    // The display kind (game, page, app) keeps the preview and publish the same; the plan holds no personal data.
    const [delivery] = await t.select({ plan: buildDeliveries.plan }).from(buildDeliveries).where(eq(buildDeliveries.projectId, original.id)).limit(1);
    if (delivery) await t.insert(buildDeliveries).values({ projectId: copy.id, plan: delivery.plan });
    // Upgradeable contracts are written differently (D33): the copy keeps the same setting so its code compiles the same way.
    const [upgradeable] = await t.select({ id: upgradeableProjects.projectId }).from(upgradeableProjects).where(eq(upgradeableProjects.projectId, original.id)).limit(1);
    if (upgradeable) await t.insert(upgradeableProjects).values({ projectId: copy.id });

    const assets = await t
      .select()
      .from(projectAssets)
      .where(and(eq(projectAssets.projectId, original.id), inArray(projectAssets.kind, [...SHIPPED_ASSET_KINDS])));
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
    const [note] = await t
      .insert(messages)
      .values({
        projectId: copy.id,
        role: "system",
        content: `Remixed from “${original.name}”${by}. This copy is yours: ask for any change in the chat, then deploy it from your own wallet. The original isn't affected.`,
        status: "done",
        // assetIds: the copied pictures belong to the app already, so they don't wait above the prompt box.
        meta: { kind: "remix", from: original.name, creator, assetIds: copiedAssets.map((a) => a.id) },
        createdAt: new Date(now.getTime() + 1),
      })
      .returning({ id: messages.id });
    if (copiedAssets.length) await t.update(projectAssets).set({ attachedAt: note.id }).where(inArray(projectAssets.id, copiedAssets.map((a) => a.id)));

    await t.update(projectShares).set({ remixCount: sql`${projectShares.remixCount} + 1` }).where(eq(projectShares.code, share.code));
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
