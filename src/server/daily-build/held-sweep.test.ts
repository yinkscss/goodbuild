// @vitest-environment node
import { randomUUID } from "node:crypto";

import { afterEach, expect, it, vi } from "vitest";
import { parseEther } from "viem";

import { createTestDb, type Db } from "@/server/db/client";
import { gasGrants } from "@/server/db/gas-grant-schema";
import { users } from "@/server/db/schema";
import { appSettings } from "@/server/db/settings-schema";

const REWARDS = "0x0000000000000000000000000000000000000001";
const GAS = "0x0000000000000000000000000000000000000002";
const state = vi.hoisted(() => ({ db: null as unknown, rewardsDown: false, noRewardsSigner: false, deployPaused: false }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/client", async (real) => ({ ...(await real<object>()), getDb: async () => state.db }));
vi.mock("./price", () => ({ ngnPerGd: async () => 0.15 }));
const fees = async () => ({ maxFeePerGas: BigInt(4e11), maxPriorityFeePerGas: BigInt(1e9) });
vi.mock("./payout", async (real) => ({
  ...(await real<object>()),
  loadRewardSigner: () => state.noRewardsSigner ? null : ({ address: REWARDS }),
  viemRewardChain: () => ({
    fees,
    balances: async () => {
      if (state.rewardsDown) throw new Error("node down");
      return { gdWei: parseEther("40000"), celoWei: parseEther("50") };
    },
  }),
}));
vi.mock("@/server/gas-grant/runtime", async () => {
  const { sendTelegram } = await import("@/server/support/ticket");
  return { gasGrantDeps: () => ({ signer: { address: GAS }, chain: { getBalance: async () => parseEther("5"), fees }, alert: (t: string) => sendTelegram(t, process.env, fetch) }) };
});

import { setBank } from "./bank";
import { startHeldPayoutSweep } from "./held-sweep";

afterEach(() => {
  clearInterval((globalThis as { __gbHeldPayouts?: NodeJS.Timeout }).__gbHeldPayouts);
  delete (globalThis as { __gbHeldPayouts?: unknown }).__gbHeldPayouts;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  state.rewardsDown = false;
  state.noRewardsSigner = false;
  state.deployPaused = false;
});

/** Runs the server's own minute timer at 9:00 a.m. Lagos and returns what went to Telegram. */
async function morning() {
  const db = (state.db = await createTestDb()) as Db;
  await setBank(db, 100_000, "0xowner", new Date("2027-01-09T15:00:00Z"));
  if (state.deployPaused) await db.insert(appSettings).values({ key: "gas_deploy_grants", value: "off" }).onConflictDoUpdate({ target: appSettings.key, set: { value: "off" } });
  const [u] = await db.insert(users).values({ wallet: "0x00000000000000000000000000000000000000aa" }).returning({ id: users.id });
  await db.insert(gasGrants).values({ goodidRoot: "0xr", userId: u.id, wallet: "0xaa", reason: "deploy", planKey: randomUUID(), status: "confirmed", amountWei: parseEther("40").toString(), createdAt: new Date("2027-01-08T12:10:00Z") });
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "1:a");
  vi.stubEnv("TELEGRAM_SUPPORT_CHAT_ID", "42");
  vi.stubEnv("COMMUNITY_CHAT_IDS", "-1001");
  const posts: Array<{ chat_id: string; text: string }> = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => (posts.push(JSON.parse(String(init.body))), new Response("{}")));
  vi.useFakeTimers({ toFake: ["setInterval", "setTimeout", "Date"], now: new Date("2027-01-10T08:00:00Z") });
  startHeldPayoutSweep();
  await vi.advanceTimersByTimeAsync(30_000);
  await vi.waitFor(() => expect(posts.some((p) => p.text.includes("gas wallet"))).toBe(true), { timeout: 10_000 });
  // The next minutes add nothing.
  await vi.advanceTimersByTimeAsync(3 * 60_000);
  return posts;
}

it("sends the owner, and nobody else, one message per wallet with its own address and amount (D285)", async () => {
  const posts = await morning();
  expect(posts.map((p) => p.chat_id)).toEqual(["42", "42"]);
  expect(posts[0].text).toContain(`Add 60,000 G$\nto ${REWARDS}`);
  expect(posts[0].text).not.toContain(GAS);
  expect(posts[1].text).toMatch(new RegExp(`Add about 35(\\.1)? CELO \\(estimate\\)\\nto ${GAS}`));
});

it("the gas message still goes out when the rewards wallet can't be read", async () => {
  state.rewardsDown = true;
  const posts = await morning();
  expect(posts).toHaveLength(1);
  expect(posts[0].text).toContain(GAS);
});

it("still checks the gas wallet with no rewards signer and deploy grants paused", async () => {
  state.noRewardsSigner = true;
  state.deployPaused = true;
  const posts = await morning();
  expect(posts).toHaveLength(1);
  expect(posts[0].text).toContain(GAS);
  expect(posts[0].chat_id).toBe("42");
});
