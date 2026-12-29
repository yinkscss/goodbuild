import "server-only";

/** A thin client for the few X API calls the daily post makes (D278). Checked against docs.x.com on 29 Dec 2026. */
const API = "https://api.x.com/2";
/** The only account this may ever post to. */
export const X_USERNAME = "goodbuildit";
export const X_SCOPES = "tweet.read tweet.write users.read media offline.access";

export class XError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** X surely did not act. False: it may have (a timeout, a server error, an answer we can't read). */
    readonly certain: boolean,
  ) {
    super(message);
  }
}

export function xConfig(env: Record<string, string | undefined> = process.env): { clientId: string; clientSecret: string } | null {
  const clientId = env.X_CLIENT_ID?.trim();
  const clientSecret = env.X_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

async function call<T>(url: string, init: RequestInit, fetcher: typeof fetch): Promise<T> {
  let res: Response;
  try {
    res = await fetcher(url, { ...init, signal: AbortSignal.timeout(60_000) });
  } catch (e) {
    throw new XError(0, `X didn't answer: ${(e as Error).message}`, false);
  }
  const text = await res.text().catch(() => "");
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Handled below: an answer that isn't JSON is a failure either way.
  }
  if (!res.ok) {
    const j = (json ?? {}) as { detail?: string; title?: string; error_description?: string; error?: string };
    const why = j.detail ?? j.error_description ?? j.title ?? j.error ?? "no reason given";
    // 408 and 409 can follow a request X did act on.
    throw new XError(res.status, `${res.status}: ${String(why).slice(0, 300)}`, res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 409);
  }
  if (json === null) throw new XError(res.status, "X's answer couldn't be read", false);
  return json as T;
}

export interface XTokens {
  accessToken: string;
  refreshToken: string;
}

async function token(params: Record<string, string>, fetcher: typeof fetch): Promise<XTokens> {
  const config = xConfig();
  if (!config) throw new XError(503, "X_CLIENT_ID and X_CLIENT_SECRET aren't set", true);
  const r = await call<{ access_token?: string; refresh_token?: string }>(
    `${API}/oauth2/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${Buffer.from(`${encodeURIComponent(config.clientId)}:${encodeURIComponent(config.clientSecret)}`).toString("base64")}` },
      body: new URLSearchParams(params).toString(),
    },
    fetcher,
  );
  if (!r.access_token || !r.refresh_token) throw new XError(200, "X didn't give a lasting sign-in", true);
  return { accessToken: r.access_token, refreshToken: r.refresh_token };
}

export const exchangeXCode = (code: string, verifier: string, redirectUri: string, fetcher: typeof fetch = fetch) =>
  token({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirectUri }, fetcher);
/** The refresh token given here stops working: save the new one before anything else. */
export const refreshX = (refreshToken: string, fetcher: typeof fetch = fetch) => token({ grant_type: "refresh_token", refresh_token: refreshToken }, fetcher);

export interface XMe {
  id: string;
  username: string;
  /** False only when X says the account has no Premium. If X leaves it out, we try: a post X refuses is not on X. */
  premium: boolean;
}

export async function getMe(accessToken: string, fetcher: typeof fetch = fetch): Promise<XMe> {
  const r = await call<{ data?: { id: string; username: string; subscription_type?: string } }>(`${API}/users/me?user.fields=subscription_type`, { headers: { Authorization: `Bearer ${accessToken}` } }, fetcher);
  if (!r.data?.id || !r.data.username) throw new XError(200, "X didn't say which account this is", true);
  return { id: r.data.id, username: r.data.username, premium: r.data.subscription_type?.toLowerCase() !== "none" };
}

export async function uploadImage(accessToken: string, png: Buffer, fetcher: typeof fetch = fetch): Promise<string> {
  const r = await call<{ data?: { id?: string } }>(
    `${API}/media/upload`,
    { method: "POST", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" }, body: JSON.stringify({ media: png.toString("base64"), media_category: "tweet_image" }) },
    fetcher,
  );
  if (!r.data?.id) throw new XError(200, "X didn't keep the picture", true);
  return r.data.id;
}

export async function createPost(accessToken: string, p: { text: string; mediaId: string; aiArt: boolean; key: string }, fetcher: typeof fetch = fetch): Promise<string> {
  const r = await call<{ data?: { id?: string } }>(
    `${API}/tweets`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json", "Idempotency-Key": p.key },
      body: JSON.stringify({ text: p.text, media: { media_ids: [p.mediaId] }, ...(p.aiArt ? { made_with_ai: true } : {}) }),
    },
    fetcher,
  );
  if (!r.data?.id) throw new XError(200, "X gave no post number", false);
  return r.data.id;
}

export const postUrl = (tweetId: string) => `https://x.com/${X_USERNAME}/status/${tweetId}`;
