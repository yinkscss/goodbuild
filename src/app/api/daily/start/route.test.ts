// @vitest-environment node
import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getAddress, keccak256, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

import { createTestDb, type Db } from "@/server/db/client";
import { dailyCompletions } from "@/server/db/daily-build-schema";
import { projects, users } from "@/server/db/schema";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({ db: null as unknown as Db, user: { id: "", wallet: "" }, root: "" as string, onChain: null as null | { tx: string }, DAILY: "0x00000000000000000000000000000000000da11e" as `0x${string}` }));
const DAILY = getAddress(state.DAILY);

vi.mock("@/server/auth/http", () => ({ requireSession: async () => ({ user: state.user }), errorResponse: (e: unknown) => new Response(String(e), { status: 500 }) }));
vi.mock("@/server/db/client", async (orig) => ({ ...(await orig<typeof import("@/server/db/client")>()), getDb: async () => state.db }));

// The live wiring is replaced by the real service with a fake chain: one completion on Celo, found from the wallet.
vi.mock("@/server/daily-build/runtime", async () => {
  const service = await import("@/server/daily-build/service");
  const address = getAddress("0x00000000000000000000000000000000000000c1");
  const readIdentity = async () => ({ root: state.root as Address, expiresAt: null });
  const DAILY = getAddress(state.DAILY);
  const env = { DAILY_BUILD: "on", DAILY_CONTRACT_42220: DAILY };
  return {
    readIdentity,
    rewriteModel: () => null,
    dailyErrorResponse: (error: unknown) => (error instanceof service.DailyError ? { body: { error: error.code, message: error.message }, status: 409 } : null),
    recoverAndPay: async () => {
      const r = await service.recoverDay(state.db, state.user, {
        env,
        readIdentity,
        findLogs: async () => (state.onChain ? [{ txHash: state.onChain.tx as Hex, day: 1 }] : []),
        readCompletion: async () => ({ account: getAddress(state.user.wallet), day: 1, deployed: address, blockNumber: BigInt(10), at: new Date(), pending: false }),
        prepare: async () => ({ to: DAILY, day: 1, creationCode: "0x", salt: keccak256("0x01"), predicted: address, contractName: null, plan: null }),
      });
      if (r.state !== "counted") return { state: r.state } as const;
      return { state: "counted", reply: { streak: r.done.completion.streak, day: r.done.completion.day, naira: r.done.naira, deployed: r.done.completion.deployed, reward: { status: "skipped", amountGd: 0 }, url: null, vote: null } } as const;
    },
  };
});

import { POST as start } from "./route";
import { POST as recover } from "../recover/route";

const req = (body: unknown) => new Request("http://x/api/daily/start", { method: "POST", body: JSON.stringify(body) });
const ENV_KEYS = { DAILY_BUILD: "on", DAILY_CONTRACT_42220: DAILY };

describe("starting a day after a deploy that was never counted", () => {
  beforeAll(async () => {
    Object.assign(process.env, ENV_KEYS);
    state.db = await createTestDb();
    const wallet = privateKeyToAccount(generatePrivateKey()).address.toLowerCase();
    const [u] = await state.db.insert(users).values({ wallet, displayName: "Sod" }).returning({ id: users.id, wallet: users.wallet });
    state.user = u;
    state.root = getAddress(`0x${randomUUID().replaceAll("-", "").padEnd(40, "1").slice(0, 40)}`);
    await state.db.update(users).set({ goodidRoot: state.root.toLowerCase() }).where(eq(users.id, u.id));
  }, 120_000);

  const mine = () => state.db.select().from(projects).where(eq(projects.ownerId, state.user.id));

  it("starts normally when nothing is on Celo", async () => {
    const res = await start(req({ day: 1, changes: {} }));
    expect(res.status).toBe(201);
    expect(await mine()).toHaveLength(1);
  });

  it("counts the day instead of building again (409 already_counted), and makes no project", async () => {
    const before = (await mine()).length;
    state.onChain = { tx: `0x${"a".repeat(64)}` };
    const res = await start(req({ day: 1, changes: { heading: "Another go" } }));
    const json = (await res.json()) as { error: string; streak: number };
    expect(res.status).toBe(409);
    expect(json).toMatchObject({ error: "already_counted", streak: 1 });
    expect(await mine()).toHaveLength(before);
    expect(await state.db.select().from(dailyCompletions).where(eq(dailyCompletions.userId, state.user.id))).toHaveLength(1);
  });

  it("starting again after it is counted is refused, and recover just says it is counted", async () => {
    const before = (await mine()).length;
    const res = await start(req({ day: 1, changes: { heading: "Yet another" } }));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe("done_today");
    expect(await mine()).toHaveLength(before);
    const r = await recover();
    expect(await r.json()).toEqual({ counted: true, pending: false });
    expect(await state.db.select().from(dailyCompletions).where(eq(dailyCompletions.userId, state.user.id))).toHaveLength(1);
  });
});
