/**
 * Welcomes (D247): one message per wave of joins, so 30 people joining in a minute get one hello, not 30.
 * The previous welcome is deleted so the group doesn't fill with them.
 */
import type { Button, TgUser } from "./telegram";

export const SITE = "https://goodbuildit.xyz";

export function names(users: TgUser[]): string {
  const list = [...new Set(users.filter((u) => !u.is_bot).map((u) => u.first_name.trim().slice(0, 30)).filter(Boolean))];
  if (list.length === 0) return "";
  if (list.length === 1) return list[0];
  if (list.length <= 4) return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
  return `${list.slice(0, 3).join(", ")} and ${list.length - 3} others`;
}

export function welcomeText(users: TgUser[]): string | null {
  const who = names(users);
  if (!who) return null;
  return [
    `Welcome ${who}! 👋`,
    "",
    "GoodBuildIt lets you describe an app in plain words, and our AI builds it on Celo for you. No coding needed.",
    "",
    "Do the 28-day build to earn G$ every day, and verify with GoodDollar to get 40 free credits.",
    "",
    "Got a question? Tag me or reply to this message and I'll answer. The team will never DM you first, so stay safe.",
  ].join("\n");
}

export function welcomeButtons(botUsername?: string): Button[][] {
  const rows: Button[][] = [[{ text: "Start building", url: SITE }, { text: "28-day build", url: `${SITE}/home/daily` }]];
  if (botUsername) rows.push([{ text: "Ask me privately", url: `https://t.me/${botUsername}?start=hi` }]);
  return rows;
}

export const HELP_TEXT =
  "Hi! I'm the GoodBuild Helper. Ask me anything about GoodBuildIt: building your app, credits, network fees and CELO, the 28-day build and rewards, cash out, verifying with GoodDollar, or the hackathon.\n\nIn the group, tag me or reply to one of my messages. Use /fees to see if free network fees are on right now.";

/** Collects joins for a short window, then hands them over once. */
export class JoinBatcher {
  private pending = new Map<number, TgUser[]>();
  private timers = new Map<number, ReturnType<typeof setTimeout>>();
  constructor(
    private flush: (chatId: number, users: TgUser[]) => void,
    private waitMs = 45_000,
  ) {}
  add(chatId: number, users: TgUser[]) {
    this.pending.set(chatId, [...(this.pending.get(chatId) ?? []), ...users]);
    if (this.timers.has(chatId)) return;
    this.timers.set(
      chatId,
      setTimeout(() => {
        const all = this.pending.get(chatId) ?? [];
        this.pending.delete(chatId);
        this.timers.delete(chatId);
        this.flush(chatId, all);
      }, this.waitMs),
    );
  }
}
