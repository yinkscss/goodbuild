import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { decodeFunctionData, encodeFunctionData, encodeFunctionResult, parseAbi, type Hex } from "viem";
import { celo } from "viem/chains";

import { CHECK_WALLET, standInWalletScript } from "../game-check";
import { rpcStub } from "../run-check";

export const PILOT_CHAIN_ID = celo.id;
export const POLL_FACTORY = "0x1000000000000000000000000000000000000001";
const BALLOT = "0x1000000000000000000000000000000000000002";
const HASH = ("0x" + "22".repeat(32)) as Hex;
const abi = parseAbi([
  "function ballot() view returns (address)",
  "function getPoll(uint256 id) view returns ((address creator, uint64 endsAt, uint8 choices, string question))",
  "function results(uint256 id) view returns (uint256[])",
  "function choiceOf(uint256 id, address voter) view returns (int256)",
  "function vote(uint256 id, uint8 choice)",
]);

type PageHook = (page: Page) => Promise<void>;

export function launchPilotBrowser() {
  // PILOT_CHROMIUM points at a local Chromium when Playwright's pinned build isn't installed.
  const executablePath = process.env.PILOT_CHROMIUM || undefined;
  return chromium.launch({ headless: true, executablePath, args: executablePath ? ["--single-process", "--no-zygote"] : [] });
}

/** Keep GoodBuild's publication, sandbox routing and probes. Customize only the test context/page. */
export function browserWithPageHooks(browser: Browser, setup: PageHook, afterFirstLoad?: PageHook, overrides?: BrowserContextOptions): Browser {
  return new Proxy(browser, {
    get(target, key, receiver) {
      if (key !== "newContext") return Reflect.get(target, key, receiver);
      return async (options?: BrowserContextOptions) => {
        const context = await target.newContext({ ...options, ...overrides });
        const newPage = context.newPage.bind(context);
        let first = true;
        context.newPage = async () => {
          const page = await newPage();
          await setup(page);
          if (first && afterFirstLoad) {
            const goto = page.goto.bind(page);
            let captured = false;
            page.goto = async (...args) => {
              const response = await goto(...args);
              if (!captured) {
                captured = true;
                await afterFirstLoad(page);
              }
              return response;
            };
          }
          first = false;
          return page;
        };
        return context;
      };
    },
  });
}

type RpcTransaction = { to?: string; data?: Hex; from?: string };
type RpcRequest = { id?: number; method: string; params?: unknown[] };

export async function pollBrowser(question: string, afterFirstLoad?: PageHook) {
  const native = await launchPilotBrowser();
  const votes = [0, 0, 0];
  const recorded = new Map<string, number>();
  const endsAt = BigInt(Math.floor(Date.now() / 1000) + 86400 * 7);
  const receipt = {
    transactionHash: HASH, transactionIndex: "0x0", blockNumber: "0x1", blockHash: HASH,
    from: CHECK_WALLET, to: BALLOT, status: "0x1", type: "0x2", gasUsed: "0x5208",
    cumulativeGasUsed: "0x5208", effectiveGasPrice: "0x1", logs: [],
    logsBloom: "0x" + "00".repeat(256), contractAddress: null,
  };

  function findCall(transaction: RpcTransaction) {
    if (!transaction?.data) throw new Error("Missing calldata");
    const call = decodeFunctionData({ abi, data: transaction.data });
    const target = call.functionName === "ballot" ? POLL_FACTORY : BALLOT;
    if (transaction.to?.toLowerCase() !== target) throw new Error("Unexpected contract address");
    if (call.args && call.args[0] !== BigInt(1)) throw new Error("Unexpected ballot id");
    return call;
  }

  function vote(transaction: RpcTransaction, apply: boolean) {
    const call = findCall(transaction);
    const account = transaction.from?.toLowerCase();
    if (call.functionName !== "vote" || !account) throw new Error("Expected vote with sender");
    const option = call.args[1];
    if (!(option in votes)) throw new Error("Invalid option");
    if (recorded.has(account)) throw new Error("Wallet already voted");
    if (apply) {
      recorded.set(account, option);
      votes[option]++;
    }
  }

  function response(req: RpcRequest) {
    const base = { id: req.id ?? null, jsonrpc: "2.0" };
    try {
      if (req.method === "eth_getTransactionReceipt") {
        return { ...base, result: recorded.size && req.params?.[0] === HASH ? receipt : null };
      }
      if (req.method === "eth_call") {
        const transaction = req.params?.[0] as RpcTransaction;
        const call = findCall(transaction);
        switch (call.functionName) {
          case "ballot": return { ...base, result: encodeFunctionResult({ abi, functionName: "ballot", result: BALLOT }) };
          case "getPoll": return { ...base, result: encodeFunctionResult({ abi, functionName: "getPoll", result: { creator: POLL_FACTORY, choices: votes.length, endsAt, question } }) };
          case "results": return { ...base, result: encodeFunctionResult({ abi, functionName: "results", result: votes.map(BigInt) }) };
          case "choiceOf": return { ...base, result: encodeFunctionResult({ abi, functionName: "choiceOf", result: BigInt(recorded.get(call.args[1].toLowerCase()) ?? -1) }) };
          case "vote": vote(transaction, false); return { ...base, result: "0x" };
        }
      }
      return rpcStub(req, PILOT_CHAIN_ID);
    } catch (error) {
      return { ...base, error: { code: -32000, message: String(error) } };
    }
  }

  const browser = browserWithPageHooks(native, async (page) => {
    await page.exposeFunction("pilotSendVote", (transaction: RpcTransaction) => {
      vote(transaction, true);
      return HASH;
    });
    await page.addInitScript(standInWalletScript({ miniPay: false, chainId: PILOT_CHAIN_ID }) + `
      (() => {
        let wallet = window.ethereum;
        const decorate = (provider) => {
          const request = provider.request.bind(provider);
          return { ...provider, request: (args) => args.method === "eth_sendTransaction"
            ? window.pilotSendVote(args.params[0]) : request(args) };
        };
        wallet = decorate(wallet);
        Object.defineProperty(window, "ethereum", {
          configurable: true, get: () => wallet, set: (provider) => { wallet = decorate(provider); }
        });
      })();
    `);
    await page.route("**/*", (route) => {
      const request = route.request();
      if (request.method() !== "POST" || !request.postData()) return route.fallback();
      let body: RpcRequest | RpcRequest[];
      try {
        body = request.postDataJSON();
      } catch {
        return route.fallback();
      }
      const first = Array.isArray(body) ? body[0] : body;
      if (!first?.method) return route.fallback();
      return route.fulfill({
        json: Array.isArray(body) ? body.map(response) : response(body),
        headers: { "access-control-allow-origin": "*" },
      });
    });
  }, afterFirstLoad);
  return {
    browser,
    votes: () => [...votes],
    voteFromOutside: () => vote({
      from: "0x2000000000000000000000000000000000000001",
      to: BALLOT,
      data: encodeFunctionData({ abi, functionName: "vote", args: [BigInt(1), 1] }),
    }, true),
    close: () => native.close(),
  };
}
