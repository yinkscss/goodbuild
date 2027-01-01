import { eq, lte, sql } from "drizzle-orm";
import { formatEther, parseEther, type Address } from "viem";

import type { Db } from "@/server/db/client";
import { walletAlerts } from "@/server/db/settings-schema";

/**
 * Low-balance alerts for the two wallets GoodBuild pays from (D209): the gas wallet (CELO for network fees) and the
 * rewards wallet (G$ for the 28-day build, and CELO for its own fees). The owner gets one Telegram message per wallet
 * per 6 hours while it stays low. Checked after each grant or payout from a balance the caller already has or can
 * read cheaply, never on a timer.
 */

type Env = Record<string, string | undefined>;
export const ALERT_EVERY_MS = 6 * 3_600_000;
/** `gas_morning` is the daily "enough for today?" check (D285), kept apart so it never silences a wallet that then runs low. */
export type WalletName = "gas" | "gas_morning" | "level5_settings" | "rewards" | "ai_credits";
/** Sends one message. A `false` (what `sendTelegram` returns when it could not deliver) or a throw counts as not sent. */
export type SendAlert = (text: string) => Promise<boolean | void>;

const num = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return v !== undefined && v.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : fallback;
};

export const gasLowWei = (env: Env = process.env) => parseEther(String(num(env.GAS_WALLET_LOW_CELO, 2)));
export const rewardsLowCeloWei = () => parseEther("1");
export const rewardsLowGdWei = (env: Env = process.env) => parseEther(String(Math.floor(num(env.REWARDS_LOW_GD, 100_000))));

/**
 * Take the right to send an alert for this wallet: true for the first caller since `ALERT_EVERY_MS`, false for anyone
 * else. One statement, so two payouts racing on the same low balance send one message.
 */
export async function takeAlertSlot(db: Db, wallet: WalletName, now = new Date()): Promise<boolean> {
  const cutoff = new Date(now.getTime() - ALERT_EVERY_MS);
  const rows = await db
    .insert(walletAlerts)
    .values({ wallet, lastAlertAt: now })
    .onConflictDoUpdate({ target: walletAlerts.wallet, set: { lastAlertAt: now }, setWhere: lte(walletAlerts.lastAlertAt, cutoff) })
    .returning({ wallet: walletAlerts.wallet });
  return rows.length > 0;
}

const celo = (wei: bigint) => `${Number(Number(formatEther(wei)).toFixed(2))} CELO`;
const gd = (wei: bigint) => `${Math.floor(Number(formatEther(wei))).toLocaleString("en-US")} G$`;

export function gasLowMessage(address: Address, celoWei: bigint) {
  return `GoodBuild: gas wallet low — ${celo(celoWei)} left. Top up ${address}.`;
}

export function rewardsLowMessage(address: Address, b: { celoWei: bigint; gdWei: bigint }, env: Env = process.env) {
  const what = [b.gdWei < rewardsLowGdWei(env) && gd(b.gdWei), b.celoWei < rewardsLowCeloWei() && celo(b.celoWei)].filter(Boolean).join(" and ");
  return `GoodBuild: rewards wallet low — ${what} left. Top up ${address}.`;
}

/**
 * Alert the owner if the wallet is below its line, at most once per 6 hours. Never throws: an alert is never a reason
 * for a grant or payout to fail. Returns whether a message was sent.
 */
export async function alertWalletLow(db: Db, input: { wallet: WalletName; low: boolean; message: string | (() => Promise<string>); send: SendAlert; now?: Date }): Promise<boolean> {
  if (!input.low) return false;
  try {
    if (!(await takeAlertSlot(db, input.wallet, input.now))) return false;
    let sent = false;
    try {
      sent = (await input.send(typeof input.message === "string" ? input.message : await input.message())) !== false;
    } catch (error) {
      console.error(`[alerts] ${input.wallet} wallet alert failed:`, error);
    }
    // Not delivered: hand the slot back so the next check tries again instead of waiting 6 hours.
    if (!sent) await db.update(walletAlerts).set({ lastAlertAt: new Date(0) }).where(eq(walletAlerts.wallet, input.wallet));
    return sent;
  } catch (error) {
    console.error("[alerts] low-balance check failed:", error);
    return false;
  }
}

/** `advice` adds how much to top up (D285). It is only worked out when a message really goes out. */
export const checkGasWallet = (db: Db, address: Address, balanceWei: bigint, send: SendAlert, env: Env = process.env, now?: Date, advice?: () => Promise<string>) =>
  alertWalletLow(db, { wallet: "gas", low: balanceWei < gasLowWei(env), message: async () => gasLowMessage(address, balanceWei) + ((await advice?.()) ?? ""), send, now });

export const checkRewardsWallet = (db: Db, address: Address, b: { celoWei: bigint; gdWei: bigint }, send: SendAlert, env: Env = process.env, now?: Date) =>
  alertWalletLow(db, { wallet: "rewards", low: b.gdWei < rewardsLowGdWei(env) || b.celoWei < rewardsLowCeloWei(), message: rewardsLowMessage(address, b, env), send, now });

/** The AI credits bought with G$ (D281). Builds don't stop when they run out, they go back to DeepSeek, so this is a reminder. */
export const checkAiCredits = (db: Db, availableUsd: number, lineUsd: number, send: SendAlert, now?: Date) =>
  alertWalletLow(db, { wallet: "ai_credits", low: availableUsd < lineUsd, message: `GoodBuild: AI credits are low, $${availableUsd.toFixed(2)} left. Add more with G$ at /hackathon/admin/ai-credits. Builds use DeepSeek when they run out.`, send, now });
