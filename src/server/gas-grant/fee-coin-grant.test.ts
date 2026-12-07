// @vitest-environment node
import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { decodeFunctionData, erc20Abi, keccak256, parseTransaction, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

import { createTestDb, type Db } from "@/server/db/client";
import { gasGrants } from "@/server/db/gas-grant-schema";
import { users } from "@/server/db/schema";
import { ensureFeeCoin, FEE_COIN_MAX, FEE_COIN_MIN, sponsorDeployFee, sponsorDeployFeeInCoin, type DeployFeePlan } from "./deploy-grant";
import type { GrantChain, GrantDeps } from "./grant";

// D214: MiniPay pays network fees only in dollar coins, so its wallets are covered in USDm, not CELO.
const gasAccount = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
const USDM = "0x765DE816845861e75A25fCA122bb6898B8B1282a" as Address;
const FEE = BigInt(400_000_000_000);
/** About 25 gwei-equivalent in USDm units: a 2 kB deploy then costs a few cents. */
const USDM_PRICE = BigInt(150_000_000_000);

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
});

const addr = () => `0x${randomUUID().replaceAll("-", "").padEnd(40, "0")}` as Address;
async function newUser() {
  const [u] = await db.insert(users).values({ wallet: addr() }).returning();
  return u;
}

function fakeChain(opts: { fundCoins?: bigint; price?: bigint } = {}) {
  const celo = new Map<string, bigint>([[gasAccount.address.toLowerCase(), BigInt("500000000000000000000")]]);
  const coins = new Map<string, bigint>([[gasAccount.address.toLowerCase(), opts.fundCoins ?? BigInt("50000000000000000000")]]);
  const mined = new Map<string, "success">();
  const sent: Hex[] = [];
  let nonce = 0;
  const chain: GrantChain = {
    readRoot: vi.fn(async (w: Address) => w) as GrantChain["readRoot"],
    getBalance: vi.fn(async (a: Address) => celo.get(a.toLowerCase()) ?? BigInt(0)),
    tokenBalance: vi.fn(async (_t: Address, a: Address) => coins.get(a.toLowerCase()) ?? BigInt(0)),
    gasPriceIn: vi.fn(async () => opts.price ?? USDM_PRICE),
    pendingNonce: vi.fn(async () => nonce),
    fees: vi.fn(async () => ({ maxFeePerGas: FEE, maxPriorityFeePerGas: BigInt(2_500_000_000) })),
    sendRaw: vi.fn(async (raw: Hex) => {
      const tx = parseTransaction(raw);
      if (mined.has(keccak256(raw)) || (tx.nonce ?? 0) !== nonce) return;
      mined.set(keccak256(raw), "success");
      sent.push(raw);
      nonce += 1;
      const { args } = decodeFunctionData({ abi: erc20Abi, data: tx.data! });
      const [to, amount] = args as [Address, bigint];
      coins.set(to.toLowerCase(), (coins.get(to.toLowerCase()) ?? BigInt(0)) + amount);
      coins.set(gasAccount.address.toLowerCase(), coins.get(gasAccount.address.toLowerCase())! - amount);
    }),
    receipt: vi.fn(async (hash: Hex) => mined.get(hash) ?? null),
  };
  return { chain, celo, coins, sent };
}
const deps = (chain: GrantChain, extra: Partial<GrantDeps> = {}): GrantDeps => ({ chain, signer: gasAccount, alert: vi.fn(async () => {}), sleep: async () => {}, waitMs: 5, ...extra });
const plan = (): DeployFeePlan => ({ projectId: randomUUID(), chainId: 42220, sourceHash: randomUUID(), steps: [{ name: "TipJar", bytecodeBytes: 2_000 }], alreadyDeployed: {} });

it("sends USDm to a MiniPay wallet, never CELO, as a transfer on the USDm contract", async () => {
  const f = fakeChain();
  const u = await newUser();
  expect(await sponsorDeployFeeInCoin(db, u, plan(), USDM, deps(f.chain))).toBe("granted");
  const got = f.coins.get(u.wallet.toLowerCase())!;
  expect(got).toBeGreaterThanOrEqual(FEE_COIN_MIN);
  expect(got).toBeLessThanOrEqual(FEE_COIN_MAX);
  expect(f.celo.get(u.wallet.toLowerCase()) ?? BigInt(0)).toBe(BigInt(0));
  const tx = parseTransaction(f.sent[0]);
  expect(tx.to?.toLowerCase()).toBe(USDM.toLowerCase());
  expect(tx.value ?? BigInt(0)).toBe(BigInt(0));
  const [row] = await db.select().from(gasGrants);
  expect(row.reason).toBe("fee_coin");
  expect(row.planKey?.startsWith("usdm:")).toBe(true);
  expect(row.status).toBe("confirmed");
});

it("pays once per plan and day, and doesn't use up the CELO deploy grant for the same plan", async () => {
  const f = fakeChain();
  const u = await newUser();
  const p = plan();
  expect(await sponsorDeployFeeInCoin(db, u, p, USDM, deps(f.chain))).toBe("granted");
  expect(await sponsorDeployFeeInCoin(db, u, p, USDM, deps(f.chain))).toBe("enough");
  expect(f.sent).toHaveLength(1);
  expect(await sponsorDeployFee(db, u, p, deps(f.chain))).toBe("granted");
});

it("skips, never throws, when the gas wallet has no USDm, and tells the owner", async () => {
  const f = fakeChain({ fundCoins: BigInt(0) });
  const alert = vi.fn(async () => {});
  const u = await newUser();
  expect(await sponsorDeployFeeInCoin(db, u, plan(), USDM, deps(f.chain, { alert }))).toBe("skipped");
  expect(alert).toHaveBeenCalledWith(expect.stringContaining("USDm"));
  expect(f.sent).toHaveLength(0);
});

it("skips a fee above the $1 ceiling and when the chain can't price USDm", async () => {
  const u = await newUser();
  const pricey = fakeChain({ price: BigInt(10) ** BigInt(15) });
  expect(await sponsorDeployFeeInCoin(db, u, plan(), USDM, deps(pricey.chain))).toBe("skipped");
  const noPrice = fakeChain();
  delete (noPrice.chain as Partial<GrantChain>).gasPriceIn;
  expect(await sponsorDeployFeeInCoin(db, u, plan(), USDM, deps(noPrice.chain))).toBe("skipped");
  expect(pricey.sent.length + noPrice.sent.length).toBe(0);
});

it("covers a single call (the FlowState vote) once per key, at least the dust floor", async () => {
  const f = fakeChain();
  const u = await newUser();
  const first = await ensureFeeCoin(db, u, USDM, BigInt(90_000), "usdm:daily-vote:c1", 3, deps(f.chain));
  expect(first.kind).toBe("granted");
  expect(f.coins.get(u.wallet.toLowerCase())!).toBeGreaterThanOrEqual(FEE_COIN_MIN);
  expect((await ensureFeeCoin(db, u, USDM, BigInt(90_000), "usdm:daily-vote:c1", 3, deps(f.chain))).kind).toBe("enough");
  expect(f.sent).toHaveLength(1);
});
