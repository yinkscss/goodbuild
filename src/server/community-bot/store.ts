/**
 * The bot's own small database (D249): Postgres with pgvector, in its own container (`kb-postgres`), apart from
 * the app's database. The app's database image (postgres:16-alpine) has no pgvector, and moving it to a glibc
 * image to get one risks its text indexes, so the app's data is never touched by this.
 *
 * Search is hybrid: meaning (vector distance) and words (full text), merged by reciprocal rank.
 */
import postgres from "postgres";

import { EMBED_DIM, type Embedder } from "./embed";
import { passageText, type KbChunk } from "./kb";
import { KEEP_DAYS, MEMORY_HOURS, MEMORY_TURNS, type Turn } from "./memory";

export type Sql = postgres.Sql;

export function kbSql(url = process.env.KB_DATABASE_URL): Sql {
  if (!url) throw new Error("KB_DATABASE_URL is not set");
  return postgres(url, { max: 4, onnotice: () => {} });
}

export async function ensureSchema(sql: Sql) {
  await sql`create extension if not exists vector`;
  await sql.unsafe(`
    create table if not exists kb_chunks (
      id text primary key,
      source text not null,
      topic text not null,
      heading text not null,
      body text not null,
      hash text not null,
      embedding vector(${EMBED_DIM}) not null,
      tsv tsvector generated always as (to_tsvector('english', topic || ' ' || heading || ' ' || body)) stored,
      updated_at timestamptz not null default now()
    );
    create index if not exists kb_chunks_tsv on kb_chunks using gin (tsv);
    create table if not exists bot_questions (
      id bigserial primary key,
      chat_id bigint not null,
      user_id bigint,
      question text not null,
      answered boolean not null,
      best_score real,
      created_at timestamptz not null default now(),
      reported_at timestamptz
    );
    create table if not exists bot_messages (
      id bigserial primary key,
      chat_id bigint not null,
      user_id bigint not null,
      role text not null check (role in ('member', 'bot')),
      body text not null,
      created_at timestamptz not null default now()
    );
    create index if not exists bot_messages_person on bot_messages (chat_id, user_id, id desc);
    create index if not exists bot_messages_age on bot_messages (created_at);
    create table if not exists bot_state (key text primary key, value text not null, updated_at timestamptz not null default now());
  `);
}

const vec = (v: number[]) => `[${v.map((x) => x.toFixed(6)).join(",")}]`;

/** Load the notes: changed pieces are embedded and saved, removed ones deleted. Returns what changed. */
export async function syncChunks(sql: Sql, chunks: KbChunk[], embed: Embedder) {
  const stored = new Map((await sql<{ id: string; hash: string }[]>`select id, hash from kb_chunks`).map((r) => [r.id, r.hash]));
  const changed = chunks.filter((c) => stored.get(c.id) !== c.hash);
  const vectors = changed.length ? await embed.passages(changed.map(passageText)) : [];
  await sql.begin(async (tx) => {
    for (const [i, c] of changed.entries()) {
      await tx`
        insert into kb_chunks (id, source, topic, heading, body, hash, embedding)
        values (${c.id}, ${c.source}, ${c.topic}, ${c.heading}, ${c.body}, ${c.hash}, ${vec(vectors[i])}::vector)
        on conflict (id) do update set source = excluded.source, topic = excluded.topic, heading = excluded.heading,
          body = excluded.body, hash = excluded.hash, embedding = excluded.embedding, updated_at = now()`;
    }
    const keep = chunks.map((c) => c.id);
    await tx`delete from kb_chunks where not (id = any(${keep}))`;
  });
  const removed = [...stored.keys()].filter((id) => !chunks.some((c) => c.id === id));
  return { added: changed.length, removed: removed.length, total: chunks.length };
}

export interface Hit {
  id: string;
  topic: string;
  heading: string;
  body: string;
  /** Cosine similarity of the best meaning match (0 to 1), used to decide "I don't know". */
  similarity: number;
  score: number;
}

/** Top pieces for a question: vector and full-text ranks merged (RRF, k = 60). */
export async function search(sql: Sql, question: string, embed: Embedder, limit = 4): Promise<Hit[]> {
  const q = vec(await embed.query(question));
  return sql<Hit[]>`
    with semantic as (
      select id, 1 - (embedding <=> ${q}::vector) as similarity,
             row_number() over (order by embedding <=> ${q}::vector) as r
      from kb_chunks order by embedding <=> ${q}::vector limit 20
    ),
    words as (
      select id, row_number() over (order by ts_rank_cd(tsv, query) desc) as r
      from kb_chunks, websearch_to_tsquery('english', ${question}) query
      where tsv @@ query order by ts_rank_cd(tsv, query) desc limit 20
    ),
    merged as (
      select coalesce(s.id, w.id) as id,
             coalesce(1.0 / (60 + s.r), 0) + coalesce(1.0 / (60 + w.r), 0) as score
      from semantic s full outer join words w on s.id = w.id
    )
    select c.id, c.topic, c.heading, c.body, m.score::float8 as score,
           (1 - (c.embedding <=> ${q}::vector))::float8 as similarity
    from merged m join kb_chunks c on c.id = m.id
    order by m.score desc limit ${limit}`;
}

export async function logQuestion(sql: Sql, q: { chatId: number; userId?: number; question: string; answered: boolean; bestScore?: number }) {
  await sql`insert into bot_questions (chat_id, user_id, question, answered, best_score)
            values (${q.chatId}, ${q.userId ?? null}, ${q.question.slice(0, 1000)}, ${q.answered}, ${q.bestScore ?? null})`;
}

/** Unanswered questions not yet sent to the owner; marks them sent. */
export async function takeUnanswered(sql: Sql, max = 30): Promise<string[]> {
  const rows = await sql<{ question: string }[]>`
    update bot_questions set reported_at = now()
    where id in (select id from bot_questions where not answered and reported_at is null order by id limit ${max})
    returning question`;
  return rows.map((r) => r.question);
}

/** The latest messages between this person and the bot in this chat, oldest first (D277). */
export async function recentTurns(sql: Sql, chatId: number, userId: number): Promise<Turn[]> {
  const rows = await sql<{ role: Turn["role"]; body: string; created_at: Date }[]>`
    select role, body, created_at from bot_messages
    where chat_id = ${chatId} and user_id = ${userId} and created_at > now() - make_interval(hours => ${MEMORY_HOURS})
    order by id desc limit ${MEMORY_TURNS}`;
  return rows.reverse().map((r) => ({ role: r.role, text: r.body, at: r.created_at }));
}

/** Saves one exchange: what the person asked and what the bot said back. */
export async function saveExchange(sql: Sql, x: { chatId: number; userId: number; member: string; bot: string }) {
  await sql`insert into bot_messages (chat_id, user_id, role, body) values
    (${x.chatId}, ${x.userId}, 'member', ${x.member.slice(0, 1000)}),
    (${x.chatId}, ${x.userId}, 'bot', ${x.bot.slice(0, 2000)})`;
}

/** Deletes conversations older than KEEP_DAYS. */
export async function forgetOldTurns(sql: Sql): Promise<number> {
  return (await sql`delete from bot_messages where created_at < now() - make_interval(days => ${KEEP_DAYS})`).count;
}

export async function getState(sql: Sql, key: string): Promise<string | null> {
  const [row] = await sql<{ value: string }[]>`select value from bot_state where key = ${key}`;
  return row?.value ?? null;
}

export async function setState(sql: Sql, key: string, value: string) {
  await sql`insert into bot_state (key, value) values (${key}, ${value})
            on conflict (key) do update set value = excluded.value, updated_at = now()`;
}
