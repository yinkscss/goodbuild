/** The parts of a quest app's page. The kit draws each one; a design in looks.ts says where it goes. */
export const PARTS = ["words", "scene", "stats", "next", "extra", "list", "how"] as const;
export type Part = (typeof PARTS)[number];

/** "stage: scene words / side: next how" as [["stage", ["scene", "words"]], ["side", ["next", "how"]]]. */
export function layoutOf(text: string): [zone: string, parts: Part[]][] {
  return text.split("/").map((zone) => {
    const [name, parts] = zone.split(":");
    return [name.trim(), parts.trim().split(/\s+/) as Part[]];
  });
}
