import "server-only";

import { and, asc, eq, gte, or, sql } from "drizzle-orm";
import { encodeFunctionData, erc20Abi, formatEther, keccak256, parseTransaction, type Address, type Hex, type PublicClient } from "viem";

import { celoFees } from "@/lib/celo-fees";
import { gasAdvice } from "@/server/alerts/gas-topup";
import { alertWalletLow, checkGasWallet } from "@/server/alerts/wallet-low";
import type { Db } from "@/server/db/client";
import { gasGrants, type GasGrant } from "@/server/db/gas-grant-schema";
import { appSettings } from "@/server/db/settings-schema";
import { readGoodIdRoot } from "@/server/goodid";

/**
 * Gas grant (D41, amended 18 Nov 2026, see DECISIONS.md D124): the gas wallet tops a GoodDollar-verified
 * person's session wallet up to 0.3 CELO, once per person, at most 50 a day, so they can vote on FlowState.
 * Mainnet deploys have their own, silent top-up (D157, deploy-grant.ts) that signs through the same code.
 * Design and red team: MAINNET_PLAN.md section 7.
 *
 * Rules kept from that design:
 *  - The amount goes to the session wallet only. Nothing here takes an address from a request.
 *  - GoodDollar's Identity contract is read fresh before the row is claimed and again before signing.
 *  - `goodid_root` is unique, so one person gets one grant whatever wallets or tabs they use.
 *  - The daily count and the insert happen under one lock; signing happens under that lock too, so the
 *    gas wallet never signs two transactions with the same nonce.
 *  - The signed transaction is saved BEFORE broadcast. Retrying resends that same transaction.
 *  - The kill switch is read before every new send. Switching off never strands a saved transaction.
 *  - This module imports nothing from credits or Paystack (gas-grant.test.ts checks), so customer money
 *    can't reach gas by code.
 */

export const GRANT_TARGET_WEI = BigInt("300000000000000000"); // 0.3 CELO
export const GRANTS_PER_DAY = 50;
export const GAS_GRANTS_KEY = "gas_grants";
/** A transfer unmined this long is settled: dropped if its nonce was used elsewhere, else re-sent at the same nonce with higher fees (D236). */
const STALL_AFTER_MS = 2 * 60_000;
const TRANSFER_GAS = BigInt(21_000);
/** A dollar-coin transfer from the gas wallet (USDm is a proxy token, so more than a plain transfer). */
const TOKEN_TRANSFER_GAS = BigInt(120_000);
const CELO_CHAIN_ID = 42220;
/** Lock ids for pg_advisory_xact_lock. Arbitrary, but fixed and unique to this module. */
const LOCK_GRANTS = 4_104_201;

export type GrantReason = "hackathon_vote" | "deploy" | "payment" | "fee_coin" | "checkin";

/** What differs between a vote grant and a deploy grant. Everything else (lock, nonce, signing) is shared. */
export interface GrantRule {
  reason: GrantReason;
  /** The balance the wallet is topped up to. */
  targetWei: bigint;
  /** Deploy grants: makes the same plan on the same day a single grant. Null for votes (one per person). */
  planKey: string | null;
  /** The most grants of this reason per UTC day, counted over everyone (votes) or over this person (deploys). */
  dayLimit: number;
  scope: "everyone" | "person";
  /** The most CELO of this reason that may go out per UTC day, over everyone. */
  dayBudgetWei?: bigint;
  /**
   * D214: top up an 18-decimal dollar coin (USDm) instead of CELO, for wallets that pay network fees only in
   * dollar coins (MiniPay). Every amount of the rule (`targetWei`, `dayBudgetWei`) is then in that coin's units.
   */
  token?: Address;
}

const VOTE_RULE: GrantRule = { reason: "hackathon_vote", targetWei: GRANT_TARGET_WEI, planKey: null, dayLimit: GRANTS_PER_DAY, scope: "everyone" };

export type GrantOutcome =
  | { kind: "enough" }
  | { kind: "granted"; amountWei: bigint; txHash: Hex };

/** Shown to the person as-is, so plain words. `telegram` asks the UI to show the owner's Telegram link. */
export class GasGrantError extends Error {
  constructor(
    message: string,
    readonly code: "off" | "not_verified" | "used" | "daily_limit" | "budget" | "empty" | "too_expensive" | "pending" | "review",
    readonly telegram = true,
  ) {
    super(message);
  }
}

export interface GrantSigner {
  address: Address;
  signTransaction(tx: {
    to: Address;
    value: bigint;
    nonce: number;
    gas: bigint;
    maxFeePerGas: bigint;
    maxPriorityFeePerGas: bigint;
    chainId: number;
    type: "eip1559";
    data?: Hex;
  }): Promise<Hex>;
}

/** The chain reads and writes the grant needs. A thin wrapper over viem, so tests can fake it. */
export interface GrantChain {
  readRoot(wallet: Address): Promise<Address | null>;
  getBalance(address: Address): Promise<bigint>;
  /** An ERC-20 balance. Needed only for dollar-coin grants (D214). */
  tokenBalance?(token: Address, address: Address): Promise<bigint>;
  /** The gas price in a fee currency's own units (Celo's eth_gasPrice takes the fee currency). Dollar-coin grants only. */
  gasPriceIn?(feeCurrency: Address): Promise<bigint>;
  pendingNonce(address: Address): Promise<number>;
  /** How many of this address's transactions are mined. A signed grant whose nonce is below it can never land (D236). */
  latestNonce?(address: Address): Promise<number>;
  fees(): Promise<{ maxFeePerGas: bigint; maxPriorityFeePerGas: bigint }>;
  /** Broadcast. Must not throw for "already known" or "nonce too low": the transaction may already be in. */
  sendRaw(raw: Hex): Promise<void>;
  /** null while not mined. */
  receipt(hash: Hex): Promise<"success" | "reverted" | null>;
}

export interface GrantDeps {
  chain: GrantChain;
  /** null when the key file isn't installed: grants are then off. */
  signer: GrantSigner | null;
  /** Tell the owner. Resolve `false` when the message could not be delivered. */
  alert(text: string): Promise<boolean | void>;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  /** How long to wait for the transfer to be mined before telling the person to try again. */
  waitMs?: number;
}

/** Twice the base fee (never under Celo's 200 gwei floor) plus the tip. Shared with the browser's wallet writes (D239). */
export { celoFees };

export function viemGrantChain(client: PublicClient): GrantChain {
  return {
    readRoot: (wallet) => readGoodIdRoot(client, wallet),
    getBalance: (address) => client.getBalance({ address }),
    tokenBalance: (token, address) => client.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
    gasPriceIn: async (feeCurrency) => BigInt(await client.request({ method: "eth_gasPrice", params: [feeCurrency] } as never) as string),
    pendingNonce: (address) => client.getTransactionCount({ address, blockTag: "pending" }),
    latestNonce: (address) => client.getTransactionCount({ address, blockTag: "latest" }),
    fees: () => celoFees(client),
    async sendRaw(raw) {
      try {
        await client.sendRawTransaction({ serializedTransaction: raw });
      } catch (e) {
        const msg = (e as Error).message?.toLowerCase() ?? "";
        if (msg.includes("already known") || msg.includes("nonce too low") || msg.includes("already imported")) return;
        throw e;
      }
    },
    async receipt(hash) {
      try {
        const r = await client.getTransactionReceipt({ hash });
        return r.status === "success" ? "success" : "reverted";
      } catch {
        return null;
      }
    },
  };
}

/** The switch: "off" stops new grants at once. A missing row means on. An unreadable value means off. */
export async function grantsEnabled(db: Db, key = GAS_GRANTS_KEY): Promise<boolean> {
  try {
    const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, key)).limit(1);
    return !row || row.value === "on";
  } catch (error) {
    console.error("gas grant switch unreadable, treating it as off", error);
    return false;
  }
}

/** What a rule tops up: CELO, or its dollar coin (D214). */
function balanceFor(chain: GrantChain, rule: GrantRule, address: Address): Promise<bigint> {
  if (!rule.token) return chain.getBalance(address);
  if (!chain.tokenBalance) throw new GasGrantError("We can’t cover network fees right now. Message us on Telegram and we’ll help.", "off");
  return chain.tokenBalance(rule.token, address);
}

const SLOW = "The network is slow right now. Please wait a minute, then review your vote again. Nothing was charged.";

/**
 * Make sure `wallet` can pay `needWei` of network fee. Tops it up to 0.3 CELO from the gas wallet the
 * first time this person needs it. Returns once the CELO has arrived, or throws GasGrantError.
 */
export async function ensureGas(
  db: Db,
  user: { id: string; wallet: string },
  needWei: bigint,
  reason: GrantReason,
  deps: GrantDeps,
  rule: GrantRule = VOTE_RULE,
): Promise<GrantOutcome> {
  const wallet = user.wallet.toLowerCase() as Address;
  const { chain } = deps;
  if ((await balanceFor(chain, rule, wallet)) >= needWei) return { kind: "enough" };

  const root = (await chain.readRoot(wallet))?.toLowerCase();
  if (!root) throw new GasGrantError("Verify with GoodDollar first, then we can cover your network fee.", "not_verified", false);

  let [existing] = await findGrant(db, root, rule);
  // D236: a plan's top-up that arrived but still left the wallet short (the fee came out higher than estimated), or
  // one that never landed, gets one more try under the same per-person daily limit. Votes stay one per person.
  if (existing && rule.planKey !== null && rule.scope === "person" && retryable(existing)) {
    rule = { ...rule, planKey: `${rule.planKey}${RETRY_SUFFIX}` };
    [existing] = await findGrant(db, root, rule);
  }
  if (existing && existing.status !== "claimed") return finishExisting(db, existing, deps);

  if (needWei > rule.targetWei)
    throw new GasGrantError("Network fees are unusually high right now. Please try again later.", "too_expensive");
  if (!deps.signer || !(await grantsEnabled(db)))
    throw new GasGrantError("We can’t cover network fees right now. Message us on Telegram and we’ll help.", "off");

  const signed = await claimAndSign(db, { userId: user.id, wallet, root, needWei, reason, rule }, deps);
  if (signed.kind === "enough") return signed;
  return finishExisting(db, signed.row, deps);
}

const RETRY_SUFFIX = "#2";
/**
 * A row whose plan may be topped up once more: confirmed (it arrived, was spent, and the wallet is still short). Not a
 * dropped one: a lagging node can call a landed transfer dropped, and a retry would then pay twice; the owner looks.
 */
function retryable(row: GasGrant): boolean {
  return row.status === "confirmed";
}
const DROPPED = "dropped";

/** Daily-build votes (D208) ride along with the day's deploy; they are counted apart so the two never share one limit (D236). */
const DAILY_VOTE_KEY = "daily-vote:"; // also inside MiniPay's `usdm:daily-vote:` keys
/** At most this many re-sends of one stuck transfer; then grants pause and the owner is told (D236). */
const MAX_REPLACEMENTS = 3;
/** Before calling a transfer dropped, look again this much later: public nodes lag behind each other. */
const DROP_RECHECK_MS = 4_000;

/** Every hash this row's transfer was sent under: the current one and any it replaced at the same nonce (D236). */
function hashesOf(row: GasGrant): Hex[] {
  const old = (row.error ?? "").startsWith(REPLACED) ? ((row.error ?? "").match(/0x[0-9a-f]{64}/gi) ?? []) : [];
  return [row.txHash as Hex, ...(old as Hex[])].filter(Boolean);
}
const REPLACED = "replaced";
/** A transfer that was mined but failed. Its nonce is used all the same. */
const REVERTED = "reverted on-chain";
const PAUSED = "paused";

/** The first of the row's hashes that is mined, with how it ended; null while none is. */
async function landed(chain: GrantChain, row: GasGrant): Promise<{ status: "success" | "reverted"; hash: Hex } | null> {
  for (const hash of hashesOf(row)) {
    const status = await chain.receipt(hash);
    if (status) return { status, hash };
  }
  return null;
}

/**
 * A second look, a few seconds on, before a transfer is called dropped: it still isn't mined, AND a fresh read still
 * shows its nonce used. Both observations must agree, since public nodes lag behind each other.
 */
async function stillDropped(row: GasGrant, deps: GrantDeps): Promise<boolean> {
  await (deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms))))(DROP_RECHECK_MS);
  if ((await landed(deps.chain, row)) !== null) return false;
  if (!deps.signer || !deps.chain.latestNonce || row.nonce === null) return false;
  const again = await deps.chain.latestNonce(deps.signer.address).catch(() => null);
  return again !== null && row.nonce < again;
}

/**
 * Re-sign a stuck transfer at the SAME nonce with higher fees (D236), so it can't block every later grant and can
 * never be paid twice: whichever of the two versions lands, the other one fails. Under the grants lock.
 */
async function replaceStuck(tx: Pick<Db, "update">, row: GasGrant, deps: GrantDeps, now: Date): Promise<void> {
  if (!deps.signer || !row.rawTx || row.nonce === null) return;
  if (hashesOf(row).length > MAX_REPLACEMENTS) {
    // Re-sending isn't helping (likely a gap at a lower nonce, or the gas wallet can't pay): stop raising fees,
    // keep grants paused behind it, and tell the owner once.
    if (!(row.error ?? "").endsWith(PAUSED)) {
      await tx.update(gasGrants).set({ error: `${row.error ?? ""} ${PAUSED}` }).where(eq(gasGrants.id, row.id));
      await deps.alert(`GoodBuild gas grants are paused: transfer ${row.txHash} (nonce ${row.nonce}) to ${row.wallet} hasn't been mined after ${MAX_REPLACEMENTS} re-sends with higher fees. Check the gas wallet's pending transactions.`).catch(() => {});
    }
    return;
  }
  const old = parseTransaction(row.rawTx as Hex);
  const fees = await deps.chain.fees();
  const bump = (v: bigint | undefined) => ((v ?? BigInt(0)) * BigInt(13)) / BigInt(10) + BigInt(1);
  const maxFeePerGas = fees.maxFeePerGas > bump(old.maxFeePerGas) ? fees.maxFeePerGas : bump(old.maxFeePerGas);
  const tip = fees.maxPriorityFeePerGas > bump(old.maxPriorityFeePerGas) ? fees.maxPriorityFeePerGas : bump(old.maxPriorityFeePerGas);
  const raw = await deps.signer.signTransaction({
    to: old.to as Address,
    value: old.value ?? BigInt(0),
    ...(old.data && old.data !== "0x" ? { data: old.data } : {}),
    nonce: row.nonce,
    gas: old.gas ?? TRANSFER_GAS,
    maxFeePerGas,
    maxPriorityFeePerGas: tip < maxFeePerGas ? tip : maxFeePerGas,
    chainId: CELO_CHAIN_ID,
    type: "eip1559",
  });
  const hash = keccak256(raw);
  const previous = hashesOf(row).join(" ");
  await tx.update(gasGrants).set({ rawTx: raw, txHash: hash, sentAt: now, error: `${REPLACED} ${previous}` }).where(eq(gasGrants.id, row.id));
  await deps.chain.sendRaw(raw).catch((e) => console.error("[gas-grant] replacement broadcast failed", (e as Error).name));
  console.warn(`[gas-grant] replaced stuck transfer ${row.txHash} (nonce ${row.nonce}) with ${hash}`);
}

/** The person's existing grant row for this rule: their one vote grant, or the one for this plan. */
function findGrant(db: Pick<Db, "select">, root: string, rule: GrantRule) {
  const same = rule.planKey === null ? eq(gasGrants.reason, "hackathon_vote") : and(eq(gasGrants.reason, rule.reason), eq(gasGrants.planKey, rule.planKey));
  return db.select().from(gasGrants).where(and(eq(gasGrants.goodidRoot, root), same)).limit(1);
}

type Signed = { kind: "enough" } | { kind: "signed"; row: GasGrant };

/** Under the lock: daily limit, the claim, a second identity read, the amount, the nonce, the signature, saved. */
async function claimAndSign(
  db: Db,
  a: { userId: string; wallet: Address; root: string; needWei: bigint; reason: GrantReason; rule: GrantRule },
  deps: GrantDeps,
): Promise<Signed> {
  const { chain } = deps;
  const signer = deps.signer!;
  const now = deps.now?.() ?? new Date();
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  // Chain reads first, outside the transaction, so the lock is held only briefly.
  const token = a.rule.token;
  const [fees, chainNonce, minedNonce, gasBalance, balance, rootAgain, fundCoins] = await Promise.all([
    chain.fees(),
    chain.pendingNonce(signer.address),
    chain.latestNonce ? chain.latestNonce(signer.address) : Promise.resolve(null),
    chain.getBalance(signer.address),
    balanceFor(chain, a.rule, a.wallet),
    chain.readRoot(a.wallet),
    token ? balanceFor(chain, a.rule, signer.address) : Promise.resolve(BigInt(0)),
  ]);
  if (rootAgain?.toLowerCase() !== a.root) throw new GasGrantError("Verify with GoodDollar first, then we can cover your network fee.", "not_verified", false);
  if (balance >= a.needWei) return { kind: "enough" };
  const amount = a.rule.targetWei - balance;
  const gasLimit = token ? TOKEN_TRANSFER_GAS : TRANSFER_GAS;
  // The CELO the gas wallet spends: the amount itself (CELO grants only) plus the transfer's own fee.
  const cost = (token ? BigInt(0) : amount) + gasLimit * fees.maxFeePerGas;
  if (gasBalance < cost) {
    await alertWalletLow(db, { wallet: "gas", low: true, message: async () => `GoodBuild: gas wallet out of CELO — ${formatEther(gasBalance)} left, so people are not getting their network fees now. Top up ${signer.address}.${await gasAdvice(db, gasBalance, fees.maxFeePerGas, now, (hash) => chain.receipt(hash))}`, send: deps.alert }).catch(() => {});
    throw new GasGrantError("Our network-fee fund is empty right now. Message us on Telegram and we’ll top it up.", "empty");
  }
  if (token && fundCoins < amount) {
    await deps.alert(`GoodBuild: gas wallet is out of USDm for MiniPay network fees — ${formatEther(fundCoins)} USDm left. Send USDm (${token}) on Celo to ${signer.address}.`).catch(() => {});
    throw new GasGrantError("Our network-fee fund is empty right now. Message us on Telegram and we’ll top it up.", "empty");
  }

  const row = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${LOCK_GRANTS})`);
    const [{ everyone, own, spent }] = await tx
      .select({
        everyone: sql<number>`count(*)::int`,
        own: sql<number>`(count(*) filter (where ${gasGrants.goodidRoot} = ${a.root} and (coalesce(${gasGrants.planKey}, '') like ${"%" + DAILY_VOTE_KEY + "%"}) = ${(a.rule.planKey ?? "").includes(DAILY_VOTE_KEY)}))::int`,
        spent: sql<string>`coalesce(sum(${gasGrants.amountWei}::numeric), 0)::text`,
      })
      .from(gasGrants)
      .where(and(gte(gasGrants.createdAt, dayStart), eq(gasGrants.reason, a.rule.reason)));
    const [mine] = await findGrant(tx, a.root, a.rule);
    if (mine && mine.status !== "claimed") return mine;
    if (!mine && (a.rule.scope === "person" ? own : everyone) >= a.rule.dayLimit)
      throw new GasGrantError("Today’s free network fees are used up. Message us on Telegram, or try again tomorrow.", "daily_limit");
    if (!mine && a.rule.dayBudgetWei !== undefined && BigInt(spent.split(".")[0]) + amount > a.rule.dayBudgetWei)
      throw new GasGrantError("Today’s free network fees are used up. Message us on Telegram, or try again tomorrow.", "budget");
    // Earlier transfers that are signed but not yet seen mined: settle or resend them first. A transfer that
    // never reached the chain (a restart between saving and broadcasting) would otherwise block every
    // later nonce. If one stays unmined for 2 minutes, stop new grants rather than pile nonces on a gap.
    let top: number | null = null;
    for (const prev of await tx.select().from(gasGrants).where(eq(gasGrants.status, "signed")).orderBy(asc(gasGrants.nonce))) {
      if (prev.id === mine?.id || !prev.txHash || !prev.rawTx) continue;
      let got = await landed(chain, prev);
      if (!got) {
        await chain.sendRaw(prev.rawTx as Hex).catch((e) => console.error("[gas-grant] rebroadcast failed", (e as Error).name));
        got = await landed(chain, prev);
      }
      if (got?.status === "success") {
        await tx.update(gasGrants).set({ status: "confirmed", confirmedAt: now, txHash: got.hash }).where(eq(gasGrants.id, prev.id));
        continue;
      }
      if (got?.status === "reverted") {
        await tx.update(gasGrants).set({ status: "needs_review", error: REVERTED }).where(eq(gasGrants.id, prev.id));
        await deps.alert(`GoodBuild gas grant ${prev.id} to ${prev.wallet} reverted on-chain (tx ${got.hash}). Not retried.`).catch(() => {});
        continue;
      }
      const stalled = Boolean(prev.sentAt && now.getTime() - prev.sentAt.getTime() > STALL_AFTER_MS);
      // D236: its nonce is already used on-chain by another transaction, so it can never land. Before this, one such
      // row paused every grant for everyone, for good. Set aside for the owner, and the person may be topped up again.
      if (stalled && minedNonce !== null && prev.nonce !== null && prev.nonce < minedNonce && (await stillDropped(prev, deps))) {
        await tx.update(gasGrants).set({ status: "needs_review", error: `${DROPPED}: nonce ${prev.nonce} used by another transaction` }).where(eq(gasGrants.id, prev.id));
        await deps.alert(`GoodBuild gas grant ${prev.id} to ${prev.wallet} was dropped: nonce ${prev.nonce} was used by another transaction (tx ${prev.txHash}). Nothing was sent; grants carry on.`).catch(() => {});
        continue;
      }
      top = Math.max(top ?? -1, prev.nonce ?? -1);
      if (stalled) {
        // Unmined for over 2 minutes: send it again at the same nonce with higher fees, and let the person try again.
        await replaceStuck(tx, prev, deps, now);
        return null;
      }
    }
    // Mined transfers used their nonce for sure, even if the chain read above came before they landed or came from a
    // node that is behind. That includes ones that reverted: a failed transaction still uses its nonce. Counting only
    // confirmed ones let a reverted nonce be signed again (14 Dec 2026, nonce 264: grants paused for six hours).
    const [{ used }] = await tx
      .select({ used: sql<number | null>`max(${gasGrants.nonce})` })
      .from(gasGrants)
      .where(or(eq(gasGrants.status, "confirmed"), and(eq(gasGrants.status, "needs_review"), eq(gasGrants.error, REVERTED))));
    if (used !== null) top = Math.max(top ?? -1, Number(used));
    // Never below what the chain has mined: the pending read can come from a node that is behind the latest one.
    const nonce = Math.max(chainNonce, minedNonce ?? 0, top === null ? 0 : top + 1);
    const raw = await signer.signTransaction({
      ...(token
        ? { to: token, value: BigInt(0), data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [a.wallet, amount] }) }
        : { to: a.wallet, value: amount }),
      nonce,
      gas: gasLimit,
      maxFeePerGas: fees.maxFeePerGas,
      maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
      chainId: CELO_CHAIN_ID,
      type: "eip1559",
    });
    const values = { status: "signed", amountWei: String(amount), nonce, rawTx: raw, txHash: keccak256(raw), sentAt: now, wallet: a.wallet };
    const insertKey = { goodidRoot: a.root, userId: a.userId, reason: a.rule.reason, planKey: a.rule.planKey, createdAt: now };
    if (mine) {
      const [u] = await tx.update(gasGrants).set(values).where(and(eq(gasGrants.id, mine.id), eq(gasGrants.status, "claimed"))).returning();
      return u ?? mine;
    }
    const [inserted] = await tx
      .insert(gasGrants)
      .values({ ...insertKey, ...values })
      .onConflictDoNothing()
      .returning();
    if (inserted) return inserted;
    const [winner] = await findGrant(tx, a.root, a.rule);
    return winner;
  });

  if (!row) throw new GasGrantError(SLOW, "pending", false);
  if (row.status === "signed" && row.amountWei && BigInt(row.amountWei) === amount) {
    // D209: after every grant, a cheap check of what the gas wallet has left (no extra chain read), at most one alert per 6 hours.
    await checkGasWallet(db, signer.address, gasBalance - cost, deps.alert, process.env, undefined, () => gasAdvice(db, gasBalance - cost, fees.maxFeePerGas, now, (hash) => chain.receipt(hash))).catch(() => {});
  }
  return { kind: "signed", row };
}

/** Broadcast (again, if needed) the saved transaction and wait for it. Never signs anything new. */
async function finishExisting(db: Db, row: GasGrant, deps: GrantDeps): Promise<GrantOutcome> {
  if (row.status === "confirmed")
    throw new GasGrantError("You’ve already received your free network fee. Add a little CELO to this wallet, or message us on Telegram.", "used");
  if (row.status === "needs_review") throw new GasGrantError("Your network-fee top-up is being checked by our team. Message us on Telegram if it takes long.", "review");
  if (row.status !== "signed" || !row.rawTx || !row.txHash) throw new GasGrantError(SLOW, "pending", false);

  const { chain } = deps;
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const now = () => deps.now?.() ?? new Date();
  let got = await landed(chain, row);
  if (!got) {
    await chain.sendRaw(row.rawTx as Hex).catch((e) => console.error("[gas-grant] broadcast failed", (e as Error).name));
    const deadline = Date.now() + (deps.waitMs ?? 25_000);
    while (!got && Date.now() < deadline) {
      await sleep(1_500);
      got = await landed(chain, row);
    }
  }
  if (got?.status === "success") {
    await db.update(gasGrants).set({ status: "confirmed", confirmedAt: now(), txHash: got.hash }).where(and(eq(gasGrants.id, row.id), eq(gasGrants.status, "signed")));
    return { kind: "granted", amountWei: BigInt(row.amountWei ?? "0"), txHash: got.hash };
  }
  if (got?.status === "reverted") {
    await db.update(gasGrants).set({ status: "needs_review", error: REVERTED }).where(and(eq(gasGrants.id, row.id), eq(gasGrants.status, "signed")));
    await deps.alert(`GoodBuild gas grant ${row.id} to ${row.wallet} needs review: reverted on-chain. Tx ${got.hash}, nonce ${row.nonce}. It will not be retried automatically.`).catch(() => {});
    throw new GasGrantError("Your network-fee top-up is being checked by our team. Message us on Telegram if it takes long.", "review");
  }
  // Still not mined: past 2 minutes, settle it under the lock (dropped, or re-sent at the same nonce with higher fees, D236).
  // It is never set aside as "stuck" while it might still land, and the nonce never stays blocked.
  if (row.sentAt && now().getTime() - row.sentAt.getTime() > STALL_AFTER_MS) await healOne(db, row.id, deps, now());
  throw new GasGrantError(SLOW, "pending", false);
}

/** One signed row, under the grants lock: mined after all, dropped (its nonce used elsewhere), or replaced. */
async function healOne(db: Db, id: string, deps: GrantDeps, now: Date): Promise<void> {
  const { chain } = deps;
  const minedNonce = deps.signer && chain.latestNonce ? await chain.latestNonce(deps.signer.address).catch(() => null) : null;
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${LOCK_GRANTS})`);
    const [row] = await tx.select().from(gasGrants).where(and(eq(gasGrants.id, id), eq(gasGrants.status, "signed")));
    if (!row || !row.sentAt || now.getTime() - row.sentAt.getTime() <= STALL_AFTER_MS) return; // settled or just replaced by someone else
    const got = await landed(chain, row);
    if (got?.status === "success") {
      await tx.update(gasGrants).set({ status: "confirmed", confirmedAt: now, txHash: got.hash }).where(eq(gasGrants.id, id));
      return;
    }
    if (got) return; // reverted: the next look reports it
    if (minedNonce !== null && row.nonce !== null && row.nonce < minedNonce && (await stillDropped(row, deps))) {
      await tx.update(gasGrants).set({ status: "needs_review", error: `${DROPPED}: nonce ${row.nonce} used by another transaction` }).where(eq(gasGrants.id, id));
      await deps.alert(`GoodBuild gas grant ${row.id} to ${row.wallet} was dropped: nonce ${row.nonce} was used by another transaction (tx ${row.txHash}). Nothing was sent; grants carry on.`).catch(() => {});
      return;
    }
    await replaceStuck(tx, row, deps, now);
  }).catch((e) => console.error("[gas-grant] could not settle a stuck transfer", (e as Error).message));
}

/** For the admin page: how many grants went out, and how many are left in the wallet. */
export async function grantSummary(db: Db, chain: Pick<GrantChain, "getBalance">, gasWallet: Address | null, now = new Date()) {
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const all = await db.select({ status: gasGrants.status, createdAt: gasGrants.createdAt, reason: gasGrants.reason, amountWei: gasGrants.amountWei }).from(gasGrants);
  const rows = all.filter((r) => r.reason === "hackathon_vote");
  const deploys = all.filter((r) => r.reason === "deploy");
  const balance = gasWallet ? await chain.getBalance(gasWallet).catch(() => null) : null;
  return {
    enabled: (await grantsEnabled(db)) && gasWallet !== null,
    gasWallet,
    balanceWei: balance,
    total: rows.filter((r) => r.status === "confirmed").length,
    today: rows.filter((r) => r.createdAt >= dayStart).length,
    needsReview: all.filter((r) => r.status === "needs_review").length,
    deploy: {
      total: deploys.filter((r) => r.status === "confirmed").length,
      today: deploys.filter((r) => r.createdAt >= dayStart).length,
      todayWei: deploys.filter((r) => r.createdAt >= dayStart).reduce((n, r) => n + BigInt(r.amountWei ?? "0"), BigInt(0)),
    },
  };
}
