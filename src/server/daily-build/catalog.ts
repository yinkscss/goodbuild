import { existsSync } from "node:fs";
import path from "node:path";

import { DAILY_BUILDS } from "@/server/agent/daily-builds";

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
  /** A screenshot of the finished product, when one is in public/daily. */
  image: string | null;
}

export function dailyCatalog(): DailyProductCard[] {
  return [...DAILY_BUILDS]
    .sort((a, b) => a.day - b.day)
    .map((b) => {
      const file = path.join(process.cwd(), "public", "daily", `${b.id}.png`);
      return {
        id: b.id,
        day: b.day,
        kind: b.kind,
        name: b.name,
        tagline: b.tagline,
        slots: b.slots.map((s) => ({ key: s.key, label: s.label, default: s.default })),
        sentence: sentenceFor(b),
        image: existsSync(file) ? `/daily/${b.id}.png` : null,
      };
    });
}
