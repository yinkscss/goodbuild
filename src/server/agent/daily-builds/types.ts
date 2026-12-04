import type { Flow } from "../acceptance";
import type { TemplateId } from "../contract-templates";

export interface DailyBuild {
  id: string;
  day: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25 | 26 | 27 | 28;
  kind: "game" | "app";
  name: string;
  tagline: string;
  files: Record<string, string>;
  kits: string[];
  contract?: TemplateId;
  slots: { key: string; label: string; default: string; prompt: string; files: string[] }[];
  acceptance: Flow[];
  title: { from: string; name: string };
  /** Optional fill-in sentence for the day page, `{key}` per slot (D197). Defaults live in src/server/daily-build/sentences.ts. */
  sentence?: string;
}
