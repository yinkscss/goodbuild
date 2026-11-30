import type { GameBrief, PlanIntake, PlanQuestion } from "./turn-types";

/** The "Which version?" card (D186). Its options are c0 (the planner's pick) and c1, c2 (the alternatives). */
export const CONCEPT_QUESTION_ID = "game_concept";

/** The card offering the planner's three takes, recommended first. Undefined with no alternatives. */
export function conceptQuestion(brief: GameBrief): PlanQuestion | undefined {
  const alternatives = brief.alternatives ?? [];
  if (!alternatives.length) return undefined;
  const detail = (c: { pitch: string; twist?: string; templateName?: string }) => [c.pitch, c.twist ? `Twist: ${c.twist}` : "", c.templateName ? "Starts from a ready-made game" : "Designed from scratch"].filter(Boolean).join(" ");
  return {
    id: CONCEPT_QUESTION_ID,
    kind: "choice",
    question: "Which version should we build?",
    label: "Version",
    multiple: false,
    options: [{ id: "c0", label: brief.name, detail: detail(brief), recommended: true }, ...alternatives.map((c, i) => ({ id: `c${i + 1}`, label: c.name, detail: detail(c) }))],
  };
}

/**
 * The game they chose: the planner's brief, or the alternative they picked on the "Which version?" card, laid over
 * it (its name, pitch, loop, twist, look, kind and template). Rounds, difficulty and extras stay the brief's.
 */
export function chosenGame(intake: Pick<PlanIntake, "game" | "answers">): GameBrief | undefined {
  const brief = intake.game;
  if (!brief) return undefined;
  const pick = intake.answers[CONCEPT_QUESTION_ID]?.picks[0];
  const index = pick && /^c[12]$/.test(pick) ? Number(pick.slice(1)) - 1 : -1;
  const alt = index >= 0 ? brief.alternatives?.[index] : undefined;
  if (!alt) return brief;
  return {
    ...brief,
    name: alt.name,
    pitch: alt.pitch,
    loop: alt.loop || brief.loop,
    twist: alt.twist,
    look: alt.look || brief.look,
    style: alt.style ?? brief.style,
    template: alt.template,
    templateName: alt.templateName,
  };
}
