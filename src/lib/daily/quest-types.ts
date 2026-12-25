/**
 * The quest types of the 28-day challenge (D253, D265): shared by the server's draw and the pages, so a day's type,
 * name and colour are the same everywhere. Pure, safe in the browser.
 */
export const QUEST_CYCLE = ["ship", "own", "play", "move", "connect", "grow", "show"] as const;
export type QuestType = (typeof QUEST_CYCLE)[number] | "launch";

export const LAUNCH_DAY = 28;

/** The person's round of 28 days: 1 for days 1 to 28, 2 for days 29 to 56 (D267). */
export const roundOf = (position: number) => Math.max(1, Math.ceil(position / LAUNCH_DAY));
/** The last day of that round, never past the last app there is. */
export const roundEnd = (position: number, apps = Infinity) => Math.min(roundOf(position) * LAUNCH_DAY, Math.max(LAUNCH_DAY, apps));

/** The type for a person's day number. Seven types, so each column of the 28-day grid is one type, in every round. */
export function questTypeFor(position: number): QuestType {
  if (position >= LAUNCH_DAY && position % LAUNCH_DAY === 0) return "launch";
  return QUEST_CYCLE[(Math.max(1, Math.floor(position)) - 1) % QUEST_CYCLE.length];
}

export const QUEST_TYPE_LABEL: Record<QuestType, string> = { ship: "Ship", own: "Own", play: "Play", move: "Move", connect: "Connect", grow: "Grow", show: "Show", launch: "Launch" };

/** Each type's colour and the ink that reads on it (4.5:1 or better), from the violet and pink of the design system. */
export const QUEST_TYPE_COLOUR: Record<QuestType, { bg: string; ink: string }> = {
  ship: { bg: "#592E81", ink: "#FFFFFF" },
  own: { bg: "#A685C8", ink: "#1A0D26" },
  play: { bg: "#FF85D9", ink: "#1A0D26" },
  move: { bg: "#D9C6EC", ink: "#1A0D26" },
  connect: { bg: "#2F1745", ink: "#FFFFFF" },
  grow: { bg: "#7A4FA6", ink: "#FFFFFF" },
  show: { bg: "#1A0B22", ink: "#FFFFFF" },
  launch: { bg: "#592E81", ink: "#FFFFFF" },
};

export const LEVEL_LABEL = { 1: "Easy", 2: "Medium", 3: "Hard" } as const;
export type QuestLevel = keyof typeof LEVEL_LABEL;

/** "4h 12m", "12m", "under a minute". */
export function timeLeft(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return "under a minute";
  const h = Math.floor(minutes / 60);
  return h ? `${h}h ${minutes % 60}m` : `${minutes}m`;
}
