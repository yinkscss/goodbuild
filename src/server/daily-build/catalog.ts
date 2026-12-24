import { existsSync } from "node:fs";
import path from "node:path";

import { DAILY_BUILDS } from "@/server/agent/daily-builds";

import type { Db } from "@/server/db/client";

import { NAME_SLOT } from "./names";
import { generatedNames } from "./naming";
import { sentenceFor } from "./sentences";

/** What the browser may see of a product: never its files. */
export interface DailyProductCard {
  id: string;
  day: number;
  kind: "game" | "app";
  name: string;
  tagline: string;
  slots: Array<{ key: string; label: string; default: string }>;
  /** The fill-in sentence, `{key}` per slot. */
  sentence: string;
  /** A screenshot of the finished product from public/daily. */
  image: string | null;
}

/**
 * The products as one person sees them: the name part of each sentence starts as their own generated name for that
 * product (D202), the same one every time they open the page, and they can still type over it.
 */
export async function dailyCatalogFor(db: Db, userId: string): Promise<DailyProductCard[]> {
  const names = await generatedNames(db, userId, DAILY_BUILDS);
  return dailyCatalog().map((card) => {
    const mine = names.get(card.id)?.name;
    return mine ? { ...card, slots: card.slots.map((s) => (s.key === NAME_SLOT ? { ...s, default: mine } : s)) } : card;
  });
}

/** public/daily/<product id>.jpg (every product ships one, under 150 KB), or .png. */
export function previewImage(id: string): string | null {
  for (const ext of ["jpg", "png"]) if (existsSync(path.join(process.cwd(), "public", "daily", `${id}.${ext}`))) return `/daily/${id}.${ext}`;
  return null;
}

export function dailyCatalog(): DailyProductCard[] {
  return [...DAILY_BUILDS]
    .sort((a, b) => a.day - b.day)
    .map((b) => {
      const image = previewImage(b.id);
      return {
        id: b.id,
        day: b.day,
        kind: b.kind,
        name: b.name,
        tagline: b.tagline,
        slots: b.slots.map((s) => ({ key: s.key, label: s.label, default: s.default })),
        sentence: sentenceFor(b),
        image,
      };
    });
}
