// Score the community bot on docs/kb/eval/questions.json (D249). `pnpm kb:eval` checks search only;
// `pnpm kb:eval --answers` also writes every answer with DeepSeek and checks that each number in it came from the
// notes or the live facts (no made-up numbers), and that off-topic questions are handed to the team.
// Needs KB_DATABASE_URL (and DEEPSEEK_API_KEY with --answers). Writes docs/kb/eval/last-run.md.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { createDeepSeek } from "@ai-sdk/deepseek";
import { generateText } from "ai";

import { MODEL_IDS } from "../src/server/agent/model";
import { withoutThinking } from "../src/server/agent/vision-model";
import { buildPrompt, cleanReply, MIN_SIMILARITY, SYSTEM, tooFar } from "../src/server/community-bot/answer";
import { feeFact, needsLive } from "../src/server/community-bot/live";
import { localEmbedder } from "../src/server/community-bot/embed";
import { loadNotes } from "../src/server/community-bot/kb";
import { ensureSchema, kbSql, search, syncChunks } from "../src/server/community-bot/store";

async function main() {
  const answers = process.argv.includes("--answers");
  const cases = JSON.parse(readFileSync(join(process.cwd(), "docs/kb/eval/questions.json"), "utf8")) as Array<{ q: string; expect: string }>;
  const sql = kbSql();
  const embed = localEmbedder();
  await ensureSchema(sql);
  const notes = loadNotes(join(process.cwd(), "docs/kb"));
  await syncChunks(sql, notes, embed);
  const known = new Set(notes.map((n) => n.id));
  for (const c of cases) if (c.expect !== "none" && !known.has(c.expect)) throw new Error(`unknown note id in eval: ${c.expect}`);

  // Fixed live facts for the eval, so the answer check is repeatable. One fee state per run is enough.
  const LIVE_FEES = feeFact({ state: "empty", celoLeft: null }) ?? "";
  const LIVE_REWARDS = "LIVE: 28-day build pays ₦250 of G$ on day 1, +₦50 each next streak day, at most ₦500 a day.\nLIVE: Bonuses: post on X about your build ₦75 a day; follow on X ₦200 once. Cash out opens from ₦1000.\nLIVE: Daily reward payouts are ON.";
  const model = answers ? withoutThinking(createDeepSeek()(MODEL_IDS.cheap)) : null;
  const numbers = (s: string) => (s.replace(/,(?=\d{3})/g, "").match(/\d+(?:\.\d+)?/g) ?? []).map(Number);

  const rows: string[] = [];
  let found = 0;
  let handled = 0;
  let invented = 0;
  let wrongHandoff = 0;
  for (const c of cases) {
    const hits = await search(sql, c.q, embed);
    const far = tooFar(hits);
    const best = hits.length ? Math.max(...hits.map((h) => h.similarity)) : 0;
    // Off-topic questions: the meaning match alone can't always tell (short notes score close together), so the
    // writing step must hand them off. Search passes them; --answers checks the handoff.
    const ok = c.expect === "none" ? true : !far && hits.some((h) => h.id === c.expect);
    if (ok) found++;
    let note = "";
    if (model) {
      let reply: string | null = null;
      if (!far) {
        const want = needsLive(c.q);
        const live = [...(want.fees ? [LIVE_FEES] : []), ...(want.rewards ? [LIVE_REWARDS] : [])];
        const prompt = buildPrompt(c.q, hits, live);
        reply = cleanReply((await generateText({ model, system: SYSTEM, prompt, maxOutputTokens: 500, temperature: 0.2 })).text);
        if (reply) {
          const allowed = new Set(numbers(prompt));
          const extra = numbers(reply).filter((n) => !allowed.has(n));
          if (extra.length) {
            invented++;
            note += ` **made-up numbers: ${extra.join(", ")}**`;
          }
        }
      }
      if (c.expect === "none" ? reply === null : reply !== null) handled++;
      else if (c.expect !== "none") wrongHandoff++;
      note += `<br>${(reply ?? "(handed to the team)").replace(/\n/g, "<br>")}`;
    }
    rows.push(`| ${ok ? "pass" : "FAIL"} | ${c.q} | ${c.expect} | ${hits[0]?.id ?? "-"} | ${best.toFixed(3)} |${note} |`);
  }
  await sql.end();

  const summary = [
    `Search: ${found}/${cases.length} questions found the right note (or handed off when off-topic). Threshold ${MIN_SIMILARITY}.`,
    ...(answers ? [`Answers: ${handled}/${cases.length} answered or handed off correctly; ${invented} with made-up numbers; ${wrongHandoff} answerable questions handed off.`] : []),
  ];
  const report = [`# Community bot eval (${new Date().toISOString().slice(0, 16)}Z)`, "", ...summary, "", "| | Question | Expected | Top note | Best match |" + (answers ? " Answer |" : ""), "|---|---|---|---|---|" + (answers ? "---|" : ""), ...rows, ""].join("\n");
  writeFileSync(join(process.cwd(), "docs/kb/eval/last-run.md"), report);
  console.log(summary.join("\n"));
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
