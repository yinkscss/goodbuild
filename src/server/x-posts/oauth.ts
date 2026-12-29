import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { jwtVerify, SignJWT } from "jose";

import { isProduction, sessionSecret } from "@/server/auth/config";

import { X_SCOPES } from "./api";

export const X_STATE_COOKIE = "gb_x_state";
export const X_ADMIN_PATH = "/hackathon/admin/x-posts";
const TTL_SECONDS = 10 * 60;

/** X only sends people back to an address set in the app's settings, letter for letter. */
export function xRedirectUri(): string {
  const domain = process.env.APP_DOMAIN;
  if (domain) return `https://${domain}/api/x/callback`;
  if (isProduction()) throw new Error("APP_DOMAIN must be set in production (e.g. goodbuildit.xyz).");
  return "http://127.0.0.1:3000/api/x/callback";
}

/** The page on X that asks to connect, and the signed cookie that proves the same admin started it. */
export async function startX(clientId: string, userId: string): Promise<{ url: string; cookie: string }> {
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  const url = new URL("https://x.com/i/oauth2/authorize");
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: xRedirectUri(),
    scope: X_SCOPES,
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString().replaceAll("+", "%20");
  const cookie = await new SignJWT({ state, verifier, uid: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer("goodbuild")
    .setAudience("x-oauth")
    .setExpirationTime(Math.floor(Date.now() / 1000) + TTL_SECONDS)
    .sign(sessionSecret());
  return { url: url.toString(), cookie };
}

/** The verifier for this sign-in, or null when it isn't the one this admin started. */
export async function finishX(cookie: string | undefined, state: string | null, userId: string): Promise<string | null> {
  if (!cookie || !state) return null;
  try {
    const { payload } = await jwtVerify(cookie, sessionSecret(), { issuer: "goodbuild", audience: "x-oauth" });
    return payload.state === state && payload.uid === userId && typeof payload.verifier === "string" ? payload.verifier : null;
  } catch {
    return null;
  }
}
