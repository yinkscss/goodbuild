/** Where a share link opens (D239). */
export function sharePath(code: string): string {
  return `/s/${code}`;
}

/** Set before sign-in when a signed-out visitor taps Remix, so the remix runs once they're back. */
export const PENDING_REMIX_KEY = "gb:pendingRemix";
