import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import { shareCardTag } from "@/lib/share";
import { getDb } from "@/server/db/client";
import { isShareCode, loadShareCard, type ShareCard } from "@/server/share";

/**
 * A share link's preview card for chat-app link previews and the share image (D243), cached so a link
 * posted in a busy group doesn't hit Postgres for every unfurl. Stopping the link drops it at once
 * (`shareCardTag`); anything else that hides the link (a takedown, another server's cache) shows within two minutes.
 */
export async function cachedShareCard(code: string): Promise<ShareCard | null> {
  "use cache";
  cacheLife({ stale: 30, revalidate: 60, expire: 120 });
  cacheTag(shareCardTag(code));
  if (!isShareCode(code)) return null;
  return loadShareCard(await getDb(), code);
}
