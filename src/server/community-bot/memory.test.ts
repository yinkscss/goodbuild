import { describe, expect, it, vi } from "vitest";

import { buildPrompt, HANDOFF, HANDOFF_AGAIN } from "./answer";
import { CommunityBot, type BotDeps } from "./bot";
import { fallbackInterpretation, interpret, INTERPRET_SYSTEM, isThanks } from "./interpret";
import { conversationText, lastWallet, makeContext, type Turn } from "./memory";
import type { WalletReport } from "./rewards-check";
import type { Hit } from "./store";
import type { TgMessage, TgUser } from "./telegram";

const me: TgUser = { id: 99, is_bot: true, first_name: "GoodBuild Helper", username: "GoodBuildHelperBot" };
const mg: TgUser = { id: 1, is_bot: false, first_name: "M G" };
const group = { id: -1001234, type: "supergroup" as const };
const dm = { id: 1, type: "private" as const };
const W = `0x${"ab".repeat(20)}`;
const hit = (similarity: number): Hit => ({ id: "x", topic: "T", heading: "H", body: "B", similarity, score: 0.03 });
const turn = (role: Turn["role"], text: string): Turn => ({ role, text, at: new Date() });
const msg = (text: string, extra: Partial<TgMessage> = {}): TgMessage => ({ message_id: 7, chat: group, from: mg, date: 0, text, ...extra });
const toBot = (text: string, botText: string, extra: Partial<TgMessage> = {}) => msg(text, { reply_to_message: msg(botText, { from: me }), ...extra });
const sorted = (o: object) => async () => JSON.stringify(o);

/** A bot with a real (in-memory) conversation store, keyed as the database is. */
function chatBot(over: Partial<BotDeps> = {}) {
  const store = new Map<string, Turn[]>();
  const sent: Array<{ chat: number; text: string }> = [];
  const react = vi.fn(async () => true);
  const deps: BotDeps = {
    tg: {
      send: vi.fn(async (chat: number, text: string) => {
        sent.push({ chat, text });
        return msg(text, { from: me });
      }),
      typing: async () => true,
      delete: async () => true,
      react,
    },
    me,
    search: vi.fn(async () => [hit(0.9)]),
    write: vi.fn(async () => "It is sent after 2:30 p.m."),
    fees: async () => ({ state: "on", celoLeft: 1 }),
    rewards: async () => "LIVE: rewards",
    logQuestion: vi.fn(async () => {}),
    getState: async () => null,
    setState: async () => {},
    notifyOwner: vi.fn(async () => true),
    recall: vi.fn(async (c, u) => store.get(`${c}:${u}`) ?? []),
    remember: async (x) => void store.set(`${x.chatId}:${x.userId}`, [...(store.get(`${x.chatId}:${x.userId}`) ?? []), turn("member", x.member), turn("bot", x.bot)]),
    log: () => {},
    ...over,
  };
  return { bot: new CommunityBot(deps), deps, sent, store, react };
}

describe("a thank-you is never handed to the team (the 29 Dec group chat)", () => {
  const thanks = "Alright thanks and glad to hear so";
  for (const [name, reply] of [["the model sorts it", sorted({ intent: "smalltalk" })], ["the model is down", async () => { throw new Error("down"); }]] as const) {
    it(`gets a thumbs-up when ${name}`, async () => {
      const { bot, sent, deps, react } = chatBot({ search: async () => [hit(0.5)], understand: (t, c) => interpret(t, reply, c) });
      await bot.handle({ update_id: 1, message: toBot(thanks, "Good to hear. If your build was between 1:00 and 2:30 p.m.") });
      expect(sent).toEqual([]);
      expect(deps.notifyOwner).not.toHaveBeenCalled();
      expect(react).toHaveBeenCalledWith(group.id, 7);
    });
  }
  it("still answers a thank-you that complains", async () => {
    const { bot, sent } = chatBot({ understand: (t, c) => interpret(t, sorted({ intent: "smalltalk" }), c) });
    await bot.handle({ update_id: 1, message: toBot("thanks but the app is still not opening", "x") });
    expect(sent).toHaveLength(1);
  });
  it("trusts the sorting step for chat that no word list knows", async () => {
    const { bot, sent, deps, react } = chatBot({ search: async () => [hit(0.5)], understand: (t, c) => interpret(t, sorted({ intent: "smalltalk" }), c) });
    expect(isThanks("lol nice one")).toBe(false);
    await bot.handle({ update_id: 1, message: toBot("lol nice one", "Your reward is on the way.") });
    expect(react).toHaveBeenCalledOnce();
    expect(sent).toEqual([]);
    expect(deps.notifyOwner).not.toHaveBeenCalled();
  });

  it("knows plain thanks from a request", () => {
    expect(["ok thank you so much sir", "Thanks 🙏", "👍"].every(isThanks)).toBe(true);
    expect(["thanks?", "ok how", "yes", "still nothing"].some(isThanks)).toBe(false);
    expect(fallbackInterpretation("ok please help me verify").intent).toBe("question");
    expect(fallbackInterpretation("thanks but my reward never enter").intent).toBe("reward_missing");
  });
});

describe("following a conversation", () => {
  it("searches and answers a follow-up as the full question, with what was said before", async () => {
    const full = "How long does the 28-day build reward take to arrive after 2:30 p.m.?";
    const model = vi.fn(sorted({ intent: "question", standalone: full }));
    const { bot, deps } = chatBot({ understand: (t, c) => interpret(t, model, c) });
    await bot.handle({ update_id: 1, message: msg("@GoodBuildHelperBot I finished my build at 2pm, what next?") });
    await bot.handle({ update_id: 2, message: toBot("how long?", "It is sent after 2:30 p.m.") });
    expect(deps.search).toHaveBeenLastCalledWith(full);
    const prompt = vi.mocked(deps.write).mock.lastCall![1];
    expect(prompt).toContain("Member: I finished my build at 2pm, what next?");
    expect(prompt).toContain("Their exact words: how long?");
    expect(prompt).toContain("LIVE: rewards");
    expect(deps.logQuestion).toHaveBeenLastCalledWith(expect.objectContaining({ question: `how long? (meaning: ${full})` }));
  });
  it("reads a very short message once there is a conversation, and ignores it when there is none", async () => {
    const { bot, sent } = chatBot({ understand: (t, c) => interpret(t, sorted({ intent: "question", standalone: "My app is still not opening" }), c) });
    await bot.handle({ update_id: 1, message: msg("@GoodBuildHelperBot still nothing") });
    expect(sent).toEqual([]);
    await bot.handle({ update_id: 2, message: msg("@GoodBuildHelperBot why is my app not opening?") });
    await bot.handle({ update_id: 3, message: msg("@GoodBuildHelperBot still nothing") });
    expect(sent).toHaveLength(2);
  });
  it("uses the message being replied to, even when it answered someone else", async () => {
    const { bot, deps } = chatBot();
    await bot.handle({ update_id: 1, message: toBot("does that work for me too?", "Verify with GoodDollar to get 40 free credits.") });
    expect(vi.mocked(deps.write).mock.lastCall![1]).toContain("replying to): Verify with GoodDollar");
  });
  it("tells the team what was said before, and says it knows about the earlier question", async () => {
    const { bot, sent, deps } = chatBot({ search: async () => [hit(0.5)] });
    await bot.handle({ update_id: 1, message: msg("@GoodBuildHelperBot can I pay with my opay card?") });
    await bot.handle({ update_id: 2, message: msg("@GoodBuildHelperBot what of a palmpay card?") });
    expect(sent.map((s) => s.text)).toEqual([HANDOFF, HANDOFF_AGAIN]);
    expect(vi.mocked(deps.notifyOwner!).mock.lastCall![0]).toContain("Member: can I pay with my opay card?");
  });
  it("still answers when the memory can't be read or saved", async () => {
    const down = async () => { throw new Error("db down"); };
    const { bot, sent } = chatBot({ recall: down, remember: down });
    await bot.handle({ update_id: 1, message: msg("@GoodBuildHelperBot how do I buy credits?") });
    expect(sent).toHaveLength(1);
  });
  it("gives a greeting the help text even mid-conversation", async () => {
    const { bot, sent } = chatBot();
    await bot.handle({ update_id: 1, message: msg("how do I buy credits?", { chat: dm }) });
    await bot.handle({ update_id: 2, message: msg("/start hi", { chat: dm }) });
    expect(sent[1].text).toContain("I'm the GoodBuild Helper");
  });
});

describe("privacy", () => {
  const report: WalletReport = { wallet: W, known: true, days: [], bonuses: [], pendingClaims: [] };
  const health = async () => ({ held: 0, oldestHeld: null, sending: 0, review: 0 });
  it("checks the same wallet again in private, and never carries it into the group", async () => {
    const wallet = vi.fn(async () => report);
    const { bot, deps, sent } = chatBot({ wallet, health });
    await bot.handle({ update_id: 1, message: msg(`check my rewards ${W}`, { chat: dm }) });
    await bot.handle({ update_id: 2, message: msg("my reward has still not arrived", { chat: dm }) });
    expect(wallet.mock.calls).toEqual([[W], [W]]);
    await bot.handle({ update_id: 3, message: msg("@GoodBuildHelperBot how do I buy credits?") });
    expect(vi.mocked(deps.write).mock.lastCall![1]).not.toContain(W);
    expect(sent.filter((s) => s.chat === group.id).some((s) => s.text.includes(W))).toBe(false);
  });
  it("doesn't use their own wallet when they ask for a friend", async () => {
    const wallet = vi.fn(async () => report);
    const { bot, sent } = chatBot({ wallet, health });
    await bot.handle({ update_id: 1, message: msg(W, { chat: dm }) });
    await bot.handle({ update_id: 2, message: msg("my friend reward has not arrived", { chat: dm }) });
    expect(wallet).toHaveBeenCalledTimes(1);
    expect(sent[1].text).toContain("Send me the wallet address");
  });
  it("never saves secret words", async () => {
    const { bot, store } = chatBot();
    await bot.handle({ update_id: 1, message: msg("abandon ability able about above absent absorb abstract absurd abuse access accident", { chat: dm }) });
    expect(store.size).toBe(0);
  });
  it("takes a wallet from the member's words, never the bot's", () => {
    expect(lastWallet({ turns: [turn("member", `check ${W}`), turn("bot", `0x${"cd".repeat(20)}`)] })).toBe(W);
    expect(lastWallet({ turns: [turn("bot", W)] })).toBeNull();
  });
});

describe("prompts", () => {
  it("has no conversation section without one, and doesn't repeat the replied-to answer", () => {
    expect(buildPrompt("q", [], [])).not.toContain("CONVERSATION");
    expect(conversationText(makeContext([turn("bot", "same")], "same"))).toBe("Helper: same");
  });
  it("keeps the person's own words when there is no conversation, and survives a bad rewrite", async () => {
    expect((await interpret("How do I verify?", sorted({ intent: "question", standalone: "changed" }))).standalone).toBe("How do I verify?");
    expect(await interpret("How do I verify?", sorted({ intent: "question", standalone: 5 }), { turns: [turn("bot", "hi")] })).toMatchObject({ intent: "question", standalone: "How do I verify?" });
  });
  it("asks for no copy of a message that stands alone, so a long complaint can't overrun the reply limit", async () => {
    expect(INTERPRET_SYSTEM).toContain('use "": never copy the message');
    const long = "My reward for day 12 has not arrived and I have checked my wallet many times. ".repeat(12).trim();
    const r = await interpret(long, sorted({ intent: "reward_missing", standalone: "" }), { turns: [turn("bot", "hi")] });
    expect(r).toMatchObject({ intent: "reward_missing", standalone: long });
  });

  it("keeps a bank cash out follow-up away from the wallet check", async () => {
    const r = await interpret("it still never enter", sorted({ intent: "reward_missing", standalone: "My cash out to my bank still hasn't arrived" }), { turns: [turn("member", "cash out")] });
    expect(r.intent).toBe("question");
  });
});
