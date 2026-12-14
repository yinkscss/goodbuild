/**
 * Notices when the server session has ended while the page still shows someone signed in (D236), in one place
 * instead of each screen guessing. Every same-origin `/api/` call that answers 401 `unauthenticated` asks
 * `onExpired` to get a session back once (all calls waiting together share that one attempt). When it does, the
 * call is sent again, so the person never sees the failure; when it can't, the original 401 is returned and the
 * page asks them to sign in again. Sign-in's own calls (`/api/auth/`) are never touched.
 */

type Fetch = typeof fetch;

export interface SessionWatch {
  /** Resolves true when a session is back (the call is then retried), false when the person must sign in. */
  onExpired: () => Promise<boolean>;
}

/** A body that can be sent a second time as it is. A stream is read by the first send, so it can't. */
export function replayable(init: RequestInit | undefined): boolean {
  const body = init?.body;
  return (
    body === undefined ||
    body === null ||
    typeof body === "string" ||
    (typeof FormData !== "undefined" && body instanceof FormData) ||
    (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) ||
    (typeof Blob !== "undefined" && body instanceof Blob) ||
    body instanceof ArrayBuffer ||
    ArrayBuffer.isView(body)
  );
}

/** The same-origin path of a fetch target, or null for another site. */
export function apiPath(input: RequestInfo | URL, origin: string): string | null {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  try {
    const url = new URL(raw, origin);
    return url.origin === origin ? url.pathname : null;
  } catch {
    return null;
  }
}

/** True for our API's "your session is gone" answer, and only that. */
export async function isSessionExpired(path: string | null, res: Response): Promise<boolean> {
  if (res.status !== 401 || !path || !path.startsWith("/api/") || path.startsWith("/api/auth/")) return false;
  try {
    const body = (await res.clone().json()) as { error?: string };
    return body?.error === "unauthenticated";
  } catch {
    return false;
  }
}

/** Wraps `base` (the page's fetch) with the watch. Returns the wrapped fetch. */
export function watchedFetch(base: Fetch, watch: SessionWatch, origin: string): Fetch {
  let pending: Promise<boolean> | null = null;
  const recover = () => {
    pending ??= watch.onExpired().catch(() => false).finally(() => {
      // Let a later expiry (another day) try again; calls that arrive meanwhile share this one.
      setTimeout(() => (pending = null), 0);
    });
    return pending;
  };
  return async (input, init) => {
    const res = await base(input, init);
    const path = apiPath(input, origin);
    if (!(await isSessionExpired(path, res))) return res;
    // A Request object carries its own body, already read: only plain (url, init) calls are retried.
    const canRetry = !(typeof Request !== "undefined" && input instanceof Request) && replayable(init);
    // A caller that gives up (its own deadline) stops waiting; the shared recovery carries on for everyone else.
    const signal = init?.signal ?? (typeof Request !== "undefined" && input instanceof Request ? input.signal : undefined);
    const back = await untilAborted(recover(), signal);
    return back && canRetry && !signal?.aborted ? base(input, init) : res;
  };
}

/** Resolves with `p`, or false as soon as `signal` aborts. */
function untilAborted(p: Promise<boolean>, signal: AbortSignal | null | undefined): Promise<boolean> {
  if (!signal) return p;
  if (signal.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const stop = () => resolve(false);
    signal.addEventListener("abort", stop, { once: true });
    p.then(resolve, () => resolve(false)).finally(() => signal.removeEventListener("abort", stop));
  });
}

/** Installs the watch on `window.fetch` for this page. Returns a function that removes it. */
export function installSessionWatch(watch: SessionWatch): () => void {
  if (typeof window === "undefined") return () => {};
  const original = window.fetch;
  const wrapped = watchedFetch(original.bind(window), watch, window.location.origin);
  window.fetch = wrapped;
  return () => {
    if (window.fetch === wrapped) window.fetch = original;
  };
}
