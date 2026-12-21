/**
 * The 28-day apps' shared master copies (D252). Each pointer product goes on Celo once, compiled from GoodBuild's own
 * template exactly as a person's day compiles it (cancun, the deploy compile), and deployed with no publisher, so it is
 * a master and never an app of its own. Its entry in src/server/daily-build/masters.json is what turns on pointer days
 * for that product; until then every day deploys the whole contract as before.
 *
 *   pnpm daily:masters                                   # dry run: compile, print sizes and hashes, change nothing
 *   DEPLOYER_KEY_FILE=… CONFIRM_MAINNET=yes pnpm daily:masters -- --send [--only tip-jar]
 *                                                        # deploy the missing masters, write masters.json
 *   CONFIRM_SOURCIFY=yes pnpm daily:masters -- --verify   # submit each listed master and its pot template to Sourcify
 *
 * Mainnet deploys and Sourcify submissions are the owner's call: each needs its own CONFIRM_ variable. The key pays gas
 * only; it comes from DEPLOYER_KEY_FILE or DEPLOYER_PRIVATE_KEY and is never printed. Commit masters.json after --send.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

import { createPublicClient, createWalletClient, encodeDeployData, getAddress, http, parseAbi, zeroAddress, type Abi, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { celo } from "viem/chains";

import { GOODDOLLAR_MAINNET } from "../src/config/gooddollar";
import { DAILY_BUILDS } from "../src/server/agent/daily-builds";
import { assembleProduct } from "../src/server/daily-build/service";
import { POINTER_SETUP, templateHash, type Masters } from "../src/server/daily-build/pointer";
import { compileForDeploy } from "../src/server/deploy/compile";
import { verifyOnSourcify } from "../src/server/deploy/verify";

const root = process.cwd();
const MASTERS_FILE = path.join(root, "src/server/daily-build/masters.json");
const BUILD_DIR = path.join(root, "contracts/build/daily-masters");
const CHAIN = "42220";
const args = process.argv.slice(2);
const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;
const send = args.includes("--send");
const verify = args.includes("--verify");

const masters = JSON.parse(readFileSync(MASTERS_FILE, "utf8")) as Masters;
masters[CHAIN] ??= {};
const rpc = http(process.env.CELO_RPC_URL || undefined);
const pub = createPublicClient({ chain: celo, transport: rpc });

const products = DAILY_BUILDS.filter((b) => POINTER_SETUP[b.id] && (!only || b.id === only));
if (!products.length) throw new Error(`No pointer product${only ? ` called ${only}` : ""}`);

if (send) {
  if (process.env.CONFIRM_MAINNET !== "yes") throw new Error("Mainnet deploys need CONFIRM_MAINNET=yes (the owner's go-ahead)");
  const key = (process.env.DEPLOYER_KEY_FILE ? readFileSync(process.env.DEPLOYER_KEY_FILE, "utf8") : process.env.DEPLOYER_PRIVATE_KEY ?? "").trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error("A deployer key is required (DEPLOYER_KEY_FILE or DEPLOYER_PRIVATE_KEY)");
  Object.assign(globalThis, { __account: privateKeyToAccount(key as Hex) });
}
if (verify && process.env.CONFIRM_SOURCIFY !== "yes") throw new Error("Sourcify submissions for Celo mainnet need CONFIRM_SOURCIFY=yes (the owner's go-ahead)");

async function main() {
  mkdirSync(BUILD_DIR, { recursive: true });
  for (const build of products) {
    const files = assembleProduct(build);
    const hash = templateHash(files);
    const compiled = await compileForDeploy(files, "cancun");
    if (!compiled.ok) throw new Error(`${build.id}: compile failed: ${compiled.errors.join("; ").slice(0, 500)}`);
    const manifest = JSON.parse(files["contracts/deploy.json"]) as { contracts: Array<{ name: string }> };
    const name = manifest.contracts[0].name;
    const artifact = compiled.artifacts.find((a) => a.name === name)!;
    const code = encodeDeployData({ abi: artifact.abi as Abi, bytecode: artifact.bytecode as Hex, args: [GOODDOLLAR_MAINNET, zeroAddress] });
    const listed = masters[CHAIN][build.id];
    const state = !listed ? "not deployed" : listed.contractHash === hash ? `listed at ${listed.address}` : `listed at ${listed.address} but from an older template (pointer days are off for it)`;
    console.log(`${build.id} (day ${build.day}): ${name}, ${(code.length - 2) / 2} bytes to deploy, template ${hash.slice(0, 12)}…, ${state}`);
    writeFileSync(path.join(BUILD_DIR, `${build.id}.json`), JSON.stringify({ name, contractHash: hash, compilerVersion: compiled.compilerVersion, stdJsonInput: compiled.stdJsonInput }, null, 2));

    if (send && !(listed && listed.contractHash === hash)) {
      const account = (globalThis as unknown as { __account: ReturnType<typeof privateKeyToAccount> }).__account;
      const wallet = createWalletClient({ account, chain: celo, transport: rpc });
      // The nonce is read from mined transactions: the public node is load-balanced and a lagging node's "pending" count
      // made a deploy look like a repeat (21 Dec 2026). Sending one at a time, the mined count is the next nonce.
      const nonce = await pub.getTransactionCount({ address: account.address, blockTag: "latest" });
      const txHash = await wallet.sendTransaction({ data: code, chain: celo, nonce });
      console.log(`  sent ${txHash}, waiting…`);
      const receipt = await pub.waitForTransactionReceipt({ hash: txHash });
      if (receipt.status !== "success" || !receipt.contractAddress) throw new Error(`${build.id}: deploy failed`);
      const address = getAddress(receipt.contractAddress);
      // A lagging node may not have the new contract yet: retry a read that comes back empty, at the receipt's block.
      const read = async (fn: string): Promise<Address> => {
        for (let attempt = 1; ; attempt++) {
          try {
            return (await pub.readContract({ address, abi: parseAbi([`function ${fn}() view returns (address)`]), functionName: fn as never, blockNumber: receipt.blockNumber })) as Address;
          } catch (error) {
            if (attempt >= 6) throw error;
            await new Promise((r) => setTimeout(r, 5_000));
          }
        }
      };
      if ((await read("publisher")) !== zeroAddress) throw new Error(`${build.id}: the master has a publisher; it must not`);
      const children = Object.fromEntries(await Promise.all(POINTER_SETUP[build.id].children.map(async (c) => [c.template, await read(c.template)] as const)));
      masters[CHAIN][build.id] = { address, contractHash: hash, txHash, children };
      writeFileSync(MASTERS_FILE, `${JSON.stringify(masters, null, 2)}\n`);
      console.log(`  master ${address}, children ${JSON.stringify(children)}; masters.json updated`);
    }

    const entry = masters[CHAIN][build.id];
    if (verify && entry && entry.contractHash === hash && entry.txHash) {
      const base = { stdJsonInput: compiled.stdJsonInput, chainId: Number(CHAIN), compilerVersion: compiled.compilerVersion, txHash: entry.txHash };
      const main = await verifyOnSourcify({ ...base, contractName: name, address: entry.address }, fetch, { bytecodeRetries: 3, retryMs: 10_000 });
      console.log(`  Sourcify ${name} ${entry.address}: ${main.status} (${main.detail})`);
      for (const [child, address] of Object.entries(entry.children ?? {})) {
        const childName = compiled.artifacts.find((a) => a.name !== name && a.name !== "GoodSavings" && /Pot$/.test(a.name))?.name ?? child;
        const out = await verifyOnSourcify({ ...base, contractName: childName, address }, fetch, { bytecodeRetries: 3, retryMs: 10_000 });
        console.log(`  Sourcify ${childName} ${address}: ${out.status} (${out.detail})`);
      }
    }
  }
  if (!send && !verify) console.log("Dry run. --send deploys the missing masters (CONFIRM_MAINNET=yes); --verify submits them to Sourcify (CONFIRM_SOURCIFY=yes).");
}

main().catch((error: unknown) => {
  console.error((error as Error).message);
  process.exit(1);
});
