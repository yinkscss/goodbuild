import "server-only";

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { z } from "zod";

/** The daily X posts (D278): one folder each in docs/updates, with the words in post.md and the picture in graphic.png. */
export const POSTS_DIR = path.join(process.cwd(), "docs/updates");

/** Things that must be on before a post may go out. Checked just before posting, in needs.ts. */
export const NEEDS = ["reward-bank", "top-levels", "airtime", "github", "cash-out-780", "grow-days"] as const;
export type Need = (typeof NEEDS)[number];

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const meta = z
  .object({
    /** Lowest goes first. */
    order: z.coerce.number().int(),
    /** Decisions it announces ("D261, D258"), or "none" for a tip. */
    decisions: z.string().regex(/^(none|D\d+(, D\d+)*)$/),
    /** The graphic has AI-made artwork, which X is told. */
    ai_art: z.enum(["yes", "no"]),
    needs: z.enum(NEEDS).optional(),
    /** First and last day it may go out, in Lagos. */
    from: day.optional(),
    until: day.optional(),
  })
  .strict();

export interface UpdatePost {
  id: string;
  text: string;
  order: number;
  decisions: string[];
  aiArt: boolean;
  needs?: Need;
  from?: string;
  until?: string;
}

/** X counts most letters as 1 and everything else (₦, emoji) as 2. */
export function xLength(text: string): number {
  let n = 0;
  for (const c of text.normalize("NFC")) {
    const p = c.codePointAt(0)!;
    n += p <= 4351 || (p >= 8192 && p <= 8205) || (p >= 8208 && p <= 8223) || (p >= 8242 && p <= 8247) ? 1 : 2;
  }
  return n;
}
/** Without X Premium. */
export const SHORT_LIMIT = 280;
/** X's Premium page says 25,000, its phone app help says 4,000. Ours stay far under both. */
export const LONG_LIMIT = 4_000;

export function parsePost(id: string, raw: string): UpdatePost {
  const m = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]+)$/);
  if (!m) throw new Error(`${id}: post.md needs its settings between two --- lines, then the words.`);
  const pairs = m[1].split("\n").filter((l) => l.trim()).map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]);
  const s = meta.parse(Object.fromEntries(pairs));
  const text = m[2].trim();
  if (!text || xLength(text) > LONG_LIMIT) throw new Error(`${id}: the words must be 1 to ${LONG_LIMIT} characters.`);
  return { id, text, order: s.order, decisions: s.decisions === "none" ? [] : s.decisions.split(", "), aiArt: s.ai_art === "yes", needs: s.needs, from: s.from, until: s.until };
}

/** Every post, in the order they go out. Throws when one is broken, so a test catches it before a release. */
export function loadPosts(dir = POSTS_DIR): UpdatePost[] {
  if (!existsSync(/* turbopackIgnore: true */ dir)) return [];
  return readdirSync(/* turbopackIgnore: true */ dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => parsePost(d.name, readFileSync(/* turbopackIgnore: true */ path.join(dir, d.name, "post.md"), "utf8")))
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

/** The picture, or null when there is no such post. The id comes from a URL, so only a plain folder name is accepted. */
export function readGraphic(id: string, dir = POSTS_DIR): Buffer | null {
  if (!/^[a-z0-9-]+$/.test(id)) return null;
  const file = path.join(dir, id, "graphic.png");
  return existsSync(/* turbopackIgnore: true */ file) ? readFileSync(/* turbopackIgnore: true */ file) : null;
}

/** May it go out on this Lagos day? */
export const inDates = (p: Pick<UpdatePost, "from" | "until">, today: string) => (!p.from || today >= p.from) && (!p.until || today <= p.until);
