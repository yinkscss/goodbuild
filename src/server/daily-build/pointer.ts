import { concat, encodeFunctionData, getAddress, keccak256, parseAbi, size, toHex, zeroAddress, type Address, type Hex } from "viem";

import { STUDIO_BUILDS } from "@/server/agent/daily-builds/studio";
import type { DailyBuild } from "@/server/agent/daily-builds/types";

import masterList from "./masters.json";
import { contractHash } from "./source";

/**
 * Pointer apps (D252). A daily app day used to put the whole product contract on Celo for every person (about 1.8M gas,
 * 0.36 CELO). Now GoodBuild puts each product on Celo once, as a shared master copy, and a person's app day creates a
 * tiny pointer to it (the standard 45-byte EIP-1167 minimal proxy), set up with the person's own details in the same
 * transaction. GoodBuildDaily doesn't change: `complete` still deploys the creation code it is given with CREATE2.
 *
 * The creation code below runs once, while the pointer is being created:
 * 1. stop if the master has no code (a call to an empty address would "succeed" and leave a dead app);
 * 2. DELEGATECALL the master's setup function with the person's details, so they are written into the pointer's own
 *    storage (the setup function refuses to run anywhere but in a contract still being created);
 * 3. pass on the setup's error if it failed, otherwise return the 45-byte pointer as the contract's code.
 */

const RUNTIME_HEAD = "0x363d3d373d3d3d363d73";
const RUNTIME_TAIL = "0x5af43d82803e903d91602b57fd5bf3";

/** The 45-byte EIP-1167 code of a pointer to `master`, as explorers and Sourcify recognise it. */
export function pointerRuntime(master: Address): Hex {
  return concat([RUNTIME_HEAD, getAddress(master).toLowerCase() as Hex, RUNTIME_TAIL]);
}

/** True when `code` is exactly a pointer to `master`. */
export function isPointerTo(code: Hex | undefined | null, master: Address): boolean {
  return Boolean(code) && code!.toLowerCase() === pointerRuntime(master).toLowerCase();
}

/** The master a pointer's code points to, or null if the code isn't a pointer. */
export function pointerTarget(code: Hex | undefined | null): Address | null {
  const c = code?.toLowerCase() ?? "";
  if (c.length !== 2 + 45 * 2 || !c.startsWith(RUNTIME_HEAD) || !c.endsWith(RUNTIME_TAIL.slice(2))) return null;
  return getAddress(`0x${c.slice(RUNTIME_HEAD.length, RUNTIME_HEAD.length + 40)}`);
}

const u16 = (n: number) => toHex(n, { size: 2 });
/** Where a child's creation code is copied in memory, past the setup data. */
const CHILD_MEMORY = 0x400;
/** Creation code of a pointer that runs no setup: the standard EIP-1167 prefix, then the 45-byte pointer. */
const childInit = (template: Address) => concat(["0x3d602d80600a3d3981f3", pointerRuntime(template)]);

/** A contract the pointer's creation code makes first, as a fresh pointer to `template`, and passes to the setup call as argument `arg`. */
export interface PointerChild {
  template: Address;
  /** The setup call's argument (0-based, a static `address`) that receives the new child's address. */
  arg: number;
}

/**
 * Creation code that sets up a pointer to `master` with `setupData` (the master's setup call) and leaves the pointer.
 * `children` are made first, each a fresh pointer to its template, and their addresses written into the setup call:
 * product contracts may not create pointers themselves (no assembly, no proxy imports), so their setup only checks
 * that what it is handed is a new pointer to the template it expects.
 */
export function pointerCreationCode(master: Address, setupData: Hex, children: PointerChild[] = []): Hex {
  const m = getAddress(master).toLowerCase() as Hex;
  const len = size(setupData);
  if (len > CHILD_MEMORY) throw new Error("setup data too long");
  const n = children.length;
  const prefixSize = 97 + 27 * n;
  const fail = 86 + 27 * n;
  const runtimeAt = prefixSize;
  const childAt = (k: number) => runtimeAt + 45 + 55 * k;
  const dataAt = runtimeAt + 45 + 55 * n;
  const prefix = concat([
    "0x73", m, "0x3b15", "0x61", u16(fail), "0x57", // EXTCODESIZE(master) == 0 -> fail
    "0x61", u16(len), "0x61", u16(dataAt), "0x600039", // CODECOPY(0, data, len)
    ...children.flatMap((c, k) => {
      const at = 4 + 32 * c.arg;
      if (at + 32 > len) throw new Error("child argument outside the setup data");
      return [
        "0x6037", "0x61", u16(childAt(k)), "0x61", u16(CHILD_MEMORY), "0x39", // CODECOPY(0x400, child k, 55)
        "0x6037", "0x61", u16(CHILD_MEMORY), "0x6000f0", // CREATE(0, 0x400, 55)
        "0x8015", "0x61", u16(fail), "0x57", // created nothing -> fail
        "0x61", u16(at), "0x52", // MSTORE(argument k, address)
      ] as Hex[];
    }),
    "0x60006000", "0x61", u16(len), "0x6000", "0x73", m, "0x5af4", // DELEGATECALL(gas, master, 0, len, 0, 0)
    "0x15", "0x61", u16(fail), "0x57", // failed -> fail
    "0x602d", "0x61", u16(runtimeAt), "0x600039", "0x602d6000f3", // CODECOPY(0, pointer, 45); RETURN(0, 45)
    "0x5b3d600060003e3d6000fd", // fail: JUMPDEST; RETURNDATACOPY(0, 0, size); REVERT(0, size)
  ]);
  if (size(prefix) !== prefixSize) throw new Error(`pointer prefix is ${size(prefix)} bytes, expected ${prefixSize}`);
  return concat([prefix, pointerRuntime(master), ...children.map((c) => childInit(c.template)), setupData]);
}

/**
 * The most gas a pointer app day takes, for the fee top-up when the exact estimate isn't available (MiniPay, or a slow
 * node). Measured in the local EVM through GoodBuildDaily (pointer.test.ts): 280,692 to 302,946; this adds about 9%.
 */
export const POINTER_DAY_GAS = 330_000;

// ---------------------------------------------------------------- which products have a master, and how a pointer is set up

/** A product's shared master on one chain: where it is, and the hash of the template contracts it was compiled from. */
export interface MasterEntry {
  address: Address;
  /** `contractHash` of the product's template files (assembleProduct) when the master was deployed. */
  contractHash: string;
  /** The owner's deploy transaction, for the record. */
  txHash?: Hex;
  /** The templates the master made for each pointer's children, as its public getters return them (e.g. potTemplate). */
  children?: Record<string, Address>;
}

export type Masters = Record<string, Record<string, MasterEntry>>;

/** The masters on Celo, as the owner's deploy script recorded them. Empty until the owner puts them on mainnet. */
export const MASTERS: Masters = masterList as Masters;

const POOLED_SETUP = parseAbi(["function setUp(address publisher_, address pot_)"]);

/** How a product's pointer is set up: the master's setup call for this wallet, and the children it is handed. */
export interface PointerSetup {
  data: (wallet: Address) => Hex;
  /** Contracts each pointer gets its own fresh copy of: the template's name in the master's entry, and the setup argument it fills. */
  children: Array<{ template: string; arg: number }>;
}

/** The pooled apps (tip jar, savings circle, crowdfund, bounty board): the publisher, and their own pot. */
const pooled: PointerSetup = {
  data: (wallet) => encodeFunctionData({ abi: POOLED_SETUP, functionName: "setUp", args: [wallet, zeroAddress] }),
  children: [{ template: "potTemplate", arg: 1 }],
};

const PLAIN_SETUP = parseAbi(["function setUp(address publisher_)"]);

/** The quest apps (D265): one contract with no pot of its own, set up with the publisher only. */
const plain: PointerSetup = {
  data: (wallet) => encodeFunctionData({ abi: PLAIN_SETUP, functionName: "setUp", args: [wallet] }),
  children: [],
};

/** Only products listed here can be pointers; every other one deploys in full. */
export const POINTER_SETUP: Record<string, PointerSetup> = {
  ...Object.fromEntries(STUDIO_BUILDS.map((b) => [b.id, plain])),
  "tip-jar": pooled,
  "savings-circle": pooled,
  crowdfund: pooled,
  "bounty-board": pooled,
};

/** The hash a master must have been compiled from for today's template of `build`. */
export function templateHash(templateFiles: Record<string, string>): string {
  return contractHash(templateFiles);
}

/** The usable master for a product on a chain, or null: listed, set up as a pointer product, and compiled from today's template. */
export function masterFor(build: Pick<DailyBuild, "id">, chainId: number, templateFiles: Record<string, string>, masters: Masters = MASTERS): MasterEntry | null {
  const entry = masters[String(chainId)]?.[build.id];
  if (!entry || !POINTER_SETUP[build.id]) return null;
  if (entry.contractHash !== templateHash(templateFiles)) return null;
  if (POINTER_SETUP[build.id].children.some((c) => !entry.children?.[c.template])) return null;
  return { ...entry, address: getAddress(entry.address) };
}

/** The creation code of `wallet`'s pointer to this product's master. */
export function pointerDayCode(buildId: string, master: MasterEntry, wallet: Address): Hex {
  const setup = POINTER_SETUP[buildId];
  return pointerCreationCode(master.address, setup.data(wallet), setup.children.map((c) => ({ template: getAddress(master.children![c.template]), arg: c.arg })));
}

/** keccak256 of a pointer's code: what `getCode` must hash to at a pointer's address. */
export const pointerCodeHash = (master: Address) => keccak256(pointerRuntime(master));
