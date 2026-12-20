/**
 * Group safety (D249): spotting a pasted seed phrase, scam bait, and a per-person rate limit. Pure.
 * The bot never deletes or bans: it warns, and the owner's own admins decide.
 */

/** 12 or 24 lowercase words in a row, the shape of a BIP-39 seed phrase. */
export function looksLikeSeedPhrase(text: string): boolean {
  const runs = text.toLowerCase().match(/(?:\b[a-z]{3,8}\b[\s,]+){11,23}\b[a-z]{3,8}\b/g) ?? [];
  return runs.some((r) => {
    const n = r.split(/[\s,]+/).filter(Boolean).length;
    return n === 12 || n === 24;
  });
}

export function looksLikePrivateKey(text: string): boolean {
  return /\b(0x)?[0-9a-fA-F]{64}\b/.test(text);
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
