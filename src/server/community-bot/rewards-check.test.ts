import { beforeAll, describe, expect, it, vi } from "vitest";

import { createTestDb, type Db } from "@/server/db/client";
import { dailyCompletions, dailyRewards } from "@/server/db/daily-build-schema";
import { users } from "@/server/db/schema";

import { CommunityBot, type BotDeps } from "./bot";
import { fallbackInterpretation, interpret, parseInterpretation } from "./interpret";
import { needsLive } from "./live";
import { delayed, extractWallet, payoutHealth, rewardState, teamReason, walletReply, walletReport, type PayoutHealth, type WalletReport } from "./rewards-check";
import type { TgMessage, TgUser } from "./telegram";

const W = "0x25093cbf480da1389d6981429895ff35a6fc0d54";
const now = new Date("2026-12-21T14:00:00Z");
const calm: PayoutHealth = { held: 0, oldestHeld: null, sending: 0, review: 0 };
const backlog: PayoutHealth = { held: 144, oldestHeld: new Date("2026-12-20T14:25:00Z"), sending: 2, review: 1 };

describe("interpretation layer", () => {
  it("reads the model's JSON, and ignores anything else", () => {
    expect(parseInterpretation('{"intent":"reward_missing","forSomeoneElse":true}')).toMatchObject({ intent: "reward_missing", forSomeoneElse: true });
    expect(parseInterpretation('Sure! {"intent":"fees"}')).toMatchObject({ intent: "fees", forSomeoneElse: false });
    expect(parseInterpretation('{"intent":"buy_token"}')).toBeNull();
    expect(parseInterpretation("I think it's a question")).toBeNull();
  });
  it("falls back to word checks, including Pidgin and third person", () => {
    expect(fallbackInterpretation("Someone's g$ rewards has not been credited yet")).toEqual({ intent: "reward_missing", forSomeoneElse: true });
    expect(fallbackInterpretation("my reward never enter o")).toEqual({ intent: "reward_missing", forSomeoneElse: false });
    expect(fallbackInterpretation("how do I buy credits?").intent).toBe("question");
  });
  it("takes the wallet from the text, never from the model, and a bare address is a wallet check", async () => {
    const model = vi.fn(async () => '{"intent":"smalltalk"}');
    expect(await interpret(W.toUpperCase().replace("0X", "0x"), model)).toMatchObject({ intent: "wallet_check", forSomeoneElse: false, wallet: W });
    expect(await interpret(`check ${W} pls`, async () => '{"intent":"question"}')).toMatchObject({ intent: "wallet_check", wallet: W });
    expect(await interpret("hi", async () => { throw new Error("down"); })).toMatchObject({ intent: "question" });
  });
  it("finds addresses but not transaction hashes", () => {
    expect(extractWallet(`it's ${W}.`)).toBe(W);
    expect(extractWallet(`tx 0x${"a".repeat(64)}`)).toBeNull();
    expect(extractWallet("0x123")).toBeNull();
  });
  it("live rewards facts are fetched for plural and G$ wording (missed on 21 Dec)", () => {
    expect(needsLive("Someone's g$ rewards has not been credited yet").rewards).toBe(true);
    expect(needsLive("how do I buy credits").rewards).toBe(false);
  });
});

describe("reward words", () => {
  it("maps payout rows to plain states", () => {
    expect(rewardState("confirmed", null)).toBe("paid");
    expect(rewardState("signed", null)).toBe("sending");
    expect(rewardState("skipped", "wallet_low")).toBe("held");
    expect(rewardState("skipped", "day_cap")).toBe("held");
    expect(rewardState("skipped", "off")).toBe("not_paid");
    expect(rewardState("needs_review", "reverted")).toBe("review");
    expect(rewardState(null, null)).toBe("none");
    expect(rewardState("skipped", "waiting_friends")).toBe("friends");
  });
  it("says what is waiting, what was paid with its link, and tells the team only when a person must act", () => {
    const line = (state: WalletReport["days"][number]["state"], gdDay: string, naira = 300, txHash: string | null = null) => ({ kind: "day", gdDay, naira, state, txHash, reason: null, createdAt: now });
    const r: WalletReport = { wallet: W, known: true, days: [line("held", "2026-12-21"), line("held", "2026-12-20", 250), line("paid", "2026-12-19", 250, "0xabc")], bonuses: [], pendingClaims: [] };
    const text = walletReply(r, backlog, now);
    expect(text).toContain("2 rewards waiting to be sent (about ₦550 of G$)");
    expect(text).toContain("delayed for many people");
    expect(text).toContain("https://celoscan.io/tx/0xabc");
    expect(text).toContain("0x2509…0d54");
    expect(teamReason(r, backlog, now)).toBe("rewards held (backlog)");
    // Held a few minutes while a top-up lands: normal, nobody needs to act.
    expect(teamReason(r, { ...calm, held: 1, oldestHeld: new Date(now.getTime() - 5 * 60_000) }, now)).toBeNull();
    expect(teamReason({ ...r, days: [line("review", "2026-12-20")] }, calm, now)).toBe("payout needs review");
    expect(teamReason({ ...r, known: false, days: [] }, calm, now)).toBe("wallet not found");
    expect(walletReply({ ...r, known: false, days: [] }, calm, now)).toContain("can't find any GoodBuildIt rewards");
    // D259: a Grow day waiting for friends is explained, with what to do, and nobody on the team is called.
    const grow: WalletReport = { ...r, days: [line("friends", "2026-12-27", 500)] };
    const growText = walletReply(grow, calm, now);
    expect(growText).toContain("Your Grow day (2026-12-27) counted for your streak");
    expect(growText).toContain("Grow your app");
    expect(growText).not.toContain("didn't qualify");
    expect(teamReason(grow, calm, now)).toBeNull();
  });
  it("a built day with no reward: new is normal, over an hour old goes to the team", () => {
    const none = (gdDay: string, ageMin: number) => ({ kind: "day", gdDay, naira: 0, state: "none" as const, txHash: null, reason: null, createdAt: new Date(now.getTime() - ageMin * 60_000) });
    const fresh: WalletReport = { wallet: W, known: true, days: [none("2026-12-21", 10)], bonuses: [], pendingClaims: [] };
    expect(walletReply(fresh, calm, now)).toContain("being prepared");
    expect(teamReason(fresh, calm, now)).toBeNull();
    const late = { ...fresh, days: [none("2026-12-20", 300)] };
    expect(walletReply(late, calm, now)).toContain("hasn't started sending yet");
    expect(teamReason(late, calm, now)).toBe("built day with no payout");
  });
  it("a backlog is a held reward older than an hour", () => {
    expect(delayed(backlog, now)).toBe(true);
    expect(delayed(calm, now)).toBe(false);
  });
});

describe("wallet and payout checks on the database", () => {
  let db: Db;
  beforeAll(async () => {
    db = await createTestDb();
    const [u] = await db.insert(users).values({ wallet: W }).returning();
    const day = (gdDay: string, tx: string) => db.insert(dailyCompletions).values({ userId: u.id, root: W, wallet: W, gdDay, day: 1, txHash: tx, streak: 1 }).returning().then((r) => r[0]);
    const d1 = await day("2026-12-19", "0x01");
    const d2 = await day("2026-12-20", "0x02");
    await day("2026-12-21", "0x03");
    const base = { userId: u.id, root: W, wallet: W, amountWei: "1", ngnPerGd: "0.15" };
    await db.insert(dailyRewards).values([
      { ...base, idempotencyKey: "a", completionId: d1.id, gdDay: "2026-12-19", naira: 250, status: "confirmed", txHash: "0xpaid" },
      { ...base, idempotencyKey: "b", completionId: d2.id, gdDay: "2026-12-20", naira: 300, status: "skipped", error: "wallet_low", createdAt: new Date(now.getTime() - 20 * 3_600_000) },
      { ...base, idempotencyKey: "c", kind: "share_x", gdDay: "2026-12-20", naira: 75, status: "confirmed", txHash: "0xbonus" },
    ]);
  }, 60_000);

  it("reports each built day with its reward, bonuses, and a day with no reward yet", async () => {
    const r = await walletReport(db, W.toUpperCase().replace("0X", "0x"), now);
    expect(r.known).toBe(true);
    expect(r.days.map((d) => [d.gdDay, d.state])).toEqual([
      ["2026-12-21", "none"],
      ["2026-12-20", "held"],
      ["2026-12-19", "paid"],
    ]);
    expect(r.bonuses.map((b) => [b.kind, b.state, b.txHash])).toEqual([["share_x", "paid", "0xbonus"]]);
    expect((await walletReport(db, "0x" + "1".repeat(40), now)).known).toBe(false);
  });
  it("counts held payouts for everyone", async () => {
    const h = await payoutHealth(db, now);
    expect(h).toMatchObject({ held: 1, sending: 0, review: 0 });
    expect(delayed(h, now)).toBe(true);
  });
});

const me: TgUser = { id: 99, is_bot: true, first_name: "GoodBuild Helper", username: "GoodBuildHelperBot" };
const ada: TgUser = { id: 1, is_bot: false, first_name: "Ada", username: "ada" };
const group = { id: -1001234, type: "supergroup" as const };
const dm = { id: 1, type: "private" as const };
const msg = (text: string, extra: Partial<TgMessage> = {}): TgMessage => ({ message_id: 7, chat: group, from: ada, date: 0, text, ...extra });

function rewardBot(over: Partial<BotDeps> = {}) {
  const sent: Array<{ chat: number; text: string; buttons?: unknown }> = [];
  const state = new Map<string, string>();
  const report: WalletReport = { wallet: W, known: true, days: [{ kind: "day", gdDay: "2026-12-20", naira: 300, state: "held", txHash: null, reason: null, createdAt: now }], bonuses: [], pendingClaims: [] };
  const deps: BotDeps = {
    tg: {
      send: vi.fn(async (chat: number, text: string, opts?: { buttons?: unknown }) => {
        sent.push({ chat, text, buttons: opts?.buttons });
        return msg(text, { message_id: sent.length });
      }),
      typing: vi.fn(async () => true),
      delete: vi.fn(async () => true),
    },
    me,
    search: async () => [],
    write: async () => "from the notes",
    fees: async () => ({ state: "on", celoLeft: 50 }),
    rewards: async () => "",
    logQuestion: vi.fn(async () => {}),
    getState: async (k) => state.get(k) ?? null,
    setState: async (k, v) => void state.set(k, v),
    health: async () => ({ ...backlog, oldestHeld: new Date(Date.now() - 20 * 3_600_000) }),
    wallet: vi.fn(async () => report),
    notifyOwner: vi.fn(async () => {}),
    log: () => {},
    ...over,
  };
  return { bot: new CommunityBot(deps), sent, deps };
}

describe("the bot with reward tools", () => {
  it("in the group: explains the delay, asks for the wallet privately, never looks one up there, alerts the team once", async () => {
    const { bot, sent, deps } = rewardBot();
    await bot.handle({ update_id: 1, message: msg("Someone's g$ rewards has not been credited yet @GoodBuildHelperBot") });
    expect(sent[0].text).toContain("delayed for many people");
    expect(sent[0].text).toContain("Ask them to message me privately");
    expect(JSON.stringify(sent[0].buttons)).toContain("t.me/GoodBuildHelperBot?start=rewards");
    await bot.handle({ update_id: 2, message: msg(`@GoodBuildHelperBot my reward never came ${W}`, { from: { ...ada, id: 2 } }) });
    expect(sent[1].text).toContain("send me that address in a private message");
    expect(deps.wallet).not.toHaveBeenCalled();
    expect(deps.notifyOwner).toHaveBeenCalledTimes(1);
    expect(vi.mocked(deps.notifyOwner!).mock.calls[0][0]).toContain("144 day rewards are held");
  });
  it("in private: asks for the wallet, then checks it and tells the team once a day per wallet", async () => {
    const { bot, sent, deps } = rewardBot();
    await bot.handle({ update_id: 1, message: msg("rewards", { chat: dm }) });
    expect(sent[0].text).toContain("Send me the wallet address");
    await bot.handle({ update_id: 2, message: msg(W, { chat: dm }) });
    expect(deps.wallet).toHaveBeenCalledWith(W);
    expect(sent[1].text).toContain("1 reward waiting to be sent (about ₦300 of G$)");
    expect(sent[1].text).toContain("I've also let the team know");
    await bot.handle({ update_id: 3, message: msg(`check ${W} again`, { chat: dm }) });
    const ownerLines = vi.mocked(deps.notifyOwner!).mock.calls.map((c) => c[0]).filter((t) => t.includes(W));
    expect(ownerLines).toHaveLength(1);
    expect(ownerLines[0]).toContain("Ada (@ada)");
    expect(ownerLines[0]).toContain("held 1 (₦300)");
  });
  it("the button's /start rewards asks for the wallet", async () => {
    const { bot, sent } = rewardBot();
    await bot.handle({ update_id: 1, message: msg("/start rewards", { chat: dm }) });
    expect(sent[0].text).toContain("Send me the wallet address");
  });
  it("tells the team when someone says a reward is missing but everything looks paid", async () => {
    const paidOnly: WalletReport = { wallet: W, known: true, days: [{ kind: "day", gdDay: "2026-12-20", naira: 300, state: "paid", txHash: "0xabc", reason: null, createdAt: now }], bonuses: [], pendingClaims: [] };
    const { bot, deps } = rewardBot({ wallet: vi.fn(async () => paidOnly), understand: async () => ({ intent: "reward_missing", forSomeoneElse: false, wallet: W, standalone: "my reward never came" }) });
    await bot.handle({ update_id: 1, message: msg(`my reward never came ${W}`, { chat: dm }) });
    expect(vi.mocked(deps.notifyOwner!).mock.calls.map((c) => c[0]).join()).toContain("sees nothing wrong");
  });
  it("sends bank cash out and airtime problems to the notes, not the wallet check", async () => {
    const { bot, deps } = rewardBot({ understand: (t) => interpret(t, async () => '{"intent":"reward_missing"}') });
    await bot.handle({ update_id: 1, message: msg("my cash out to my bank never came", { chat: dm }) });
    await bot.handle({ update_id: 2, message: msg("airtime I bought with G$ never arrived", { chat: dm }) });
    expect(deps.wallet).not.toHaveBeenCalled();
    expect(fallbackInterpretation("my cash out never reached my bank").intent).toBe("question");
  });
  it("limits wallet look-ups per person", async () => {
    const { bot, sent } = rewardBot();
    for (let i = 0; i < 6; i++) await bot.handle({ update_id: i, message: msg(`0x${String(i).repeat(40)}`, { chat: dm }) });
    expect(sent.at(-1)!.text).toContain("checked a few wallets already");
  });
  it("still answers ordinary questions from the notes", async () => {
    const { bot, sent, deps } = rewardBot({ search: async () => [{ id: "x", topic: "T", heading: "H", body: "B", similarity: 0.9, score: 0.03 }] });
    await bot.handle({ update_id: 1, message: msg("@GoodBuildHelperBot how do I buy credits?") });
    expect(sent[0].text).toBe("from the notes");
    expect(deps.wallet).not.toHaveBeenCalled();
  });
});
