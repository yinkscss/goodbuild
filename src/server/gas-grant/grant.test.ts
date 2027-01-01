// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { keccak256, parseTransaction, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

import { createTestDb, type Db } from "@/server/db/client";
import { users } from "@/server/db/schema";
import { gasGrants } from "@/server/db/gas-grant-schema";
import { checkGasTopUp } from "@/server/alerts/gas-topup";
import { appSettings, walletAlerts } from "@/server/db/settings-schema";
import { ensureGas, GRANT_TARGET_WEI, GRANTS_PER_DAY, type GrantChain, type GrantDeps } from "./grant";
import { sponsorPaymentFee } from "./payment-grant";

// A throwaway key that only ever signs in this test. It never touches a network.
const gasAccount = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const NEED = BigInt("150000000000000000"); // 0.15 CELO fee cap

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
});

const addr = () => `0x${randomUUID().replaceAll("-", "").padEnd(40, "0")}` as Address;

async function newUser(wallet = addr()) {
  const [u] = await db.insert(users).values({ wallet }).returning();
  return u;
}

/** A tiny fake chain: balances, verified roots, a mempool and blocks that mine on demand. */
function fakeChain(opts: { roots?: Map<string, string | null>; mineOn?: "send" | "never"; gasBalance?: bigint; blocked?: Set<string> } = {}) {
  const balances = new Map<string, bigint>();
  balances.set(gasAccount.address.toLowerCase(), opts.gasBalance ?? BigInt("20000000000000000000"));
  const mined = new Map<string, "success" | "reverted">();
  const sent: Hex[] = [];
  let nonce = 0;
  /** Another transaction from the gas wallet used the next nonce (the owner sending by hand, say). */
  const useNonce = () => void nonce++;
  const chain: GrantChain = {
    readRoot: vi.fn(async (w: Address) => (opts.roots ? (opts.roots.get(w.toLowerCase()) ?? null) : w)) as GrantChain["readRoot"],
    getBalance: vi.fn(async (a: Address) => balances.get(a.toLowerCase()) ?? BigInt(0)),
    pendingNonce: vi.fn(async () => nonce),
    latestNonce: vi.fn(async () => nonce),
    fees: vi.fn(async () => ({ maxFeePerGas: BigInt(400_000_000_000), maxPriorityFeePerGas: BigInt(2_500_000_000) })),
    sendRaw: vi.fn(async (raw: Hex) => {
      sent.push(raw);
      const hash = keccak256(raw);
      if (opts.mineOn === "never" || mined.has(hash) || opts.blocked?.has(hash)) return;
      const tx = parseTransaction(raw);
      if ((tx.nonce ?? 0) !== nonce) return; // like Celo: a used nonce is dropped, a future one waits (never mined here)
      mined.set(hash, "success");
      nonce = Math.max(nonce, (tx.nonce ?? 0) + 1);
      const to = tx.to!.toLowerCase();
      balances.set(to, (balances.get(to) ?? BigInt(0)) + (tx.value ?? BigInt(0)));
    }),
    receipt: vi.fn(async (hash: Hex) => mined.get(hash) ?? null),
  };
  return { chain, balances, sent, mined, useNonce, opts };
}

function deps(chain: GrantChain, extra: Partial<GrantDeps> = {}): GrantDeps {
  return { chain, signer: gasAccount, alert: vi.fn(async () => {}), sleep: async () => {}, waitMs: 5, ...extra };
}

it("tops a verified, empty wallet up to 0.3 CELO, once", async () => {
  const u = await newUser();
  const f = fakeChain();
  const out = await ensureGas(db, u, NEED, "hackathon_vote", deps(f.chain));
  expect(out.kind).toBe("granted");
  expect(f.balances.get(u.wallet.toLowerCase())).toBe(GRANT_TARGET_WEI);
  const [row] = await db.select().from(gasGrants);
  expect(row).toMatchObject({ status: "confirmed", wallet: u.wallet.toLowerCase(), reason: "hackathon_vote", nonce: 0 });

  // Already funded: nothing more is sent.
  expect(await ensureGas(db, u, NEED, "hackathon_vote", deps(f.chain))).toEqual({ kind: "enough" });
  // Spent it all: the person has had their grant.
  f.balances.set(u.wallet.toLowerCase(), BigInt(0));
  await expect(ensureGas(db, u, NEED, "hackathon_vote", deps(f.chain))).rejects.toMatchObject({ code: "used" });
  expect(f.sent).toHaveLength(1);
});

it("covers the estimated Jara transaction fee from the payment grant pool", async () => {
  const u = await newUser();
  const f = fakeChain();
  const estimateGas = vi.fn(async () => BigInt(21_000));
  const tx = { to: "0x0000000000000000000000000000000000000001" as Address, data: "0x1234" as Hex };
  const result = await sponsorPaymentFee(db, u, "airtime", "jara-order-1", tx, { grant: deps(f.chain), estimateGas });
  expect(result).toBe("granted");
  expect(estimateGas).toHaveBeenCalledWith(u.wallet.toLowerCase(), tx);
  const [row] = await db.select().from(gasGrants).where(eq(gasGrants.reason, "payment"));
  expect(row).toMatchObject({ status: "confirmed", reason: "payment", wallet: u.wallet.toLowerCase() });
  expect(row.planKey).toMatch(/^airtime:jara-order-1:/);
  expect(BigInt(row.amountWei!)).toBeGreaterThan(BigInt(0));
});

it("covers several calls once, using a fixed gas for a call that can't be estimated yet (approve then pay, D215)", async () => {
  const u = await newUser();
  const f = fakeChain();
  const estimateGas = vi.fn(async () => BigInt(50_000));
  const approve = { to: "0x0000000000000000000000000000000000000001" as Address, data: "0x095ea7b3" as Hex };
  const pay = { to: "0x0000000000000000000000000000000000000002" as Address, data: "0xabcd" as Hex, gas: BigInt(250_000) };
  expect(await sponsorPaymentFee(db, u, "airtime", "jara-order-2", [approve, pay], { grant: deps(f.chain), estimateGas })).toBe("granted");
  // Only the approve is estimated; the pay's fixed gas is added, and one grant covers both.
  expect(estimateGas).toHaveBeenCalledTimes(1);
  expect(estimateGas).toHaveBeenCalledWith(u.wallet.toLowerCase(), approve);
  const rows = await db.select().from(gasGrants).where(eq(gasGrants.reason, "payment"));
  expect(rows).toHaveLength(1);
});

it("does not apply the sponsorship ceiling to a wallet that already has enough CELO", async () => {
  const u = await newUser();
  const f = fakeChain();
  f.balances.set(u.wallet.toLowerCase(), BigInt("600000000000000000"));
  const result = await sponsorPaymentFee(db, u, "cashout", "paycrest-order-1", {
    to: "0x0000000000000000000000000000000000000001" as Address,
    data: "0x1234" as Hex,
  }, { grant: deps(f.chain), estimateGas: async () => BigInt(1_000_000) });
  expect(result).toBe("enough");
  expect(await db.select().from(gasGrants)).toHaveLength(0);
});

it("covers a GoodCash-sized cash-out (about 0.6 CELO with margins) but keeps airtime at 0.3 CELO (D219)", async () => {
  const tx = { to: "0x0000000000000000000000000000000000000001" as Address, data: "0x1234" as Hex };
  const estimateGas = async () => BigInt(1_160_000); // × 400 gwei × 1.3 ≈ 0.603 CELO
  const f = fakeChain();
  expect(await sponsorPaymentFee(db, await newUser(), "cashout", "goodcash-1", tx, { grant: deps(f.chain), estimateGas })).toBe("granted");
  await expect(sponsorPaymentFee(db, await newUser(), "airtime", "jara-big", tx, { grant: deps(f.chain), estimateGas })).rejects.toThrow(/unusually high/);
  await expect(
    sponsorPaymentFee(db, await newUser(), "cashout", "goodcash-2", tx, { grant: deps(f.chain), estimateGas: async () => BigInt(2_000_000) }),
  ).rejects.toThrow(/unusually high/);
  expect(await db.select().from(gasGrants).where(eq(gasGrants.reason, "payment"))).toHaveLength(1);
});

it("tells the owner after a grant leaves the gas wallet under 2 CELO, at most once per 6 hours (D209)", async () => {
  const f = fakeChain({ gasBalance: BigInt("1500000000000000000") });
  const alert = vi.fn(async (_text: string) => true);
  await ensureGas(db, await newUser(), NEED, "hackathon_vote", deps(f.chain, { alert }));
  expect(alert).toHaveBeenCalledOnce();
  expect(alert.mock.calls[0][0]).toContain(`CELO left. Top up ${gasAccount.address}.`);
  await ensureGas(db, await newUser(), NEED, "hackathon_vote", deps(f.chain, { alert }));
  expect(alert).toHaveBeenCalledOnce();
});

it("stays quiet after a grant while the gas wallet is well funded", async () => {
  const f = fakeChain();
  const alert = vi.fn(async (_text: string) => true);
  await ensureGas(db, await newUser(), NEED, "hackathon_vote", deps(f.chain, { alert }));
  expect(alert).not.toHaveBeenCalled();
});

it("only tops up the difference when the wallet already holds some CELO", async () => {
  const u = await newUser();
  const f = fakeChain();
  f.balances.set(u.wallet.toLowerCase(), BigInt("100000000000000000"));
  await ensureGas(db, u, NEED, "hackathon_vote", deps(f.chain));
  const tx = parseTransaction(f.sent[0]);
  expect(tx.value).toBe(BigInt("200000000000000000"));
  expect(tx.to?.toLowerCase()).toBe(u.wallet.toLowerCase());
});

it("refuses unverified wallets without touching the gas wallet", async () => {
  const u = await newUser();
  const f = fakeChain({ roots: new Map() });
  await expect(ensureGas(db, u, NEED, "hackathon_vote", deps(f.chain))).rejects.toMatchObject({ code: "not_verified" });
  expect(f.sent).toHaveLength(0);
});

it("gives two wallets of the same person one grant", async () => {
  const a = await newUser();
  const b = await newUser();
  const root = a.wallet.toLowerCase();
  const f = fakeChain({ roots: new Map([[a.wallet.toLowerCase(), root], [b.wallet.toLowerCase(), root]]) });
  await ensureGas(db, a, NEED, "hackathon_vote", deps(f.chain));
  await expect(ensureGas(db, b, NEED, "hackathon_vote", deps(f.chain))).rejects.toMatchObject({ code: "used" });
  expect(f.sent).toHaveLength(1);
});

it("sends once when the same person asks many times at once", async () => {
  const u = await newUser();
  const f = fakeChain();
  const results = await Promise.allSettled(Array.from({ length: 12 }, () => ensureGas(db, u, NEED, "hackathon_vote", deps(f.chain))));
  expect(results.some((r) => r.status === "fulfilled")).toBe(true);
  const distinct = new Set(f.sent.map((raw) => keccak256(raw)));
  expect(distinct.size).toBe(1);
  expect(await db.select().from(gasGrants)).toHaveLength(1);
});

it("never reuses a nonce across different people asking at once", async () => {
  const people = await Promise.all(Array.from({ length: 6 }, () => newUser()));
  const f = fakeChain({ mineOn: "never" });
  await Promise.allSettled(people.map((u) => ensureGas(db, u, NEED, "hackathon_vote", deps(f.chain))));
  const nonces = (await db.select().from(gasGrants)).map((r) => r.nonce);
  expect(new Set(nonces).size).toBe(6);
});

it("stops at the daily limit", async () => {
  const f = fakeChain();
  for (let i = 0; i < GRANTS_PER_DAY; i++) await ensureGas(db, await newUser(), NEED, "hackathon_vote", deps(f.chain));
  await expect(ensureGas(db, await newUser(), NEED, "hackathon_vote", deps(f.chain))).rejects.toMatchObject({ code: "daily_limit" });
  expect(f.sent).toHaveLength(GRANTS_PER_DAY);
});

it("resends the same signed transaction after a slow network, never a new payment", async () => {
  const u = await newUser();
  const f = fakeChain({ mineOn: "never" });
  await expect(ensureGas(db, u, NEED, "hackathon_vote", deps(f.chain))).rejects.toMatchObject({ code: "pending" });
  const [first] = await db.select().from(gasGrants);
  expect(first.status).toBe("signed");
  // Later it is mined; the retry only rebroadcasts and records it.
  f.mined.set(first.txHash as Hex, "success");
  const out = await ensureGas(db, u, NEED, "hackathon_vote", deps(f.chain));
  expect(out).toMatchObject({ kind: "granted", txHash: first.txHash });
  expect(new Set(f.sent.map((raw) => keccak256(raw)))).toEqual(new Set([first.txHash]));
});

it("re-sends a transfer stuck for over 2 minutes at the same nonce with higher fees, and it lands once (D236)", async () => {
  const u = await newUser();
  const f = fakeChain({ mineOn: "never" });
  await expect(ensureGas(db, u, NEED, "hackathon_vote", deps(f.chain))).rejects.toMatchObject({ code: "pending" });
  const [first] = await db.select().from(gasGrants);
  // The original never gets in (fee too low, say); the network is otherwise fine again.
  f.opts.mineOn = undefined;
  f.opts.blocked = new Set([first.txHash!]);
  const later = () => new Date(Date.now() + 3 * 60_000);
  await expect(ensureGas(db, u, NEED, "hackathon_vote", deps(f.chain, { now: later }))).rejects.toMatchObject({ code: "pending" });
  const [replaced] = await db.select().from(gasGrants);
  expect(replaced.txHash).not.toBe(first.txHash);
  expect(replaced.nonce).toBe(first.nonce);
  expect(replaced.error).toContain(first.txHash!);
  expect(parseTransaction(replaced.rawTx as Hex).maxFeePerGas! > parseTransaction(first.rawTx as Hex).maxFeePerGas!).toBe(true);
  // The replacement landed: the wallet holds the top-up, sent once.
  expect(f.mined.get(replaced.txHash as Hex)).toBe("success");
  expect(f.mined.has(first.txHash as Hex)).toBe(false);
  expect(await ensureGas(db, u, NEED, "hackathon_vote", deps(f.chain, { now: later }))).toEqual({ kind: "enough" });
  expect(f.balances.get(u.wallet.toLowerCase())).toBe(GRANT_TARGET_WEI);
});

it("counts the original when it lands after being replaced", async () => {
  const u = await newUser();
  const f = fakeChain({ mineOn: "never" });
  await expect(ensureGas(db, u, NEED, "hackathon_vote", deps(f.chain))).rejects.toMatchObject({ code: "pending" });
  const [first] = await db.select().from(gasGrants);
  const later = () => new Date(Date.now() + 3 * 60_000);
  await expect(ensureGas(db, u, NEED, "hackathon_vote", deps(f.chain, { now: later }))).rejects.toMatchObject({ code: "pending" });
  f.mined.set(first.txHash as Hex, "success"); // the first version got in after all
  expect(await ensureGas(db, u, NEED, "hackathon_vote", deps(f.chain, { now: later }))).toMatchObject({ kind: "granted", txHash: first.txHash });
});

it("the kill switch stops new grants but still finishes a signed one", async () => {
  const u = await newUser();
  const f = fakeChain({ mineOn: "never" });
  await expect(ensureGas(db, u, NEED, "hackathon_vote", deps(f.chain))).rejects.toMatchObject({ code: "pending" });
  await db.insert(appSettings).values({ key: "gas_grants", value: "off" });
  await expect(ensureGas(db, await newUser(), NEED, "hackathon_vote", deps(f.chain))).rejects.toMatchObject({ code: "off" });
  const [row] = await db.select().from(gasGrants);
  f.mined.set(row.txHash as Hex, "success");
  expect(await ensureGas(db, u, NEED, "hackathon_vote", deps(f.chain))).toMatchObject({ kind: "granted" });
});

it("is off without a key, and says so when the gas wallet is empty", async () => {
  const f = fakeChain({ gasBalance: BigInt("10000000000000000") });
  await expect(ensureGas(db, await newUser(), NEED, "hackathon_vote", deps(f.chain, { signer: null }))).rejects.toMatchObject({ code: "off" });
  const alert = vi.fn(async () => {});
  await expect(ensureGas(db, await newUser(), NEED, "hackathon_vote", deps(f.chain, { alert }))).rejects.toMatchObject({ code: "empty" });
  expect(alert).toHaveBeenCalledOnce();
  expect(f.sent).toHaveLength(0);
});

it("an empty gas wallet at 6 a.m. tells the owner everything, and the 9 a.m. check doesn't repeat it (D285)", async () => {
  const six = new Date("2027-01-10T05:00:00Z");
  const u = await newUser();
  await db.insert(gasGrants).values({ goodidRoot: "0xold", userId: u.id, wallet: u.wallet, reason: "deploy", planKey: "p", status: "confirmed", amountWei: String(BigInt(40) * BigInt(1e18)), createdAt: new Date("2027-01-08T12:10:00Z") });
  const f = fakeChain({ gasBalance: BigInt(0) });
  const alert = vi.fn(async (_t: string) => true);
  await expect(ensureGas(db, await newUser(), NEED, "hackathon_vote", deps(f.chain, { alert, now: () => six }))).rejects.toMatchObject({ code: "empty" });
  // The slot is stamped with the real clock, so set it to when this happened.
  await db.update(walletAlerts).set({ lastAlertAt: six });
  const text = alert.mock.calls[0][0];
  for (const part of ["out of CELO", gasAccount.address, "Add about 40", "before 1:00 p.m. on Sun 10 Jan", "Target: 40", "estimate", "Checked at 6:00 a.m. on Sun 10 Jan"]) expect(text).toContain(part);
  const nine = new Date("2027-01-10T08:01:00Z");
  expect(await checkGasTopUp(db, { address: gasAccount.address, balance: async () => BigInt(0), maxFeePerGas: async () => BigInt(0), send: alert }, nine)).toBe(false);
  expect(alert).toHaveBeenCalledOnce();
});

it("refuses when the fee is above what a grant can cover", async () => {
  const f = fakeChain();
  await expect(ensureGas(db, await newUser(), GRANT_TARGET_WEI + BigInt(1), "hackathon_vote", deps(f.chain))).rejects.toMatchObject({ code: "too_expensive" });
});

it("imports nothing from credits, Paystack or GoodCash", () => {
  const dir = path.dirname(new URL(import.meta.url).pathname);
  for (const file of readdirSync(dir)) {
    const src = readFileSync(path.join(dir, file), "utf8");
    for (const line of src.split("\n").filter((l) => /^\s*import|from\s+["']/.test(l)))
      expect(line, `${file}: ${line}`).not.toMatch(/credits|paystack|goodcash/i);
  }
});

it("resends someone else's lost transfer before signing the next one", async () => {
  const a = await newUser();
  const b = await newUser();
  const f = fakeChain();
  // A's broadcast never reaches the chain (say, a restart right after saving).
  const realSend = f.chain.sendRaw;
  f.chain.sendRaw = vi.fn(async () => {
    throw new Error("connection reset");
  });
  await expect(ensureGas(db, a, NEED, "hackathon_vote", deps(f.chain))).rejects.toMatchObject({ code: "pending" });
  f.chain.sendRaw = realSend;
  // B's request first resends A's saved transfer, then sends B's with the next nonce.
  expect(await ensureGas(db, b, NEED, "hackathon_vote", deps(f.chain))).toMatchObject({ kind: "granted" });
  const rows = await db.select().from(gasGrants);
  expect(rows.map((r) => [r.wallet, r.status, r.nonce]).sort()).toEqual(
    [[a.wallet.toLowerCase(), "confirmed", 0], [b.wallet.toLowerCase(), "confirmed", 1]].sort(),
  );
  expect(f.balances.get(a.wallet.toLowerCase())).toBe(GRANT_TARGET_WEI);
});

it("a stuck transfer no longer blocks everyone: it is re-sent, and then the next person is topped up (D236)", async () => {
  const a = await newUser();
  const f = fakeChain({ mineOn: "never" });
  await expect(ensureGas(db, a, NEED, "hackathon_vote", deps(f.chain))).rejects.toMatchObject({ code: "pending" });
  f.opts.mineOn = undefined;
  f.opts.blocked = new Set([(await db.select().from(gasGrants))[0].txHash!]); // the original never gets in
  const later = () => new Date(Date.now() + 3 * 60_000);
  // The next person's request re-sends the stuck one and asks them to try again in a moment...
  const b = await newUser();
  await expect(ensureGas(db, b, NEED, "hackathon_vote", deps(f.chain, { now: later }))).rejects.toMatchObject({ code: "pending" });
  // ...and then it goes through, on the next nonce.
  expect(await ensureGas(db, b, NEED, "hackathon_vote", deps(f.chain, { now: later }))).toMatchObject({ kind: "granted" });
  const rows = await db.select().from(gasGrants);
  expect(rows.map((r) => r.status).sort()).toEqual(["confirmed", "confirmed"]);
  expect(rows.map((r) => r.nonce).sort()).toEqual([0, 1]);
});

it("a transfer whose nonce was used by another transaction is set aside, once, and grants carry on (D236)", async () => {
  const a = await newUser();
  const f = fakeChain({ mineOn: "never" });
  await expect(ensureGas(db, a, NEED, "hackathon_vote", deps(f.chain))).rejects.toMatchObject({ code: "pending" });
  f.opts.mineOn = undefined;
  f.useNonce(); // nonce 0 went to something else
  const alert = vi.fn(async () => {});
  const later = () => new Date(Date.now() + 3 * 60_000);
  expect(await ensureGas(db, await newUser(), NEED, "hackathon_vote", deps(f.chain, { now: later, alert }))).toMatchObject({ kind: "granted" });
  expect(await ensureGas(db, await newUser(), NEED, "hackathon_vote", deps(f.chain, { now: later, alert }))).toMatchObject({ kind: "granted" });
  expect(alert).toHaveBeenCalledOnce();
  const rows = await db.select().from(gasGrants);
  expect(rows.find((r) => r.wallet === a.wallet.toLowerCase())).toMatchObject({ status: "needs_review", error: expect.stringMatching(/^dropped/) });
  await expect(ensureGas(db, a, NEED, "hackathon_vote", deps(f.chain, { now: later }))).rejects.toMatchObject({ code: "review" });
});

it("a daily-build vote doesn't use up the person's deploy top-ups (D236)", async () => {
  const u = await newUser();
  const f = fakeChain();
  const rule = (planKey: string) => ({ reason: "deploy" as const, targetWei: NEED, planKey, dayLimit: 3, scope: "person" as const });
  for (let i = 0; i < 3; i++) {
    f.balances.set(u.wallet.toLowerCase(), BigInt(0));
    expect(await ensureGas(db, u, NEED, "deploy", deps(f.chain), rule(`p${i}`))).toMatchObject({ kind: "granted" });
  }
  f.balances.set(u.wallet.toLowerCase(), BigInt(0));
  await expect(ensureGas(db, u, NEED, "deploy", deps(f.chain), rule("p3"))).rejects.toMatchObject({ code: "daily_limit" });
  expect(await ensureGas(db, u, NEED, "deploy", deps(f.chain), rule("daily-vote:c1"))).toMatchObject({ kind: "granted" });
});

it("stops re-sending after 3 tries, keeps grants paused and tells the owner once (D236)", async () => {
  const u = await newUser();
  const f = fakeChain({ mineOn: "never" });
  await expect(ensureGas(db, u, NEED, "hackathon_vote", deps(f.chain))).rejects.toMatchObject({ code: "pending" });
  const alert = vi.fn(async () => {});
  for (let i = 1; i <= 6; i++) {
    const at = () => new Date(Date.now() + i * 3 * 60_000);
    await expect(ensureGas(db, await newUser(), NEED, "hackathon_vote", deps(f.chain, { now: at, alert }))).rejects.toMatchObject({ code: "pending" });
  }
  const rows = await db.select().from(gasGrants);
  expect(rows).toHaveLength(1);
  expect(rows[0].error).toMatch(/paused$/);
  expect(rows[0].error!.match(/0x[0-9a-f]{64}/g)).toHaveLength(3);
  expect(alert).toHaveBeenCalledOnce();
});

it("never signs below the mined nonce, even when the pending read is behind (D236)", async () => {
  const f = fakeChain();
  f.useNonce(); // nonce 0 was used by another transaction
  f.chain.pendingNonce = vi.fn(async () => 0); // a lagging node
  expect(await ensureGas(db, await newUser(), NEED, "hackathon_vote", deps(f.chain))).toMatchObject({ kind: "granted" });
  expect((await db.select().from(gasGrants))[0].nonce).toBe(1);
});

it("doesn't call a transfer dropped when a fresh read no longer shows its nonce used (D236)", async () => {
  const a = await newUser();
  const f = fakeChain({ mineOn: "never" });
  await expect(ensureGas(db, a, NEED, "hackathon_vote", deps(f.chain))).rejects.toMatchObject({ code: "pending" });
  let reads = 0;
  f.chain.latestNonce = vi.fn(async () => (reads++ === 0 ? 1 : 0)); // one node said used, the next look says not
  const later = () => new Date(Date.now() + 3 * 60_000);
  await expect(ensureGas(db, await newUser(), NEED, "hackathon_vote", deps(f.chain, { now: later }))).rejects.toMatchObject({ code: "pending" });
  const row = (await db.select().from(gasGrants)).find((r) => r.wallet === a.wallet.toLowerCase());
  expect(row?.status).toBe("signed"); // re-sent, not set aside
});

it("never reuses the nonce of a transfer that reverted, even when the node is behind (14 Dec 2026, nonce 264)", async () => {
  const f = fakeChain({ mineOn: "never" });
  await expect(ensureGas(db, await newUser(), NEED, "deploy", deps(f.chain))).rejects.toMatchObject({ code: "pending" });
  const [first] = await db.select().from(gasGrants);
  f.mined.set(first.txHash as Hex, "reverted"); // mined, failed: nonce 0 is used
  // A lagging node still says nothing was sent from the gas wallet.
  f.chain.pendingNonce = vi.fn(async () => 0);
  f.chain.latestNonce = vi.fn(async () => 0);
  await expect(ensureGas(db, await newUser(), NEED, "deploy", deps(f.chain))).rejects.toMatchObject({ code: "pending" });
  const rows = await db.select().from(gasGrants);
  expect(rows.find((r) => r.id === first.id)).toMatchObject({ status: "needs_review", error: "reverted on-chain" });
  expect(rows.find((r) => r.id !== first.id)?.nonce).toBe(1);
});
