// Load docs/kb into the bot's search database (D249). The bot also does this on every start.
// `pnpm kb:ingest` (needs KB_DATABASE_URL). Add `--ask "question"` to see what search returns.
import { join } from "node:path";

import { localEmbedder } from "../src/server/community-bot/embed";
import { loadNotes } from "../src/server/community-bot/kb";
import { ensureSchema, kbSql, search, syncChunks } from "../src/server/community-bot/store";

async function main() {
  const sql = kbSql();
  const embedder = localEmbedder();
  await ensureSchema(sql);
  console.log(await syncChunks(sql, loadNotes(join(process.cwd(), "docs/kb")), embedder));
  const ask = process.argv.indexOf("--ask");
  if (ask > 0) {
    for (const h of await search(sql, process.argv[ask + 1] ?? "", embedder)) console.log(h.similarity.toFixed(3), h.score.toFixed(4), h.id);
  }
  await sql.end();
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
