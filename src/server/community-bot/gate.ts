/**
 * When the bot speaks (D249): always in a private chat, when tagged, when someone replies to it, or on /ask.
 * In the group it also answers a clear GoodBuildIt question nobody tagged it in, judged by Jev (TypeSafe), so it
 * stays quiet during normal chat. Without a TypeSafe key it only answers when asked directly.
 */
import { z } from "zod";

import type { TgMessage, TgUser } from "./telegram";

export type Trigger = { kind: "direct"; question: string } | { kind: "maybe"; question: string } | { kind: "none" };

export function trigger(m: TgMessage, me: TgUser): Trigger {
  const text = (m.text ?? m.caption ?? "").trim();
  if (!text || m.from?.is_bot) return { kind: "none" };
  const handle = me.username ? `@${me.username.toLowerCase()}` : null;
  const command = text.match(/^\/(ask|start|help|fees)(@\w+)?\b\s*([\s\S]*)$/i);
  if (command) {
    if (command[2] && handle && command[2].toLowerCase() !== handle) return { kind: "none" };
    return { kind: "direct", question: command[3].trim() || `/${command[1].toLowerCase()}` };
  }
  if (m.chat.type === "private") return { kind: "direct", question: text };
  if (handle && text.toLowerCase().includes(handle)) {
    return { kind: "direct", question: text.replace(new RegExp(handle.replace("@", "@?"), "ig"), "").trim() || "/help" };
  }
  if (m.reply_to_message?.from?.id === me.id) return { kind: "direct", question: text };
  // Someone replying to another member is talking to them, not to the bot.
  if (m.reply_to_message && m.reply_to_message.from?.id !== me.id) return { kind: "none" };
  return looksLikeQuestion(text) ? { kind: "maybe", question: text } : { kind: "none" };
}

/** Cheap first look before paying for a classifier call. */
export function looksLikeQuestion(text: string): boolean {
  if (text.length < 12 || text.length > 600) return false;
  return /\?|^(how|what|why|when|where|who|which|can|could|is|are|does|do|did|should|pls|please|abeg|help|i need|i can'?t|my )\b/i.test(text.trim());
}

const answerSchema = z.object({ answers: z.record(z.string(), z.object({ type: z.string(), noul: z.number().optional() })) });

const ABOUT_US =
  "Is the latest message a question or request for help that the GoodBuildIt helper should answer? GoodBuildIt is an AI app builder for GoodDollar (G$) on Celo. Count questions about building apps, credits, network fees or gas, CELO, G$, GoodDollar verification, voting, the 28-day build, streak rewards, cash out, airtime, referrals or the hackathon. Do not count greetings, jokes, opinions, chat between members, or questions about unrelated topics.";

/** Probability (0 to 1) that a group message is a question for the bot; null when Jev isn't available. */
export async function forTheBot(text: string, env: Record<string, string | undefined> = process.env, fetcher: typeof fetch = fetch): Promise<number | null> {
  if (!env.TYPESAFE_API_KEY) return null;
  try {
    const res = await fetcher("https://api.typesafe.ai/v1/systemone", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.TYPESAFE_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: env.JEV_MODEL || "jev-latest", state: { message: text }, questions: { forHelper: { type: "noul", instructions: ABOUT_US } } }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return null;
    return answerSchema.parse(await res.json()).answers.forHelper?.noul ?? null;
  } catch {
    return null;
  }
}

/** Unprompted answers need this much confidence: a wrong interruption costs more than a missed question. */
export const UNPROMPTED_MIN = 0.85;
