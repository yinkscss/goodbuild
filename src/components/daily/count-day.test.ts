import { describe, expect, it, vi } from "vitest";

import { CountError, STILL_CONFIRMING, countDay, recoverDailyBeforeRetry, settleStart, type Post } from "./count-day";

const hash = `0x${"a".repeat(64)}` as const;
const reward = { status: "confirmed", amountGd: 100 };
const reply = (status: number, json: object = {}) => ({ ok: status >= 200 && status < 300, status, json }) as Awaited<ReturnType<Post>>;
const run = (replies: Array<Awaited<ReturnType<Post>> | Error>, extra: Partial<Parameters<typeof countDay>[0]> = {}) => {
  const queue = [...replies];
  const post = vi.fn(async (url: string) => {
    const next = queue.shift() ?? reply(202);
    if (next instanceof Error) throw next;
    return url === "/api/daily/recover" ? next : next;
  });
  const wait = vi.fn(async () => undefined);
  return { post, wait, result: () => countDay({ post, wait, projectId: "p1", hash, ...extra }) };
};

describe("countDay", () => {
  it("treats a 202 as still confirming, not as the answer", async () => {
    const t = run([reply(202), reply(202), reply(200, { streak: 2, naira: 250, reward })]);
    const r = await t.result();
    expect(r).toMatchObject({ kind: "done", data: { streak: 2 } });
    expect(t.post).toHaveBeenCalledTimes(3);
    expect(t.wait).toHaveBeenCalledTimes(2);
  });

  it("keeps polling the same transaction through 5xx and dropped connections", async () => {
    const t = run([reply(500), new Error("network"), reply(502), reply(200, { streak: 1, naira: 250, reward })]);
    expect((await t.result()).kind).toBe("done");
    expect(t.post.mock.calls.every(([url]) => url === "/api/daily/complete")).toBe(true);
  });

  it("gives up on endless 5xx with a message that sends nothing again", async () => {
    const t = run(Array.from({ length: 20 }, () => reply(500)), { maxServerErrors: 3 });
    await expect(t.result()).rejects.toThrow(STILL_CONFIRMING);
    expect(t.post).toHaveBeenCalledTimes(4);
  });

  it("refreshes instead of failing when the day was already counted", async () => {
    for (const error of ["tx_used", "done_today"]) {
      const t = run([reply(409, { error })]);
      expect(await t.result()).toEqual({ kind: "already" });
    }
  });

  it("asks the server to find the right transaction when this one doesn't match", async () => {
    const t = run([reply(409, { error: "mismatch", message: "That transaction didn't deploy this product." }), reply(200, { counted: true, streak: 3, naira: 250, reward })]);
    expect(await t.result()).toMatchObject({ kind: "done", data: { streak: 3 } });
    expect(t.post.mock.calls.map((c) => c[0])).toEqual(["/api/daily/complete", "/api/daily/recover"]);
  });

  it("checks for a prior on-chain completion before a retry", async () => {
    const t = run([reply(200, { counted: false, pending: true })]);
    await expect(recoverDailyBeforeRetry(t.post)).resolves.toBe("retry");
    expect(t.post.mock.calls.map((c) => c[0])).toEqual(["/api/daily/recover"]);
  });

  it("does not retry when the recovery check is unavailable", async () => {
    const post = vi.fn(async () => { throw new Error("network down"); });
    await expect(recoverDailyBeforeRetry(post)).resolves.toBe("retry");
  });

  it("forgets a transaction that can never count, once recovery finds nothing", async () => {
    const t = run([reply(409, { error: "no_completion", message: "We couldn't find your build on Celo. Try again." }), reply(200, { counted: false, pending: false })]);
    const error = await t.result().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CountError);
    expect((error as CountError).forgetTx).toBe(true);
  });

  it("keeps the transaction on any other refusal", async () => {
    const t = run([reply(409, { error: "deploy_failed", message: "Tap Try again." })]);
    const error = (await t.result().catch((e: unknown) => e)) as CountError;
    expect(error.message).toBe("Tap Try again.");
    expect(error.forgetTx).toBe(false);
  });
});

describe("settleStart", () => {
  it("returns the counted day the server already made", async () => {
    const wait = vi.fn(async () => undefined);
    const post = vi.fn(async () => reply(200));
    const r = await settleStart({ post, wait, first: reply(409, { error: "already_counted", streak: 4, naira: 250, reward }) });
    expect(r).toMatchObject({ kind: "done", data: { streak: 4 } });
    expect(post).not.toHaveBeenCalled();
  });

  it("polls recover while the build is still confirming", async () => {
    const wait = vi.fn(async () => undefined);
    const replies = [reply(200, { counted: false, pending: true }), reply(200, { counted: false, pending: true }), reply(200, { counted: true, streak: 1, naira: 250, reward })];
    const post = vi.fn(async () => replies.shift()!);
    const r = await settleStart({ post, wait, first: reply(409, { error: "pending" }) });
    expect(r.kind).toBe("done");
    expect(post).toHaveBeenCalledTimes(3);
  });
});
