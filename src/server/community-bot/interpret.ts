/**
 * The interpretation layer (D255): one small model call that says what a message is asking for, so the bot picks
 * the right tool instead of only searching the notes. Returns JSON; a bad or missing reply falls back to word
 * checks, so the bot never stops answering because the model misbehaved.
 */
import { z } from "zod";

import { extractWallet } from "./rewards-check";

export const INTENTS = ["reward_missing", "wallet_check", "fees", "question", "smalltalk", "off_topic"] as const;
export type Intent = (typeof INTENTS)[number];

export interface Interpretation {
  intent: Intent;
  /** The person asks for someone else ("my friend's reward", "someone's G$"). */
  forSomeoneElse: boolean;
  /** Lowercased 0x address found in the message, if any. Read from the text, never from the model. */
  wallet: string | null;
}

export const INTERPRET_SYSTEM = `You sort messages sent to GoodBuild Helper, the help bot of GoodBuildIt (an AI app builder for GoodDollar G$ on Celo, with a 28-day build that pays daily G$ rewards and bonuses).
Reply with ONLY a JSON object, no other text: {"intent": "...", "forSomeoneElse": true|false}
intent is one of:
- "reward_missing": a 28-day build reward, G$ reward, bonus or payout has not arrived in their wallet, was not credited, is late, is missing, or is less than expected. NOT cash outs to a bank or airtime: those are "question".
- "wallet_check": they sent a wallet address so it can be checked, or ask to check their wallet or rewards.
- "fees": whether free network fees (gas sponsorship) are on right now, or why a deploy asks for CELO.
- "question": any other question about GoodBuildIt, building apps, credits, CELO, G$, verification, voting, the 28-day build, cash out, airtime, referrals or the hackathon.
- "smalltalk": greetings, thanks, jokes, chat.
- "off_topic": anything else.
forSomeoneElse is true only when they ask on behalf of another person ("my friend", "someone", "she", "he", "they").
Messages may be in Nigerian Pidgin.`;

const schema = z.object({ intent: z.enum(INTENTS), forSomeoneElse: z.boolean().optional().default(false) });

/** Parse the model's reply; null when it isn't the JSON asked for. */
export function parseInterpretation(raw: string): Omit<Interpretation, "wallet"> | null {
  const json = raw.match(/\{[\s\S]*\}/)?.[0];
  if (!json) return null;
  try {
    return schema.parse(JSON.parse(json));
  } catch {
    return null;
  }
}

const REWARD_WORDS = /\b(rewards?|gd|g dollar|gooddollar|bonus(es)?|payouts?|paid|streak)\b|g\$/i;
/** Cash outs and airtime live in other tables the wallet check doesn't read: those go to the notes and the team. */
const CASH_OUT_WORDS = /\b(cash ?out|withdraw\w*|bank|airtime|naira (didn'?t|not)|paycrest|jara|goodcash)\b/i;
const MISSING_WORDS = /\b(not|never|no|haven'?t|hasn'?t|didn'?t|don'?t|yet|missing|late|delay(ed)?|credited|received|receive|arrived?|reflect(ed)?|show(ing|ed)? up|where|still|pending|stuck|wahala|never enter|no enter)\b/i;

/** Word checks used when the model gives no usable answer. */
export function fallbackInterpretation(text: string): Omit<Interpretation, "wallet"> {
  const t = text.toLowerCase();
  const forSomeoneElse = /\b(someone'?s?|somebody'?s?|my (friend|brother|sister|guy|person)|her|his|their|she|he|they)\b/.test(t);
  if (REWARD_WORDS.test(t) && MISSING_WORDS.test(t) && !CASH_OUT_WORDS.test(t)) return { intent: "reward_missing", forSomeoneElse };
  if (/\b(free (network )?fees?|gas|sponsor(ship)?|\/fees)\b/.test(t)) return { intent: "fees", forSomeoneElse };
  return { intent: "question", forSomeoneElse };
}

/** What the message asks for. `write` is the model (system, prompt) → text; it may throw. */
export async function interpret(text: string, write: ((system: string, prompt: string) => Promise<string>) | undefined): Promise<Interpretation> {
  const wallet = extractWallet(text);
  let parsed: Omit<Interpretation, "wallet"> | null = null;
  if (write) parsed = parseInterpretation(await write(INTERPRET_SYSTEM, `Message: ${text.slice(0, 800)}`).catch(() => ""));
  let base = parsed ?? fallbackInterpretation(text);
  // Even if the model calls a bank cash out a missing reward, the wallet check can't see it.
  if (base.intent === "reward_missing" && CASH_OUT_WORDS.test(text)) base = { ...base, intent: "question" };
  // An address with a reward-ish ask, or a bare address, is a wallet check whatever the model said.
  if (wallet && (base.intent === "reward_missing" || base.intent === "question" || base.intent === "off_topic" || text.trim().length < 60)) return { ...base, intent: "wallet_check", wallet };
  return { ...base, wallet };
}
