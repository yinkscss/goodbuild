"use client";

import * as React from "react";
import { createPublicClient, formatEther, http, type Address, type Hex } from "viem";

import { useAuth } from "@/lib/auth/context";
import { sendWalletTransaction, writeWalletContract } from "@/lib/auth/wallet-transactions";
import type { WalletState } from "@/lib/auth/types";
import { celoChainFor } from "@/lib/auth/wallet-client";
import { classifyDeployError, errorDetail, type ClassifiedError } from "@/lib/deploy/errors";
import { loadNonces, loadSent, pendingKey, saveNonces, saveSent } from "@/lib/deploy/pending";
import { checkSentTx } from "@/lib/deploy/reconcile";
import { runDeploy, SIMULATE_TIMEOUT_MS, StepFailure, usesGoodDollar, withDeadline, type DeployEvent, type DeployProgress, type Plan, type PlanStep, type StepPart, type StepPhase } from "@/lib/deploy/run";
import { simulateCreation } from "@/lib/deploy/simulate";
import { proxyAdminAbi } from "@/lib/deploy/upgradeable";
import { useClaimCheckIn } from "@/components/credits/use-claim-checkin";

export type DeployStage = "idle" | "preparing" | "ready" | "running" | "done" | "error";

export interface StepView {
  name: string;
  phase: StepPhase;
  txHash?: Hex;
  address?: Address;
  verify?: "pending" | "verified" | "failed" | "unsupported";
  /** Which transaction of a proxied contract this is on (D33). */
  part?: StepPart;
}

export interface DeployErrorView extends ClassifiedError {
  /** Where it happened: "prepare" or a contract name. */
  at: string;
  /** Raw detail for the expandable log. */
  logs: string[];
  /** Opcodes the chain rejected (kind "opcode"). */
  opcodes: string[];
  /** Server error code from prepare, e.g. manifest_missing. */
  code?: string;
}

export interface DeployState {
  stage: DeployStage;
  plan: Plan | null;
  steps: StepView[];
  /** Estimated total network fee in CELO, from the simulation of the first contract. */
  feeCelo: string | null;
  error: DeployErrorView | null;
  evmVersion: "cancun" | "paris";
  /** True when the plan uses GoodBuild's test G$, so the modal offers its faucet (Celo Sepolia). */
  needsTestGd: boolean;
  /** After a mainnet deploy, the wallet's one-tap check-in with GoodBuild (D240): "asking" while it waits. Never blocks anything. */
  checkin?: "asking" | null;
}

const initial: DeployState = { stage: "idle", plan: null, steps: [], feeCelo: null, error: null, evmVersion: "cancun", needsTestGd: false };

type SetState = React.Dispatch<React.SetStateAction<DeployState>>;

interface ServerPlan extends Plan {
  steps: Array<PlanStep & { file: string; bytecodeBytes: number }>;
  sourceHash: Hex;
  evmVersion: "cancun" | "paris";
  isTestGooddollar: boolean;
}

/**
 * Drives the deploy modal (D23): prepare on the server, simulate, then one wallet signature per
 * contract in manifest order. Everything chain-facing is injected into `runDeploy`, which has the
 * unit tests; this hook only wires the real wallet (the same viem client for Magic and external
 * wallets) and the API.
 */
export function useDeploy({ projectId, chainId, onDeployed }: { projectId: string; chainId: number; onDeployed: (deployed: string[]) => void }) {
  const auth = useAuth();
  const checkIn = useClaimCheckIn();
  const [state, setState] = React.useState<DeployState>(initial);
  const planRef = React.useRef<ServerPlan | null>(null);
  const progressRef = React.useRef<DeployProgress>({ deployed: {}, sent: {}, nonces: {} });
  const logsRef = React.useRef<string[]>([]);
  const reviewedRef = React.useRef(false);

  const log = React.useCallback((line: string) => {
    logsRef.current = [...logsRef.current.slice(-80), `${new Date().toISOString().slice(11, 19)} ${line}`];
  }, []);

  const prepare = React.useCallback(
    async (evmVersion: "cancun" | "paris" = "cancun", options: { fresh?: boolean; ownerReviewed?: boolean } = {}) => {
      // The owner's review (GB-02) is for this code: it carries over to a rebuild, not to a new modal.
      if (options.ownerReviewed) reviewedRef.current = true;
      setState({ ...initial, stage: "preparing", evmVersion });
      logsRef.current = [];
      try {
        const res = await fetch(`/api/projects/${projectId}/deploy/prepare`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chainId, evmVersion, ...(options.fresh ? { fresh: true } : {}), ...(reviewedRef.current ? { ownerReviewed: true } : {}) }),
        });
        const body = (await res.json()) as { plan?: ServerPlan; error?: string; message?: string; details?: string[] };
        if (!res.ok || !body.plan) {
          const details = body.details ?? [];
          setState({
            ...initial,
            stage: "error",
            evmVersion,
            error: { kind: "unknown", message: body.message ?? "We couldn't prepare the deploy.", at: "prepare", logs: details, opcodes: [], code: body.error },
          });
          return;
        }
        const plan = body.plan;
        planRef.current = plan;
        progressRef.current = { deployed: {}, sent: {}, nonces: {} };
        log(`Plan: ${plan.steps.map((s) => s.name).join(" → ")} on chain ${plan.chainId} (${plan.evmVersion}, solc ${plan.compilerVersion}, OpenZeppelin ${plan.openZeppelin})`);
        const steps: StepView[] = plan.steps.map((s) => ({ name: s.name, phase: plan.alreadyDeployed[s.name] ? "reused" : "waiting", address: plan.alreadyDeployed[s.name] }));
        // Nothing left to sign: this exact source and manifest is already live, so show its addresses.
        const live = plan.steps.every((s) => plan.alreadyDeployed[s.name]);
        setState({ ...initial, stage: live ? "done" : "ready", plan, steps, evmVersion: plan.evmVersion, needsTestGd: plan.isTestGooddollar && usesGoodDollar(plan) });
        if (live) void pollVerification(projectId, plan, plan.alreadyDeployed, setState, 0);
      } catch (e) {
        setState({ ...initial, stage: "error", evmVersion, error: { ...classifyDeployError(e), at: "prepare", logs: [String(e)], opcodes: [] } });
      }
    },
    [projectId, chainId, log],
  );

  // Wallets restore after the page loads, so estimate once both the plan and the wallet are here.
  const account = auth.wallet?.address ?? (auth.user?.wallet as `0x${string}` | undefined);
  const estimating = state.stage === "ready" && !state.feeCelo ? (state.plan as ServerPlan | null) : null;
  React.useEffect(() => {
    if (estimating && account) void estimate(estimating, account, setState, logsRef.current);
  }, [estimating, account]);

  const start = React.useCallback(async () => {
    const plan = planRef.current;
    if (!plan) return;
    // The session's wallet, reconnected here if the page lost it (it refuses a different account).
    let wallet: WalletState;
    try {
      wallet = await auth.ensureWallet();
    } catch (e) {
      const message = e instanceof Error && e.message ? e.message : "Connect your wallet first.";
      setState((s) => ({ ...s, stage: "error", error: { kind: "unknown", message, at: "wallet", logs: [], opcodes: [] } }));
      return;
    }
    setState((s) => ({ ...s, stage: "running", error: null }));
    try {
      if (wallet.chainId !== plan.chainId) await auth.switchChain(plan.chainId);
      const walletClient = await auth.getWalletClient();
      const publicClient = publicClientFor(plan.chainId);
      const account = wallet.address;
      const pending = pendingKey(projectId, plan.chainId, plan.sourceHash, account);
      progressRef.current.sent = { ...loadSent(pending), ...progressRef.current.sent };
      progressRef.current.nonces = { ...loadNonces(pending), ...progressRef.current.nonces };

      const deployed = await runDeploy(
        plan,
        {
          account,
          simulate: ({ data, runtimeBytecode, to }) => simulateCreation(publicClient, { account, data, runtimeBytecode, to }),
          send: async (data, gas, to, nonce) => {
            // Email wallets get explicit gas and fees: left to itself, Magic can fail on a custom network.
            const fees = wallet.kind === "embedded" ? { gas: (gas * BigInt(13)) / BigInt(10), ...(await publicClient.estimateFeesPerGas()) } : {};
            // GB-03: remember the nonce the transaction goes out with, so a later check can tell slow from dropped.
            // A resend after a drop asks for the same nonce; a wallet may still pick its own (UNVERIFIED for MetaMask).
            const next = nonce ?? (await publicClient.getTransactionCount({ address: account, blockTag: "pending" }).catch(() => undefined));
            const hash = await sendWalletTransaction(walletClient, wallet, { account, chain: celoChainFor(plan.chainId), data, to, ...fees, ...(nonce !== undefined ? { nonce } : {}) });
            const seen = await publicClient.getTransaction({ hash }).then((t) => t.nonce, () => undefined);
            return { hash, nonce: seen ?? next };
          },
          checkSent: ({ hash, nonce, creation }) => checkSentTx(publicClient, { hash, account, nonce, creation }),
          waitForReceipt: (hash) => publicClient.waitForTransactionReceipt({ hash, timeout: 120_000 }),
          record: async (step, txHash, implementationTx) => {
            const proxied = step.upgradeable && implementationTx ? { kind: step.upgradeable.kind === "upgrade" ? "upgrade" : "proxy", implementationTxHash: implementationTx } : undefined;
            const res = await fetch(`/api/projects/${projectId}/deployments`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ runId: plan.runId, chainId: plan.chainId, contractName: step.name, txHash, sourceHash: plan.sourceHash, evmVersion: plan.evmVersion, proxied }),
            });
            const body = (await res.json().catch(() => ({}))) as { deployment?: { address: Address; verifyStatus: StepView["verify"] }; error?: string; message?: string };
            if (res.ok && body.deployment) return { address: body.deployment.address };
            // A 422 is the server's verdict on the chain, with a code runDeploy acts on. Anything else
            // (a 5xx, a dropped connection) leaves no code, so the step shows as not saved yet.
            const error = new Error(body.message ?? "We couldn't save the deployment.");
            throw res.status === 422 && body.error ? Object.assign(error, { code: body.error }) : error;
          },
        },
        (event: DeployEvent) => {
          saveSent(pending, progressRef.current.sent);
          saveNonces(pending, progressRef.current.nonces ?? {});
          if (event.type === "phase") {
            log(`${event.step}: ${event.phase}${event.txHash ? ` ${event.txHash}` : ""}`);
            setState((s) => ({ ...s, steps: s.steps.map((x) => (x.name === event.step ? { ...x, phase: event.phase, txHash: event.txHash ?? x.txHash, address: event.address ?? x.address, part: event.part ?? x.part } : x)) }));
          }
        },
        progressRef.current,
      );
      const mainnet = plan.chainId === 42220;
      setState((s) => ({ ...s, stage: "done", checkin: mainnet ? "asking" : null }));
      onDeployed(plan.steps.map((s) => s.name));
      void pollVerification(projectId, plan, deployed, setState);
      // D240: a deploy creates a new contract, which the S5 dashboard can't see. One check-in from the same wallet counts it.
      if (mainnet) void checkIn("deploy").finally(() => setState((s) => ({ ...s, checkin: null })));
    } catch (e) {
      // Finished contracts are saved and their addresses are in the project files, so refresh those.
      if (Object.keys(progressRef.current.deployed).length) onDeployed([]);
      if (e instanceof StepFailure) {
        log(`${e.step}: ${e.error.kind} ${errorDetail(e.raw ?? e)}`);
        setState((s) => ({ ...s, stage: "error", error: { ...e.error, at: e.step, logs: logsRef.current, opcodes: e.opcodes } }));
      } else {
        const err = classifyDeployError(e);
        setState((s) => ({ ...s, stage: "error", error: { ...err, at: "wallet", logs: [...logsRef.current, String(e)], opcodes: [] } }));
      }
    }
  }, [auth, projectId, log, onDeployed, checkIn]);

  const reset = React.useCallback(() => {
    planRef.current = null;
    reviewedRef.current = false;
    progressRef.current = { deployed: {}, sent: {}, nonces: {} };
    setState(initial);
  }, []);

  /** After an error: go back to the summary. Contracts already deployed stay deployed. */
  const retry = React.useCallback(() => {
    setState((s) => ({ ...s, stage: "ready", error: null, steps: s.steps.map((x) => (x.phase === "failed" || x.phase === "unsaved" ? { ...x, phase: "waiting" } : x)) }));
  }, []);

  /** GB-03: a transaction Celo hasn't confirmed. Check it again: nothing new is signed unless it was dropped. */
  const checkAgain = React.useCallback(() => {
    retry();
    void start();
  }, [retry, start]);

  /**
   * The owner chose to deploy again although the transaction `hash` may still go through (GB-03). It is
   * forgotten here and in the browser, so the next run asks the wallet for a new one.
   */
  const deployAgain = React.useCallback(
    (hash: Hex) => {
      const plan = planRef.current;
      const progress = progressRef.current;
      for (const [key, sent] of Object.entries(progress.sent)) {
        if (sent.toLowerCase() !== hash.toLowerCase()) continue;
        delete progress.sent[key];
        delete progress.nonces?.[key];
      }
      const address = auth.wallet?.address ?? auth.user?.wallet;
      if (plan && address) {
        const pending = pendingKey(projectId, plan.chainId, plan.sourceHash, address as `0x${string}`);
        saveSent(pending, Object.fromEntries(Object.entries(loadSent(pending)).filter(([, v]) => v.toLowerCase() !== hash.toLowerCase())));
        const keep = new Set(Object.keys(progress.sent));
        saveNonces(pending, Object.fromEntries(Object.entries(loadNonces(pending)).filter(([k]) => keep.has(k))));
      }
      checkAgain();
    },
    [auth.wallet, auth.user, projectId, checkAgain],
  );

  /** Claim 1,000 test G$ from the Celo Sepolia faucet (D23), once a day per wallet. */
  const claimTestGd = React.useCallback(async (): Promise<string> => {
    const plan = planRef.current;
    if (!plan?.gooddollar) throw new Error("Connect your wallet first.");
    const wallet = await auth.ensureWallet();
    if (wallet.chainId !== plan.chainId) await auth.switchChain(plan.chainId);
    const client = await auth.getWalletClient();
    const hash = await writeWalletContract(client, wallet, {
      address: plan.gooddollar,
      abi: [{ type: "function", name: "faucet", stateMutability: "nonpayable", inputs: [], outputs: [] }] as const,
      functionName: "faucet",
      account: wallet.address,
      chain: celoChainFor(plan.chainId),
    });
    await publicClientFor(plan.chainId).waitForTransactionReceipt({ hash });
    return hash;
  }, [auth]);

  /** Turn the project's upgradeable option on or off (the server refuses it on mainnet), then re-plan (D33). */
  const setUpgradeable = React.useCallback(
    async (enabled: boolean) => {
      const res = await fetch(`/api/projects/${projectId}/upgradeable`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled }) });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        setState((s) => ({ ...s, stage: "error", error: { kind: "unknown", message: body.message ?? "We couldn't change that setting.", at: "prepare", logs: [], opcodes: [] } }));
        return;
      }
      await prepare("cancun");
    },
    [projectId, prepare],
  );

  /**
   * Give up the right to change a contract, for good: the wallet renounces its ProxyAdmin (D33). The
   * chain is the record. Every later prepare reads the owner from there and sees it is locked.
   */
  const lockContract = React.useCallback(
    async (name: string) => {
      const plan = planRef.current;
      const proxy = plan?.proxies?.[name];
      if (!plan || !proxy) throw new Error("Connect your wallet first.");
      const wallet = await auth.ensureWallet();
      if (wallet.chainId !== plan.chainId) await auth.switchChain(plan.chainId);
      const client = await auth.getWalletClient();
      const hash = await writeWalletContract(client, wallet, { address: proxy.admin, abi: proxyAdminAbi, functionName: "renounceOwnership", account: wallet.address, chain: celoChainFor(plan.chainId) });
      await publicClientFor(plan.chainId).waitForTransactionReceipt({ hash });
      setState((s) => (s.plan?.proxies?.[name] ? { ...s, plan: { ...s.plan, proxies: { ...s.plan.proxies, [name]: { ...s.plan.proxies[name], authority: "locked" } } } } : s));
    },
    [auth],
  );

  return { state, prepare, start, reset, retry, checkAgain, deployAgain, claimTestGd, setUpgradeable, lockContract };
}

function firstName(plan: ServerPlan) {
  return plan.steps.find((s) => !plan.alreadyDeployed[s.name])?.name ?? "prepare";
}

function publicClientFor(chainId: number) {
  return createPublicClient({ chain: celoChainFor(chainId), transport: http() });
}

/** Simulate the first new contract now, so a rejected bytecode shows before anyone signs. */
async function estimate(plan: ServerPlan, account: Address, setState: SetState, logs: string[]) {
  try {
    const client = publicClientFor(plan.chainId);
    // Only a contract with no constructor arguments can be simulated before its inputs exist.
    // Behind a proxy (D33) the code itself takes no arguments, whatever initialize takes.
    const probe = plan.steps.find((s) => !plan.alreadyDeployed[s.name] && (s.upgradeable || Object.keys(s.args).length === 0));
    if (!probe) return;
    // The same deadline as the deploy's own check: a stuck RPC must not leave the estimate pending.
    const { gas } = await withDeadline(simulateCreation(client, { account, data: probe.bytecode, runtimeBytecode: probe.deployedBytecode }), SIMULATE_TIMEOUT_MS);
    // Behind a proxy the second transaction isn't in this size-based sum, so the modal says "as you sign".
    if (plan.steps.some((s) => s.upgradeable)) return;
    const price = await withDeadline(client.getGasPrice(), SIMULATE_TIMEOUT_MS);
    const perByte = Number(gas) / Math.max(probe.bytecodeBytes, 1);
    const total = plan.steps.filter((s) => !plan.alreadyDeployed[s.name]).reduce((n, s) => n + perByte * s.bytecodeBytes, 0);
    setState((s) => (s.plan === plan && s.stage === "ready" ? { ...s, feeCelo: Number(formatEther(BigInt(Math.ceil(total)) * price)).toPrecision(2) } : s));
  } catch (e) {
    const err = classifyDeployError(e);
    // Both would fail at signing anyway, so say so as soon as the modal opens.
    if (err.kind === "opcode" || err.kind === "insufficient_funds") {
      setState((s) => (s.plan === plan && s.stage === "ready" ? { ...s, stage: "error", error: { ...err, at: firstName(plan), logs, opcodes: (e as { opcodes?: string[] }).opcodes ?? [] } } : s));
    }
  }
}

/** Sourcify can take a few seconds; poll the server until each contract has a verdict. */
async function pollVerification(projectId: string, plan: ServerPlan, deployed: Record<string, Address>, setState: SetState, firstDelay = 2500) {
  // By address, not run: a contract reused from an earlier run has that run's id.
  const addresses = new Set(Object.values(deployed).map((a) => a.toLowerCase()));
  for (let attempt = 0; attempt < 6; attempt++) {
    await new Promise((r) => setTimeout(r, attempt === 0 ? firstDelay : 5000));
    try {
      const res = await fetch(`/api/projects/${projectId}/deployments`, { cache: "no-store" });
      if (!res.ok) continue;
      const { deployments } = (await res.json()) as { deployments: Array<{ id: string; chainId: number; address: string; contractName: string; verifyStatus: StepView["verify"] }> };
      const ours = deployments.filter((d) => d.chainId === plan.chainId && addresses.has(d.address.toLowerCase()));
      for (const d of ours.filter((x) => x.verifyStatus === "pending")) {
        await fetch(`/api/projects/${projectId}/deployments/${d.id}/verify`, { method: "POST" }).catch(() => undefined);
      }
      setState((s) => ({ ...s, steps: s.steps.map((x) => ({ ...x, verify: ours.find((d) => d.contractName === x.name)?.verifyStatus ?? x.verify })) }));
      if (ours.length && ours.every((d) => d.verifyStatus !== "pending")) return;
    } catch {
      /* try again */
    }
  }
  // Out of attempts: stop the spinner. The chip then says "Not verified yet", which is true.
  setState((s) => ({ ...s, steps: s.steps.map((x) => (x.verify === "pending" || !x.verify ? { ...x, verify: "failed" } : x)) }));
}
