import "server-only";

import { randomUUID } from "node:crypto";

import { and, desc, eq } from "drizzle-orm";
import { createPublicClient, erc20Abi, getAddress, http, type Abi, type Address, type Hex, type PublicClient } from "viem";
import { celo, celoSepolia } from "viem/chains";

import { goodDollarAddress, isTestGoodDollar } from "@/config/gooddollar";
import { chainLabel } from "@/lib/deploy/explorer";
import { MANIFEST_PATH, parseManifest, planManifest, referencesIn, type ArgValue } from "@/lib/deploy/manifest";
import type { ProxyInfo, UpgradeableStep } from "@/lib/deploy/upgradeable";
import { loadFiles } from "@/server/agent/store";
import { PLATFORM_DIR } from "@/server/agent/template";
import type { Db } from "@/server/db/client";
import { savedContractReview } from "@/server/agent/contract-review";
import { custodyText } from "@/server/agent/custody";
import { deployReviews, deployments, type Deployment } from "@/server/db/deploy-schema";
import { messages, projectFiles, projects } from "@/server/db/schema";
import { allowsMainnet, getMainnetMode } from "@/server/settings/mainnet-access";
import { withCurrentAddresses } from "./addresses";
import { compileForDeploy, type DeployCompile, type EvmVersion } from "./compile";
import { DeployError } from "./deploy-error";
import { enqueueDeployment } from "@/server/registry/outbox";
import { matchesShippedSource } from "@/server/daily-build/shipped";
import { exploitGate, moneyProblems, type GateResult } from "./exploit-gate";
import {
  adoptUnchanged,
  assertUpgradeableChain,
  buildProblems,
  existingUpgrade,
  isUpgradeableProject,
  latestProxyRows,
  planProxyUpgrade,
  readAuthority,
  minedTx,
  readProxy,
  recordProxyCreation,
  recordUpgrade,
  refusalError,
  type ChainWait,
  type UpgradeRefusal,
} from "./upgradeable";

export { DeployError, type DeployErrorCode } from "./deploy-error";

export interface DeployStepPlan {
  name: string;
  file: string;
  abi: Abi;
  bytecode: Hex;
  deployedBytecode: Hex;
  bytecodeBytes: number;
  /** Constructor arguments by parameter name, references still unresolved. */
  args: Record<string, ArgValue>;
  dependsOn: string[];
  /** Behind a proxy (D33): a first deploy or a live proxy getting new code. */
  upgradeable?: UpgradeableStep;
}

export interface DeployPlan {
  runId: string;
  projectId: string;
  version: number;
  chainId: number;
  evmVersion: EvmVersion;
  compilerVersion: string;
  openZeppelin: string;
  sourceHash: Hex;
  /** G$ for this chain, or null when there isn't one yet (test G$ not deployed). */
  gooddollar: Address | null;
  isTestGooddollar: boolean;
  /** Everything GoodBuild generates is unaudited (CONTRACTS_AND_DEPLOYMENT.md §2). */
  unaudited: true;
  steps: DeployStepPlan[];
  /** Steps already deployed from this exact source on this chain, so a retry resumes. */
  alreadyDeployed: Record<string, Address>;
  /** Live contracts this deploy leaves behind. They keep their funds and history. */
  replaces: ReplacedContract[];
  /** This project opted in to upgradeable contracts (D33). */
  upgradeable: boolean;
  /** Live proxies that get new code at the same address. They aren't replaced: nothing is left behind. */
  upgrades: Array<{ name: string; address: Address }>;
  /** Live proxies by contract name, with who can still change each one (read from the chain). */
  proxies: Record<string, ProxyInfo>;
}

export interface ReplacedContract {
  name: string;
  address: Address;
  /** G$ the old contract holds, in wei as a string, or null if there's no G$ here or the read failed. */
  gdBalance: string | null;
}

/** A chain GoodBuild deploys to. This is the only chain rule on the record path (see assertMainnetAccess). */
export function assertChain(chainId: number) {
  if (chainId !== celo.id && chainId !== celoSepolia.id) throw new DeployError("unsupported_chain", "GoodBuild deploys to Celo Sepolia or Celo.");
}

/**
 * The mainnet switch (D50), asked at PREPARE only. It is read from the database on this call and
 * decided by the signed-in wallet, never by anything the request says. Recording a deploy that is
 * already on-chain must not call this: a transaction that was signed and sent has to be saved
 * whatever the switch says now.
 */
export async function assertMainnetAccess(db: Db, chainId: number, wallet: string | null | undefined) {
  if (chainId !== celo.id) return;
  const mode = await getMainnetMode(db);
  if (allowsMainnet(mode, wallet)) return;
  throw new DeployError(
    "mainnet_disabled",
    mode === "admins"
      ? "Celo mainnet is only open to the GoodBuild team for now. You can deploy to Celo Sepolia, and nothing you've already deployed is affected."
      : "Celo mainnet deploys are switched off right now. You can deploy to Celo Sepolia, and nothing you've already deployed is affected.",
  );
}

/**
 * Compile the saved project, validate its deploy manifest, and return the ordered plan the browser
 * walks through (one wallet signature per contract). The browser fills references as it goes.
 */
export async function prepareDeploy(
  db: Db,
  input: {
    projectId: string;
    chainId: number;
    evmVersion?: EvmVersion;
    /** The session wallet: it must hold a proxy's upgrade authority. */
    wallet?: string;
    /** After a refused upgrade: deploy what changed as new contracts at new addresses instead. */
    fresh?: boolean;
    /** The owner confirmed they reviewed a money-holding contract GoodBuild's tests weren't written for (GB-02). */
    ownerReviewed?: boolean;
  },
  deps: { compile?: typeof compileForDeploy; client?: Pick<PublicClient, "readContract" | "getStorageAt">; exploitGate?: typeof exploitGate } = {},
): Promise<DeployPlan> {
  assertChain(input.chainId);
  await assertMainnetAccess(db, input.chainId, input.wallet);
  // Keyed on the chain this request names, not only the project's: this is the rule at the server.
  const upgradeable = await isUpgradeableProject(db, input.projectId);
  if (upgradeable) assertUpgradeableChain(input.chainId);
  const files = await loadFiles(db, input.projectId);
  let review: { exploitTests: GateResult["exploitTests"]; custody: string[]; ownerReviewed: boolean } | null = null;
  if (input.chainId === celo.id) {
    const gate = await (deps.exploitGate ?? exploitGate)(files);
    if (gate.unsafe) throw new DeployError("money_at_risk", MONEY_AT_RISK, gate.problems);
    if (gate.ownTests) throw new DeployError("tests_failed", "This contract's own tests don't all pass, so something in it doesn't work as planned yet. Ask the builder to fix it before it goes to Celo.", gate.problems);
    if (gate.problems.length) throw new DeployError("exploit_tests_failed", "This contract holds other people's money, and its exploit tests haven't all run and passed yet. Ask the builder to fix them before it goes to Celo. Passing them still isn't an audit.", gate.problems);
    // GB-02: money-holding code outside the vault/DAO shapes the named attack tests were written for.
    // Its two general exploit tests passed, but nobody has checked its design, so the owner must say they reviewed it.
    // D206: GoodBuild's own daily products waive only this review, and only while every file under contracts/ is exactly
    // what the server shipped for this project. The compile, guardrails, manifest and exploit tests still run.
    const unknownShape = gate.custody.length > 0 && !gate.knownShape;
    const shipped = unknownShape ? await matchesShippedSource(db, input.projectId, files) : false;
    // D270: a contract that names another blockchain can't keep that promise by itself, whatever its functions are called.
    const chains = gate.otherChains ?? [];
    const promises = chains.length > 0 && !(await matchesShippedSource(db, input.projectId, files));
    // D284: the second reader reported a way to lose money in exactly these contracts, and it is still open.
    const open = (await savedContractReview(db, input.projectId, files)) ?? [];
    const needsReview = (unknownShape && !shipped) || promises || open.length > 0;
    if (open.length && !input.ownerReviewed) throw new DeployError("open_findings", OPEN_FINDINGS, open);
    if (needsReview && !input.ownerReviewed) throw new DeployError("needs_owner_review", promises ? otherChainReview(chains) : OWNER_REVIEW, gate.custody.map(custodyText).slice(0, 12));
    review = { exploitTests: gate.exploitTests, custody: gate.custody.map(custodyText), ownerReviewed: needsReview };
  }
  const [project] = await db.select({ version: projects.currentVersion }).from(projects).where(eq(projects.id, input.projectId)).limit(1);

  const manifestSource = files[MANIFEST_PATH];
  if (!manifestSource) {
    throw new DeployError("manifest_missing", `This project has no deploy manifest (${MANIFEST_PATH}) yet. Ask the builder to add one.`);
  }
  const parsed = parseManifest(manifestSource);
  if (!parsed.ok) throw new DeployError("manifest_invalid", "The deploy manifest has problems.", parsed.issues.map((i) => i.message));

  const compiled = await (deps.compile ?? compileForDeploy)(files, input.evmVersion ?? "cancun", undefined, { upgradeable });
  if (!compiled.ok) throw new DeployError("compile_failed", "The contracts didn't compile.", compiled.errors.slice(0, 8));
  if (review) {
    // The record step requires this row for the exact source (GB-02).
    const values = { projectId: input.projectId, chainId: input.chainId, sourceHash: compiled.sourceHash, wallet: input.wallet?.toLowerCase() ?? null, exploitTests: review.exploitTests, custody: review.custody, ownerReviewedAt: review.ownerReviewed ? new Date() : null };
    await db
      .insert(deployReviews)
      .values(values)
      .onConflictDoUpdate({ target: [deployReviews.projectId, deployReviews.chainId, deployReviews.sourceHash], set: { ...values, updatedAt: new Date() } });
  }

  const plan = planManifest(parsed.manifest, compiled.artifacts.map((a) => ({ name: a.name, abi: a.abi })), { upgradeable });
  if (!plan.ok) {
    if (upgradeable) throw new DeployError("upgradeable_not_ready", NOT_READY, plan.issues.map((i) => i.message));
    throw new DeployError("manifest_invalid", "The deploy manifest has problems.", plan.issues.map((i) => i.message));
  }
  if (compiled.upgradeable) {
    const problems = buildProblems(compiled.upgradeable, plan.steps.map((s) => s.name));
    if (problems.length) throw new DeployError("upgradeable_not_ready", NOT_READY, problems.slice(0, 12));
  }

  const gooddollar = goodDollarAddress(input.chainId);
  const usesGd = plan.steps.some((s) => Object.values(s.args).some((v) => referencesIn(v).some((r) => r.ref?.kind === "gooddollar")));
  if (usesGd && !gooddollar) {
    throw new DeployError("gooddollar_missing", "There's no test G$ on Celo Sepolia yet. Deploy it first (pnpm deploy:test-gd) and set NEXT_PUBLIC_TEST_GD_ADDRESS.");
  }

  const byName = new Map(compiled.artifacts.map((a) => [a.name, a]));
  const rows = await db
    .select()
    .from(deployments)
    .where(and(eq(deployments.projectId, input.projectId), eq(deployments.chainId, input.chainId), eq(deployments.sourceHash, compiled.sourceHash)))
    .orderBy(desc(deployments.createdAt));
  const alreadyDeployed: Record<string, Address> = {};
  for (const r of rows) alreadyDeployed[r.contractName] ??= r.address as Address;

  const replaced = await db
    .select({ name: deployments.contractName, address: deployments.address })
    .from(deployments)
    .where(and(eq(deployments.projectId, input.projectId), eq(deployments.chainId, input.chainId)))
    .orderBy(desc(deployments.createdAt));
  const latest = new Map<string, Address>();
  for (const r of replaced) if (!latest.has(r.name)) latest.set(r.name, r.address as Address);

  const routes = compiled.upgradeable ? await routeProxies(db, input, compiled, plan.steps, alreadyDeployed, deps.client) : null;
  if (routes) Object.assign(alreadyDeployed, routes.unchanged);

  const replaces = await Promise.all(
    plan.steps
      .filter((s) => !alreadyDeployed[s.name] && latest.has(s.name) && !routes?.upgrades[s.name])
      .map(async (s): Promise<ReplacedContract> => {
        const address = latest.get(s.name)!;
        return { name: s.name, address, gdBalance: gooddollar ? await readGdBalance(deps.client ?? publicClientFor(input.chainId), gooddollar, address) : null };
      }),
  );

  const stepPlan = (s: (typeof plan.steps)[number]): UpgradeableStep | undefined => {
    if (!compiled.upgradeable) return undefined;
    const upgrade = routes?.upgrades[s.name];
    if (upgrade) return { kind: "upgrade", proxy: upgrade.address, admin: upgrade.admin };
    return { kind: "first", proxyAbi: compiled.upgradeable.proxy.abi, proxyBytecode: compiled.upgradeable.proxy.bytecode };
  };

  return {
    runId: randomUUID(),
    projectId: input.projectId,
    version: project?.version ?? 0,
    chainId: input.chainId,
    evmVersion: compiled.evmVersion,
    compilerVersion: compiled.compilerVersion,
    openZeppelin: compiled.openZeppelin,
    sourceHash: compiled.sourceHash,
    gooddollar,
    isTestGooddollar: isTestGoodDollar(input.chainId),
    unaudited: true,
    steps: plan.steps.map((s) => {
      const a = byName.get(s.name)!;
      return { name: s.name, file: a.file, abi: a.abi, bytecode: a.bytecode, deployedBytecode: a.deployedBytecode, bytecodeBytes: (a.bytecode.length - 2) / 2, args: s.args, dependsOn: s.dependsOn, upgradeable: stepPlan(s) };
    }),
    alreadyDeployed,
    replaces,
    upgradeable,
    upgrades: Object.values(routes?.upgrades ?? {}).map((u) => ({ name: u.name, address: u.address })),
    proxies: routes?.proxies ?? {},
  };
}

/** D284. Plain words for the owner; what was reported is in the details. */
const OPEN_FINDINGS =
  "GoodBuild's extra check reported a way this contract could lose people's money, and it hasn't been fixed. The report can be wrong, and it isn't an audit. Ask the builder to look at it before you put this on Celo.";

const OWNER_REVIEW =
  "This contract takes in other people's money in a way GoodBuild's vault and DAO tests weren't written for. Its general exploit tests passed, but that isn't an audit: nobody has checked its design. Review where the money goes in and out before you put it on Celo.";
/** D270. Shown to the owner, so plain words: the technical part is in the details, for the builder. */
const MONEY_AT_RISK =
  "GoodBuild found a way this contract could lose people's money or lock it in for good, so it can't go to Celo yet. Nothing was spent. Ask the builder to fix it, then deploy again.";
const otherChainReview = (chains: string[]) =>
  `This contract mentions ${chains.join(" and ")}. A contract on Celo can't see or move money on another blockchain, so that part only happens if you do it yourself, every time. People will be trusting you, not the contract. Say so clearly in your app, and only continue if you can do it.`;
const NOT_READY = "These contracts aren't ready to be upgradeable yet. Ask the builder to convert them, or turn upgrades off for this project.";

/**
 * For each contract with a live proxy: nothing changed, a safe upgrade, or a refusal. A refused
 * upgrade stops the whole plan unless the user chose a normal new deploy (`fresh`), and that choice
 * also covers anything built on what becomes a new address.
 */
async function routeProxies(
  db: Db,
  input: { projectId: string; chainId: number; wallet?: string; fresh?: boolean },
  compiled: DeployCompile,
  steps: Array<{ name: string; dependsOn: string[] }>,
  alreadyDeployed: Record<string, Address>,
  client: Pick<PublicClient, "readContract" | "getStorageAt"> = publicClientFor(input.chainId),
) {
  const proxyRows = await latestProxyRows(db, { id: input.projectId, chainId: input.chainId });
  const artifacts = new Map(compiled.artifacts.map((a) => [a.name, a]));
  const unchanged: Record<string, Address> = {};
  const upgrades: Record<string, { name: string; address: Address; admin: Address }> = {};
  const proxies: Record<string, ProxyInfo> = {};
  const refusals: UpgradeRefusal[] = [];

  for (const step of steps) {
    const row = proxyRows.get(step.name);
    if (!row?.proxy) continue;
    const artifact = artifacts.get(step.name)!;
    if (alreadyDeployed[step.name]) {
      const live = await readProxy(client, getAddress(row.address)).catch(() => null);
      if (live) proxies[step.name] = { address: getAddress(row.address), admin: live.admin, implementation: live.implementation, authority: await readAuthority(client, live.admin, input.wallet) };
      continue;
    }
    const outcome = await planProxyUpgrade(client, row, artifact, compiled.upgradeable!, input.wallet);
    if ("reason" in outcome) {
      if (!input.fresh) refusals.push(outcome);
      continue;
    }
    proxies[step.name] = outcome.info;
    if (outcome.kind === "unchanged") unchanged[step.name] = getAddress(row.address);
    else if (!input.fresh) upgrades[step.name] = { name: step.name, address: getAddress(row.address), admin: outcome.info.admin };
  }
  if (refusals.length) throw refusalError(refusals);

  // A contract is built with the addresses it depends on, so a dependency at a new address means it is new too.
  if (input.fresh) {
    for (const step of steps) {
      if (unchanged[step.name] && step.dependsOn.some((d) => !unchanged[d] && !alreadyDeployed[d])) delete unchanged[step.name];
    }
  }
  if (Object.keys(unchanged).length) await adoptUnchanged(db, compiled, { id: input.projectId, chainId: input.chainId }, Object.keys(unchanged));
  return { unchanged, upgrades, proxies };
}

/** A warning shouldn't block a deploy, so a failed read just means the balance isn't shown. */
async function readGdBalance(client: Pick<PublicClient, "readContract">, token: Address, holder: Address): Promise<string | null> {
  try {
    return String(await client.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [holder] }));
  } catch {
    return null;
  }
}

/** Public client for a Celo chain. RPC overridable with CELO_RPC_URL / CELO_SEPOLIA_RPC_URL. */
export function publicClientFor(chainId: number): PublicClient {
  const chain = chainId === celo.id ? celo : celoSepolia;
  const url = chainId === celo.id ? process.env.CELO_RPC_URL : process.env.CELO_SEPOLIA_RPC_URL;
  return createPublicClient({ chain, transport: http(url || undefined) }) as PublicClient;
}

export interface RecordInput {
  projectId: string;
  userId: string;
  /** The session wallet (lowercase). The transaction must come from it. */
  wallet: string;
  runId: string;
  chainId: number;
  contractName: string;
  txHash: Hex;
  sourceHash: Hex;
  evmVersion: EvmVersion;
  /** Behind a proxy (D33): what `txHash` is, and the transaction that deployed the new code. */
  proxied?: { kind: "proxy" | "upgrade"; implementationTxHash: Hex };
}

/**
 * Record a deployment, trusting only the chain: the address, sender and constructor arguments come
 * from the receipt and transaction, never from the browser (CONTRACTS_AND_DEPLOYMENT.md §3). The
 * creation input must start with the bytecode GoodBuild compiled for that contract.
 */
export async function recordDeployment(
  db: Db,
  input: RecordInput,
  deps: { client?: PublicClient; compile?: typeof compileForDeploy; wait?: ChainWait; exploitGate?: typeof exploitGate; moneyProblems?: typeof moneyProblems } = {},
): Promise<Deployment> {
  assertChain(input.chainId);
  const client = deps.client ?? publicClientFor(input.chainId);

  const existing = await db
    .select()
    .from(deployments)
    .where(and(eq(deployments.chainId, input.chainId), eq(deployments.txHash, input.txHash.toLowerCase())))
    .limit(1);
  if (existing[0]) {
    if (existing[0].userId !== input.userId || existing[0].projectId !== input.projectId) throw new DeployError("wrong_sender", "That transaction belongs to another project.");
    return existing[0]; // idempotent: a retried request returns the same row
  }

  const upgradeable = await isUpgradeableProject(db, input.projectId);
  if (upgradeable || input.proxied) {
    assertUpgradeableChain(input.chainId);
    if (!upgradeable) throw new DeployError("wrong_upgrade", "This project isn't upgradeable, so GoodBuild won't record a proxy for it.");
    if (!input.proxied) throw new DeployError("wrong_upgrade", "This project's contracts deploy behind a proxy. Start the deploy again.");
    const proxiedInput = { ...input, implementationTxHash: input.proxied.implementationTxHash };
    const retried = await existingUpgrade(db, input);
    if (retried) return retried;
    const row = input.proxied.kind === "upgrade" ? await recordUpgrade(db, proxiedInput, { client, compile: deps.compile, wait: deps.wait }) : await recordProxyCreation(db, proxiedInput, { client, compile: deps.compile, wait: deps.wait });
    await syncContractModules(db, input.projectId);
    await db.update(projects).set({ status: "deployed" }).where(eq(projects.id, input.projectId));
    return row;
  }

  const { receipt, tx } = await minedTx(client, input.txHash, deps.wait, "That deployment transaction failed on-chain.");
  if (tx.to !== null || !receipt.contractAddress) throw new DeployError("not_contract_creation", "That transaction didn't create a contract.");
  if (tx.from.toLowerCase() !== input.wallet.toLowerCase()) {
    throw new DeployError("wrong_sender", "That transaction wasn't sent by your signed-in wallet.");
  }

  const files = await loadFiles(db, input.projectId);
  const compiled = await (deps.compile ?? compileForDeploy)(files, input.evmVersion);
  if (!compiled.ok || compiled.sourceHash !== input.sourceHash) {
    throw new DeployError("source_changed", "The project's code changed since this deploy started. Start the deploy again.");
  }
  if (input.chainId === celo.id) {
    // GB-02: only code that went through GoodBuild's mainnet checks is recorded, so a contract compiled
    // and deployed around the gate can't be listed or published as this project's.
    const [reviewed] = await db
      .select({ id: deployReviews.id })
      .from(deployReviews)
      .where(and(eq(deployReviews.projectId, input.projectId), eq(deployReviews.chainId, input.chainId), eq(deployReviews.sourceHash, compiled.sourceHash)))
      .limit(1);
    // D270: a row from before these rules says nothing about them, so they are read again here.
    if (reviewed && !(await matchesShippedSource(db, input.projectId, files))) {
      const problems = await (deps.moneyProblems ?? moneyProblems)(files);
      if (problems.length) throw new DeployError("money_at_risk", MONEY_AT_RISK, problems);
    }
    if (!reviewed) {
      // No passed prepare for this code (prepared before GB-02 shipped, or deployed around GoodBuild):
      // run the gate now. It records only if the gate passes and nothing needs the owner's review.
      const gate = await (deps.exploitGate ?? exploitGate)(files);
      const unknownShape = gate.custody.length > 0 && !gate.knownShape;
      const needsReview = unknownShape || (gate.otherChains ?? []).length > 0 || Boolean((await savedContractReview(db, input.projectId, files))?.length);
      if (gate.problems.length || (needsReview && !(await matchesShippedSource(db, input.projectId, files)))) {
        throw new DeployError("not_reviewed", "This code didn't go through GoodBuild's checks for Celo, so GoodBuild won't record it. Start the deploy again from GoodBuild.", gate.problems);
      }
      await db
        .insert(deployReviews)
        .values({ projectId: input.projectId, chainId: input.chainId, sourceHash: compiled.sourceHash, wallet: input.wallet.toLowerCase(), exploitTests: gate.exploitTests, custody: gate.custody.map(custodyText) })
        .onConflictDoNothing();
    }
  }
  const artifact = compiled.artifacts.find((a) => a.name === input.contractName);
  if (!artifact) throw new DeployError("wrong_contract", `${input.contractName} isn't a contract in this project.`);
  const creation = tx.input.toLowerCase();
  if (!creation.startsWith(artifact.bytecode.toLowerCase())) {
    throw new DeployError("bytecode_mismatch", `That transaction didn't deploy GoodBuild's compiled ${input.contractName}.`);
  }
  const address = getAddress(receipt.contractAddress);
  const [project] = await db.select({ version: projects.currentVersion }).from(projects).where(eq(projects.id, input.projectId)).limit(1);

  const [row] = await db
    .insert(deployments)
    .values({
      projectId: input.projectId,
      userId: input.userId,
      version: project?.version ?? 0,
      runId: input.runId,
      chainId: input.chainId,
      contractName: input.contractName,
      address: address.toLowerCase(),
      deployer: tx.from.toLowerCase(),
      txHash: input.txHash.toLowerCase(),
      blockNumber: Number(receipt.blockNumber),
      constructorArgs: `0x${creation.slice(artifact.bytecode.length)}`,
      compilerVersion: compiled.compilerVersion,
      evmVersion: compiled.evmVersion,
      sourceHash: compiled.sourceHash,
      abi: artifact.abi as unknown[],
      stdJsonInput: compiled.stdJsonInput,
    })
    .returning();

  await enqueueDeployment(db, row);
  await syncContractModules(db, input.projectId);
  await db.insert(messages).values({ projectId: input.projectId, role: "system", content: `${input.contractName} is live on ${chainLabel(input.chainId)} at ${address}` });
  await db.update(projects).set({ status: "deployed" }).where(eq(projects.id, input.projectId));
  return row;
}

/** Write deployed addresses into the project's platform-owned src/contracts modules. */
export async function syncContractModules(db: Db, projectId: string): Promise<void> {
  const files = await loadFiles(db, projectId);
  const next = await withCurrentAddresses(db, projectId, files);
  for (const [path, content] of Object.entries(next)) {
    if (!path.startsWith(PLATFORM_DIR) || content === files[path]) continue;
    await db.update(projectFiles).set({ content, updatedAt: new Date() }).where(and(eq(projectFiles.projectId, projectId), eq(projectFiles.path, path)));
  }
}

/** A deployment as the browser sees it (no source blobs). */
export function publicDeployment(d: Deployment) {
  return {
    id: d.id,
    runId: d.runId,
    chainId: d.chainId,
    contractName: d.contractName,
    address: getAddress(d.address),
    txHash: d.txHash,
    version: d.version,
    verifyStatus: d.verifyStatus,
    verifyProvider: d.verifyProvider,
    verifyDetail: d.verifyDetail,
    upgradeable: Boolean(d.proxy),
    createdAt: d.createdAt,
  };
}
