/** Where a share link opens (D238). */
export function sharePath(code: string): string {
  return `/s/${code}`;
}

/** Set before sign-in when a signed-out visitor taps Remix, so the remix runs once they're back. */
export const PENDING_REMIX_KEY = "gb:pendingRemix";

/** The cache tag of a link's preview card (D243): stopping the link drops it. */
export function shareCardTag(code: string): string {
  return `share-card:${code}`;
}

/** What chat apps show for a link that is stopped, unknown or taken down: nothing about the app. */
export const GENERIC_SHARE_TITLE = "Shared app · GoodBuild";
export const GENERIC_SHARE_DESCRIPTION = "Someone built this app on GoodBuild. Try it, then make your own copy and put it live on Celo.";

const MAX_NAME = 80;

/** A project name short enough for a link preview's title. */
export function shortName(name: string): string {
  const clean = name.replace(/\s+/g, " ").trim();
  return clean.length > MAX_NAME ? `${clean.slice(0, MAX_NAME - 1).trimEnd()}…` : clean;
}

/** The title and text of a share link's preview in WhatsApp, X, Telegram and the like (D243). */
export function shareCardText(card: { name: string; creator: string | null; isGame: boolean } | null): { title: string; description: string } {
  if (!card) return { title: GENERIC_SHARE_TITLE, description: GENERIC_SHARE_DESCRIPTION };
  const name = shortName(card.name) || "An app";
  const what = card.isGame ? "game" : "app";
  const title = card.creator ? `${name} by ${shortName(card.creator)}` : name;
  const description = `${card.creator ? `${shortName(card.creator)} built this ${what} on GoodBuild.` : `A ${what} built on GoodBuild.`} Try it, then remix your own copy and put it live on Celo.`;
  return { title, description };
}

/** The share image's display type shrinks with the name, so a long one still fits in three lines. */
export function shareNameSize(name: string): number {
  if (name.length <= 14) return 92;
  if (name.length <= 24) return 72;
  if (name.length <= 40) return 56;
  return 44;
}
