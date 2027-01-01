// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { createTestDb, type Db } from "@/server/db/client";
import { eq } from "drizzle-orm";
import { users } from "@/server/db/schema";
import { flowstateVoters, hackathonParticipants } from "@/server/db/hackathon-schema";
import {
  approveEntry,
  voteStatus,
  listEntries,
  saveEntry,
  saveParticipant,
  participantCsv,
} from "./community";
let db: Db;
beforeEach(async () => {
  db = await createTestDb();
  // Exercise the advertised open phase, regardless of the actual day CI runs.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-20T12:00:00Z"));
});
afterEach(() => { vi.useRealTimers(); });
const wallet = () =>
  `0x${randomUUID().replaceAll("-", "").padEnd(40, "0")}` as `0x${string}`;
async function user({ voted = true, voteRecord = true } = {}) {
  const u = (
    await db.insert(users).values({ wallet: wallet() }).returning()
  )[0];
  await saveParticipant(db, u, { email: "builder@example.com" });
  // The on-chain vote check is the only thing that sets "voted" (D131).
  if (voted)
    await db
      .update(hackathonParticipants)
      .set({ flowstate: "voted" })
      .where(eq(hackathonParticipants.userId, u.id));
  // Approving needs the confirmed vote in flowstate_voters, which also covers people who never signed up (D126, D155).
  if (voted && voteRecord) await db.insert(flowstateVoters).values({ userId: u.id, votedAt: new Date(), txHash: "0xabc" });
  return u;
}
it("won't take a project until the builder has verified and voted (D131)", async () => {
  const u = await user({ voted: false });
  await expect(
    saveEntry(db, u, { alias: "A", title: "B", pitch: "C", liveUrl: "", sourceUrl: "" }),
  ).rejects.toThrow(/verify with GoodDollar and vote first/i);
  await db
    .update(hackathonParticipants)
    .set({ flowstate: "voted" })
    .where(eq(hackathonParticipants.userId, u.id));
  await expect(
    saveEntry(db, u, { alias: "A", title: "B", pitch: "C", liveUrl: "", sourceUrl: "" }),
  ).resolves.toMatchObject({ title: "B" });
});
it("keeps signup email before verification and exports safely without exposing it publicly", async () => {
  const u = await user();
  await saveParticipant(db, u, { email: "builder@example.com" });
  await saveEntry(db, u, {
    alias: "=HYPERLINK(1)",
    title: "A public good",
    pitch: "My idea",
    liveUrl: "",
    sourceUrl: "",
  });
  expect(await participantCsv(db)).toContain("builder@example.com");
  expect(await participantCsv(db)).toContain("'=HYPERLINK(1)");
  const entries = await listEntries(db);
  expect(entries).toHaveLength(1);
  expect(JSON.stringify(entries)).not.toContain("builder@example.com");
});
it("counts approvals from linked wallets under the same GoodDollar identity", async () => {
  const owner = await user();
  const voter = await user();
  const linked = await user();
  const root = wallet();
  const entry = await saveEntry(db, owner, {
    alias: "Builder",
    title: "App",
    pitch: "A useful app",
    liveUrl: "https://example.com",
    sourceUrl: "",
  });
  await approveEntry(db, voter, entry.id, async (w) =>
    w === owner.wallet ? null : root,
  );
  await approveEntry(db, linked, entry.id, async (w) =>
    w === owner.wallet ? null : root,
  );
  expect((await listEntries(db))[0].approvals).toBe(2);
  await expect(
    approveEntry(db, owner, entry.id, async () => root),
  ).rejects.toThrow(/own/);
  await expect(
    approveEntry(db, await user(), entry.id, async () => null),
  ).rejects.toThrow(/verify/i);
});
it("rejects approvals for ideas and unsafe links; an owner can update their entry", async () => {
  const u = await user();
  const voter = await user();
  await expect(
    saveEntry(db, u, {
      alias: "A",
      title: "B",
      pitch: "C",
      liveUrl: "javascript:alert(1)",
      sourceUrl: "",
    }),
  ).rejects.toThrow();
  const e = await saveEntry(db, u, {
    alias: "A",
    title: "B",
    pitch: "C",
    liveUrl: "",
    sourceUrl: "",
  });
  await expect(
    approveEntry(db, voter, e.id, async () => wallet()),
  ).rejects.toThrow(/publish/i);
  const updated = await saveEntry(db, u, {
    alias: "A",
    title: "Updated",
    pitch: "C",
    liveUrl: "https://example.com",
    sourceUrl: "",
  });
  expect(updated.id).toBe(e.id);
  expect(await listEntries(db)).toHaveLength(1);
});

it("requires contact details even for direct API submissions", async () => {
  const u = (
    await db.insert(users).values({ wallet: wallet() }).returning()
  )[0];
  await expect(
    saveEntry(db, u, {
      alias: "A",
      title: "B",
      pitch: "C",
      liveUrl: "",
      sourceUrl: "",
    }),
  ).rejects.toThrow(/email/);
});
it("blocks linked-wallet self approvals even when the owner has no cached verification", async () => {
  const owner = await user();
  const linked = await user();
  const root = wallet();
  const entry = await saveEntry(db, owner, {
    alias: "A",
    title: "B",
    pitch: "C",
    liveUrl: "https://example.com",
    sourceUrl: "",
  });
  await expect(
    approveEntry(db, linked, entry.id, async () => root),
  ).rejects.toThrow(/own/);
});
it("persists optional skip without requiring a FlowState vote", async () => {
  const u = await user({ voted: false });
  await saveParticipant(db, u, {
    email: "builder@example.com",
    flowstate: "skipped",
  });
  expect(await participantCsv(db)).toContain('"skipped"');
});

it("exports every signup rather than the admin report’s 500-row preview", async () => {
  const accounts = await db
    .insert(users)
    .values(Array.from({ length: 501 }, () => ({ wallet: wallet() })))
    .returning();
  const { hackathonParticipants } =
    await import("@/server/db/hackathon-schema");
  const { HACKATHON_ID } = await import("./claim");
  await db.insert(hackathonParticipants).values(
    accounts.map((u, i) => ({
      hackathon: HACKATHON_ID,
      userId: u.id,
      email: `builder${i}@example.com`,
    })),
  );
  expect((await participantCsv(db)).split("\r\n")).toHaveLength(502);
});

it("closes approvals at the deadline before querying identity", async () => {
  const { CLAIMS_CLOSE } = await import("./claim");
  const u = await user();
  await expect(
    approveEntry(
      db,
      u,
      randomUUID(),
      async () => {
        throw new Error("should not call chain");
      },
      CLAIMS_CLOSE,
    ),
  ).rejects.toThrow("Approvals are closed");
});
it("does not let a link visit or skip erase a server-confirmed FlowState vote", async () => {
  const u = await user();
  const { hackathonParticipants } =
    await import("@/server/db/hackathon-schema");
  const { eq } = await import("drizzle-orm");
  await db
    .update(hackathonParticipants)
    .set({ flowstate: "voted", flowstateTxHash: "0x" + "a".repeat(64) })
    .where(eq(hackathonParticipants.userId, u.id));
  const saved = await saveParticipant(db, u, {
    email: "builder@example.com",
    flowstate: "skipped",
  });
  expect(saved.flowstate).toBe("voted");
  const { participantInput } = await import("./community");
  expect(
    participantInput.safeParse({
      email: "builder@example.com",
      flowstate: "voted",
    }).success,
  ).toBe(false);
});

it("keeps the first signup email: a later save can't change it", async () => {
  const u = await user(); // saved with builder@example.com
  const row = await saveParticipant(db, u, { email: "second@example.com" });
  expect(row.email).toBe("builder@example.com");
});
it("carries a vote made before signing up, so the builder isn't told to vote again (D131)", async () => {
  const u = (await db.insert(users).values({ wallet: wallet() }).returning())[0];
  const votedAt = new Date();
  await db.insert(flowstateVoters).values({ userId: u.id, txHash: "0xabc", votedAt });
  const row = await saveParticipant(db, u, { email: "late@example.com" });
  expect(row.flowstate).toBe("voted");
  await expect(
    saveEntry(db, u, { alias: "A", title: "B", pitch: "C", liveUrl: "", sourceUrl: "" }),
  ).resolves.toMatchObject({ title: "B" });
});

async function liveEntry(label: string) {
  const owner = await user();
  return saveEntry(db, owner, { alias: label, title: label, pitch: "A useful app", liveUrl: "https://example.com", sourceUrl: "" });
}
/** The chain read: these wallets belong to one verified person; every other wallet (builders) reads as unverified. */
const rootFor = (root: `0x${string}`, ...wallets: string[]) => async (w: string) => (wallets.includes(w) ? root : null);

it("gives each verified person three approvals in total, and the fourth is refused (D155)", async () => {
  const voter = await user();
  const root = wallet();
  const rootOf = rootFor(root, voter.wallet);
  const entries = [await liveEntry("a"), await liveEntry("b"), await liveEntry("c"), await liveEntry("d")];
  for (const e of entries.slice(0, 3)) await approveEntry(db, voter, e.id, rootOf);
  await expect(approveEntry(db, voter, entries[3].id, rootOf)).rejects.toThrow(/all 3/);
  expect((await listEntries(db)).find((e) => e.id === entries[3].id)?.approvals).toBe(0);
});

it("allows only the signed-in judge to skip community steps and keeps usage across verification", async () => {
  const judge = await user({ voted: false, voteRecord: false });
  const other = await user({ voted: false, voteRecord: false });
  const entry = await liveEntry("direct");
  const noRoot = async () => null;
  try {
    vi.stubEnv("ADMIN_WALLETS", [other.wallet, judge.wallet].join(","));
    vi.stubEnv("HACKATHON_JUDGE_WALLET", judge.wallet);
    await expect(approveEntry(db, other, entry.id, noRoot)).rejects.toThrow(/verify/);
    await expect(approveEntry(db, other, entry.id, rootFor(wallet(), other.wallet))).rejects.toThrow(/Support/);
    expect(await approveEntry(db, judge, entry.id, noRoot)).toMatchObject({ used: 1, max: 100 });
    expect(await voteStatus(db, judge, noRoot)).toMatchObject({ judge: true, verified: false, voted: false, used: 1 });
    expect(await approveEntry(db, judge, entry.id, rootFor(wallet(), judge.wallet))).toMatchObject({ used: 2 });
    expect((await voteStatus(db, judge, noRoot)).used).toBe(2);
    await db.update(hackathonParticipants).set({ flowstate: "voted" }).where(eq(hackathonParticipants.userId, judge.id));
    const own = await saveEntry(db, judge, { alias: "judge", title: "Mine", pitch: "My app", liveUrl: "https://example.com", sourceUrl: "" });
    await expect(approveEntry(db, judge, own.id, noRoot)).rejects.toThrow(/own project/);
  } finally {
    vi.unstubAllEnvs();
  }
});

it("reserves 100 total for the designated active judge, including earlier approvals", async () => {
  const judge = await user();
  const other = await user();
  const entry = await liveEntry("judge-test");
  const rootOf = rootFor(wallet(), judge.wallet);
  try {
    vi.stubEnv("ADMIN_WALLETS", judge.wallet);
    vi.stubEnv("HACKATHON_JUDGE_WALLET", "");
    expect((await voteStatus(db, judge, rootOf)).max).toBe(3);
    vi.stubEnv("HACKATHON_JUDGE_WALLET", judge.wallet.toUpperCase());
    vi.stubEnv("ADMIN_WALLETS", other.wallet);
    expect((await voteStatus(db, judge, rootOf)).max).toBe(3);
    await approveEntry(db, judge, entry.id, rootOf);
    vi.stubEnv("ADMIN_WALLETS", [other.wallet, judge.wallet.toLowerCase()].join(","));
    expect((await voteStatus(db, other, rootFor(wallet(), other.wallet))).max).toBe(3);
    expect(await voteStatus(db, judge, rootOf)).toMatchObject({ used: 1, max: 100 });
    for (let i = 1; i < 99; i++) await approveEntry(db, judge, entry.id, rootOf);
    expect(await approveEntry(db, judge, entry.id, rootOf)).toMatchObject({ used: 100, max: 100 });
    await expect(approveEntry(db, judge, entry.id, rootOf)).rejects.toThrow(/all 100/);
    expect(await voteStatus(db, judge, rootOf)).toMatchObject({ used: 100, max: 100 });
  } finally {
    vi.unstubAllEnvs();
  }
});

it("lets a voter assign all three approvals to the same project", async () => {
  const voter = await user();
  const root = wallet();
  const rootOf = rootFor(root, voter.wallet);
  const a = await liveEntry("a");
  const d = await liveEntry("d");
  await approveEntry(db, voter, a.id, rootOf);
  await approveEntry(db, voter, a.id, rootOf);
  const third = await approveEntry(db, voter, a.id, rootOf);
  expect(third).toMatchObject({ used: 3, max: 3, entryApprovals: 3 });
  await expect(approveEntry(db, voter, d.id, rootOf)).rejects.toThrow(/all 3/);
  expect((await listEntries(db)).find((entry) => entry.id === a.id)?.approvals).toBe(3);
});

it("shares the three between linked wallets that have the same GoodDollar identity", async () => {
  const first = await user();
  const second = await user();
  const root = wallet();
  const rootOf = rootFor(root, first.wallet, second.wallet);
  const [a, b, c, d] = [await liveEntry("a"), await liveEntry("b"), await liveEntry("c"), await liveEntry("d")];
  await approveEntry(db, first, a.id, rootOf);
  await approveEntry(db, second, b.id, rootOf);
  await approveEntry(db, first, c.id, rootOf);
  await expect(approveEntry(db, second, d.id, rootOf)).rejects.toThrow(/all 3/);
});

it("refuses approvals from someone without a confirmed FlowState vote, even if verified", async () => {
  const unvoted = await user({ voted: false });
  const entry = await liveEntry("a");
  await expect(approveEntry(db, unvoted, entry.id, rootFor(wallet(), unvoted.wallet))).rejects.toThrow(/FlowState/);
});

it("lets someone who never signed up for the hackathon approve once they have voted", async () => {
  const voter = (await db.insert(users).values({ wallet: wallet() }).returning())[0];
  await db.insert(flowstateVoters).values({ userId: voter.id, votedAt: new Date(), txHash: "0xdef" });
  const entry = await liveEntry("a");
  await expect(approveEntry(db, voter, entry.id, rootFor(wallet(), voter.wallet))).resolves.toMatchObject({ approved: true, used: 1 });
});

it("never lets parallel approvals pass three", async () => {
  const voter = await user();
  const root = wallet();
  const rootOf = rootFor(root, voter.wallet);
  const entries = await Promise.all(["a", "b", "c", "d", "e"].map(liveEntry));
  const results = await Promise.allSettled(entries.map((e) => approveEntry(db, voter, e.id, rootOf)));
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
  expect((await voteStatus(db, voter, rootOf)).used).toBe(3);
});

it("reports the steps done and the approvals used, for the vote buttons", async () => {
  const voter = await user();
  const root = wallet();
  const rootOf = rootFor(root, voter.wallet);
  const entry = await liveEntry("a");
  await approveEntry(db, voter, entry.id, rootOf);
  expect(await voteStatus(db, voter, rootOf)).toMatchObject({ signedIn: true, verified: true, voted: true, used: 1, max: 3, entryIds: [entry.id] });
  expect(await voteStatus(db, voter, async () => null)).toMatchObject({ verified: false, voted: true, used: 0 });
  expect(await voteStatus(db, null, async () => null)).toMatchObject({ signedIn: false, verified: false, voted: false });
});

it("counts a vote recorded only on the hackathon signup, from before flowstate_voters existed", async () => {
  const early = await user({ voted: true, voteRecord: false });
  expect(await db.select().from(flowstateVoters).where(eq(flowstateVoters.userId, early.id))).toHaveLength(0);
  const entry = await liveEntry("a");
  await expect(approveEntry(db, early, entry.id, rootFor(wallet(), early.wallet))).resolves.toMatchObject({ approved: true, used: 1 });
  expect(await voteStatus(db, early, async () => null)).toMatchObject({ voted: true });
});

it("retries a dropped Celo read and flags a check that keeps failing, instead of saying unverified", async () => {
  const voter = await user();
  const root = wallet();
  let calls = 0;
  const flaky = async () => {
    if (calls++ === 0) throw new Error("rpc timeout");
    return root;
  };
  expect(await voteStatus(db, voter, flaky)).toMatchObject({ verified: true });
  expect((await voteStatus(db, voter, flaky)).checkFailed).toBeUndefined();
  const down = async () => {
    throw new Error("rpc down");
  };
  expect(await voteStatus(db, voter, down)).toMatchObject({ signedIn: true, verified: false, checkFailed: true });
});
