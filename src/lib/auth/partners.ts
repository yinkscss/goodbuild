/**
 * Shared sign-in with partner apps that also use Magic (D232). A Magic wallet belongs to the Magic app (publishable
 * key) that created it, so a GoodDrops player who signed up there has no wallet in our Magic app. Instead of linking
 * accounts, "Continue with GoodDrops" runs a second Magic instance with GoodDrops' own publishable key: same email,
 * same wallet, and the GoodDollar face check that wallet already has. GoodDrops must list our domains on its Magic
 * allowlist, or Magic refuses the login. Their guide: PARTNER_SHARED_LOGIN.md in Oshioke-Salaki/gooddropss.
 */

export type MagicApp = "own" | "gooddrops";

/** GoodDrops' Magic PUBLISHABLE key. Public by design (it ships in their site's JavaScript), sent by their founder. */
const GOODDROPS_KEY = "pk_live_3A8445F456BBC2A6";

/** The GoodDrops key in use, or null when the row is switched off (`NEXT_PUBLIC_GOODDROPS_SIGNIN=0`). */
export function goodDropsKey(env: Record<string, string | undefined> = {
  NEXT_PUBLIC_GOODDROPS_SIGNIN: process.env.NEXT_PUBLIC_GOODDROPS_SIGNIN,
  NEXT_PUBLIC_GOODDROPS_MAGIC_KEY: process.env.NEXT_PUBLIC_GOODDROPS_MAGIC_KEY,
}): string | null {
  if (env.NEXT_PUBLIC_GOODDROPS_SIGNIN === "0") return null;
  const key = env.NEXT_PUBLIC_GOODDROPS_MAGIC_KEY?.trim() || GOODDROPS_KEY;
  return /^pk_(live|test)_[A-Za-z0-9]+$/.test(key) ? key : null;
}

export const GOODDROPS = { name: "GoodDrops", logo: "/partners/gooddrops.svg", url: "https://gooddrops.xyz" } as const;

/** Which door someone came through last, so the modal opens on their path next time. */
const LAST_LOGIN_KEY = "gb:login";

export function rememberMagicApp(app: MagicApp) {
  try {
    if (app === "own") localStorage.removeItem(LAST_LOGIN_KEY);
    else localStorage.setItem(LAST_LOGIN_KEY, app);
  } catch {
    /* private mode */
  }
}

export function lastMagicApp(): MagicApp {
  try {
    return localStorage.getItem(LAST_LOGIN_KEY) === "gooddrops" ? "gooddrops" : "own";
  } catch {
    return "own";
  }
}
