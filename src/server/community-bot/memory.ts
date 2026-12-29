/**
 * What the bot remembers of a conversation (D274): the last few messages between one person and the bot in one
 * chat, so a follow-up ("how long does that take?") is understood. Kept per chat AND person, so what someone says
 * in a private chat (their wallet, their rewards) never reaches an answer in the group. Pure; storage is in store.ts.
 */
import { extractWallet } from "./rewards-check";

export interface Turn {
  role: "member" | "bot";
  text: string;
  at: Date;
}

/** What is known about a message besides its own words. */
export interface Context {
  /** Oldest first. */
  turns: Turn[];
  /** The bot's message this one replies to, when it isn't already in `turns` (an answer it gave someone else). */
  replyingTo?: string;
  /** Their exact words, for the answer prompt when the question was rewritten. */
  said?: string;
}

export const NO_CONTEXT: Context = { turns: [] };

/** A conversation is the last messages within this time; everything is deleted after KEEP_DAYS. */
export const MEMORY_TURNS = 12;
export const MEMORY_HOURS = 72;
export const KEEP_DAYS = 7;

const oneLine = (s: string, max: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
};

export const hasContext = (c: Context) => c.turns.length > 0 || Boolean(c.replyingTo);

/** The conversation as plain lines, oldest first; empty string when there is none. */
export function conversationText(c: Context, maxPerTurn = 500): string {
  const lines = c.turns.map((t) => `${t.role === "bot" ? "Helper" : "Member"}: ${oneLine(t.text, maxPerTurn)}`);
  if (c.replyingTo) lines.push(`Helper (the message they are replying to): ${oneLine(c.replyingTo, maxPerTurn)}`);
  return lines.join("\n");
}

/** Leaves out the replied-to text when the conversation already has it. */
export function makeContext(turns: Turn[], replyingTo?: string): Context {
  const known = replyingTo && turns.some((t) => t.role === "bot" && t.text.slice(0, 500) === replyingTo.slice(0, 500));
  return replyingTo && !known ? { turns, replyingTo } : { turns };
}

/** The wallet this person last sent in this chat, read from their own words only. */
export function lastWallet(c: Context): string | null {
  for (const t of [...c.turns].reverse()) {
    const w = t.role === "member" ? extractWallet(t.text) : null;
    if (w) return w;
  }
  return null;
}
