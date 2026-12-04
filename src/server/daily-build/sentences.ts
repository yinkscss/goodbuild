import type { DailyBuild } from "@/server/agent/daily-builds/types";

/**
 * The fill-in sentence for each product's day page (D197, the mock's "Make it yours"). `{key}` is a highlighted part a
 * person can tap and change; the key must be one of the product's slots. Kept here so the product files stay untouched.
 * A product's own `sentence` wins; a template that names a slot the product doesn't have is ignored.
 */
export const SENTENCES: Record<string, string> = {
  // Apps
  "tip-jar": "A tip jar called {name} that says “{heading}” {intro} In {accent}.",
  "class-poll": "A poll called {name} that asks {question} with the choices {options}, in {accent}.",
  "event-tickets": "Tickets called {name} for “{heading}” {intro} In {accent}.",
  "savings-circle": "A savings circle called {name}: “{heading}” {intro} In {accent}.",
  crowdfund: "A crowdfund called {name}: “{heading}” {intro} In {accent}.",
  "member-badges": "Member badges called {name}: “{heading}” {intro} In {accent}.",
  "bounty-board": "A bounty board called {name}: “{heading}” {intro} In {accent}.",
  raffle: "A raffle called {name} for “{heading}” {intro} In {accent}.",
  marketplace: "A marketplace called {name}: “{heading}” {intro} In {accent}.",
  "escrow-deal": "An escrow called {name}: “{heading}” {intro} In {accent}.",
  "club-treasury": "A club treasury called {name}: “{heading}” {intro} In {accent}.",
  "membership-pass": "A membership pass called {name}: “{heading}” {intro} In {accent}.",
  staking: "A staking pool called {name}: “{heading}” {intro} In {accent}.",
  "community-vote": "A community vote called {name}: “{heading}” {intro} In {accent}.",
  // Games
  "catch-and-dodge": "A catch game called {name} where you catch {theme}, in {accent}.",
  "brick-breaker": "A brick breaker called {name} where you break {papers}, in {accent}.",
  "cave-flyer": "A cave flyer called {name} where you pilot the {theme}, in {accent}.",
  "four-in-a-row": "Four in a row called {name}, played against the {theme}, in {accent}.",
  "memory-pairs": "A memory game called {name} with cards from {theme}, in {accent}.",
  "lane-racer": "A lane racer called {name} where you drive the {theme}, in {accent}.",
  snake: "A snake game called {name} that eats {theme}, in {accent}.",
  "platform-hop": "A jumping game called {name} starring the {theme}, in {accent}.",
  "stack-tower": "A stacking game called {name} that stacks {theme}, in {accent}.",
  "higher-or-lower": "Higher or lower called {name}, dealt from the {theme}, in {accent}.",
  "maze-escape": "A maze game called {name} where you race to the {theme}, in {accent}.",
  "word-scramble": "A word game called {name} for the {theme}, in {accent}.",
  "quick-quiz": "A quiz called {name}, hosted by {theme}, in {accent}.",
  chess: "Chess called {name}, against the {theme}, in {accent}.",
};

const keysOf = (template: string) => [...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);

/** The sentence for a product: its own, then this file's, then one made from the slot labels. Every `{key}` is a real slot. */
export function sentenceFor(build: Pick<DailyBuild, "id" | "slots"> & { sentence?: string }): string {
  const slots = new Set(build.slots.map((s) => s.key));
  for (const t of [build.sentence, SENTENCES[build.id]]) if (t && keysOf(t).every((k) => slots.has(k))) return t;
  return build.slots.map((s) => `${s.label}: {${s.key}}`).join(". ") + ".";
}
