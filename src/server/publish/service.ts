import "server-only";

import { randomBytes } from "node:crypto";

import { and, desc, eq, ne } from "drizzle-orm";
import type { PublicClient } from "viem";
import { celo } from "viem/chains";

import { DATA_RULES_PATH, parseDataRules, parseSignIn } from "@/lib/app-data";
import { isStarterApp, withCurrentDataHelpers, withCurrentWalletHelpers } from "@/server/agent/template";
import { SUGGESTED_SLUG_MAX_LENGTH, slugFromName, slugProblem } from "@/lib/published-host";
import { dbAssetStore } from "@/server/agent/asset-store";
import { loadFiles } from "@/server/agent/store";
import { enqueueForProject } from "@/server/registry/outbox";
import type { Db } from "@/server/db/client";
import { deployments } from "@/server/db/deploy-schema";
import { publicationFiles, publications, type Publication } from "@/server/db/publish-schema";
import { users, type Project } from "@/server/db/schema";
import { withCurrentAddresses } from "@/server/deploy/addresses";
import { contractState } from "@/server/deploy/contract-state";
import { moneyProblems } from "@/server/deploy/exploit-gate";
import { publicClientFor } from "@/server/deploy/service";
import { hasChangeableContracts } from "@/server/deploy/upgradeable";
import { buildPublishedApp, PublishBuildError, type PublishedFile } from "./build";
import { matchesShippedSource } from "@/server/daily-build/shipped";

export type PublishErrorCode = "invalid_slug" | "reserved_slug" | "slug_taken" | "slug_locked" | "busy" | "disabled" | "build_failed" | "not_published" | "money_at_risk";

export class PublishError extends Error {
  constructor(
    readonly code: PublishErrorCode,
    message: string,
    readonly details: string[] = [],
  ) {
    super(message);
  }
}

function assertSlug(slug: string) {
  const problem = slugProblem(slug);
  if (problem === "invalid") throw new PublishError("invalid_slug", "Use 3 to 40 lowercase letters, numbers or single hyphens, starting and ending with a letter or number.");
  if (problem === "reserved") throw new PublishError("reserved_slug", "That address is reserved. Try another.");
}

export async function slugAvailable(db: Db, slug: string, projectId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: publications.id })
    .from(publications)
    .where(and(eq(publications.slug, slug), ne(publications.projectId, projectId)))
    .limit(1);
  return !row;
}

/**
 * Contracts this code needs that aren't deployed on the project's chain. An address from an older
 * version of the contracts doesn't count: its functions may not match this front end.
 */
export async function undeployedContracts(db: Db, project: Pick<Project, "id" | "chainId">, files: Record<string, string>): Promise<string[]> {
  const { names, live } = await contractState(db, project, files);
  return names.filter((n) => !live.includes(n));
}

/**
 * Ways the contracts this app uses on Celo mainnet can lose or trap people's money (D270), read from the source that was
 * deployed, not from the project's current files. The deploy gate refuses these now, so what is found here was deployed
 * before it did. A deployment with no stored source is let through with a log line, since there is nothing to read.
 */
export async function deployedMoneyProblems(db: Db, project: Pick<Project, "id" | "chainId">, files: Record<string, string>, check = moneyProblems): Promise<string[]> {
  if (project.chainId !== celo.id || (await matchesShippedSource(db, project.id, files))) return [];
  const { names } = await contractState(db, project, files);
  if (!names.length) return [];
  const rows = await db
    .select({ name: deployments.contractName, master: deployments.master, sourceHash: deployments.sourceHash, input: deployments.stdJsonInput })
    .from(deployments)
    .where(and(eq(deployments.projectId, project.id), eq(deployments.chainId, celo.id)))
    .orderBy(desc(deployments.createdAt));
  const problems = new Set<string>();
  const read = new Set<string>();
  for (const name of names) {
    const row = rows.find((r) => r.name === name);
    // A pointer to one of GoodBuild's own shared contracts has no code of its own to read.
    if (!row || row.master || read.has(row.sourceHash)) continue;
    read.add(row.sourceHash);
    const sources = Object.entries((row.input as { sources?: Record<string, { content?: string }> } | null)?.sources ?? {});
    const own = Object.fromEntries(sources.filter(([f]) => f.startsWith("contracts/")).map(([f, s]) => [f, s.content ?? ""]));
    if (!Object.keys(own).length) console.warn("[publish] no stored source, so its contract wasn't checked:", project.id, name);
    else for (const p of await check(own)) problems.add(p);
  }
  return [...problems];
}

export interface PublishStatus {
  slug: string;
  /** Live right now. False if never published, unpublished or taken down. */
  live: boolean;
  disabled: boolean;
  /** Once published, this project keeps the same public address on every update. */
  addressLocked: boolean;
  publishedVersion: number | null;
  currentVersion: number;
  /** Contracts that would show the demo notice if published now. */
  undeployed: string[];
  hasApp: boolean;
}

async function suggestedSlug(db: Db, project: Pick<Project, "id" | "name">): Promise<string> {
  const base = slugFromName(project.name);
  if (await slugAvailable(db, base, project.id)) return base;
  const suffix = project.id.slice(0, 6);
  return `${base.slice(0, SUGGESTED_SLUG_MAX_LENGTH - suffix.length - 1).replace(/-+$/, "")}-${suffix}`;
}

async function publicationOf(db: Db, projectId: string): Promise<Publication | undefined> {
  const [row] = await db.select().from(publications).where(eq(publications.projectId, projectId)).limit(1);
  return row;
}

export async function publishStatus(db: Db, project: Project): Promise<PublishStatus> {
  const [row, files] = await Promise.all([publicationOf(db, project.id), loadFiles(db, project.id)]);
  return {
    slug: row?.slug ?? (await suggestedSlug(db, project)),
    live: Boolean(row && !row.unpublishedAt && !row.disabledAt),
    disabled: Boolean(row?.disabledAt),
    addressLocked: Boolean(row),
    publishedVersion: row && !row.unpublishedAt ? row.versionNumber : null,
    currentVersion: project.currentVersion,
    undeployed: await undeployedContracts(db, project, files),
    hasApp: "src/App.tsx" in files && !isStarterApp(files["src/App.tsx"]),
  };
}

function isUniqueViolation(error: unknown): boolean {
  const code = (e: unknown) => (e as { code?: string } | null)?.code;
  return code(error) === "23505" || code((error as { cause?: unknown } | null)?.cause) === "23505";
}

/** Where a visitor reports this app, on the main site. */
function reportUrl(slug: string): string | undefined {
  const domain = process.env.APP_DOMAIN;
  if (!domain) return undefined;
  return `${/^(localhost|127\.)/.test(domain) ? "http" : "https"}://${domain}/report?app=${slug}`;
}

/** Build the saved version and swap it in. The old files stay live if anything fails. */
export async function publishApp(db: Db, project: Project, slug: string, deps: { build?: typeof buildPublishedApp; client?: Pick<PublicClient, "readContract">; moneyProblems?: typeof moneyProblems } = {}): Promise<PublishStatus> {
  assertSlug(slug);
  if (project.turnStartedAt) throw new PublishError("busy", "Wait for the build to finish, then publish.");
  const existing = await publicationOf(db, project.id);
  if (existing?.disabledAt) throw new PublishError("disabled", "This app was taken down and can't be published.");
  if (existing && existing.slug !== slug) throw new PublishError("slug_locked", "This project's address can't be changed after its first publish.");
  if (!(await slugAvailable(db, slug, project.id))) throw new PublishError("slug_taken", "That address is taken. Try another.");

  const saved = await loadFiles(db, project.id);
  if (!("src/App.tsx" in saved) || isStarterApp(saved["src/App.tsx"])) {
    throw new PublishError("build_failed", "Build your app first. This project is still the starter page.");
  }
  const parsedRules = parseDataRules(saved[DATA_RULES_PATH]);
  const signIn = parseSignIn(saved[DATA_RULES_PATH]);
  const { rules: dataRules } = parsedRules;
  const ruleIssues = [...parsedRules.issues, ...signIn.issues];
  if (ruleIssues.length) throw new PublishError("build_failed", "The app's data rules aren't valid.", ruleIssues);
  // D270: don't send more people to a contract that can lose their money. What is already live stays as it is.
  const atRisk = await deployedMoneyProblems(db, project, saved, deps.moneyProblems);
  if (atRisk.length) {
    throw new PublishError("money_at_risk", "This app's contract on Celo could lose people's money or lock it in for good. Ask the builder to fix the contract, deploy it again, then publish.", atRisk);
  }
  // Public (docs/APP_DATA.md). Keeps its value across republishing, so a built page never goes stale.
  const clientId = existing?.clientId ?? `gbc_${randomBytes(16).toString("hex")}`;
  const undeployed = await undeployedContracts(db, project, saved);
  // The current data helpers, so an app published from an older project gets today's rules support (D34).
  // And the current wallet layer, so older projects get the wallet list, WalletConnect and MiniPay (D36).
  const files = withCurrentWalletHelpers(withCurrentDataHelpers(await withCurrentAddresses(db, project.id, saved)), project.chainId);

  const store = dbAssetStore(db);
  const assets: Array<{ name: string; mime: string; bytes: Uint8Array }> = [];
  for (const info of await store.list(project.id)) {
    if (info.kind === "reference") continue;
    const asset = await store.get(project.id, info.id);
    if (asset) assets.push({ name: asset.name, mime: asset.mime, bytes: asset.bytes });
  }

  const [owner] = await db.select({ showBadge: users.showBadge }).from(users).where(eq(users.id, project.ownerId)).limit(1);

  let built: PublishedFile[];
  try {
    const changeableContract = await hasChangeableContracts(db, project, saved, deps.client ?? publicClientFor(project.chainId));
    // A 28-day product whose contracts are still GoodBuild's own, byte for byte (D206): not called unaudited (D221).
    const shippedContracts = await matchesShippedSource(db, project.id, saved);
    built = await (deps.build ?? buildPublishedApp)({ files, assets, title: project.name, reportUrl: reportUrl(slug), hasUndeployedContracts: undeployed.length > 0, dataClientId: clientId, changeableContract, shippedContracts, showBadge: owner?.showBadge ?? true, walletConnectProjectId: walletConnectProjectId() });
  } catch (error) {
    if (error instanceof PublishBuildError) throw new PublishError("build_failed", error.message, error.details);
    throw error;
  }

  try {
    await db.transaction(async (tx) => {
      const values = { slug, versionNumber: project.currentVersion, hasUndeployedContracts: undeployed.length > 0, publishedAt: new Date(), unpublishedAt: null, dataRules, emailSignIn: signIn.email };
      const [row] = await tx
        .insert(publications)
        .values({ projectId: project.id, clientId, ...values })
        .onConflictDoUpdate({ target: publications.projectId, set: values })
        .returning({ id: publications.id });
      await tx.delete(publicationFiles).where(eq(publicationFiles.publicationId, row.id));
      await tx.insert(publicationFiles).values(built.map((f) => ({ publicationId: row.id, path: f.path, mime: f.mime, bytes: f.bytes })));
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new PublishError("slug_taken", "That address is taken. Try another.");
    throw error;
  }
  // Only when the app goes from not live to live: publishing a new version of a live app isn't a new app.
  if (!existing || existing.unpublishedAt) await enqueueForProject(db, { kind: "AppPublished", key: `published:${project.id}:${Date.now()}`, projectId: project.id });
  return publishStatus(db, project);
}

/** Take the app offline and delete its files. The project keeps its address. */
export async function unpublishApp(db: Db, project: Project): Promise<PublishStatus> {
  const existing = await publicationOf(db, project.id);
  if (!existing || existing.unpublishedAt) throw new PublishError("not_published", "This app isn't published.");
  await db.transaction(async (tx) => {
    await tx.update(publications).set({ unpublishedAt: new Date() }).where(eq(publications.id, existing.id));
    await tx.delete(publicationFiles).where(eq(publicationFiles.publicationId, existing.id));
  });
  await enqueueForProject(db, { kind: "AppUnpublished", key: `unpublished:${project.id}:${Date.now()}`, projectId: project.id });
  return publishStatus(db, project);
}

/** One file of a live app, or null if the app or file isn't available. */
export async function publishedFile(db: Db, slug: string, filePath: string): Promise<{ mime: string; bytes: Uint8Array } | null> {
  const [row] = await db
    .select({ mime: publicationFiles.mime, bytes: publicationFiles.bytes, unpublishedAt: publications.unpublishedAt, disabledAt: publications.disabledAt })
    .from(publications)
    .innerJoin(publicationFiles, eq(publicationFiles.publicationId, publications.id))
    .where(and(eq(publications.slug, slug), eq(publicationFiles.path, filePath)))
    .limit(1);
  if (!row || row.unpublishedAt || row.disabledAt) return null;
  return { mime: row.mime, bytes: row.bytes };
}

/** GoodBuild's WalletConnect project id, shared by every published app (D36). Public, like the main site's. */
export function walletConnectProjectId(): string | undefined {
  // Read at run time: Next.js would otherwise inline the build's value for a NEXT_PUBLIC_ name.
  const id = process.env["NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID"]?.trim();
  return id && /^[A-Za-z0-9_-]{8,64}$/.test(id) ? id : undefined;
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  // Google Fonts <link>s are allowed by the design guides; React style props need inline styles.
  "style-src 'self' 'unsafe-inline' https:",
  "font-src 'self' data: https:",
  "img-src 'self' data: https:",
  // WalletConnect: the relay (wss://relay.walletconnect.org), its RPC and pulse endpoints are https:/wss:.
  "connect-src 'self' https: wss:",
  // WalletConnect's Verify API loads a hidden iframe from this host to attest the app's domain to the
  // wallet (@walletconnect/core 2.26). Otherwise the same as default-src.
  "frame-src 'self' https://verify.walletconnect.org",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/** Headers for a published file. Hashed bundles never change; HTML must always be revalidated. */
export function publishedHeaders(filePath: string, mime: string, size: number): Record<string, string> {
  const cache = filePath === "index.html" ? "no-cache" : filePath.startsWith("assets/") ? "public, max-age=3600" : "public, max-age=31536000, immutable";
  return {
    "Content-Type": mime,
    "Content-Length": String(size),
    "Cache-Control": cache,
    "Content-Security-Policy": CSP,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  };
}
