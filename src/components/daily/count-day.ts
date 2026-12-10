import type { Hex } from "viem";

/** The FlowState vote the server planned for this wallet to sign (D208). */
export interface DailyVotePlan {
  id: string;
  to: `0x${string}`;
  data: Hex;
  chainId: number;
  /** D214: MiniPay pays the vote's fee in this coin. */
  feeCurrency?: `0x${string}`;
}

export interface CountedDay {
  /** The project that was counted: the server may have matched an earlier one than the page's own. */
  projectId?: string | null;
  streak: number;
  naira: number;
  reward: { status: string; amountGd: number; reason?: string; txHash?: string };
  url?: string | null;
  vote?: DailyVotePlan | null;
}

export type Post = (url: string, body: unknown) => Promise<{ ok: boolean; status: number; json: Partial<CountedDay> & { error?: string; message?: string; counted?: boolean; pending?: boolean } }>;

export type CountOutcome = { kind: "done"; data: CountedDay } | { kind: "already" };

/** The person's day couldn't be counted. `forgetTx` says the saved transaction can never count, so a new build is fair. */
export class CountError extends Error {
  constructor(
    message: string,
    public forgetTx = false,
    /** The server's error code, when it sent one (e.g. "expired"). */
    public code?: string,
  ) {
    super(message);
  }
}

export const STILL_CONFIRMING = "Your build is on Celo but still confirming. Tap Try again in a minute: nothing more will be sent from your wallet.";

/** A transaction the server can't match to this build: it looks for the right one itself before giving up. */
const CAN_RECOVER = ["no_completion", "mismatch", "wrong_day"];
/** Already counted, by an earlier call or by recovery: nothing more to do but refresh. */
const COUNTED = ["tx_used", "done_today", "already_counted"];

/**
 * Asks the server to count the day from one transaction, and keeps asking while it is the same transaction: a 202 is
 * "still confirming", and so is a 5xx or a dropped connection (the server's node lagged; sending again would cost a
 * second fee for nothing). A transaction the server can't match goes to `/api/daily/recover`, which finds the right
 * one from the wallet. Never sends anything from the wallet.
 */
export async function countDay(o: { post: Post; projectId: string; hash: Hex; wait: (ms: number) => Promise<unknown>; pollMs?: number; maxTries?: number; maxServerErrors?: number; wallet?: "minipay" }): Promise<CountOutcome> {
  const { post, wait } = o;
  const pollMs = o.pollMs ?? 3000;
  let serverErrors = 0;
  for (let i = 0; i < (o.maxTries ?? 40); i++) {
    let r: Awaited<ReturnType<Post>>;
    try {
      r = await post("/api/daily/complete", o.wallet ? { projectId: o.projectId, txHash: o.hash, wallet: o.wallet } : { projectId: o.projectId, txHash: o.hash });
    } catch {
      r = { ok: false, status: 599, json: {} };
    }
    // 202 is "still confirming": res.ok is true for it, so it is checked before ok.
    if (r.status === 202) {
      await wait(pollMs);
      continue;
    }
    if (r.ok && r.json.reward) return { kind: "done", data: r.json as CountedDay };
    if (r.status >= 500) {
      if (++serverErrors > (o.maxServerErrors ?? 8)) throw new CountError(STILL_CONFIRMING);
      await wait(pollMs);
      continue;
    }
    const code = r.json.error ?? "";
    if (COUNTED.includes(code)) return { kind: "already" };
    if (CAN_RECOVER.includes(code)) {
      const rec = await recoverOnce(o);
      if (rec === "retry") {
        await wait(pollMs);
        continue;
      }
      if (rec) return rec;
      throw new CountError(r.json.message ?? "We couldn't find that build on Celo.", true);
    }
    throw new CountError(r.json.message ?? "We couldn't count today's build.", false, r.json.error);
  }
  throw new CountError(STILL_CONFIRMING);
}

/** One ask to /api/daily/recover. "retry" while the transaction found there is still confirming; null when there is nothing. */
async function recoverOnce(o: { post: Post }): Promise<CountOutcome | "retry" | null> {
  try {
    const r = await o.post("/api/daily/recover", {});
    if (r.ok && r.json.counted) return r.json.reward ? { kind: "done", data: r.json as CountedDay } : { kind: "already" };
    if (r.ok && r.json.pending) return "retry";
    if (r.json.error && COUNTED.includes(r.json.error)) return { kind: "already" };
  } catch {
    /* the original reason is shown */
  }
  return null;
}

/** Check the wallet for an earlier completion before asking it to submit again after an ambiguous send. */
export async function recoverDailyBeforeRetry(post: Post): Promise<CountOutcome | "retry" | null> {
  try {
    const r = await post("/api/daily/recover", {});
    if (r.ok && r.json.counted) return r.json.reward ? { kind: "done", data: r.json as CountedDay } : { kind: "already" };
    if (r.ok && r.json.pending) return "retry";
    if (r.ok) return null;
    if (r.json.error && COUNTED.includes(r.json.error)) return { kind: "already" };
  } catch {
    // No response means we cannot safely know whether the last wallet request landed.
  }
  return "retry";
}

/**
 * Called when the server refused to start a build because it found one already on Celo: counted (`already_counted`, which
 * carries the reward) or still confirming (`pending`, which polls /api/daily/recover until it counts).
 */
export async function settleStart(o: { post: Post; first: Awaited<ReturnType<Post>>; wait: (ms: number) => Promise<unknown>; pollMs?: number; maxTries?: number }): Promise<CountOutcome> {
  if (o.first.json.error === "already_counted") return o.first.json.reward ? { kind: "done", data: o.first.json as CountedDay } : { kind: "already" };
  for (let i = 0; i < (o.maxTries ?? 40); i++) {
    const rec = await recoverOnce(o);
    if (rec && rec !== "retry") return rec;
    await o.wait(o.pollMs ?? 3000);
  }
  throw new CountError(STILL_CONFIRMING);
}
