import "server-only";
import { getAddress, type Address } from "viem";
import { GOODBUILDIT_RECIPIENT } from "@/lib/flowstate/config";

/** The vote that moves a whole ballot: the 28-day build's (D208) and every one-tap vote (D262). Planning only. */

export interface Allocation {
  recipient: Address;
  amount: bigint;
}

const lc = (a: string) => a.toLowerCase();

export interface ReallocationInput {
  /** All the wallet's points. */
  power: bigint;
  current: Allocation[];
  /** Null when GoodCash is unset, or not an active recipient in the council. Then everything goes to GoodBuildIt. */
  goodcash: Address | null;
  /** The council's spread limit; 0 means none. */
  maxSpread: number;
}

export interface Reallocation {
  /** Every recipient's amount after the vote: GoodBuildIt, GoodCash, then the others at zero. */
  target: Allocation[];
  /** The `vote()` entries, only those that change. Decreases first, so the running total never goes over the power. */
  votes: Allocation[];
  /** The ballot already matches: nothing to sign. */
  unchanged: boolean;
}

/** All points to GoodBuildIt (D235), or half each with GoodCash when the split is on, and every other allocation to zero. */
export function planReallocation(input: ReallocationInput): Reallocation {
  const { power, goodcash } = input;
  const gbi = lc(GOODBUILDIT_RECIPIENT);
  const split = Boolean(goodcash) && lc(goodcash as string) !== gbi && power >= BigInt(2) && (input.maxSpread === 0 || input.maxSpread >= 2);
  const cash = split ? power / BigInt(2) : BigInt(0);
  const target: Allocation[] = [{ recipient: GOODBUILDIT_RECIPIENT as Address, amount: power - cash }];
  if (split) target.push({ recipient: lc(goodcash as string) as Address, amount: cash });
  const now = new Map<string, bigint>();
  for (const c of input.current) now.set(lc(c.recipient), (now.get(lc(c.recipient)) ?? BigInt(0)) + c.amount);
  for (const [recipient, amount] of now) {
    if (amount > BigInt(0) && !target.some((t) => lc(t.recipient) === recipient)) target.push({ recipient: getAddress(recipient), amount: BigInt(0) });
  }
  const before = (t: Allocation) => now.get(lc(t.recipient)) ?? BigInt(0);
  const changes = target.filter((t) => before(t) !== t.amount);
  const votes = [...changes.filter((t) => t.amount < before(t)), ...changes.filter((t) => t.amount > before(t))];
  return { target, votes, unchanged: votes.length === 0 };
}
