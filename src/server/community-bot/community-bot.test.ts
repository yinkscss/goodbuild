import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { cleanReply, NO_ANSWER, tooFar } from "./answer";
import { CommunityBot, FEES_BACK, feeMessage, type BotDeps } from "./bot";
import { looksLikeQuestion, trigger } from "./gate";
import { chunkNote, loadNotes } from "./kb";
import { feeState, needsLive, EMPTY_BELOW } from "./live";
import { looksLikePrivateKey, looksLikeScamBait, looksLikeSeedPhrase, RateLimit } from "./safety";
import type { Hit } from "./store";
import type { TgMessage, TgUser } from "./telegram";
import { names, welcomeText } from "./welcome";

const me: TgUser = { id: 99, is_bot: true, first_name: "GoodBuild Helper", username: "GoodBuildHelperBot" };
const ada: TgUser = { id: 1, is_bot: false, first_name: "Ada" };
const group = { id: -1001234, type: "supergroup" as const };
const msg = (text: string, extra: Partial<TgMessage> = {}): TgMessage => ({ message_id: 7, chat: group, from: ada, date: 0, text, ...extra });
const hit = (similarity: number): Hit => ({ id: "x#y", topic: "T", heading: "H", body: "B", similarity, score: 0.03 });

describe("help notes", () => {
  it("makes one piece per ## heading, and skips drafts", () => {
    const c = chunkNote("fees", "# Fees\n\nintro\n\n## What is gas?\nA fee.\n\n## Swap steps (draft)\nnot yet\n\n## Empty\n\n## Last\nend");
    expect(c.map((x) => x.heading)).toEqual(["What is gas?", "Last"]);
    expect(c[0]).toMatchObject({ id: "fees#what-is-gas", topic: "Fees", body: "A fee." });
  });
  it("loads every real note in docs/kb with unique ids and no drafts", () => {
    const all = loadNotes(join(process.cwd(), "docs/kb"));
    expect(all.length).toBeGreaterThan(40);
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length);
    expect(all.some((c) => /draft/i.test(c.heading))).toBe(false);
    // Public notes: no private keys, no admin wallet talk.
    expect(all.some((c) => /0x[0-9a-f]{64}|private key file|\.env/i.test(c.body))).toBe(false);
  });
});

describe("when the bot speaks", () => {
  it("answers when tagged, replied to, on /ask and in private", () => {
    expect(trigger(msg("@GoodBuildHelperBot how do I buy credits?"), me)).toEqual({ kind: "direct", question: "how do I buy credits?" });
    expect(trigger(msg("thanks, and the fee?", { reply_to_message: msg("x", { from: me }) }), me).kind).toBe("direct");
    expect(trigger(msg("/ask what is gas"), me)).toEqual({ kind: "direct", question: "what is gas" });
    expect(trigger(msg("/fees@GoodBuildHelperBot"), me)).toEqual({ kind: "direct", question: "/fees" });
    expect(trigger(msg("hello", { chat: { id: 1, type: "private" } }), me).kind).toBe("direct");
  });
  it("ignores other bots' commands, chat between members and small talk", () => {
    expect(trigger(msg("/ask@OtherBot hi"), me).kind).toBe("none");
    expect(trigger(msg("how far bro?", { reply_to_message: msg("x", { from: { ...ada, id: 2 } }) }), me).kind).toBe("none");
    expect(trigger(msg("lol nice one"), me).kind).toBe("none");
    expect(trigger(msg("Why is my deploy asking for CELO?"), me).kind).toBe("maybe");
  });
  it("spots questions cheaply", () => {
    expect(looksLikeQuestion("abeg how I go cash out my G$")).toBe(true);
    expect(looksLikeQuestion("gm all")).toBe(false);
  });
});

describe("safety", () => {
  it("spots seed phrases and private keys", () => {
    expect(looksLikeSeedPhrase("abandon ability able about above absent absorb abstract absurd abuse access accident")).toBe(true);
    expect(looksLikeSeedPhrase("I built my first game today and it works on my phone very well thanks")).toBe(false);
    expect(looksLikeSeedPhrase("hello please kindly assist with deploy issue since morning wallet keeps saying")).toBe(false);
    expect(looksLikePrivateKey(`my key ${"a1".repeat(32)}`)).toBe(true);
  });
  it("never treats a transaction hash as a private key", () => {
    expect(looksLikePrivateKey(`I paid, here is the hash 0x${"3f".repeat(32)} but no credits`)).toBe(false);
  });
  it("spots scam bait", () => {
    expect(looksLikeScamBait("having issues? DM me for wallet recovery")).toBe(true);
    expect(looksLikeScamBait("send me 50 G$ and I will double it")).toBe(true);
    expect(looksLikeScamBait("how do I send G$ to my friend?")).toBe(false);
  });
  it("rate limits each person", () => {
    const r = new RateLimit(2, 1000);
    expect([r.allow(1, 0), r.allow(1, 1), r.allow(1, 2), r.allow(2, 2), r.allow(1, 1500)]).toEqual([true, true, false, true, true]);
  });
});

describe("free network fees", () => {
  it("reads the state for everyone", () => {
    expect(feeState({ switchOn: false, paused: false, balanceWei: BigInt(10) ** BigInt(20) })).toBe("off");
    expect(feeState({ switchOn: true, paused: true, balanceWei: BigInt(10) ** BigInt(20) })).toBe("paused");
    expect(feeState({ switchOn: true, paused: false, balanceWei: EMPTY_BELOW - BigInt(1) })).toBe("empty");
    expect(feeState({ switchOn: true, paused: false, balanceWei: null })).toBe("unknown");
    expect(feeState({ switchOn: true, paused: false, balanceWei: EMPTY_BELOW })).toBe("on");
  });
  it("tells people how to get CELO when fees are off, and never the wallet balance", () => {
    const text = feeMessage({ state: "empty", celoLeft: 0.01 });
    expect(text).toContain("CELO");
    expect(text).toContain("pay.goodcash.xyz");
    expect(text).not.toContain("0.01");
  });
  it("knows which questions need live facts", () => {
    expect(needsLive("why can't I deploy, it says network fee")).toEqual({ fees: true, rewards: false });
    expect(needsLive("how much is day 5 of my streak")).toEqual({ fees: false, rewards: true });
  });
});

describe("replies", () => {
  it("hands off when the notes are far from the question", () => {
    expect(tooFar([])).toBe(true);
    expect(tooFar([hit(0.7)])).toBe(true);
    expect(tooFar([hit(0.7), hit(0.86)])).toBe(false);
  });
  it("cleans the model's text", () => {
    expect(cleanReply(` ${NO_ANSWER} `)).toBeNull();
    expect(cleanReply("## Title\nAnswer here.")).toBe("Answer here.");
  });
  it("names people in a wave of joins", () => {
    const u = (first_name: string, id = 5): TgUser => ({ id, is_bot: false, first_name });
    expect(names([u("Tolu")])).toBe("Tolu");
    expect(names([u("Tolu"), u("Ada"), u("Musa")])).toBe("Tolu, Ada and Musa");
    expect(names([u("A"), u("B"), u("C"), u("D"), u("E")])).toBe("A, B, C and 2 others");
    expect(welcomeText([{ ...me }])).toBeNull();
  });
});

describe("small talk and chats", () => {
  it("opens a private chat from the button with the help text, not a handoff", async () => {
    const { bot, sent, deps } = fakeBot();
    await bot.handle({ update_id: 1, message: msg("/start hi", { chat: { id: 1, type: "private" } }) });
    expect(sent[0].text).toContain("I'm the GoodBuild Helper");
    expect(deps.logQuestion).not.toHaveBeenCalled();
  });
  it("ignores thanks and works only in the community group when it is set", async () => {
    const { bot, sent } = fakeBot({ groups: [-555] });
    await bot.handle({ update_id: 1, message: msg("@GoodBuildHelperBot how do I buy credits?") });
    expect(sent).toEqual([]);
    const home = fakeBot();
    await home.bot.handle({ update_id: 1, message: msg("thanks @GoodBuildHelperBot") });
    expect(home.sent).toEqual([]);
  });
  it("tells the owner at once when it hands a question off", async () => {
    const notifyOwner = vi.fn(async () => true);
    const { bot } = fakeBot({ search: async () => [hit(0.5)], notifyOwner });
    await bot.handle({ update_id: 1, message: msg("@GoodBuildHelperBot can I pay with my opay card?") });
    expect(notifyOwner).toHaveBeenCalledWith(expect.stringContaining("https://t.me/c/"));
  });
  it("stops answering at the daily cap and tells the owner once", async () => {
    const notifyOwner = vi.fn(async () => true);
    const { bot, sent } = fakeBot({ dailyCap: 1, notifyOwner });
    await bot.handle({ update_id: 1, message: msg("@GoodBuildHelperBot how do I buy credits?", { from: { ...ada, id: 11 } }) });
    await bot.handle({ update_id: 2, message: msg("@GoodBuildHelperBot how do I buy credits?", { from: { ...ada, id: 12 } }) });
    await bot.handle({ update_id: 3, message: msg("@GoodBuildHelperBot how do I buy credits?", { from: { ...ada, id: 13 } }) });
    expect(sent).toHaveLength(1);
    expect(notifyOwner).toHaveBeenCalledTimes(1);
  });
  it("never posts or claims fees are on when the state can't be read", async () => {
    let state: "empty" | "unknown" = "empty";
    const { bot, sent } = fakeBot({ fees: async () => ({ state, celoLeft: null }), groups: [group.id] });
    await bot.watchFees();
    state = "unknown";
    await bot.watchFees();
    state = "empty";
    await bot.watchFees();
    expect(sent).toEqual([]);
    expect(feeMessage({ state: "unknown", celoLeft: null })).toContain("can't check");
  });
});

function fakeBot(over: Partial<BotDeps> = {}) {
  const sent: Array<{ chat: number; text: string }> = [];
  const state = new Map<string, string>();
  const deps: BotDeps = {
    tg: {
      send: vi.fn(async (chat: number, text: string) => {
        sent.push({ chat, text });
        return msg(text, { message_id: sent.length });
      }),
      typing: vi.fn(async () => true),
      delete: vi.fn(async () => true),
    },
    me,
    search: async () => [hit(0.9)],
    write: async () => "Open the Credits page and add credits with G$.",
    fees: async () => ({ state: "on", celoLeft: 50 }),
    rewards: async () => "LIVE: rewards",
    logQuestion: vi.fn(async () => {}),
    getState: async (k) => state.get(k) ?? null,
    setState: async (k, v) => void state.set(k, v),
    classify: async () => 0.95,
    joinWaitMs: 5,
    log: () => {},
    ...over,
  };
  return { bot: new CommunityBot(deps), sent, deps, state };
}

describe("the bot", () => {
  it("answers a tagged question and logs it", async () => {
    const { bot, sent, deps } = fakeBot();
    await bot.handle({ update_id: 1, message: msg("@GoodBuildHelperBot how do I buy credits?") });
    expect(sent.map((s) => s.text)).toEqual(["Open the Credits page and add credits with G$."]);
    expect(deps.logQuestion).toHaveBeenCalledWith(expect.objectContaining({ answered: true }));
  });
  it("hands a tagged question to the team when the notes don't cover it, but stays quiet unprompted", async () => {
    const far = fakeBot({ search: async () => [hit(0.6)] });
    await far.bot.handle({ update_id: 1, message: msg("@GoodBuildHelperBot who won the football?") });
    expect(far.sent[0].text).toContain("passed your question to the team");
    const quiet = fakeBot({ search: async () => [hit(0.6)] });
    await quiet.bot.handle({ update_id: 1, message: msg("Who won the football yesterday?") });
    expect(quiet.sent).toEqual([]);
  });
  it("answers an untagged question only when Jev is confident", async () => {
    const unsure = fakeBot({ classify: async () => 0.4 });
    await unsure.bot.handle({ update_id: 1, message: msg("How do I buy credits?") });
    expect(unsure.sent).toEqual([]);
    const sure = fakeBot();
    await sure.bot.handle({ update_id: 1, message: msg("How do I buy credits?") });
    expect(sure.sent).toHaveLength(1);
  });
  it("gives the model live fee facts for fee questions", async () => {
    const write = vi.fn(async () => "ok");
    const { bot } = fakeBot({ write, fees: async () => ({ state: "empty", celoLeft: 0 }) });
    await bot.answer("why does my deploy need gas?");
    expect((write.mock.calls[0] as unknown as [string, string])[1]).toContain("EMPTY");
  });
  it("warns about a pasted seed phrase without answering it", async () => {
    const { bot, sent } = fakeBot();
    await bot.handle({ update_id: 1, message: msg("abandon ability able about above absent absorb abstract absurd abuse access accident") });
    expect(sent[0].text).toContain("secret words");
  });
  it("welcomes a wave of joins once and removes the old welcome", async () => {
    const { bot, sent, deps } = fakeBot();
    await bot.handle({ update_id: 1, message: msg("", { new_chat_members: [{ id: 3, is_bot: false, first_name: "Tolu" }] }) });
    await bot.handle({ update_id: 2, message: msg("", { new_chat_members: [{ id: 4, is_bot: false, first_name: "Musa" }] }) });
    await new Promise((r) => setTimeout(r, 20));
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain("Tolu and Musa");
    await bot.handle({ update_id: 3, message: msg("", { new_chat_members: [{ id: 5, is_bot: false, first_name: "Ife" }] }) });
    await new Promise((r) => setTimeout(r, 20));
    expect(deps.tg.delete).toHaveBeenCalledWith(group.id, 1);
  });
  it("posts once when free fees stop and once when they're back", async () => {
    let state: "on" | "empty" | "paused" = "on";
    const { bot, sent } = fakeBot({ fees: async () => ({ state, celoLeft: null }), groups: [group.id] });
    await bot.watchFees(); // remembers
    state = "empty";
    await bot.watchFees();
    state = "paused";
    await bot.watchFees(); // still off for members: no new post
    state = "on";
    await bot.watchFees();
    expect(sent.map((s) => [...s.text][0])).toEqual(["⛽", "✅"]);
    expect(sent[1].text).toBe(FEES_BACK);
  });
});
