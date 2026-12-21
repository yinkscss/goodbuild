import "server-only";

import { eq } from "drizzle-orm";

import type { Db } from "@/server/db/client";
import { deployments, type Deployment } from "@/server/db/deploy-schema";
import { PROXY_IDENTIFIER } from "./compile";
import { verifyOnCeloscan } from "./celoscan";

/** Sourcify's public server. It lists both Celo chains as supported (checked 5 Nov 2026). */
export const SOURCIFY_URL = process.env.SOURCIFY_URL ?? "https://sourcify.dev/server";

type Fetch = typeof fetch;

export interface VerifyOutcome {
  status: "verified" | "pending" | "failed" | "unsupported";
  detail: string;
}

/** Fully qualified name of the deployed contract inside the standard JSON input. */
function identifier(d: Pick<Deployment, "stdJsonInput" | "contractName">): string | null {
  const sources = (d.stdJsonInput as { sources?: Record<string, { content?: string }> } | null)?.sources ?? {};
  const named = Object.keys(sources).find((p) => p === `contracts/${d.contractName}.sol`);
  // A contract in a file of another name (a 28-day product can declare two contracts in one file): the file that declares it.
  const declares = new RegExp(`\\b(?:abstract\\s+)?contract\\s+${d.contractName.replace(/[^\w$]/g, "")}\\b`);
  const file = named ?? Object.keys(sources).find((p) => p.startsWith("contracts/") && !p.endsWith(".t.sol") && declares.test(sources[p]?.content ?? ""));
  return file ? `${file}:${d.contractName}` : null;
}

export interface VerifyOptions {
  pollMs?: number;
  polls?: number;
  identifier?: string;
  /**
   * How many times to submit again when Sourcify can't fetch the bytecode yet. Its node can lag
   * behind a just-mined block (the Celo Sepolia live test, 6 Nov 2026). Default 0: the manual
   * verify route is itself the later retry, and has 60 seconds for two contracts.
   */
  bytecodeRetries?: number;
  /** Wait before each new submission. */
  retryMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

/** Sourcify's answer when its own RPC doesn't have the contract yet. That's a "not yet", not a mismatch. */
const NOT_YET = /cannot[\s_-]*fetch[\s_-]*bytecode/i;
const notYet = (e: { customCode?: string; message?: string } | undefined) => Boolean(e && (NOT_YET.test(e.customCode ?? "") || NOT_YET.test(e.message ?? "")));
const NOT_YET_OUTCOME: VerifyOutcome = { status: "pending", detail: "Sourcify can't see the new contract yet. We'll try again." };

/**
 * Submit to Sourcify (D17: Sourcify first, Celoscan later) and wait briefly for the verdict.
 * A job that is still running returns "pending"; call again later. Sourcify forwards verified
 * contracts to Blockscout and Etherscan-style explorers on its own.
 */
export async function verifyOnSourcify(d: Pick<Deployment, "stdJsonInput" | "contractName" | "chainId" | "address" | "compilerVersion" | "txHash">, f: Fetch = fetch, opts: VerifyOptions = {}): Promise<VerifyOutcome> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const retries = opts.bytecodeRetries ?? 0;
  for (let attempt = 0; ; attempt++) {
    const out = await submitOnce(d, f, opts, sleep);
    if (out !== NOT_YET_OUTCOME || attempt >= retries) return out;
    await sleep(opts.retryMs ?? 5000);
  }
}

async function submitOnce(d: Parameters<typeof verifyOnSourcify>[0], f: Fetch, opts: VerifyOptions, sleep: (ms: number) => Promise<void>): Promise<VerifyOutcome> {
  const id = opts.identifier ?? identifier(d);
  if (!d.stdJsonInput || !id) return { status: "failed", detail: "The sources for this deployment weren't saved, so it can't be verified." };
  const pollMs = opts.pollMs ?? 1500;
  const polls = opts.polls ?? 8;

  let res: Response;
  try {
    res = await f(`${SOURCIFY_URL}/v2/verify/${d.chainId}/${d.address}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ stdJsonInput: d.stdJsonInput, compilerVersion: d.compilerVersion, contractIdentifier: id, creationTransactionHash: d.txHash }),
    });
  } catch {
    return { status: "pending", detail: "Sourcify couldn't be reached. We'll try again." };
  }
  if (res.status === 409) return { status: "verified", detail: "Already verified on Sourcify." };
  if (res.status === 429 || res.status >= 500) return { status: "pending", detail: "Sourcify is busy. We'll try again." };
  if (!res.ok) {
    const body = await errorBody(res);
    return notYet(body) ? NOT_YET_OUTCOME : { status: "failed", detail: body.message ?? body.customCode ?? `Sourcify answered ${res.status}.` };
  }
  const { verificationId } = (await res.json()) as { verificationId?: string };
  if (!verificationId) return { status: "failed", detail: "Sourcify didn't accept the request." };

  for (let i = 0; i < polls; i++) {
    await sleep(pollMs);
    let poll: Response;
    try {
      poll = await f(`${SOURCIFY_URL}/v2/verify/${verificationId}`);
    } catch {
      continue;
    }
    if (!poll.ok) continue;
    const body = (await poll.json()) as { isJobCompleted?: boolean; error?: { customCode?: string; message?: string }; contract?: { match?: string | null } };
    if (!body.isJobCompleted) continue;
    if (body.contract?.match) return { status: "verified", detail: body.contract.match === "exact_match" ? "Exact match on Sourcify." : "Match on Sourcify." };
    if (notYet(body.error)) return NOT_YET_OUTCOME;
    return { status: "failed", detail: body.error?.message ?? "Sourcify couldn't match the bytecode." };
  }
  return { status: "pending", detail: "Sourcify is still checking." };
}

async function errorBody(res: Response): Promise<{ message?: string; customCode?: string }> {
  try {
    return (await res.json()) as { message?: string; customCode?: string };
  } catch {
    return {};
  }
}

/**
 * A contract behind a proxy is two contracts to verify (D33): the current code, from its own creation
 * transaction, and OpenZeppelin's proxy at the address people use. Worst result wins, because a green
 * chip should mean someone can read what the address runs. The stored standard JSON holds both.
 */
export async function verifyProxied(d: Deployment, f: Fetch = fetch, opts: Omit<VerifyOptions, "identifier"> = {}): Promise<VerifyOutcome> {
  const code = await verifyOnSourcify({ ...d, address: d.proxy!.implementation, txHash: d.proxy!.implementationTx }, f, opts);
  const proxy = await verifyOnSourcify(d, f, { ...opts, identifier: PROXY_IDENTIFIER });
  const order: VerifyOutcome["status"][] = ["failed", "unsupported", "pending", "verified"];
  const worst = order.indexOf(code.status) <= order.indexOf(proxy.status) ? code : proxy;
  return { status: worst.status, detail: worst.status === "verified" ? "The code and its proxy both match on Sourcify." : `${worst === code ? "The code" : "The proxy"}: ${worst.detail}` };
}

/**
 * The first check, run just after a deploy is recorded. It waits for Sourcify to see the new
 * contract: up to about 45 seconds more per contract, which only the background check can afford.
 */
export const AFTER_DEPLOY: VerifyOptions = { bytecodeRetries: 3, retryMs: 10_000 };

/** Masters already seen verified on Sourcify, so a busy day asks Sourcify about each master once. */
const verifiedMasters = new Set<string>();

/** Whether Sourcify holds a match (exact or partial) for the contract at `address`. Never throws: unknown counts as no. */
export async function sourcifyHasMatch(chainId: number, address: string, f: Fetch = fetch): Promise<boolean> {
  const key = `${chainId}:${address.toLowerCase()}`;
  if (verifiedMasters.has(key)) return true;
  try {
    const res = await f(`${SOURCIFY_URL}/v2/contract/${chainId}/${address}`, { headers: { accept: "application/json" } });
    if (!res.ok) return false;
    const body = (await res.json()) as { match?: string | null };
    const ok = body.match === "exact_match" || body.match === "match";
    if (ok) verifiedMasters.add(key);
    return ok;
  } catch {
    return false;
  }
}

/** Reads a contract's code. Only pointer rows need it. */
export type CodeReader = (chainId: number, address: string) => Promise<string | undefined>;

const readCode: CodeReader = async (chainId, address) => {
  const { publicClientFor } = await import("./service");
  return publicClientFor(chainId).getCode({ address: address as `0x${string}` });
};

/**
 * A 28-day app that is a pointer to GoodBuild's shared master copy (D252). A pointer is the standard 45-byte EIP-1167
 * proxy, with no source of its own: what it runs is the master's code. So it counts as source-checked when its code on
 * the chain is exactly a pointer to the master recorded on its row, and the master itself is verified on Sourcify.
 * Nothing is submitted for the pointer.
 */
export async function verifyPointer(d: Pick<Deployment, "chainId" | "address" | "master">, f: Fetch = fetch, code: CodeReader = readCode): Promise<VerifyOutcome> {
  const master = d.master!;
  const runtime = await code(d.chainId, d.address).catch(() => undefined);
  if (!runtime || runtime === "0x") return { status: "pending", detail: "The app isn't readable on Celo yet. We'll try again." };
  const expected = `0x363d3d373d3d3d363d73${master.toLowerCase().replace(/^0x/, "")}5af43d82803e903d91602b57fd5bf3`;
  if (runtime.toLowerCase() !== expected) return { status: "failed", detail: "This app's code isn't a pointer to GoodBuild's shared copy." };
  if (!(await sourcifyHasMatch(d.chainId, master, f))) return { status: "pending", detail: "GoodBuild's shared copy isn't verified on Sourcify yet. We'll try again." };
  return { status: "verified", detail: `A pointer to GoodBuild's shared copy ${master}, whose source is verified on Sourcify.` };
}

/** Run verification for a stored deployment and save the result. */
export async function verifyDeployment(db: Db, d: Deployment, f: Fetch = fetch, opts: Omit<VerifyOptions, "identifier"> & { code?: CodeReader } = {}): Promise<Deployment> {
  const out = d.master ? await verifyPointer(d, f, opts.code) : d.proxy ? await verifyProxied(d, f, opts) : await verifyOnSourcify(d, f, opts);
  // Celoscan (D156, mainnet only) is extra: it never changes the Sourcify status, only the note under it. Not for a pointer.
  const scan = d.master ? null : await verifyOnCeloscan(d, f, { polls: 2 }).catch(() => null);
  const detail = scan && scan.status !== "skipped" ? `${out.detail} ${scan.detail}` : out.detail;
  const [row] = await db
    .update(deployments)
    .set({
      verifyStatus: out.status,
      verifyProvider: "sourcify",
      verifyDetail: detail,
      verifiedAt: out.status === "verified" ? new Date() : null,
    })
    .where(eq(deployments.id, d.id))
    .returning();
  return row;
}
