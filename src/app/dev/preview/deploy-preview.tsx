"use client";

import * as React from "react";

import { DeployModal } from "@/components/deploy/deploy-modal";
import type { DeployState } from "@/components/deploy/use-deploy";
import { AuthContextProvider, unconfiguredAuth } from "@/lib/auth/context";
import type { Plan } from "@/lib/deploy/run";

const wallet = "0x7a3c91d0b5e2f4a6c8e0d2b4f6a8c0e2d4b6e41c" as const;
const auth = {
  ...unconfiguredAuth,
  configured: true,
  ready: true,
  user: { id: "u1", wallet, walletKind: "embedded" as const, verified: false },
  wallet: { address: wallet, chainId: 11142220, kind: "embedded" as const, label: "Email wallet" },
};

const A = "0x2222222222222222222222222222222222222222";
const B = "0x3333333333333333333333333333333333333333";

const plan: Plan & { sourceHash: string } = {
  runId: "run-preview",
  chainId: 11142220,
  compilerVersion: "0.8.28+commit.7893614a",
  openZeppelin: "5.6.1",
  gooddollar: "0x00000000000000000000000000000000000000d1",
  alreadyDeployed: {},
  replaces: [],
  sourceHash: "0x",
  steps: [],
};
const tx = "0x" + "ab".repeat(32);

const base: DeployState = {
  stage: "ready",
  plan,
  steps: [
    { name: "RTXToken", phase: "waiting" },
    { name: "RTXPool", phase: "waiting" },
  ],
  feeCelo: "0.0042",
  error: null,
  evmVersion: "cancun",
  needsTestGd: true,
};

const STATES: Record<string, DeployState> = {
  ready: base,
  replace: { ...base, plan: { ...plan, replaces: [{ name: "RTXPool", address: B, gdBalance: "1200500000000000000000" }, { name: "RTXToken", address: A, gdBalance: null }] } },
  // Upgradeable trial (D33)
  upgradeable: { ...base, plan: { ...plan, upgradeable: true, upgrades: [], proxies: {} } },
  upgrade: {
    ...base,
    plan: { ...plan, upgradeable: true, upgrades: [{ name: "RTXPool", address: B }], proxies: { RTXPool: { address: B, admin: A, implementation: A, authority: "you" } }, alreadyDeployed: { RTXToken: A } },
    steps: [{ name: "RTXToken", phase: "reused", address: A }, { name: "RTXPool", phase: "waiting" }],
    needsTestGd: false,
  },
  upgrading: {
    ...base,
    stage: "running",
    plan: { ...plan, upgradeable: true, upgrades: [{ name: "RTXPool", address: B }] },
    steps: [{ name: "RTXPool", phase: "signing", part: "switch" }],
    needsTestGd: false,
  },
  refused: {
    ...base,
    stage: "error",
    steps: [],
    error: { kind: "unknown", message: 'This change would scramble the data RTXPool has stored, because the stored value "fee" changed type. Nothing was changed. You can ask the builder to keep the stored data as it is, or deploy this as a new contract at a new address. The old contract keeps its funds and data, and nothing moves across.', at: "prepare", logs: ["contracts/RTXPool.sol:8: Upgraded `fee` to an incompatible type", "  - Bad upgrade from uint256 to uint128"], opcodes: [], code: "upgrade_refused" },
  },
  // A report of the second reader that is still open (D284).
  findings: {
    ...base,
    stage: "error",
    steps: [],
    error: { kind: "unknown", message: "GoodBuild's extra check reported a way this contract could lose people's money, and it hasn't been fixed. The report can be wrong, and it isn't an audit. Ask the builder to look at it before you put this on Celo.", at: "prepare", logs: ["A seller could take the buyer's money straight away without delivering anything.\nEscrow.release: 1) The buyer calls open(seller, 100e18, deadline), and 100 G$ moves from the buyer into the escrow. 2) Without delivering anything and without the buyer's approval, the seller immediately calls release(id). The check accepts msg.sender == d.seller, so the deal is closed and the seller receives the 100 G$. The buyer has nothing and cannot get a refund."], opcodes: [], code: "open_findings" },
  },
  "not-ready": {
    ...base,
    stage: "error",
    steps: [],
    error: { kind: "unknown", message: "These contracts aren't ready to be upgradeable yet. Ask the builder to convert them, or turn upgrades off for this project.", at: "prepare", logs: ["RTXPool needs an external initialize function: in an upgradeable project it replaces the constructor."], opcodes: [], code: "upgradeable_not_ready" },
  },
  upgraded: {
    ...base,
    stage: "done",
    plan: { ...plan, upgradeable: true, upgrades: [{ name: "RTXPool", address: B }], proxies: { RTXPool: { address: B, admin: A, implementation: A, authority: "you" } } },
    steps: [{ name: "RTXPool", phase: "done", address: B, txHash: tx as `0x${string}`, verify: "verified" }],
  },
  "not-saved": {
    ...base,
    stage: "error",
    plan: { ...plan, upgradeable: true, upgrades: [{ name: "RTXPool", address: B }] },
    steps: [{ name: "RTXPool", phase: "unsaved", part: "switch", txHash: tx as `0x${string}` }],
    error: { kind: "not_saved", message: "Both transactions went through, but GoodBuild couldn't save the result yet, usually because Celo's network is still catching up. Try again in a moment. Nothing new will be sent.", at: "RTXPool", logs: ["RTXPool: recording", "RTXPool: not_saved [chain_read_failed]"], opcodes: [] },
    needsTestGd: false,
  },
  timeout: {
    ...base,
    stage: "error",
    steps: [{ name: "RTXToken", phase: "failed" }, { name: "RTXPool", phase: "waiting" }],
    error: { kind: "timeout", message: "Celo didn't answer in time, so nothing was sent and nothing was spent. Try again.", at: "RTXToken", logs: ["RTXToken: simulating", "RTXToken: timeout Celo didn't answer in time."], opcodes: [] },
  },
  preparing: { ...base, stage: "preparing", plan: null, steps: [] },
  signing: { ...base, stage: "running", steps: [{ name: "RTXToken", phase: "signing" }, { name: "RTXPool", phase: "waiting" }] },
  broadcasting: { ...base, stage: "running", steps: [{ name: "RTXToken", phase: "broadcasting", txHash: tx as `0x${string}` }, { name: "RTXPool", phase: "waiting" }] },
  second: {
    ...base,
    stage: "running",
    steps: [{ name: "RTXToken", phase: "done", address: A, txHash: tx as `0x${string}`, verify: "pending" }, { name: "RTXPool", phase: "signing" }],
  },
  opcode: {
    ...base,
    stage: "error",
    steps: [{ name: "RTXToken", phase: "failed" }, { name: "RTXPool", phase: "waiting" }],
    error: { kind: "opcode", message: "Celo rejected this contract's bytecode because it uses an instruction the network doesn't support yet.", at: "RTXToken", logs: ["RTXToken: simulating", "RTXToken: failed invalid opcode: opcode 0x5e not defined"], opcodes: ["MCOPY"] },
  },
  failed: {
    ...base,
    stage: "error",
    steps: [{ name: "RTXToken", phase: "done", address: A, verify: "pending" }, { name: "RTXPool", phase: "failed" }],
    error: { kind: "user_rejected", message: "You cancelled the request in your wallet.", at: "RTXPool", logs: [], opcodes: [] },
  },
  manifest: {
    ...base,
    stage: "error",
    steps: [],
    error: { kind: "unknown", message: "This project has no deploy manifest (contracts/deploy.json) yet. Ask the builder to add one.", at: "prepare", logs: [], opcodes: [], code: "manifest_missing" },
  },
  done: {
    ...base,
    stage: "done",
    steps: [
      { name: "RTXToken", phase: "done", address: A, txHash: tx as `0x${string}`, verify: "verified" },
      { name: "RTXPool", phase: "done", address: B, txHash: tx as `0x${string}`, verify: "pending" },
    ],
  },
};

export function DeployPreview({ state }: { state: string }) {
  const s = STATES[state === "done-busy" ? "done" : state] ?? base;
  const deploy = {
    state: s,
    prepare: async () => {},
    start: async () => {},
    reset: () => {},
    retry: () => {},
    claimTestGd: async () => "0x",
    setUpgradeable: async () => {},
    lockContract: async () => {},
  } as unknown as React.ComponentProps<typeof DeployModal>["deploy"];
  return (
    <AuthContextProvider value={auth}>
      <DeployModal open onOpenChange={() => {}} deploy={deploy} chainId={11142220} onFix={() => {}} busy={state === "done-busy"} onSwitchNetwork={async () => {}} />
    </AuthContextProvider>
  );
}
