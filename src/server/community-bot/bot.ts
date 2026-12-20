/**
 * The community helper bot (D249): welcomes joiners, answers questions from the help notes and live facts,
 * warns about scams and pasted secret words, and tells the group when free network fees stop and start.
 * Everything outside is passed in, so tests run it without Telegram, a model or a database.
 */
import { buildPrompt, cleanReply, HANDOFF, SYSTEM, tooFar } from "./answer";
import { forTheBot, trigger, UNPROMPTED_MIN } from "./gate";
import { feeFact, needsLive, type FeeStatus } from "./live";
import { looksLikePrivateKey, looksLikeScamBait, looksLikeSeedPhrase, RateLimit, SCAM_WARNING, SEED_WARNING } from "./safety";
import type { Hit } from "./store";
import type { Telegram, TgMessage, TgUpdate, TgUser } from "./telegram";
import { HELP_TEXT, JoinBatcher, welcomeButtons, welcomeText } from "./welcome";

export interface BotDeps {
  tg: Pick<Telegram, "send" | "typing" | "delete">;
  me: TgUser;
  search: (question: string) => Promise<Hit[]>;
  /** System prompt and user prompt in, reply text out. */
  write: (system: string, prompt: string) => Promise<string>;
  fees: () => Promise<FeeStatus>;
  rewards: () => Promise<string>;
  logQuestion: (q: { chatId: number; userId?: number; question: string; answered: boolean; bestScore?: number }) => Promise<void>;
  getState: (key: string) => Promise<string | null>;
  setState: (key: string, value: string) => Promise<void>;
  /** Jev: probability a group message is for the bot. */
  classify?: (text: string) => Promise<number | null>;
  /** Group chats the bot posts fee changes in. Empty: every group it has seen a message from. */
  groups?: number[];
  joinWaitMs?: number;
  log?: (msg: string) => void;
}

/** Scam reminders at most this often per chat. */
const SCAM_COOLDOWN_MS = 30 * 60_000;

export class CommunityBot {
  private limit = new RateLimit();
  private joins: JoinBatcher;
  private lastScamWarning = new Map<number, number>();
  private seenGroups = new Set<number>();

  constructor(private d: BotDeps) {
    this.joins = new JoinBatcher((chatId, users) => void this.welcome(chatId, users).catch((e) => this.log(`welcome failed: ${(e as Error).message}`)), d.joinWaitMs);
  }

  private log(msg: string) {
    (this.d.log ?? console.log)(`[community-bot] ${msg}`);
  }

  async handle(update: TgUpdate): Promise<void> {
    const m = update.message;
    if (!m) return;
    if (m.chat.type === "group" || m.chat.type === "supergroup") this.seenGroups.add(m.chat.id);
    if (m.new_chat_members?.length) {
      const people = m.new_chat_members.filter((u) => !u.is_bot);
      if (people.length) this.joins.add(m.chat.id, people);
      return;
    }
    const text = m.text ?? m.caption ?? "";
    if (!text || m.from?.is_bot) return;

    if (looksLikeSeedPhrase(text) || looksLikePrivateKey(text)) {
      await this.d.tg.send(m.chat.id, SEED_WARNING, { replyTo: m.message_id });
      return;
    }
    if (m.chat.type !== "private" && looksLikeScamBait(text)) {
      const last = this.lastScamWarning.get(m.chat.id) ?? 0;
      if (Date.now() - last > SCAM_COOLDOWN_MS) {
        this.lastScamWarning.set(m.chat.id, Date.now());
        await this.d.tg.send(m.chat.id, SCAM_WARNING, { replyTo: m.message_id });
      }
      return;
    }

    const t = trigger(m, this.d.me);
    if (t.kind === "none") return;
    if (t.kind === "maybe") {
      const p = this.d.classify ? await this.d.classify(t.question) : null;
      if (p === null || p < UNPROMPTED_MIN) return;
    }
    if (m.from && !this.limit.allow(m.from.id)) return;
    await this.reply(m, t.question, t.kind === "direct");
  }

  private async reply(m: TgMessage, question: string, direct: boolean) {
    const q = question.toLowerCase();
    if (q === "/start" || q === "/help" || q === "/ask") {
      await this.d.tg.send(m.chat.id, HELP_TEXT, { replyTo: m.chat.type === "private" ? undefined : m.message_id });
      return;
    }
    if (q === "/fees") {
      const s = await this.d.fees();
      await this.d.tg.send(m.chat.id, feeMessage(s), { replyTo: m.message_id });
      return;
    }
    await this.d.tg.typing(m.chat.id);
    const answer = await this.answer(question, m.from?.first_name);
    await this.d.logQuestion({ chatId: m.chat.id, userId: m.from?.id, question, answered: answer.text !== null, bestScore: answer.best });
    if (answer.text) {
      await this.d.tg.send(m.chat.id, answer.text, { replyTo: m.message_id });
    } else if (direct) {
      // Unprompted: if we can't answer, say nothing rather than interrupt.
      await this.d.tg.send(m.chat.id, HANDOFF, { replyTo: m.message_id });
    }
  }

  /** The reply for a question, or null text when the notes don't cover it. Used by the eval too. */
  async answer(question: string, name?: string): Promise<{ text: string | null; best: number; hits: Hit[] }> {
    const hits = await this.d.search(question);
    const best = hits.length ? Math.max(...hits.map((h) => h.similarity)) : 0;
    if (tooFar(hits)) return { text: null, best, hits };
    const want = needsLive(question);
    const live: string[] = [];
    if (want.fees) live.push(feeFact(await this.d.fees().catch(() => ({ state: "on" as const, celoLeft: null }))));
    if (want.rewards) live.push(await this.d.rewards().catch(() => ""));
    const raw = await this.d.write(SYSTEM, buildPrompt(question, hits, live.filter(Boolean), name));
    return { text: cleanReply(raw), best, hits };
  }

  private async welcome(chatId: number, users: TgUser[]) {
    const text = welcomeText(users);
    if (!text) return;
    const key = `welcome:${chatId}`;
    const previous = Number(await this.d.getState(key));
    const sent = await this.d.tg.send(chatId, text, { buttons: welcomeButtons(this.d.me.username) });
    await this.d.setState(key, String(sent.message_id));
    if (previous) await this.d.tg.delete(chatId, previous);
  }

  /** Called every few minutes: tells the group once when free fees stop, and once when they're back. */
  async watchFees(): Promise<void> {
    const s = await this.d.fees();
    const before = await this.d.getState("fee_state");
    if (before === s.state) return;
    await this.d.setState("fee_state", s.state);
    if (before === null) return; // first run: just remember
    const wasOn = before === "on";
    const isOn = s.state === "on";
    if (wasOn === isOn) return; // e.g. empty -> paused: nothing new for members
    const groups = this.d.groups?.length ? this.d.groups : [...this.seenGroups];
    for (const chat of groups) await this.d.tg.send(chat, isOn ? FEES_BACK : feeMessage(s)).catch((e) => this.log(`fee post failed: ${(e as Error).message}`));
  }
}

export const FEES_BACK = "✅ Free network fees are back on. If you were waiting to deploy or cash out, you can tap the button again now.";

export function feeMessage(s: FeeStatus): string {
  if (s.state === "on") return "✅ Free network fees are on right now. If you're verified with GoodDollar, GoodBuildIt covers your deploy fee (up to 3 times a day, 10 if you've bought credits).";
  const why =
    s.state === "off"
      ? "Free network fees are switched off right now."
      : s.state === "paused"
        ? "Free network fees are paused right now. The team has been told and is fixing it."
        : "Today's free network fee fund has run out. The team has been told and will refill it.";
  return [
    `⛽ ${why}`,
    "",
    "To keep going now, add a little CELO (about 0.1 is plenty) to the same wallet you use on GoodBuildIt. You can buy CELO with naira through GoodCash at pay.goodcash.xyz.",
    "",
    "Your streak and your work are saved. I'll post here when free fees are back.",
  ].join("\n");
}

export { forTheBot };
