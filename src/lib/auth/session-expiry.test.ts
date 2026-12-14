import { describe, expect, it, vi } from "vitest";

import { apiPath, isSessionExpired, replayable, watchedFetch } from "./session-expiry";

const ORIGIN = "https://goodbuildit.xyz";
const signedOut = () => new Response(JSON.stringify({ error: "unauthenticated" }), { status: 401 });
const ok = () => new Response(JSON.stringify({ ok: true }), { status: 200 });

describe("isSessionExpired", () => {
  it("is only our API's signed-out answer", async () => {
    expect(await isSessionExpired("/api/credits", signedOut())).toBe(true);
    expect(await isSessionExpired("/api/auth/session", signedOut())).toBe(false);
    expect(await isSessionExpired("/api/credits", new Response(JSON.stringify({ error: "forbidden" }), { status: 401 }))).toBe(false);
    expect(await isSessionExpired("/api/credits", new Response("nope", { status: 401 }))).toBe(false);
    expect(await isSessionExpired("/home", signedOut())).toBe(false);
    expect(await isSessionExpired(null, signedOut())).toBe(false);
    expect(await isSessionExpired("/api/credits", ok())).toBe(false);
  });

  it("leaves the response readable for the caller", async () => {
    const res = signedOut();
    await isSessionExpired("/api/credits", res);
    expect(await res.json()).toEqual({ error: "unauthenticated" });
  });
});

describe("apiPath and replayable", () => {
  it("knows same-origin paths only", () => {
    expect(apiPath("/api/x?y=1", ORIGIN)).toBe("/api/x");
    expect(apiPath(`${ORIGIN}/api/x`, ORIGIN)).toBe("/api/x");
    expect(apiPath("https://forno.celo.org/", ORIGIN)).toBeNull();
  });

  it("retries only bodies that can be sent twice", () => {
    expect(replayable(undefined)).toBe(true);
    expect(replayable({ method: "POST", body: "{}" })).toBe(true);
    expect(replayable({ method: "POST", body: new FormData() })).toBe(true);
    expect(replayable({ method: "POST", body: new ReadableStream() })).toBe(false);
  });
});

describe("watchedFetch", () => {
  it("gets the session back once and retries the call, so the person never sees the failure", async () => {
    let signedIn = false;
    const base = vi.fn(async () => (signedIn ? ok() : signedOut()));
    const onExpired = vi.fn(async () => {
      signedIn = true;
      return true;
    });
    const f = watchedFetch(base as unknown as typeof fetch, { onExpired }, ORIGIN);
    const [a, b] = await Promise.all([f("/api/credits"), f("/api/projects", { method: "POST", body: "{}" })]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(onExpired).toHaveBeenCalledOnce(); // calls that fail together share one attempt
  });

  it("returns the 401 when the person must sign in again", async () => {
    const onExpired = vi.fn(async () => false);
    const f = watchedFetch((async () => signedOut()) as unknown as typeof fetch, { onExpired }, ORIGIN);
    const res = await f("/api/credits");
    expect(res.status).toBe(401);
    expect(onExpired).toHaveBeenCalledOnce();
  });

  it("never touches sign-in calls or other sites", async () => {
    const onExpired = vi.fn(async () => true);
    const f = watchedFetch((async () => signedOut()) as unknown as typeof fetch, { onExpired }, ORIGIN);
    expect((await f("/api/auth/session")).status).toBe(401);
    expect((await f("https://example.com/api/x")).status).toBe(401);
    expect(onExpired).not.toHaveBeenCalled();
  });
});

describe("watchedFetch and a caller's deadline", () => {
  it("stops waiting when the caller aborts, while the recovery carries on", async () => {
    let finish: (v: boolean) => void = () => {};
    const onExpired = vi.fn(() => new Promise<boolean>((r) => (finish = r)));
    const f = watchedFetch((async () => signedOut()) as unknown as typeof fetch, { onExpired }, ORIGIN);
    const ctrl = new AbortController();
    const call = f("/api/credits", { signal: ctrl.signal });
    await new Promise((r) => setTimeout(r, 0));
    ctrl.abort();
    expect((await call).status).toBe(401);
    finish(true);
  });
});
