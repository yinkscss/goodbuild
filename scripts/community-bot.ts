// The Telegram community helper bot (D249). Run with `pnpm community-bot`. Needs COMMUNITY_BOT_TOKEN (from
// @BotFather), KB_DATABASE_URL (the pgvector database) and DATABASE_URL (read-only use of the app's data).
// Loads docs/kb on start, so a deploy is all it takes to update what the bot knows.
import { join } from "node:path";

import { createDeepSeek } from "@ai-sdk/deepseek";
import { generateText } from "ai";

import { MODEL_IDS } from "../src/server/agent/model";
import { withoutThinking } from "../src/server/agent/vision-model";
import { CommunityBot, forTheBot } from "../src/server/community-bot/bot";
import { localEmbedder } from "../src/server/community-bot/embed";
import { loadNotes } from "../src/server/community-bot/kb";
import { interpret } from "../src/server/community-bot/interpret";
import { chainBalance, readFeeStatus, rewardsFacts } from "../src/server/community-bot/live";
import { payoutHealth, walletReport } from "../src/server/community-bot/rewards-check";
import { ensureSchema, forgetOldTurns, getState, kbSql, logQuestion, recentTurns, saveExchange, search, setState, syncChunks, takeUnanswered } from "../src/server/community-bot/store";
import { Telegram } from "../src/server/community-bot/telegram";
import { getDb } from "../src/server/db/client";
import { sendTelegram } from "../src/server/support/ticket";

const token = process.env.COMMUNITY_BOT_TOKEN;
if (!token) {
  console.log("[community-bot] COMMUNITY_BOT_TOKEN is not set; the community bot stays off.");
  // Stay up quietly so the container doesn't restart in a loop before the token is added.
  setInterval(() => {}, 1 << 30);
} else {
  void main(token).catch((e) => {
    console.error("[community-bot] stopped:", (e as Error).message);
    process.exit(1);
  });
}

async function main(token: string) {
  const sql = kbSql();
  await ensureSchema(sql);
  const embedder = localEmbedder();
  const synced = await syncChunks(sql, loadNotes(join(process.cwd(), "docs/kb")), embedder);
  console.log(`[community-bot] notes: ${synced.total} pieces, ${synced.added} updated, ${synced.removed} removed`);

  const db = await getDb();
  const balance = chainBalance();
  const model = withoutThinking(createDeepSeek()(MODEL_IDS.cheap));
  const tg = new Telegram(token);
  const me = await tg.getMe();
  await tg.setCommands().catch(() => {});
  console.log(`[community-bot] running as @${me.username}`);

  const groups = (process.env.COMMUNITY_CHAT_IDS ?? "").split(",").map((s) => Number(s.trim())).filter((n) => Number.isFinite(n) && n !== 0);
  const bot = new CommunityBot({
    tg,
    me,
    search: (q) => search(sql, q, embedder),
    write: async (system, prompt) => (await generateText({ model, system, prompt, maxOutputTokens: 500, temperature: 0.2 })).text,
    fees: () => readFeeStatus({ db, balance }),
    rewards: () => rewardsFacts({ db, balance, health: () => payoutHealth(db) }),
    // Room for the intent and the rewritten question: a cut-off reply isn't JSON and falls back to word checks.
    understand: (text, context) => interpret(text, async (system, prompt) => (await generateText({ model, system, prompt, maxOutputTokens: 250, temperature: 0 })).text, context),
    recall: (chatId, userId) => recentTurns(sql, chatId, userId),
    remember: (x) => saveExchange(sql, x),
    health: () => payoutHealth(db),
    wallet: (address) => walletReport(db, address),
    logQuestion: (q) => logQuestion(sql, q),
    getState: (k) => getState(sql, k),
    setState: (k, v) => setState(sql, k, v),
    classify: (text) => forTheBot(text),
    groups,
    notifyOwner: (text) => sendTelegram(text, process.env, fetch),
    dailyCap: Number(process.env.COMMUNITY_DAILY_REPLY_CAP) || 400,
  });

  // Every 5 minutes: has free fee sponsorship stopped or started?
  const fees = () => void bot.watchFees().catch((e) => console.warn(`[community-bot] fee watch: ${(e as Error).message}`));
  setInterval(fees, 5 * 60_000).unref();
  fees();

  // Hourly: once a day after 17:00 UTC, send the owner the questions the bot couldn't answer.
  const digest = async () => {
    const day = new Date().toISOString().slice(0, 10);
    if (new Date().getUTCHours() < 17 || (await getState(sql, "digest_day")) === day) return;
    await setState(sql, "digest_day", day);
    const open = await takeUnanswered(sql);
    if (open.length) await sendTelegram(`Community bot: ${open.length} question(s) it couldn't answer today. Add the answers to docs/kb so it knows next time.\n\n${open.map((q) => `• ${q.slice(0, 300)}`).join("\n")}`, process.env, fetch);
  };
  setInterval(() => void digest().catch(() => {}), 60 * 60_000).unref();

  // Conversations are deleted after KEEP_DAYS (D274; the privacy page says so).
  const forget = () => void forgetOldTurns(sql).catch((e) => console.warn(`[community-bot] forget: ${(e as Error).message}`));
  setInterval(forget, 60 * 60_000).unref();
  forget();

  let offset = Number((await getState(sql, "tg_offset")) ?? 0);
  for (;;) {
    let updates;
    try {
      updates = await tg.getUpdates(offset);
    } catch (e) {
      console.warn(`[community-bot] polling: ${(e as Error).message}`);
      await new Promise((r) => setTimeout(r, 5_000));
      continue;
    }
    for (const u of updates) {
      offset = u.update_id + 1;
      await bot.handle(u).catch((e) => console.warn(`[community-bot] update ${u.update_id}: ${(e as Error).message}`));
    }
    if (updates.length) await setState(sql, "tg_offset", String(offset));
  }
}
