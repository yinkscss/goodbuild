import "server-only";

import type { DailyBuild } from "@/server/agent/daily-builds/types";
import { TIER_FOR, type ModelClient, type ModelEvent } from "@/server/agent/model";

/** The most the AI gets for the values code couldn't apply (D206). Past it, the value stays as the product designed it and the day ships. */
export const AI_BUDGET_MS = 20_000;

const SYSTEM = `You fix up a few short pieces of text for a finished campus app. For each item, reply with the value that follows its rule and keeps what the person asked for. Reply with one JSON object and nothing else: {"<key>": "<value>"}. A colour is a six-digit hex like #1f6f5c. A list is the labels joined by " · ".`;

export interface SlotAsk {
  key: string;
  label: string;
  /** The product's own rule for this part (not about files). */
  rule: string;
  current: string;
  typed: string;
}

export type UsageEvent = Extract<ModelEvent, { type: "usage" }>;

/** The slots' asks as the model sees them: values and rules only, never a file. */
export function asksFor(build: Pick<DailyBuild, "slots">, reasons: Array<{ key: string }>, changes: Record<string, string>): SlotAsk[] {
  return reasons.flatMap(({ key }) => {
    const s = build.slots.find((x) => x.key === key);
    return s ? [{ key, label: s.label, rule: s.prompt.replace(/\b(Replace|Edit|Change|Set)( only)?\s+/i, "Give ").slice(0, 300), current: s.default, typed: (changes[key] ?? "").trim().slice(0, 200) }] : [];
  });
}

/** Rewrites those values with the cheap model, no thinking, within the budget. Never throws: a timeout or a bad reply is an empty answer. */
export async function rewriteValues(model: ModelClient, asks: SlotAsk[], budgetMs = AI_BUDGET_MS): Promise<{ values: Record<string, string>; usage: UsageEvent[] }> {
  const usage: UsageEvent[] = [];
  if (!asks.length) return { values: {}, usage };
  const signal = AbortSignal.timeout(budgetMs);
  let text = "";
  const run = (async () => {
    for await (const ev of model.stream({
      tier: TIER_FOR.build,
      noThinking: true,
      noRetries: true,
      maxTokens: 300,
      signal,
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: asks.map((a) => `key: ${a.key}\npart: ${a.label}\nrule: ${a.rule}\nnow: ${a.current}\nthe person typed: ${a.typed}`).join("\n\n") },
      ],
    })) {
      if (ev.type === "text") text += ev.delta;
      else if (ev.type === "usage") usage.push(ev);
    }
  })();
  const timeout = new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
  try {
    await Promise.race([run, timeout]);
  } catch {
    return { values: {}, usage };
  }
  run.catch(() => undefined);
  if (signal.aborted) return { values: {}, usage };
  try {
    const json = JSON.parse(/\{[\s\S]*\}/.exec(text)?.[0] ?? "") as Record<string, unknown>;
    const wanted = new Set(asks.map((a) => a.key));
    return { values: Object.fromEntries(Object.entries(json).filter(([k, v]) => wanted.has(k) && typeof v === "string")) as Record<string, string>, usage };
  } catch {
    return { values: {}, usage };
  }
}
