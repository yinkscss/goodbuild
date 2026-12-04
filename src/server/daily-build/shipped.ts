import "server-only";

import { eq } from "drizzle-orm";

import type { Db } from "@/server/db/client";
import { dailySources } from "@/server/db/daily-build-schema";

import { contractHash } from "./source";

/**
 * True only for a daily project whose `contracts/` still hash to what the server stored when the day started (D204).
 * Read from the database, never from the request, so nobody can ask for it. Any difference, a missing row, or a
 * project that isn't a daily build gives false, and the deploy service's checks apply in full.
 */
export async function matchesShippedSource(db: Db, projectId: string, files: Record<string, string>): Promise<boolean> {
  const [row] = await db.select({ hash: dailySources.contractHash }).from(dailySources).where(eq(dailySources.projectId, projectId)).limit(1);
  return Boolean(row) && row.hash === contractHash(files);
}
