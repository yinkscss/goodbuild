/**
 * Shared sign-in with partner apps that also use Magic (D234, D279). A Magic wallet belongs to the Magic app
 * (publishable key) that created it, so a partner's member has no wallet in our Magic app. Instead of linking accounts,
 * "Continue with <partner>" runs a second Magic instance with the partner's own publishable key: same email, same
 * wallet. The partner must list our domains on its Magic allowlist, or Magic refuses the login.
 * GoodDrops' guide: PARTNER_SHARED_LOGIN.md in Oshioke-Salaki/gooddropss.
 *
 * To add a partner: one entry in PARTNERS, its logo in public/partners, its two lines in PUBLIC_ENV, and those two
 * names in the Dockerfile, deploy/docker-compose.yml and deploy/env.production.example.
 */

export interface Partner {
  name: string;
  /** Path under /public. */
  logo: string;
  /** The partner's Magic PUBLISHABLE key. Public by design: it ships in their site's JavaScript. */
  key: string;
  /** False keeps the row hidden until its switch is "1": the partner hasn't allowed our domains yet. */
  onByDefault: boolean;
  /** Registers Base too, for the GoodCash top-up permit (D122). The partner's Magic dashboard must allow its RPC host. */
  base: boolean;
  /** Label for the partner sign-in button, if it differs from the default. */
  signInLabel?: string;
  /** Public link for people who want to join the partner, separate from shared sign-in. */
  referralUrl?: string;
  /** Under the partner sign-in button in the list of ways in. */
  hint: string;
  /** Under the title of the partner's own step. */
  line: string;
  /** Members this step can't help, and what to do instead. The step ends with a way back to the wallets. */
  note?: string;
}

export const PARTNERS = {
  gooddrops: {
    name: "GoodDrops",
    signInLabel: "Sign in with GoodDrops",
    referralUrl: "https://www.gooddrops.xyz/?via=goodbuild",
    logo: "/partners/gooddrops.svg",
    key: "pk_live_3A8445F456BBC2A6", // sent by their founder, 12 Dec 2026
    onByDefault: true,
    base: false,
    hint: "Same wallet, no second face check",
    line: "Same wallet and face check as on GoodDrops.",
  },
  goodcash: {
    name: "GoodCash",
    logo: "/partners/goodcash.png",
    key: "pk_live_A00E3B635C27F3C1", // read from goodcash.xyz's public JavaScript, 29 Dec 2026, and confirmed by GoodCash
    onByDefault: false,
    base: true,
    // GoodCash also has passkey and wallet-app members. An email code can't open those wallets, so the words say email.
    hint: "Same wallet and G$, with your email",
    line: "Same wallet and G$ as on GoodCash.",
    note: "A GoodCash passkey won't work here. Use a wallet app on GoodCash?",
  },
} as const satisfies Record<string, Partner>;

export type PartnerId = keyof typeof PARTNERS;
/** Which Magic app made an email wallet: ours, or a partner's. */
export type MagicApp = "own" | PartnerId;
/** The key of each partner whose row is switched on. */
export type PartnerKeys = Partial<Record<PartnerId, string>>;

export const PARTNER_IDS = Object.keys(PARTNERS) as [PartnerId, ...PartnerId[]];

/** Is this a partner we know? True even when its row is switched off, so its members' sessions keep their label. */
export function isPartner(value: unknown): value is PartnerId {
  return typeof value === "string" && Object.hasOwn(PARTNERS, value);
}

type PublicEnv = Record<PartnerId, { signin?: string; key?: string }>;

/** Written out in full: Next only puts a NEXT_PUBLIC value into browser code where its whole name appears. */
const PUBLIC_ENV: PublicEnv = {
  gooddrops: { signin: process.env.NEXT_PUBLIC_GOODDROPS_SIGNIN, key: process.env.NEXT_PUBLIC_GOODDROPS_MAGIC_KEY },
  goodcash: { signin: process.env.NEXT_PUBLIC_GOODCASH_SIGNIN, key: process.env.NEXT_PUBLIC_GOODCASH_MAGIC_KEY },
};

/** The partners to offer, with the key each one signs in with. `signin` is "0" for off and "1" for on. */
export function partnerKeys(env: Partial<PublicEnv> = PUBLIC_ENV): PartnerKeys {
  const keys: PartnerKeys = {};
  for (const id of PARTNER_IDS) {
    const { signin, key: override } = env[id] ?? {};
    const on = PARTNERS[id].onByDefault ? signin?.trim() !== "0" : signin?.trim() === "1";
    const key = override?.trim() || PARTNERS[id].key;
    if (on && /^pk_(live|test)_[A-Za-z0-9]+$/.test(key)) keys[id] = key;
  }
  return keys;
}

/** Keep the button label and the sign-in-again instruction in sync. */
export function partnerSignInLabel(id: PartnerId): string {
  const partner: Partner = PARTNERS[id];
  return partner.signInLabel ?? `Continue with ${partner.name}`;
}

/** What an email wallet is called on screen. */
export function emailWalletLabel(app: string | null | undefined): string {
  return isPartner(app) ? `${PARTNERS[app].name} wallet` : "Email wallet";
}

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
    const last = localStorage.getItem(LAST_LOGIN_KEY);
    return isPartner(last) ? last : "own";
  } catch {
    return "own";
  }
}
