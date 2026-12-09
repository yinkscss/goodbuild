import { allocateHackathonRewards, REWARD_SLOTS } from "./hackathon-rewards";

export type League = "Gold" | "Silver" | "Bronze";

/** Approvals received for each league (D133). Lowered from 10/40/100 once approvals were capped at 3 each. */
export const LEAGUE_AT = { Bronze: 5, Silver: 15, Gold: 30 } as const;

/** Leagues are decided by approvals only. They carry a badge, never money. */
export function leagueFor(approvals: number): League | null {
  if (approvals >= LEAGUE_AT.Gold) return "Gold";
  if (approvals >= LEAGUE_AT.Silver) return "Silver";
  if (approvals >= LEAGUE_AT.Bronze) return "Bronze";
  return null;
}

type Entry = { id: string; liveUrl: string; approvals: number; /** Rank in the latest earlier-day snapshot, if there is one (D134). */ prevRank?: number | null; /** Weeks this project won Rising Star (D135). */ stars?: number[] };

export interface LadderRow<T extends Entry> {
  entry: T & { rank: number; baseGd: number; topupGd: number; totalGd: number };
  league: League | null;
  inPrizeZone: boolean;
  /** Places gained since the last snapshot (positive = up, negative = down, 0 = same or unknown). */
  moved: number;
  /** Weeks this project won Rising Star. */
  stars: number[];
}

export interface Ladder<T extends Entry> {
  /** Published projects, best first. Ideas without a live app are not ranked. */
  rows: Array<LadderRow<T>>;
  /** Projects entered without a live app yet: listed under the ranks, not ranked or paid until they go live. */
  ideas: T[];
  /** The caller's own row, if they have a published project. */
  mine: LadderRow<T> | null;
  /** More approvals the caller needs to reach the prize zone (0 when already in it). */
  gapToPrizeZone: number | null;
}

/**
 * Build the ranked ladder from the public entry list; `myId` marks the viewer's own project. `zone` is
 * how many places count as the prize zone: the top 3 by default.
 */
export function buildLadder<T extends Entry>(entries: T[], myId?: string | null, zone: number = REWARD_SLOTS): Ladder<T> {
  const rows = allocateHackathonRewards(entries)
    .filter((e): e is typeof e & { rank: number } => e.rank !== null)
    .map((entry) => ({
      entry,
      league: leagueFor(entry.approvals),
      inPrizeZone: entry.rank <= zone,
      moved: entry.prevRank ? entry.prevRank - entry.rank : 0,
      stars: entry.stars ?? [],
    }));
  const mine = myId ? (rows.find((r) => r.entry.id === myId) ?? null) : null;
  let gap: number | null = null;
  if (mine) {
    if (mine.inPrizeZone) gap = 0;
    else {
      // Smallest k so that k more approvals put this project in the prize zone, ties included.
      for (let k = 1; k <= 100_000; k++) {
        const test = allocateHackathonRewards(
          entries.map((e) => (e.id === myId ? { ...e, approvals: e.approvals + k } : e)),
        ).find((e) => e.id === myId);
        if (test && test.rank !== null && test.rank <= zone) {
          gap = k;
          break;
        }
      }
    }
  }
  return { rows, ideas: entries.filter((e) => !e.liveUrl), mine, gapToPrizeZone: gap };
}
