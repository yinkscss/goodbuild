// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import { signInUser } from "@/server/auth/service";
import { createTestDb, type Db } from "@/server/db/client";
import { contractActivity, deployments } from "@/server/db/deploy-schema";
import { createProjectFromPrompt } from "@/server/projects";
import { readContractActivity, refreshAppActivity } from "./app-activity";

const APP = "0x00000000000000000000000000000000000000aa";
const OWNER = "0x00000000000000000000000000000000000000b0";
const DEPLOY_TX = `0x${"d".repeat(64)}`;

const tx = (from: string, extra: Record<string, string> = {}) => ({ hash: `0x${Math.random().toString(16).slice(2).padEnd(64, "0")}`, from, to: APP, isError: "0", timeStamp: "1796600000", ...extra });
const answer = (body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));

describe("app activity from Celoscan", () => {
  it("counts successful calls, leaves out the deploy, failures and the builder's own wallet", async () => {
    const f = answer({
      status: "1",
      result: [
        tx(OWNER, { hash: DEPLOY_TX, to: "" }),
        tx(OWNER),
        tx("0x1111"),
        tx("0x1111"),
        tx("0x2222"),
        tx("0x3333", { isError: "1" }),
        tx("0x4444", { to: "0xsomewhere" }),
      ],
    });
    const out = await readContractActivity({ address: APP, deployer: OWNER, txHash: DEPLOY_TX }, "k", f as unknown as typeof fetch);
    expect(out).toEqual({ transactions: 4, otherTransactions: 3, wallets: 3, otherWallets: 2, lastTxAt: new Date(1796600000 * 1000), capped: false });
  });

  it("reads 'no transactions' as zero and anything else unexpected as unknown", async () => {
    const empty = answer({ status: "0", message: "No transactions found", result: [] });
    expect((await readContractActivity({ address: APP, deployer: OWNER, txHash: DEPLOY_TX }, "k", empty as unknown as typeof fetch))?.transactions).toBe(0);
    const limited = answer({ status: "0", message: "NOTOK", result: "Max rate limit reached" });
    expect(await readContractActivity({ address: APP, deployer: OWNER, txHash: DEPLOY_TX }, "k", limited as unknown as typeof fetch)).toBeNull();
    const down = vi.fn(async () => new Response("", { status: 502 }));
    expect(await readContractActivity({ address: APP, deployer: OWNER, txHash: DEPLOY_TX }, "k", down as unknown as typeof fetch)).toBeNull();
  });

  describe("refresh", () => {
    let db: Db;
    beforeEach(async () => {
      db = await createTestDb();
      const u = await signInUser(db, { wallet: OWNER, walletKind: "external", attestation: { ageOk: true, notUsPerson: true } });
      const p = await createProjectFromPrompt(db, u.id, { prompt: "Tip jar", network: "celo" });
      await db.insert(deployments).values({
        projectId: p.id,
        userId: u.id,
        version: 1,
        runId: "r",
        chainId: 42220,
        contractName: "TipJar",
        address: APP,
        deployer: OWNER,
        txHash: DEPLOY_TX,
        blockNumber: 1,
        compilerVersion: "0.8.28",
        evmVersion: "cancun",
        sourceHash: "0x00",
        abi: [],
      });
    });

    it("does nothing without a key", async () => {
      expect(await refreshAppActivity(db, { key: "" })).toEqual({ checked: 0, skipped: true });
    });

    it("saves the counts and updates them on the next read", async () => {
      const sleep = async () => undefined;
      await refreshAppActivity(db, { key: "k", sleep, fetch: answer({ status: "1", result: [tx("0x1111")] }) as unknown as typeof fetch });
      await refreshAppActivity(db, { key: "k", sleep, fetch: answer({ status: "1", result: [tx("0x1111"), tx("0x2222")] }) as unknown as typeof fetch });
      const rows = await db.select().from(contractActivity);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ address: APP, transactions: 2, otherWallets: 2 });
    });
  });
});
