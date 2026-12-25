import { Common, Hardfork, Mainnet } from "@ethereumjs/common";
import { createEVM, EVMMockBlockchain } from "@ethereumjs/evm";
import { createAddressFromString, createZeroAddress } from "@ethereumjs/util";
import type { Page } from "playwright-core";
import {
  decodeErrorResult, decodeFunctionResult, encodeDeployData, encodeFunctionData, hexToBytes,
  keccak256, parseAbi, toHex, type Abi, type Address, type Hex,
} from "viem";

import { GOODDOLLAR_MAINNET } from "@/config/gooddollar";
import { parseManifest, planManifest, resolveArgs } from "@/lib/deploy/manifest";

import { runSolc } from "../checks";
import { templateById, templateFiles } from "../contract-templates";
import { CHECK_WALLET, standInWalletScript } from "../game-check";
import { rpcStub } from "../run-check";

import { browserWithPageHooks, launchPilotBrowser, PILOT_CHAIN_ID } from "./browser-fixture";

export const MEMBER = CHECK_WALLET as Address;
export const GUEST: Address = "0x2000000000000000000000000000000000000001";
export const THIRD: Address = "0x3000000000000000000000000000000000000001";
export const UNIT = BigInt(10) ** BigInt(18);
const gas = BigInt(30_000_000);

type Transaction = { to?: Address; from?: Address; data: Hex };
type RpcRequest = { id?: number; method: string; params?: unknown[] };
type Target = { abi: Abi; address: Address };
const gd: Target = {
  abi: parseAbi([
    "function mint(address, uint256)", "function approve(address, uint256) returns (bool)",
    "function transfer(address, uint256) returns (bool)", "function balanceOf(address) view returns (uint256)",
  ]),
  address: GOODDOLLAR_MAINNET,
};

let dollar: Promise<Hex> | undefined;
function fixtureDollar() {
  dollar ??= runSolc({
    "contracts/FixtureDollar.sol": `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
contract FixtureDollar is ERC20 {
    constructor() ERC20("Fixture Dollar", "TEST") {}
    function mint(address to, uint256 amount) external { _mint(to, amount); }
}`,
  }).then(({ output }) => {
    const code = output.contracts?.["contracts/FixtureDollar.sol"]?.FixtureDollar.evm.deployedBytecode?.object;
    if (!code) throw new Error("Could not compile the G$ fixture");
    return ("0x" + code) as Hex;
  });
  return dollar;
}

class FixtureBlocks extends EVMMockBlockchain {
  async getBlock(number = 0) {
    return { hash: () => new Uint8Array(hexToBytes(keccak256(toHex(number, { size: 32 })))) };
  }
}

const compilations = new Map<string, ReturnType<typeof runSolc>>();

function compileProduct(files: Record<string, string>) {
  const sources = Object.fromEntries(Object.entries(files).filter(([path]) => (
    path.startsWith("contracts/") && path.endsWith(".sol") && !path.startsWith("contracts/test/")
  )));
  const key = JSON.stringify(sources);
  let compilation = compilations.get(key);
  if (!compilation) {
    compilation = runSolc(sources);
    compilations.set(key, compilation);
  }
  return compilation;
}

/** `pointer` puts the app on the chain the low-cost way (D252): a shared master with no publisher, then this creation code for MEMBER's pointer to it. */
export async function appChain(files: Record<string, string>, pointer?: (master: Address) => Hex) {
  const [{ output }, tokenCode] = await Promise.all([compileProduct(files), fixtureDollar()]);
  const manifest = parseManifest(files["contracts/deploy.json"]);
  if (!manifest.ok) throw new Error(JSON.stringify(manifest.issues));
  const artifacts = Object.entries(output.contracts ?? {}).flatMap(([file, items]) =>
    Object.entries(items).filter(([, item]) => item.evm.bytecode.object !== "").map(([name, item]) => ({
      file, name, abi: item.abi as Abi, bytecode: ("0x" + item.evm.bytecode.object) as Hex,
    })),
  );
  const plan = planManifest(manifest.manifest, artifacts);
  if (!plan.ok) throw new Error(JSON.stringify(output.errors ?? plan.issues));

  const evm = await createEVM({
    common: new Common({ chain: Mainnet, hardfork: Hardfork.Cancun }),
    blockchain: new FixtureBlocks(),
  });
  await evm.stateManager.putCode(createAddressFromString(gd.address), hexToBytes(tokenCode));

  const deployed: Record<string, Address> = {};
  const receipts = new Map<Hex, object>();
  const header = {
    number: BigInt(110), coinbase: createZeroAddress(), timestamp: BigInt(1_800_000_000), difficulty: BigInt(0),
    prevRandao: new Uint8Array(32), gasLimit: gas, baseFeePerGas: undefined, slotNumber: BigInt(0),
    getBlobGasPrice: () => undefined,
  };

  let queue = Promise.resolve();
  function execute(tx: Transaction, commit: boolean) {
    const task = queue.then(async () => {
      const from = createAddressFromString(tx.from ?? MEMBER);
      const to = tx.to ? createAddressFromString(tx.to) : undefined;
      if (!commit) await evm.stateManager.checkpoint();
      try {
        if (commit) { header.number++; header.timestamp++; }
        const result = await evm.runCall({ block: { header }, caller: from, origin: from, to, data: hexToBytes(tx.data), gasLimit: gas, skipBalance: true });
        const data = toHex(result.execResult.returnValue);
        if (result.execResult.exceptionError) {
          const errors = [
            ...artifacts.flatMap((item) => item.abi.filter((entry) => entry.type === "error")),
            ...parseAbi(["error Error(string)", "error Panic(uint256)"]),
          ];
          let message = result.execResult.exceptionError.error;
          try {
            const decoded = decodeErrorResult({ abi: errors, data });
            message = decoded.errorName + " " + (decoded.args?.map(String).join(", ") ?? "");
          } catch { /* Unencoded revert. */ }
          throw Object.assign(new Error(message), { data });
        }
        return { data, address: result.createdAddress?.toString() as Address | undefined };
      } finally {
        if (!commit) await evm.stateManager.revert();
      }
    });
    queue = task.then(() => undefined, () => undefined);
    return task;
  }

  function call(target: Target, name: string, args: readonly unknown[] = [], from = MEMBER) {
    return execute({ to: target.address, from, data: encodeFunctionData({ abi: target.abi, functionName: name, args }) }, true);
  }

  async function read(target: Target, name: string, args: readonly unknown[] = []) {
    const { data } = await execute({ to: target.address, data: encodeFunctionData({ abi: target.abi, functionName: name, args }) }, false);
    return decodeFunctionResult({ abi: target.abi, functionName: name, data });
  }

  for (const actor of [MEMBER, GUEST, THIRD]) await call(gd, "mint", [actor, BigInt(50_000) * UNIT]);
  for (const step of plan.steps) {
    const item = artifacts.find(({ name }) => name === step.name)!;
    const args = resolveArgs(step, item.abi, { deployed, deployer: MEMBER, gooddollar: gd.address, chainId: PILOT_CHAIN_ID });
    const result = await execute({ data: encodeDeployData({ abi: item.abi, bytecode: item.bytecode, args }) }, true);
    if (!result.address) throw new Error("Couldn't deploy " + step.name);
    deployed[item.name] = result.address;
  }
  const mainName = plan.steps.at(-1)!.name;
  let master: Address | null = null;
  if (pointer) {
    const item = artifacts.find(({ name }) => name === mainName)!;
    const made = await execute({ data: encodeDeployData({ abi: item.abi, bytecode: item.bytecode, args: [gd.address, "0x" + "0".repeat(40)] }) }, true);
    master = made.address!;
    deployed[mainName] = (await execute({ data: pointer(master) }, true)).address!;
  }
  const main = { abi: artifacts.find(({ name }) => name === mainName)!.abi, address: deployed[mainName] };

  const chain = {
    main, mainName, deployed, gd, master,
    write: (name: string, args?: readonly unknown[], from?: Address) => call(main, name, args, from),
    read: (name: string, args?: readonly unknown[]) => read(main, name, args),
    call, readTarget: read,
    /** Puts a second app beside this one, for apps that read or pay each other. `source` may import the template contracts. */
    async deployBeside(name: string, source: string, args: readonly unknown[] = []): Promise<Target> {
      const { output: other } = await runSolc({ ...Object.fromEntries(Object.entries(files).filter(([path]) => path.endsWith("GoodBuildContext.sol"))), ...templateFiles(templateById("nft")!), "contracts/Beside.sol": source });
      const item = other.contracts?.["contracts/Beside.sol"]?.[name];
      if (!item) throw new Error(JSON.stringify(other.errors));
      const result = await execute({ data: encodeDeployData({ abi: item.abi as Abi, bytecode: ("0x" + item.evm.bytecode.object) as Hex, args }) }, true);
      return { abi: item.abi as Abi, address: result.address! };
    },
    approve: (amount: bigint, from?: Address) => call(gd, "approve", [main.address, amount], from),
    balance: (account: Address) => read(gd, "balanceOf", [account]) as Promise<bigint>,
    advance(seconds: bigint, blocks = BigInt(1)) { header.timestamp += seconds; header.number += blocks; },
    time: () => header.timestamp,
    block: () => header.number,
  };

  let readGate: Promise<void> | undefined;
  let failReads = false;
  let decline = false;

  async function response(request: RpcRequest) {
    const base = { jsonrpc: "2.0", id: request.id ?? null };
    try {
      if (request.method === "eth_call" || request.method === "eth_estimateGas") {
        await readGate;
        if (failReads) return { ...base, error: { code: 3, message: "Local RPC fixture unavailable" } };
        const transaction = request.params?.[0] as Transaction;
        const result = await execute(transaction, false);
        return { ...base, result: request.method === "eth_call" ? result.data : "0x16e360" };
      }
      if (request.method === "eth_getTransactionReceipt") return { ...base, result: receipts.get(request.params?.[0] as Hex) ?? null };
      if (request.method === "eth_blockNumber") return { ...base, result: toHex(header.number) };
      return rpcStub(request, PILOT_CHAIN_ID);
    } catch (error) {
      return { ...base, error: { code: 3, message: String(error), data: (error as { data?: Hex }).data } };
    }
  }

  async function submit(tx: Transaction) {
    if (decline) {
      decline = false;
      throw new Error("Wallet declined the transaction in the fixture");
    }
    if (tx.from?.toLowerCase() !== MEMBER) throw new Error("Unexpected stand-in wallet");
    await execute(tx, true);
    const hash = keccak256(toHex(receipts.size + 1, { size: 32 }));
    receipts.set(hash, {
      transactionHash: hash, transactionIndex: "0x0", blockNumber: toHex(header.number), blockHash: hash,
      from: MEMBER, to: tx.to, status: "0x1", type: "0x2", gasUsed: "0x5208",
      cumulativeGasUsed: "0x5208", effectiveGasPrice: "0x1", logs: [],
      logsBloom: "0x" + "00".repeat(256), contractAddress: null,
    });
    return hash;
  }

  async function browser(capture?: (page: Page) => Promise<void>) {
    const native = await launchPilotBrowser();
    const wrapped = browserWithPageHooks(native, async (page) => {
      await page.exposeFunction("sendToFixture", submit);
      await page.addInitScript(standInWalletScript({ miniPay: false, chainId: PILOT_CHAIN_ID }) + `
        (() => {
          let chainId = "${toHex(PILOT_CHAIN_ID)}";
          const listeners = new Set();
          window.fixtureSwitchChain = (next) => {
            chainId = next;
            listeners.forEach((listener) => listener(next));
          };
          const decorate = (wallet) => {
            const request = wallet.request.bind(wallet);
            return {
              ...wallet,
              on: (event, listener) => { if (event === "chainChanged") listeners.add(listener); },
              removeListener: (event, listener) => { if (event === "chainChanged") listeners.delete(listener); },
              request: async ({ method, params }) => {
                if (method === "eth_sendTransaction") return window.sendToFixture(params[0]);
                if (method === "eth_chainId") return chainId;
                if (method === "wallet_switchEthereumChain") {
                  window.fixtureSwitchChain(params[0].chainId);
                  return null;
                }
                return request({ method, params });
              }
            };
          };
          let provider = decorate(window.ethereum);
          Object.defineProperty(window, "ethereum", {
            configurable: true, get: () => provider, set: (wallet) => { provider = decorate(wallet); }
          });
        })();
      `);
      await page.route("**/*", async (route) => {
        const request = route.request();
        if (request.method() !== "POST" || !request.postData()) return route.fallback();
        let body: RpcRequest | RpcRequest[];
        try { body = request.postDataJSON(); } catch { return route.fallback(); }
        if (!(Array.isArray(body) ? body[0] : body)?.method) return route.fallback();
        const json = Array.isArray(body) ? await Promise.all(body.map(response)) : await response(body);
        return route.fulfill({ json, headers: { "access-control-allow-origin": "*" } });
      });
    }, capture);
    return { browser: wrapped, close: () => native.close() };
  }

  return {
    ...chain,
    browser,
    holdReads: (gate: Promise<void>) => { readGate = gate; },
    failReads: (fail: boolean) => { failReads = fail; },
    declineNextSend: () => { decline = true; },
  };
}
