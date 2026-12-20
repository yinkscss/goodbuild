/**
 * The help notes (docs/kb/*.md) as searchable pieces (D249). Pure: no database, no model.
 * One piece per `## heading`, so every answer can point at the section it came from.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface KbChunk {
  /** Stable id: file and heading. */
  id: string;
  source: string;
  /** The note's `# title`. */
  topic: string;
  heading: string;
  body: string;
  /** Changes when the text changes, so loading skips pieces that are already stored. */
  hash: string;
}

/** A heading that ends in "(draft)" holds steps the owner hasn't confirmed: never loaded. */
const DRAFT = /\(draft\)\s*$/i;

export function chunkNote(source: string, markdown: string): KbChunk[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const topic = (lines.find((l) => /^# /.test(l)) ?? `# ${source}`).slice(2).trim();
  const chunks: KbChunk[] = [];
  let heading: string | null = null;
  let body: string[] = [];
  const flush = () => {
    if (heading === null) return;
    const text = body.join("\n").trim();
    if (text && !DRAFT.test(heading)) {
      const id = `${source}#${slug(heading)}`;
      chunks.push({ id, source, topic, heading, body: text, hash: hashOf(topic, heading, text) });
    }
  };
  for (const line of lines) {
    if (/^## /.test(line)) {
      flush();
      heading = line.slice(3).trim();
      body = [];
    } else if (heading !== null) {
      body.push(line);
    }
  }
  flush();
  return chunks;
}

export function loadNotes(dir: string): KbChunk[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md") && f.toLowerCase() !== "readme.md")
    .sort()
    .flatMap((f) => chunkNote(f.replace(/\.md$/, ""), readFileSync(join(dir, f), "utf8")));
}

/** What is embedded and searched: the heading carries most of the meaning of a short section. */
export const passageText = (c: Pick<KbChunk, "topic" | "heading" | "body">) => `${c.topic}. ${c.heading}\n${c.body}`;

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const hashOf = (...parts: string[]) => createHash("sha256").update(parts.join("\u0000")).digest("hex").slice(0, 16);
