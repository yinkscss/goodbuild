// @vitest-environment node
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getAddress, keccak256, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

import { MIGRATIONS, testBackends, type TestDatabase } from "@/server/credits/test-backends";
import type { Db } from "@/server/db/client";
import { dailyCompletions, dailyDraws } from "@/server/db/daily-build-schema";
import { projects, users } from "@/server/db/schema";

vi.mock("server-only", () => ({}));

import { DAILY_BUILDS } from "@/server/agent/daily-builds";

import type { Completion } from "./contract";
import { gdDayKey } from "@/server/credits/free-grants";
import { dailyStatus, recoverDay, startDay, type DailyTx, type RecoverDeps } from "./service";

const DAILY = getAddress("0x00000000000000000000000000000000000da11e");
const DAY = 1;
const ENV = { DAILY_BUILD: "on", DAILY_CONTRACT_42220: DAILY };
const QUESTS = { ...ENV, DAILY_QUESTS: "on" };
const hash = () => `0x${randomUUID().replaceAll("-", "")}${randomUUID().replaceAll("-", "")}` as Hex;
const day = (n: number) => new Date(Date.UTC(2026, 11, 7 + n, 13, 0, 0)); // after GoodDollar's day starts at noon UTC
const at = (hours: number) => new Date(day(0).getTime() + hours * 3600_000);

describe.each(testBackends())("recovering a day that is on Celo but wasn't counted, on $name", (backend) => {
  let database: TestDatabase;
  let db: Db;
  beforeAll(async () => {
    database = await backend.open();
    db = database.db;
    await database.migrate(MIGRATIONS);
  }, 120_000);
  afterAll(async () => {
    await database?.close();
  });

  async function newUser() {
    const wallet = privateKeyToAccount(generatePrivateKey()).address.toLowerCase();
    const [u] = await db.insert(users).values({ wallet, displayName: "Sod" }).returning({ id: users.id, wallet: users.wallet });
    const root = getAddress(`0x${randomUUID().replaceAll("-", "").padEnd(40, "1").slice(0, 40)}`);
    await db.update(users).set({ goodidRoot: root.toLowerCase() }).where(eq(users.id, u.id));
    return { ...u, root };
  }
  const identity = (root: Address) => async () => ({ root, expiresAt: null });
  const startNow = day(0);

  /** Starts day 1 `n` times with different words, so each one is its own uncounted project, like Sod's reloads. */
  async function uncountedProjects(u: Awaited<ReturnType<typeof newUser>>, n: number) {
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      const r = await startDay(db, u, { day: DAY, changes: { heading: `Words number ${i}` } }, { readIdentity: identity(u.root), env: ENV, now: startNow });
      ids.push(r.projectId);
      // Created one after the other, whatever the clock resolution.
      await db.update(projects).set({ createdAt: new Date(startNow.getTime() + i * 1000) }).where(eq(projects.id, r.projectId));
    }
    return ids;
  }

  /** Each project's contract lands at its own address, as CREATE2 does; a transaction deployed `byProject[id]`. */
  function chain(u: Awaited<ReturnType<typeof newUser>>, ids: string[], txs: Array<{ hash: Hex; project: string; hoursAgo: number; day?: number }>, extra: Partial<RecoverDeps> = {}) {
    const address = (id: string) => getAddress(`0x${keccak256(`0x${Buffer.from(id).toString("hex")}`).slice(2, 42)}`);
    const readCompletion = vi.fn(async (_d: Address, tx: Hex): Promise<Completion | "pending" | null> => {
      const t = txs.find((x) => x.hash === tx);
      return t ? { account: getAddress(u.wallet), day: t.day ?? DAY, deployed: address(t.project), blockNumber: BigInt(10), at: at(-t.hoursAgo), pending: false } : null;
    });
    const prepare = vi.fn(async (projectId: string): Promise<DailyTx> => ({ to: DAILY, day: DAY, creationCode: "0x", salt: keccak256("0x01"), predicted: address(projectId), contractName: null, plan: null }));
    const findLogs = vi.fn(async () => [...txs].sort((a, b) => a.hoursAgo - b.hoursAgo).map((t) => ({ txHash: t.hash, day: t.day ?? DAY })));
    const deps: RecoverDeps = { readIdentity: identity(u.root), readCompletion, prepare, findLogs, env: ENV, now: at(1), ...extra };
    return { deps, readCompletion, prepare, findLogs };
  }

  it("counts the newest transaction that matches one of the person's projects, once", async () => {
    const u = await newUser();
    const [a, b, c] = await uncountedProjects(u, 3);
    // Sod's three completes, one per project, 20:45, 21:00, 21:02.
    const txs = [
      { hash: hash(), project: a, hoursAgo: 0.3 },
      { hash: hash(), project: b, hoursAgo: 0.2 },
      { hash: hash(), project: c, hoursAgo: 0.1 },
    ];
    const { deps, findLogs } = chain(u, [a, b, c], txs);
    const r = await recoverDay(db, u, deps);
    expect(r.state).toBe("counted");
    if (r.state !== "counted") return;
    expect(r.done.completion).toMatchObject({ txHash: txs[2].hash, projectId: c, day: DAY, streak: 1 });
    expect(findLogs).toHaveBeenCalledTimes(1);

    // The same call again counts nothing more and doesn't touch the chain.
    const again = await recoverDay(db, u, deps);
    expect(again.state).toBe("already");
    expect(findLogs).toHaveBeenCalledTimes(1);
    expect(await db.select().from(dailyCompletions).where(eq(dailyCompletions.userId, u.id))).toHaveLength(1);
    expect(await dailyStatus(db, u.id, at(1), ENV)).toMatchObject({ doneToday: true, streak: 1 });
  });

  it("tries a transaction against each project until its address matches", async () => {
    const u = await newUser();
    const [older, newer] = await uncountedProjects(u, 2);
    // The only transaction deployed the older project, which isn't the first one tried.
    const tx = hash();
    const { deps, prepare } = chain(u, [older, newer], [{ hash: tx, project: older, hoursAgo: 0.1 }]);
    const r = await recoverDay(db, u, deps);
    expect(r.state).toBe("counted");
    if (r.state === "counted") expect(r.done.completion.projectId).toBe(older);
    expect(prepare.mock.calls.map((c) => c[0])).toEqual([newer, older]);
  });

  it("says pending while the transaction isn't deep enough, and counts it once it is", async () => {
    const u = await newUser();
    const [p] = await uncountedProjects(u, 1);
    const tx = hash();
    const { deps } = chain(u, [p], [{ hash: tx, project: p, hoursAgo: 0.1 }]);
    expect((await recoverDay(db, u, { ...deps, readCompletion: async () => "pending" })).state).toBe("pending");
    expect((await recoverDay(db, u, deps)).state).toBe("counted");
  });

  it("does nothing when nothing was sent, or the transaction is from another day", async () => {
    const u = await newUser();
    const none = chain(u, [], []);
    expect((await recoverDay(db, u, none.deps)).state).toBe("none");
    expect(none.findLogs).not.toHaveBeenCalled(); // no project, so no chain call

    const [p] = await uncountedProjects(u, 1);
    const old = hash();
    const yesterday = chain(u, [p], [{ hash: old, project: p, hoursAgo: 30 }]);
    expect((await recoverDay(db, u, yesterday.deps)).state).toBe("none");
    expect(await db.select().from(dailyCompletions).where(eq(dailyCompletions.userId, u.id))).toHaveLength(0);

    const wrongDay = chain(u, [p], [{ hash: hash(), project: p, hoursAgo: 0.1, day: 9 }]);
    expect((await recoverDay(db, u, wrongDay.deps)).state).toBe("none");
  });

  it("recovers a quest app, whose number on Celo is shared with one of the first products (D265)", async () => {
    const u = await newUser();
    // Quest app 43 goes on Celo as day 15, the same as product 15.
    const start = async (n: number) => {
      const productId = DAILY_BUILDS.find((b) => b.day === n)!.id;
      const drawn = { root: u.root.toLowerCase(), gdDay: gdDayKey(startNow), position: 1, questType: "play", questId: productId, productId };
      await db.insert(dailyDraws).values(drawn).onConflictDoUpdate({ target: [dailyDraws.root, dailyDraws.gdDay], set: drawn });
      return (await startDay(db, u, { day: n, changes: {} }, { readIdentity: identity(u.root), env: QUESTS, now: startNow })).projectId;
    };
    const old = await start(15);
    const quest = await start(43);
    await db.update(projects).set({ createdAt: startNow }).where(eq(projects.ownerId, u.id));
    const tx = hash();
    const { deps } = chain(u, [old, quest], [{ hash: tx, project: quest, hoursAgo: 0.1, day: 15 }], { env: QUESTS });
    const r = await recoverDay(db, u, deps);
    expect(r.state).toBe("counted");
    if (r.state === "counted") expect(r.done.completion).toMatchObject({ projectId: quest, day: 43 });
    // It counts as built, so it's never drawn again.
    const [row] = await db.select().from(dailyCompletions).where(eq(dailyCompletions.userId, u.id));
    expect(row.day).toBe(43);
  });

  it("doesn't count a transaction that deployed something else", async () => {
    const u = await newUser();
    const [p, q] = await uncountedProjects(u, 2);
    const { deps } = chain(u, [p, q], [{ hash: hash(), project: "someone-elses-project", hoursAgo: 0.1 }]);
    expect((await recoverDay(db, u, deps)).state).toBe("none");
  });
});
