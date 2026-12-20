// @vitest-environment node
import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { keccak256, parseTransaction, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

import { createTestDb, type Db } from "@/server/db/client";
import { gasGrants } from "@/server/db/gas-grant-schema";
import { users } from "@/server/db/schema";
import { CHECKIN_GAS, CHECKIN_GRANTS_PER_DAY, CHECKIN_MAX_WEI, sponsorCheckIn } from "./checkin-grant";
import type { GrantChain, GrantDeps } from "./grant";

// D240: verified people with no CELO never checked in, so the S5 dashboard never saw them.
const gasAccount = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const FEE = BigInt(500_000_000_000);
const NEED = CHECKIN_GAS * FEE;

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
});

const addr = () => `0x${randomUUID().replaceAll("-", "").padEnd(40, "0")}` as Address;
async function newUser() {
  const [u] = await db.insert(users).values({ wallet: addr() }).returning();
  return u;
}

function fakeChain(opts: { fee?: bigint; verified?: boolean } = {}) {
  const celo = new Map<string, bigint>([[gasAccount.address.toLowerCase(), BigInt("500000000000000000000")]]);
  const mined = new Map<string, "success">();
  const sent: Hex[] = [];
  let nonce = 0;
  const chain: GrantChain = {
    readRoot: vi.fn(async (w: Address) => (opts.verified === false ? null : w)) as GrantChain["readRoot"],
    getBalance: vi.fn(async (a: Address) => celo.get(a.toLowerCase()) ?? BigInt(0)),
    pendingNonce: vi.fn(async () => nonce),
    fees: vi.fn(async () => ({ maxFeePerGas: opts.fee ?? FEE, maxPriorityFeePerGas: BigInt(1_000_000_000) })),
    sendRaw: vi.fn(async (raw: Hex) => {
      const tx = parseTransaction(raw);
      if (mined.has(keccak256(raw)) || (tx.nonce ?? 0) !== nonce) return;
      mined.set(keccak256(raw), "success");
      sent.push(raw);
      nonce += 1;
      const to = tx.to!.toLowerCase();
      celo.set(to, (celo.get(to) ?? BigInt(0)) + (tx.value ?? BigInt(0)));
    }),
    receipt: vi.fn(async (hash: Hex) => mined.get(hash) ?? null),
  };
  return { chain, celo, sent };
}
const deps = (chain: GrantChain, extra: Partial<GrantDeps> = {}): GrantDeps => ({ chain, signer: gasAccount, alert: vi.fn(async () => {}), sleep: async () => {}, waitMs: 5, ...extra });

it("sends just enough CELO for one check-in, with a fifth of room, to the session wallet", async () => {
  const f = fakeChain();
  const u = await newUser();
  expect(await sponsorCheckIn(db, u, deps(f.chain))).toEqual({ result: "granted" });
  const got = f.celo.get(u.wallet.toLowerCase())!;
  expect(got).toBe((NEED * BigInt(12)) / BigInt(10));
  expect(parseTransaction(f.sent[0]).to?.toLowerCase()).toBe(u.wallet.toLowerCase());
  const [row] = await db.select().from(gasGrants);
  expect(row).toMatchObject({ reason: "checkin", planKey: "checkin", status: "confirmed" });
});

it("uses the 200 gwei base fee floor even when the chain reads lower, like the browser", async () => {
  const f = fakeChain({ fee: BigInt(50_000_000_000) });
  const u = await newUser();
  await sponsorCheckIn(db, u, deps(f.chain));
  const floorNeed = CHECKIN_GAS * (BigInt(250_000_000_000) + BigInt(1_000_000_000));
  expect(f.celo.get(u.wallet.toLowerCase())).toBe((floorNeed * BigInt(12)) / BigInt(10));
});

it("covers a person once, ever, whatever they spend afterwards", async () => {
  const f = fakeChain();
  const u = await newUser();
  await sponsorCheckIn(db, u, deps(f.chain));
  f.celo.set(u.wallet.toLowerCase(), BigInt(0)); // spent on the check-in
  await sponsorCheckIn(db, u, deps(f.chain));
  expect(f.sent).toHaveLength(1);
  expect(await db.select().from(gasGrants)).toHaveLength(1);
});

it("sends nothing when the wallet already has enough", async () => {
  const f = fakeChain();
  const u = await newUser();
  f.celo.set(u.wallet.toLowerCase(), NEED);
  expect(await sponsorCheckIn(db, u, deps(f.chain))).toEqual({ result: "enough" });
  expect(f.sent).toHaveLength(0);
});

it("skips, never throws, for an unverified wallet, a high fee or no gas key", async () => {
  const u = await newUser();
  expect(await sponsorCheckIn(db, u, deps(fakeChain({ verified: false }).chain))).toEqual({ result: "skipped", reason: "not_verified" });
  const pricey = fakeChain({ fee: CHECKIN_MAX_WEI / CHECKIN_GAS + BigInt(1) });
  expect(await sponsorCheckIn(db, u, deps(pricey.chain))).toEqual({ result: "skipped", reason: "too_expensive" });
  expect(await sponsorCheckIn(db, u, deps(fakeChain().chain, { signer: null }))).toEqual({ result: "skipped", reason: "off" });
});

it("stops at the daily count over everyone", async () => {
  const f = fakeChain();
  const day = new Date();
  for (let i = 0; i < CHECKIN_GRANTS_PER_DAY; i++) {
    const other = await newUser();
    await db.insert(gasGrants).values({ goodidRoot: other.wallet.toLowerCase(), userId: other.id, wallet: other.wallet.toLowerCase(), reason: "checkin", planKey: "checkin", status: "confirmed", amountWei: "1", createdAt: day });
  }
  const u = await newUser();
  expect(await sponsorCheckIn(db, u, deps(f.chain))).toEqual({ result: "skipped", reason: "daily_limit" });
});
