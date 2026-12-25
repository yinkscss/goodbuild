/** The parts of a quest app's page. The kit draws each one; a design in looks.ts says where it goes. */
export const PARTS = ["words", "scene", "stats", "next", "extra", "list", "how"] as const;
/** "picture" is the app's own picture, for the pages that show it whole; the rest use it inside a scene or behind a zone. */
export type Part = (typeof PARTS)[number] | "picture";

/** "stage: scene words / side: next how" as [["stage", ["scene", "words"]], ["side", ["next", "how"]]]. */
export function layoutOf(text: string): [zone: string, parts: Part[]][] {
  return text.split("/").map((zone) => {
    const [name, parts] = zone.split(":");
    return [name.trim(), parts.trim().split(/\s+/) as Part[]];
  });
}
