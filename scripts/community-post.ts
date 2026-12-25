// Post a text file to the community group as the helper bot. Without --send it only prints what would go out and where.
//   node --import tsx scripts/community-post.ts docs/posts/weekly-levels.txt
//   COMMUNITY_BOT_TOKEN=… COMMUNITY_CHAT_IDS=… node --import tsx scripts/community-post.ts docs/posts/weekly-levels.txt --send
// Send only a text the owner has approved word for word, and only once what it says is live.
import { readFileSync } from "node:fs";

import { Telegram } from "../src/server/community-bot/telegram";
import { SITE } from "../src/server/community-bot/welcome";

async function main() {
  const [file, ...flags] = process.argv.slice(2);
  if (!file) throw new Error("Name the text file to post.");
  const text = readFileSync(file, "utf8").trim();
  if (!text || text.length > 4000) throw new Error(`The post must be 1 to 4000 characters; this is ${text.length}.`);
  const buttons = [[{ text: "Open the 28-day build", url: `${SITE}/home/daily` }]];
  const groups = (process.env.COMMUNITY_CHAT_IDS ?? "").split(",").map((s) => Number(s.trim())).filter((n) => Number.isFinite(n) && n !== 0);
  console.log(`${text}\n\n[${buttons[0][0].text}] ${buttons[0][0].url}\n\nTo: ${groups.join(", ") || "no group set (COMMUNITY_CHAT_IDS)"}`);
  if (!flags.includes("--send")) return console.log("\nDry run: nothing was sent. Add --send to post it.");
  const token = process.env.COMMUNITY_BOT_TOKEN;
  // One group only: a post is never repeated by accident to a second one.
  if (!token || groups.length !== 1) throw new Error("Sending needs COMMUNITY_BOT_TOKEN and exactly one group in COMMUNITY_CHAT_IDS.");
  const sent = await new Telegram(token).send(groups[0], text, { buttons });
  console.log(`\nSent: message ${sent.message_id}.`);
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
