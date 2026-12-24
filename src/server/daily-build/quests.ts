import { createHash } from "node:crypto";

import type { DailyBuild, QuestType } from "@/server/agent/daily-builds/types";

/**
 * The pool of 50 quests (D253). The challenge stays 28 days with the same streak and pay; what changes is which product
 * a person builds. Their own day number sets the quest type (day 1 Ship, 2 Own, 3 Play, 4 Move, 5 Connect, 6 Grow,
 * 7 Show, then again; day 28 is launch day), and the quest inside that type is drawn at random, never the same one twice.
 *
 * Pure: no database, chain or clock. `service.ts` stores each draw (daily_draws) so a refresh never changes it.
 */

export type { QuestType };

export const QUEST_CYCLE: QuestType[] = ["ship", "own", "play", "move", "connect", "grow", "show"];
export const LAUNCH_DAY = 28;

export const QUEST_TYPE_LABEL: Record<QuestType, string> = {
  ship: "Ship",
  own: "Own",
  play: "Play",
  move: "Move",
  connect: "Connect",
  grow: "Grow",
  show: "Show",
  launch: "Launch",
};

/** What each type asks, in one plain line for the day card. */
export const QUEST_TYPE_LINE: Record<QuestType, string> = {
  ship: "Ship a working app on Celo.",
  own: "Make something people can own: an NFT.",
  play: "Ship a game people play with G$.",
  move: "Make it move: an app with smooth animation.",
  connect: "Use a contract another builder made.",
  grow: "Get real, verified people to use your app.",
  show: "Show your app and collect verified votes.",
  launch: "Launch day: your best app, and 20 verified votes.",
};

/** The line while a type has no quests of its own yet and today builds one of the 28 live products instead (step 1). */
export function fallbackLine(type: QuestType, product?: Pick<DailyBuild, "kind" | "contract">): string {
  // Ship, Play and Own are met by a live app, game or NFT app, when that is what was drawn.
  if ((type === "ship" || type === "play" || type === "own") && (!product || preferred(type, product))) return QUEST_TYPE_LINE[type];
  return `${QUEST_TYPE_LABEL[type]} quests open soon. Today, build this one to keep your streak.`;
}

/** The type for a person's day number (1 to 28). */
export function questTypeFor(position: number): QuestType {
  if (position >= LAUNCH_DAY) return "launch";
  return QUEST_CYCLE[(Math.max(1, Math.floor(position)) - 1) % QUEST_CYCLE.length];
}

/** The person's week (1 to 4) for a day number. */
export const weekOf = (position: number) => Math.min(4, Math.floor((Math.max(1, position) - 1) / 7) + 1);

/** Grow and Show targets rise with the week: 3, 5, 8, 10 verified users or votes. Launch day is 20 votes. */
export function questTarget(type: QuestType, position: number): number | null {
  if (type === "launch") return 20;
  if (type === "grow" || type === "show") return [3, 5, 8, 10][weekOf(position) - 1];
  return null;
}

/**
 * The live products a type prefers while its own quests aren't ready (the fallback). Ship takes apps, Play takes games,
 * Own takes the NFT apps. The rest take any product. An empty preferred pool falls back to every unused product, so a
 * streak never breaks for lack of a quest.
 */
export function preferred(type: QuestType, b: Pick<DailyBuild, "kind" | "contract">): boolean {
  if (type === "ship") return b.kind === "app";
  if (type === "play") return b.kind === "game";
  if (type === "own") return b.contract === "nft";
  return true;
}

/** A number from 0 to n-1 that depends only on the seed: the same person on the same day always gets the same pick. */
export function seededIndex(seed: string, n: number): number {
  const h = createHash("sha256").update(seed).digest();
  return h.readUInt32BE(0) % n;
}

export interface DrawInput {
  root: string;
  gdDay: string;
  position: number;
  /** Catalog numbers the person has already built. Never drawn again. */
  doneDays: Set<number>;
  /** False puts the draw back to the first 28 products (DAILY_QUEST_APPS=off). */
  questApps?: boolean;
}

/** The first and simplest products: "no simple apps" (D253). Out of the draw once the quest apps are in; projects already made with them still work. */
export const RETIRED_FROM_DRAW: ReadonlySet<string> = new Set(["tip-jar", "class-poll"]);

/**
 * Today's product for a person, or null when every product is used. In order: a quest app made for today's type (D265),
 * one of the first 28 of the type's own kind, any unused quest app, then anything left, so a streak never breaks for
 * lack of a quest.
 */
export function drawProduct<B extends Pick<DailyBuild, "id" | "day" | "kind" | "contract" | "quest">>(builds: readonly B[], input: DrawInput): { type: QuestType; product: B } | null {
  const type = questTypeFor(input.position);
  const questApps = input.questApps ?? true;
  const unused = builds.filter((b) => !input.doneDays.has(b.day) && (questApps || !b.quest)).sort((a, b) => a.day - b.day);
  if (!unused.length) return null;
  const open = questApps ? unused.filter((b) => !RETIRED_FROM_DRAW.has(b.id)) : unused;
  const made = open.filter((b) => b.quest === type);
  const liked = open.filter((b) => !b.quest && preferred(type, b));
  // Play mixes the arcade games with the G$ board games; every other type uses its own quest apps first.
  const own = type === "play" ? [...made, ...liked] : made.length ? made : liked;
  // Launch day's app is kept for launch day.
  const spare = open.filter((b) => b.quest !== "launch");
  const pool = [own, spare, unused].find((p) => p.length)!;
  return { type, product: pool[seededIndex(`${input.root}:${input.gdDay}:${input.position}`, pool.length)] };
}
