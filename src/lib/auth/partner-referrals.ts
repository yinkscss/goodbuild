/** First-party, link-tagged signup analytics; never a reward or proof of partner membership. */
export type PartnerReferral = "gooddrops";
export const GOODDROPS_INBOUND_URL = "https://goodbuildit.xyz/?via=gooddrops";
const KEY = "gb:partner-referral";
const MAX_AGE = 24 * 60 * 60 * 1000;

function taggedPartner(search: string): PartnerReferral | undefined {
  const tags = new URLSearchParams(search).getAll("via");
  return tags.length === 1 && tags[0] === "gooddrops" ? "gooddrops" : undefined;
}

/** Store only a known source label and its age, never the URL, referrer, email, or device information. */
export function capturePartnerReferral(search: string, now = Date.now()): PartnerReferral | undefined {
  const source = taggedPartner(search);
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (source && !raw) window.sessionStorage.setItem(KEY, JSON.stringify({ source, at: now }));
    const stored = JSON.parse(window.sessionStorage.getItem(KEY) ?? "null");
    if (stored?.source === "gooddrops" && typeof stored.at === "number" && stored.at <= now && now - stored.at < MAX_AGE) {
      return stored.source;
    }
    // Only a currently tagged page can replace an expired marker.
    window.sessionStorage.removeItem(KEY);
    if (source) window.sessionStorage.setItem(KEY, JSON.stringify({ source, at: now }));
    return source;
  } catch {
    // Storage may be blocked. The tag still works on the current page.
    return source;
  }
}

/** A sign-in consumes the browser marker, even if it resolves to an existing account. */
export function clearPartnerReferral() {
  try { window.sessionStorage.removeItem(KEY); } catch { /* private mode */ }
}
