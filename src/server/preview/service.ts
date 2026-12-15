import "server-only";

import { createHash, createHmac } from "node:crypto";

import { previewLabel, publishedAppUrl } from "@/lib/published-host";
import { loadFiles } from "@/server/agent/store";
import { withCurrentDataHelpers, withCurrentWalletHelpers } from "@/server/agent/template";
import { sessionSecret } from "@/server/auth/config";
import type { Db } from "@/server/db/client";
import type { Project } from "@/server/db/schema";
import { withCurrentAddresses } from "@/server/deploy/addresses";
import { buildPublishedApp, PublishBuildError } from "@/server/publish/build";

import { previewBridge } from "./bridge";
import { getPreview, putPreview } from "./cache";

/**
 * GoodBuild's own preview (D69): the saved project built with the publish bundler and served on a
 * host of its own, so the preview no longer depends on CodeSandbox's bundler or a CDN, and what the
 * owner sees is built the way the published app will be.
 */

const LABEL = "goodbuild/preview-host/v1";

/**
 * The project's preview host token: the same for every build of a project, so the preview keeps
 * its origin (and with it the wallet's permission and anything the app stored in the browser).
 * Derived with a key of its own, never the raw session secret, and not guessable from the project id.
 */
export function previewToken(projectId: string): string {
  return derivedToken(LABEL, projectId);
}

/**
 * A share link's preview host token (D238): its own origin, apart from the owner's preview, so a
 * visitor's browser never shares storage or wallet permission with the owner's workspace preview.
 */
export function sharePreviewToken(code: string): string {
  return derivedToken("goodbuild/share-preview/v1", code);
}

function derivedToken(label: string, value: string): string {
  const key = createHmac("sha256", Buffer.from(sessionSecret())).update(label).digest();
  return createHmac("sha256", key).update(value).digest("hex").slice(0, 32);
}

export class PreviewBuildError extends Error {
  constructor(
    message: string,
    readonly details: string[] = [],
  ) {
    super(message);
  }
}

export interface PreviewInfo {
  url: string;
  /** The preview's origin: the workspace only listens to messages from it. */
  origin: string;
  buildId: string;
  /** False when this call reused the build already in memory. */
  rebuilt: boolean;
}

/** A fingerprint of everything the build depends on. */
function buildIdOf(files: Record<string, string>): string {
  const hash = createHash("sha256");
  for (const path of Object.keys(files).sort()) hash.update(path).update("\0").update(files[path]).update("\0");
  return hash.digest("hex").slice(0, 16);
}

/** Build the project's saved files (or reuse the build of the same files) and say where it is served. */
export async function buildPreview(db: Db, project: Pick<Project, "id" | "name" | "chainId">, requestHost: string | null, domain: string, deps: { build?: typeof buildPublishedApp } = {}): Promise<PreviewInfo> {
  return buildFiles(db, project, await loadFiles(db, project.id), previewToken(project.id), requestHost, domain, deps);
}

/**
 * Build a shared version for its share page (D238): the files the owner shared, with the original's deployed
 * addresses, so a visitor tries the real app. Served from the share link's own preview host.
 */
export async function buildSharedPreview(db: Db, project: Pick<Project, "id" | "name" | "chainId">, code: string, files: Record<string, string>, requestHost: string | null, domain: string, deps: { build?: typeof buildPublishedApp; assetIds?: string[] } = {}): Promise<PreviewInfo> {
  return buildFiles(db, project, files, sharePreviewToken(code), requestHost, domain, { build: deps.build, share: { code, assetIds: deps.assetIds ?? [] } });
}

async function buildFiles(db: Db, project: Pick<Project, "id" | "name" | "chainId">, saved: Record<string, string>, token: string, requestHost: string | null, domain: string, deps: { build?: typeof buildPublishedApp; share?: { code: string; assetIds: string[] } }): Promise<PreviewInfo> {
  // Numbered before any waiting, so "started earlier" means just that.
  const seq = ++buildCounter.n;
  if (!("src/App.tsx" in saved)) throw new PreviewBuildError("This project has no app to preview yet.");
  // The same files publishing builds: deployed addresses and today's wallet and data helpers.
  const files = withCurrentWalletHelpers(withCurrentDataHelpers(await withCurrentAddresses(db, project.id, saved)), project.chainId);
  const url = publishedAppUrl(previewLabel(token), requestHost, domain);
  const buildId = buildIdOf(deps.share ? { ...files, "\0assets": [...deps.share.assetIds].sort().join(",") } : files);
  const info = { url: `${url}/?b=${buildId}`, origin: new URL(url).origin, buildId };

  const cached = getPreview(token);
  if (cached && cached.buildId === buildId && cached.projectId === project.id) return { ...info, rebuilt: false };

  // The same build already running (several visitors opening one share link at once): wait for it instead of bundling again.
  const key = `${token}:${buildId}`;
  const running = inflight.get(key);
  if (running) {
    await running;
    return { ...info, rebuilt: true };
  }
  const job = (async () => {
    try {
      // No assets: the preview host serves uploads straight from the asset store. No WalletConnect and
      // no data id, like the Sandpack preview: browser wallets only, and saved data stays in the browser.
      const built = await (deps.build ?? buildPublishedApp)({ files, assets: [], title: project.name, hasUndeployedContracts: false, preview: { bridge: previewBridge } });
      // A build that started earlier (an older version) must not replace one that started later.
      const current = getPreview(token);
      if (!current || current.seq <= seq) putPreview(token, project.id, buildId, built, Date.now(), deps.share, seq);
    } catch (error) {
      if (error instanceof PublishBuildError) throw new PreviewBuildError(error.message, error.details);
      throw error;
    }
  })();
  inflight.set(key, job);
  try {
    await job;
  } finally {
    // Gone on success and on failure, so a failed build can be tried again.
    inflight.delete(key);
  }
  return { ...info, rebuilt: true };
}

// On globalThis like the cache: one map however many times Next loads this module.
const shared = globalThis as { __gbPreviewBuilds?: Map<string, Promise<void>>; __gbPreviewSeq?: { n: number } };
const inflight: Map<string, Promise<void>> = (shared.__gbPreviewBuilds ??= new Map());
const buildCounter: { n: number } = (shared.__gbPreviewSeq ??= { n: 0 });

/**
 * Headers for a preview file. Like a published app's, except that the workspace may frame it, and
 * nothing is cached or indexed: the address is a private one.
 */
export function previewHeaders(mime: string, size: number, workspaceOrigin: string): Record<string, string> {
  return {
    "Content-Type": mime,
    "Content-Length": String(size),
    "Cache-Control": "no-store",
    "Content-Security-Policy": [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https:",
      "font-src 'self' data: https:",
      "img-src 'self' data: https:",
      "connect-src 'self' https: wss:",
      "frame-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      `frame-ancestors ${workspaceOrigin}`,
    ].join("; "),
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer",
  };
}

/** The main site's origin, the only page allowed to frame a preview. */
export function workspaceOrigin(requestHost: string | null, env: NodeJS.ProcessEnv = process.env): string {
  const domain = env.APP_DOMAIN;
  if (domain && env.NODE_ENV === "production" && !/^(localhost|127\.)/.test(domain)) return `https://${domain}`;
  // Development: the main site is the preview host without its label, on the same port.
  const [hostname, port] = (requestHost ?? "localhost").split(":");
  const main = hostname.replace(/^pv-[0-9a-f]{32}\./, "");
  return `http://${main}${port ? `:${port}` : ""}`;
}
