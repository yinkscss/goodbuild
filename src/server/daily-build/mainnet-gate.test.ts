// @vitest-environment node
// D206: every daily product that has a contract, renamed and edited, through the real mainnet checks. One test each, and
// `pnpm test:quests` runs it: STUDIO_PART=1/3 takes the first of three equal parts, so CI checks them side by side.
import { randomUUID } from "node:crypto";

import { beforeAll, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getAddress } from "viem";

vi.mock("server-only", () => ({}));

import { DAILY_BUILDS } from "@/server/agent/daily-builds";
import { checkpoint } from "@/server/agent/store";
import { signInUser } from "@/server/auth/service";
import { createTestDb, type Db } from "@/server/db/client";
import { dailySources } from "@/server/db/daily-build-schema";
import { projects, users } from "@/server/db/schema";
import { prepareDeploy } from "@/server/deploy/service";
import { setMainnetMode } from "@/server/settings/mainnet-access";

import { applyDeterministic } from "./edits";
import { personalise } from "./rename";
import { assembleProduct, prepareDay } from "./service";
import { contractHash } from "./source";

const ENV = { DAILY_BUILD: "on", DAILY_CONTRACT_42220: getAddress("0x00000000000000000000000000000000000da11e") };
const WALLET = "0x7a3000000000000000000000000000000000e41c";

const only = process.env.STUDIO_ONLY?.split(",");
const [part, parts] = (process.env.STUDIO_PART ?? "1/1").split("/").map(Number);
const withContracts = DAILY_BUILDS.filter((b) => b.contract || b.quest);
const builds = withContracts.filter((b, i) => (only ? only.includes(b.id) : i % parts === part - 1));

let db: Db;
let user: { id: string; wallet: string };

beforeAll(async () => {
  vi.stubEnv("MAINNET_DEFAULT_MODE", "everyone");
  db = await createTestDb();
  const u = await signInUser(db, { wallet: WALLET, walletKind: "external", attestation: { ageOk: true, notUsPerson: true } });
  user = { id: u.id, wallet: WALLET };
  await db.update(users).set({ displayName: "Tobi" }).where(eq(users.id, u.id));
  await setMainnetMode(db, "everyone", null);
}, 120_000);

it("covers every contract product", () => {
  expect(withContracts).toHaveLength(64);
});

it.each(builds.map((build) => [build.id, build] as const))("%s, renamed, passes the mainnet checks and has the one-step shape the day's transaction needs", { timeout: 120_000 }, async (_id, build) => {
  const mine = personalise(build, assembleProduct(build), { name: `Probe ${build.id}`.slice(0, 28), contractName: "ProbeThing7f3a" });
  const edited = applyDeterministic(build, mine.files, mine.slotFiles, Object.fromEntries(build.slots.filter((s) => s.key !== "name").map((s) => [s.key, s.key === "accent" ? "#336699" : s.key === "options" ? "One · Two · Three" : `Edited ${s.key}`])));
  const [p] = await db.insert(projects).values({ ownerId: user.id, name: `Probe ${build.id}`, templateId: `daily:${build.id}`, chainId: 42220, status: "draft" }).returning();
  await checkpoint(db, { projectId: p.id, files: edited.files, summary: "probe" });
  await db.insert(dailySources).values({ projectId: p.id, userId: user.id, day: build.day, contractHash: contractHash(edited.files), changesKey: randomUUID() });
  const tx = await prepareDay(db, user, p.id, { prepareDeploy: (id, wallet) => prepareDeploy(db, { projectId: id, chainId: 42220, wallet }), env: ENV });
  expect(tx.contractName).toBe("ProbeThing7f3a");
  expect(tx.creationCode.length).toBeGreaterThan(100);
  expect(tx.predicted).not.toBeNull();
});
