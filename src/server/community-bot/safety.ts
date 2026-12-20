/**
 * Group safety (D249): spotting a pasted seed phrase, scam bait, and a per-person rate limit. Pure.
 * The bot never deletes or bans: it warns, and the owner's own admins decide.
 */
import { english } from "viem/accounts";

const SEED_WORDS = new Set(english);

/** 12 or more words in a row that are almost all from the 2,048-word seed list: the shape of secret words. */
export function looksLikeSeedPhrase(text: string): boolean {
  const words = text.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  for (let i = 0; i + 12 <= words.length; i++) {
    const window = words.slice(i, i + 12);
    if (window.filter((w) => SEED_WORDS.has(w)).length >= 11) return true;
  }
  return false;
}

/**
 * 64 hex characters WITHOUT "0x": how wallets export a private key. With "0x" it is almost always a transaction
 * hash, which people are told to paste when a payment didn't show up, so that is never flagged.
 */
export function looksLikePrivateKey(text: string): boolean {
  return /(?<![0-9a-zA-Z])[0-9a-fA-F]{64}(?![0-9a-zA-Z])/.test(text);
}

/** Bait people use in crypto groups: "DM me", "send me G$", "claim your airdrop", "recover your wallet". */
export function looksLikeScamBait(text: string): boolean {
  const t = text.toLowerCase();
  return (
    /\b(dm|inbox|pm)\s+(me|us|admin)\b/.test(t) ||
    /\b(send|transfer)\s+(me|us)\b.*\b(g\$|gd|celo|usdt|money|token)/.test(t) ||
    /\b(wallet\s+(recovery|validation|sync)|validate\s+your\s+wallet|claim\s+your\s+airdrop|double\s+your)\b/.test(t)
  );
}

export const SEED_WARNING =
  "⚠️ That looks like secret words or a private key. Anyone who sees them can take everything in that wallet. Please delete that message now, then move your G$ and CELO to a new wallet. The team will never ask for these.";

export const SCAM_WARNING =
  "Reminder: the GoodBuildIt team will never DM you first, never ask for your secret words, and never ask you to send G$ or CELO to unlock anything. Keep help here in the group. 🙏";

/** At most `max` replies per person per `windowMs`. */
export class RateLimit {
  private seen = new Map<number, number[]>();
  constructor(
    private max = 6,
    private windowMs = 10 * 60_000,
  ) {}
  allow(userId: number, now = Date.now()): boolean {
    const recent = (this.seen.get(userId) ?? []).filter((t) => now - t < this.windowMs);
    if (recent.length >= this.max) {
      this.seen.set(userId, recent);
      return false;
    }
    recent.push(now);
    this.seen.set(userId, recent);
    return true;
  }
}
