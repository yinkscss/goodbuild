import type { Flow } from "../acceptance";
import type { TemplateId } from "../contract-templates";

export type QuestType = "ship" | "own" | "play" | "move" | "connect" | "grow" | "show" | "launch";

export interface DailyBuild {
  id: string;
  /** The catalog number, unique for good: 1 to 28 are the first products (D196), 29 on are the quest apps (D265). Not a person's own day. */
  day: number;
  kind: "game" | "app";
  name: string;
  tagline: string;
  /** The quest type this product was made for (D265). Absent on the first 28, which stand in by kind. */
  quest?: QuestType;
  /** What today asks, in one plain line. Only what the app really does: nothing here is a promise about pay. */
  mission?: string;
  /** 1 to 3, how much is going on in it. */
  level?: 1 | 2 | 3;
  files: Record<string, string>;
  kits: string[];
  contract?: TemplateId;
  slots: { key: string; label: string; default: string; prompt: string; files: string[] }[];
  acceptance: Flow[];
  title: { from: string; name: string };
  /** Optional fill-in sentence for the day page, `{key}` per slot (D197). Defaults live in src/server/daily-build/sentences.ts. */
  sentence?: string;
}
