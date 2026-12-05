import "server-only";

import type { Db } from "@/server/db/client";

import { publishDailyProduct } from "./publish";
import type { VoteForBrowser } from "./vote";

export interface TapExtrasDeps {
  publish?: (db: Db, user: { id: string }, projectId: string) => Promise<{ url: string; slug: string } | null>;
  /** Plans the FlowState vote for the browser to sign. */
  vote: (completion: { id: string; gdDay: string }) => Promise<VoteForBrowser | null>;
  voteTimeoutMs?: number;
}

/**
 * What rides along with the build tap once the day is counted and paid (D208): publish the product as an app, and plan
 * the FlowState vote. Each is best effort and independent: neither can fail the build, delay the reward (the route runs
 * this after paying) or stop the other.
 */
export async function runTapExtras(
  db: Db,
  user: { id: string },
  done: { completion: { id: string; gdDay: string; projectId: string | null } },
  deps: TapExtrasDeps,
): Promise<{ url: string | null; vote: VoteForBrowser | null }> {
  const { completion } = done;
  const timeout = <T,>(p: Promise<T>, ms: number) =>
    Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timed out")), ms))]);
  const [published, vote] = await Promise.all([
    (async () => {
      try {
        return completion.projectId ? await (deps.publish ?? publishDailyProduct)(db, user, completion.projectId) : null;
      } catch (e) {
        console.warn("[daily-build] publish step failed:", (e as Error).message);
        return null;
      }
    })(),
    (async () => {
      try {
        return await timeout(deps.vote(completion), deps.voteTimeoutMs ?? 12_000);
      } catch (e) {
        console.warn("[daily-build] vote step failed:", (e as Error).message);
        return null;
      }
    })(),
  ]);
  return { url: published?.url ?? null, vote };
}
