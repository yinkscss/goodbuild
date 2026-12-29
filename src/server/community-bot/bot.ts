/**
 * The community helper bot (D249): welcomes joiners, answers questions from the help notes and live facts,
 * warns about scams and pasted secret words, and tells the group when free network fees stop and start.
 * Everything outside is passed in, so tests run it without Telegram, a model or a database.
 */
import { buildPrompt, cleanReply, HANDOFF, HANDOFF_AGAIN, SYSTEM, tooFar } from "./answer";
import { forTheBot, trigger, UNPROMPTED_MIN } from "./gate";
import { fallbackInterpretation, hasMore, interpret, isThanks, type Interpretation } from "./interpret";
import { feeFact, needsLive, type FeeStatus } from "./live";
import { conversationText, hasContext, lastWallet, makeContext, type Context, type Turn } from "./memory";
import { delayed, teamReason, walletReply, type PayoutHealth, type WalletReport } from "./rewards-check";
import { looksLikePrivateKey, looksLikeScamBait, looksLikeSeedPhrase, RateLimit, SCAM_WARNING, SEED_WARNING } from "./safety";
import type { Hit } from "./store";
import type { Button, Telegram, TgMessage, TgUpdate, TgUser } from "./telegram";
import { HELP_TEXT, JoinBatcher, welcomeButtons, welcomeText } from "./welcome";

export interface BotDeps {
  tg: Pick<Telegram, "send" | "typing" | "delete"> & Partial<Pick<Telegram, "react">>;
  me: TgUser;
  search: (question: string) => Promise<Hit[]>;
  /** System prompt and user prompt in, reply text out. */
  write: (system: string, prompt: string) => Promise<string>;
  fees: () => Promise<FeeStatus>;
  rewards: () => Promise<string>;
  /** Interpretation layer: what a message asks for. Absent: word checks only. */
  understand?: (text: string, context: Context) => Promise<Interpretation>;
  /** Memory (D277): this person's last messages with the bot in this chat, and saving one exchange. Absent: none. */
  recall?: (chatId: number, userId: number) => Promise<Turn[]>;
  remember?: (x: { chatId: number; userId: number; member: string; bot: string }) => Promise<void>;
  /** Tools: everyone's payout state, and one wallet's rewards (read-only). Absent: reward questions go to the notes. */
  health?: () => Promise<PayoutHealth>;
  wallet?: (address: string) => Promise<WalletReport>;
  logQuestion: (q: { chatId: number; userId?: number; question: string; answered: boolean; bestScore?: number }) => Promise<void>;
  getState: (key: string) => Promise<string | null>;
  setState: (key: string, value: string) => Promise<void>;
  /** Jev: probability a group message is for the bot. */
  classify?: (text: string) => Promise<number | null>;
  /**
   * The community groups (COMMUNITY_CHAT_IDS). Set: the bot works only there and in private chats, and posts fee
   * changes there. Empty: every group it is in, remembered in its database so fee posts survive a restart.
   */
  groups?: number[];
  /** Tells the owner's private support chat at once (a question handed off, the daily cap reached). */
  notifyOwner?: (text: string) => Promise<unknown>;
  /** Most answers written per UTC day, over everyone (COMMUNITY_DAILY_REPLY_CAP). */
  dailyCap?: number;
  joinWaitMs?: number;
  log?: (msg: string) => void;
}

/** Scam reminders at most this often per chat. */
const SCAM_COOLDOWN_MS = 30 * 60_000;

export class CommunityBot {
  private limit = new RateLimit();
  /** Wallet look-ups per person: enough to check your own, too few to scan other people's. */
  private walletLimit = new RateLimit(5, 60 * 60_000);
  private joins: JoinBatcher;
  private lastScamWarning = new Map<number, number>();
  private day = "";
  private repliesToday = 0;

  constructor(private d: BotDeps) {
    this.joins = new JoinBatcher((chatId, users) => void this.welcome(chatId, users).catch((e) => this.log(`welcome failed: ${(e as Error).message}`)), d.joinWaitMs);
  }

  private log(msg: string) {
    (this.d.log ?? console.log)(`[community-bot] ${msg}`);
  }

  async handle(update: TgUpdate): Promise<void> {
    const m = update.message;
    if (!m) return;
    const isGroup = m.chat.type === "group" || m.chat.type === "supergroup";
    if (isGroup && !(await this.groupAllowed(m.chat.id))) return;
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

  private async groupAllowed(chatId: number): Promise<boolean> {
    if (this.d.groups?.length) return this.d.groups.includes(chatId);
    const known = new Set((await this.d.getState("groups"))?.split(",").map(Number).filter(Boolean) ?? []);
    if (!known.has(chatId)) {
      known.add(chatId);
      await this.d.setState("groups", [...known].join(","));
      this.log(`serving group ${chatId}; set COMMUNITY_CHAT_IDS=${chatId} to keep the bot to this group only`);
    }
    return true;
  }

  /** True while today's answers are under the cap; tells the owner once when it is reached. */
  private underCap(): boolean {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== this.day) {
      this.day = today;
      this.repliesToday = 0;
    }
    const cap = this.d.dailyCap ?? 400;
    if (this.repliesToday === cap) void this.d.notifyOwner?.(`Community bot: reached today's cap of ${cap} answers, so it is quiet until midnight UTC. Raise COMMUNITY_DAILY_REPLY_CAP if this is real use.`).catch(() => {});
    return this.repliesToday++ < cap;
  }

  /** Sends the answer and remembers the exchange, so the next message is read with it (D277). */
  private async say(m: TgMessage, question: string, text: string, opts: { replyTo?: number; buttons?: Button[][] } = {}) {
    await this.d.tg.send(m.chat.id, text, opts);
    if (m.from) await this.d.remember?.({ chatId: m.chat.id, userId: m.from.id, member: question, bot: text }).catch((e) => this.log(`remember failed: ${(e as Error).message}`));
  }

  /** What this person and the bot said before in this chat. A failed read means no memory, never no answer. */
  private async contextOf(m: TgMessage): Promise<Context> {
    const turns = m.from && this.d.recall ? await this.d.recall(m.chat.id, m.from.id).catch(() => []) : [];
    const to = m.reply_to_message;
    return makeContext(turns, to?.from?.id === this.d.me.id ? (to.text ?? to.caption) : undefined);
  }

  private async reply(m: TgMessage, question: string, direct: boolean) {
    const q = question.toLowerCase();
    const isPrivate = m.chat.type === "private";
    if (q === "/fees") {
      const s = await this.d.fees().catch(() => ({ state: "unknown" as const, celoLeft: null }));
      await this.say(m, question, feeMessage(s), { replyTo: m.message_id });
      return;
    }
    if (/^\/(start|help|ask)\b/.test(q)) {
      await this.d.tg.send(m.chat.id, HELP_TEXT, { replyTo: isPrivate ? undefined : m.message_id });
      return;
    }
    // The "Ask me privately" button sends "/start hi"; a bare greeting in private gets the same help text.
    if (isPrivate && isGreeting(q)) return void (await this.d.tg.send(m.chat.id, HELP_TEXT));
    // "ok thank you": a thumbs-up needs no model, no memory and none of the day's answers.
    if (isThanks(q)) {
      if (direct) await this.d.tg.react?.(m.chat.id, m.message_id);
      return;
    }
    const context: Context = { ...(await this.contextOf(m)), said: question };
    // A bare wallet address, or "rewards" from the "Check my rewards privately" button, is a rewards check.
    const special = q === "rewards" || /0x[0-9a-f]{40}/.test(q);
    // A word or two out of the blue says nothing. In a conversation it does ("still nothing"), so it is read below.
    if (isSmallTalk(q) && !special && !hasContext(context)) {
      if (isPrivate) await this.d.tg.send(m.chat.id, HELP_TEXT);
      return;
    }
    if (!this.underCap()) return;
    // Interpretation layer, then the tool that fits. Reward problems get a check, not just a note.
    const meant: Interpretation = q === "rewards" ? { intent: "reward_missing", forSomeoneElse: false, wallet: null, standalone: question } : await (this.d.understand ?? ((t: string, c: Context) => interpret(t, undefined, c)))(question, context);
    if (meant.intent === "smalltalk") {
      // "Alright thanks and glad to hear so" is not a question: never hand it to the team (29 Dec 2026).
      if (!hasMore(q)) {
        if (direct) await this.d.tg.react?.(m.chat.id, m.message_id);
        return;
      }
      // "Thanks, but my reward never enter": the thanks isn't the point.
      meant.intent = fallbackInterpretation(question).intent;
    }
    // "Check again" in private means the wallet they already sent here.
    if (isPrivate && !meant.wallet && !meant.forSomeoneElse) meant.wallet = lastWallet(context);
    if (this.d.health && this.d.wallet && (meant.intent === "reward_missing" || meant.intent === "wallet_check")) {
      await this.d.tg.typing(m.chat.id);
      await this.rewardHelp(m, question, meant);
      return;
    }
    if (meant.intent === "fees" && /\b(now|today|right now|on|off|available|working)\b/.test(meant.standalone.toLowerCase())) {
      const s = await this.d.fees().catch(() => ({ state: "unknown" as const, celoLeft: null }));
      await this.say(m, question, feeMessage(s), { replyTo: m.message_id });
      await this.d.logQuestion({ chatId: m.chat.id, userId: m.from?.id, question, answered: true });
      return;
    }
    await this.d.tg.typing(m.chat.id);
    const answer = await this.answer(meant.standalone, m.from?.first_name, context);
    // "How long?" says nothing in the daily list, so the full question goes with it.
    const full = meant.standalone === question ? question : `${question} (meaning: ${meant.standalone})`;
    await this.d.logQuestion({ chatId: m.chat.id, userId: m.from?.id, question: full, answered: answer.text !== null, bestScore: answer.best });
    if (answer.text) {
      await this.say(m, question, answer.text, { replyTo: m.message_id });
    } else if (direct) {
      // Asked directly: say so and tell the owner now. (Unprompted: say nothing rather than interrupt.)
      const again = context.turns.some((t) => t.role === "bot" && (t.text === HANDOFF || t.text === HANDOFF_AGAIN));
      await this.say(m, question, again ? HANDOFF_AGAIN : HANDOFF, { replyTo: m.message_id });
      const earlier = conversationText({ turns: context.turns.slice(-4) }, 200);
      await this.d.notifyOwner?.(`Community bot couldn't answer ${who(m)}:\n"${full.slice(0, 700)}"${messageLink(m) ? `\n${messageLink(m)}` : ""}${earlier ? `\n\nBefore that:\n${earlier}` : ""}`).catch(() => {});
    }
  }

  /**
   * Response layer for reward problems (D255). In a group: say how payouts are doing for everyone and ask for the
   * wallet privately, so nobody's earnings are posted in public. In private: check the wallet and say exactly what
   * is paid, waiting or stuck, and tell the team when a person needs to act.
   */
  private async rewardHelp(m: TgMessage, question: string, meant: Interpretation) {
    const h = await this.d.health!().catch(() => null);
    const isPrivate = m.chat.type === "private";
    const status = h ? healthLine(h) : null;
    const replyTo = isPrivate ? undefined : m.message_id;
    if (!isPrivate) {
      const ask = meant.forSomeoneElse
        ? "Ask them to message me privately with their wallet address, and I'll check exactly what happened to their rewards."
        : meant.wallet
          ? "To keep your rewards private, send me that address in a private message and I'll check it there."
          : "Message me privately with your wallet address and I'll check exactly what happened to yours.";
      await this.say(m, question, [status, ask].filter(Boolean).join("\n\n"), { replyTo, buttons: [[{ text: "Check my rewards privately", url: `https://t.me/${this.d.me.username}?start=rewards` }]] });
      await this.d.logQuestion({ chatId: m.chat.id, userId: m.from?.id, question, answered: true });
      if (h && delayed(h)) await this.tellTeamBacklog(h, m, question);
      return;
    }
    if (!meant.wallet) {
      const ask = "Send me the wallet address you use on GoodBuildIt (it starts with 0x; you'll find it on your Profile) and I'll check your rewards. Only the address: never send anyone your secret words.";
      await this.say(m, question, [status, ask].filter(Boolean).join("\n\n"));
      await this.d.logQuestion({ chatId: m.chat.id, userId: m.from?.id, question, answered: true });
      return;
    }
    if (m.from && !this.walletLimit.allow(m.from.id)) {
      await this.say(m, question, "You've checked a few wallets already. Try again in an hour, or wait for the team to reply.");
      return;
    }
    let report: WalletReport;
    try {
      report = await this.d.wallet!(meant.wallet);
    } catch (e) {
      this.log(`wallet check failed: ${(e as Error).message}`);
      await this.say(m, question, `I couldn't check that wallet just now, so I've passed it to the team. ${status ?? ""}`.trim());
      await this.tellTeam(`Community bot couldn't check rewards for ${who(m)} (wallet ${meant.wallet}): lookup failed.`, `team:${meant.wallet}`);
      return;
    }
    const health = h ?? { held: 0, oldestHeld: null, sending: 0, review: 0 };
    // They say something is missing but the check sees nothing wrong: a person should still look (D255).
    const reason = teamReason(report, health) ?? (meant.intent === "reward_missing" ? "says a reward is missing; the bot sees nothing wrong" : null);
    let text = walletReply(report, health);
    if (reason && !text.includes("I've told")) text += "\n\nI've also let the team know.";
    await this.say(m, question, text);
    await this.d.logQuestion({ chatId: m.chat.id, userId: m.from?.id, question, answered: true });
    if (reason) {
      const counts = (["held", "sending", "review", "not_paid"] as const)
        .map((s) => [s, [...report.days, ...report.bonuses].filter((l) => l.state === s)] as const)
        .filter(([, ls]) => ls.length)
        .map(([s, ls]) => `${s} ${ls.length} (₦${ls.reduce((a, l) => a + l.naira, 0)})`)
        .join(", ");
      await this.tellTeam(`Community bot: ${who(m)} asked about rewards. Wallet ${report.wallet}: ${reason}${counts ? `; ${counts}` : ""}.`, `team:${report.wallet}`);
    }
  }

  /** Tells the team once per key per UTC day. */
  private async tellTeam(text: string, key: string) {
    const k = `${key}:${new Date().toISOString().slice(0, 10)}`;
    if (await this.d.getState(k)) return;
    await this.d.setState(k, "1");
    await this.d.notifyOwner?.(text).catch(() => {});
  }

  /** Many people asking about the same delay: one alert, then a short count at 5, 20 and 50 askers. */
  private async tellTeamBacklog(h: PayoutHealth, m: TgMessage, question: string) {
    const k = `team_backlog:${new Date().toISOString().slice(0, 10)}`;
    const n = Number((await this.d.getState(k)) ?? 0) + 1;
    await this.d.setState(k, String(n));
    if (n === 1) {
      const link = messageLink(m);
      await this.d.notifyOwner?.(`Community bot: members are asking about missing rewards. ${h.held} day rewards are held (oldest since ${h.oldestHeld?.toISOString().slice(0, 16).replace("T", " ")} UTC), ${h.sending} sending, ${h.review} need review.\nFirst ask, from ${who(m)}: "${question.slice(0, 200)}"${link ? `\n${link}` : ""}`).catch(() => {});
    } else if ([5, 20, 50].includes(n)) {
      await this.d.notifyOwner?.(`Community bot: ${n} people have now asked about missing rewards today. ${h.held} day rewards are still held.`).catch(() => {});
    }
  }

  /** The reply for a question, or null text when the notes don't cover it. Used by the eval too. */
  async answer(question: string, name?: string, context: Context = { turns: [] }): Promise<{ text: string | null; best: number; hits: Hit[] }> {
    const hits = await this.d.search(question);
    const best = hits.length ? Math.max(...hits.map((h) => h.similarity)) : 0;
    if (tooFar(hits)) return { text: null, best, hits };
    const want = needsLive(question);
    const live: string[] = [];
    if (want.fees) live.push(feeFact(await this.d.fees().catch(() => ({ state: "unknown" as const, celoLeft: null }))) ?? "");
    if (want.rewards) live.push(await this.d.rewards().catch(() => ""));
    const raw = await this.d.write(SYSTEM, buildPrompt(question, hits, live.filter(Boolean), name, context));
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
    if (s.state === "unknown") return; // a failed read is never news
    const before = await this.d.getState("fee_state");
    if (before === s.state) return;
    await this.d.setState("fee_state", s.state);
    if (before === null) return; // first run: just remember
    const wasOn = before === "on";
    const isOn = s.state === "on";
    if (wasOn === isOn) return; // e.g. empty -> paused: nothing new for members
    const groups = this.d.groups?.length ? this.d.groups : ((await this.d.getState("groups"))?.split(",").map(Number).filter(Boolean) ?? []);
    for (const chat of groups) await this.d.tg.send(chat, isOn ? FEES_BACK : feeMessage(s)).catch((e) => this.log(`fee post failed: ${(e as Error).message}`));
  }
}

export const FEES_BACK = "✅ Free network fees are back on. If you were waiting to deploy or cash out, you can tap the button again now.";

export function feeMessage(s: FeeStatus): string {
  if (s.state === "unknown") return "I can't check free network fees right now. Try /fees again in a few minutes.";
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

/** How everyone's rewards are doing, for members. */
export function healthLine(h: PayoutHealth, now = new Date()): string | null {
  if (delayed(h, now)) return "⏳ 28-day build rewards are delayed for many people right now. The team knows and is working on it. Nothing is lost: waiting rewards are sent automatically, in the order they were earned, and you don't need to build again.";
  if (h.held > 0) return "Some rewards are waiting a short while to be sent. They go out automatically, in order.";
  return null;
}

const who = (m: TgMessage) => (m.from ? `${m.from.first_name}${m.from.username ? ` (@${m.from.username})` : ""}` : "Someone");

/** A few words with no question in them: greetings and thanks. */
export function isSmallTalk(q: string): boolean {
  const words = q.replace(/[^\p{L}\p{N}?\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  return !q.includes("?") && words.length < 3;
}

/** A bare hello. */
export const isGreeting = (q: string) => /^(hi+|hello+|hey+|gm|good (morning|afternoon|evening|day)|how far)[\s!.,👋]*$/u.test(q);

/** A link to a message in a public or private supergroup, for the owner. */
export function messageLink(m: TgMessage): string | null {
  const id = String(m.chat.id);
  return m.chat.type === "supergroup" && id.startsWith("-100") ? `https://t.me/c/${id.slice(4)}/${m.message_id}` : null;
}

export { forTheBot };
