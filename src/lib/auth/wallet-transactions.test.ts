import { beforeEach, describe, expect, it, vi } from "vitest";
import { celo, celoSepolia } from "viem/chains";
import { parseGwei, type WalletClient } from "viem";

const fees = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("@/lib/celo-fees", async (original) => ({ ...(await original<typeof import("@/lib/celo-fees")>()), celoFees: fees.read }));

import { STABLECOINS } from "@/config/stablecoins";
import { celoFees as realCeloFees } from "@/lib/celo-fees";
import { formatWalletTransactionRequest, miniPayFeeCurrency, sendWalletTransaction, walletErrorDetail, walletTransactionError, walletTransactionOptions, writeWalletContract } from "./wallet-transactions";

describe("MiniPay wallet transactions", () => {
  const account = "0x00000000000000000000000000000000000000aa" as const;

  it("uses a legacy transaction and the fee adapter for a funded stablecoin", async () => {
    const balances = new Map([
      [STABLECOINS[42220].USDT.address.toLowerCase(), BigInt(0)],
      [STABLECOINS[42220].USDC.address.toLowerCase(), BigInt(10_000)],
    ]);
    const readBalance = vi.fn(async (address: `0x${string}`) => balances.get(address.toLowerCase()) ?? BigInt(0));

    const feeCurrency = await miniPayFeeCurrency(42220, readBalance, account);

    expect(feeCurrency).toBe(STABLECOINS[42220].USDC.feeCurrency);
    expect(walletTransactionOptions("minipay", feeCurrency)).toEqual({ type: "legacy", feeCurrency });
  });

  it("prefers the stablecoin with the largest dollar balance", async () => {
    const balances = new Map([
      [STABLECOINS[42220].USDT.address.toLowerCase(), BigInt(30_000)],
      [STABLECOINS[42220].USDC.address.toLowerCase(), BigInt(15_000)],
    ]);
    const feeCurrency = await miniPayFeeCurrency(42220, async (address) => balances.get(address.toLowerCase()) ?? BigInt(0), account);

    expect(feeCurrency).toBe(STABLECOINS[42220].USDT.feeCurrency);
  });

  it("uses legacy native-fee transactions when no fee-token balance is readable", async () => {
    const feeCurrency = await miniPayFeeCurrency(42220, async () => { throw new Error("RPC unavailable"); }, account);

    expect(feeCurrency).toBeNull();
    expect(walletTransactionOptions("minipay", feeCurrency)).toEqual({ type: "legacy" });
  });

  it("removes EIP-1559 fields while preserving the rest of a MiniPay request", () => {
    expect(formatWalletTransactionRequest({
      data: "0x1234",
      gas: BigInt(400_000),
      maxFeePerGas: BigInt(10),
      maxPriorityFeePerGas: BigInt(1),
    }, "minipay", null)).toEqual({ data: "0x1234", gas: BigInt(400_000), type: "legacy" });
  });

  it("sends a MiniPay contract call with the selected fee adapter", async () => {
    const writeContract = vi.fn(async () => "0xhash" as const);
    const wallet = { address: account, chainId: 42220, kind: "external" as const, externalId: "minipay" as const, label: "MiniPay" };
    const client = { writeContract } as unknown as WalletClient;
    const readBalance = async (token: `0x${string}`) => token.toLowerCase() === STABLECOINS[42220].USDC.address.toLowerCase() ? BigInt(10_000) : BigInt(0);

    await writeWalletContract(client, wallet, { account, chain: celo, address: STABLECOINS[42220].USDC.address, abi: [], functionName: "transfer" }, readBalance);

    expect(writeContract).toHaveBeenCalledWith(expect.objectContaining({ type: "legacy", feeCurrency: STABLECOINS[42220].USDC.feeCurrency }));
  });

  it("does not change transaction options for other wallets", () => {
    expect(walletTransactionOptions(undefined, STABLECOINS[42220].USDC.feeCurrency)).toEqual({});
    expect(walletTransactionOptions("metamask", STABLECOINS[42220].USDC.feeCurrency)).toEqual({});
    const request = { maxFeePerGas: BigInt(1) };
    expect(formatWalletTransactionRequest(request, "metamask", null)).toBe(request);
  });

  it("hides raw MiniPay RPC arguments and gives a safe prepare-error code", () => {
    const error = new Error("An internal error was received. Request Arguments: data: 0xsecret-calldata");
    const message = walletTransactionError(error, "minipay");

    expect(message).toContain("MP-PREPARE");
    expect(message).not.toContain("secret-calldata");
  });

  it("pays with the coin the server covered the fee in, whatever else the wallet holds (D214)", async () => {
    const sendTransaction = vi.fn(async () => "0xhash" as const);
    const client = { sendTransaction } as unknown as WalletClient;
    const usdm = STABLECOINS[42220].USDM.feeCurrency;
    const readBalance = vi.fn(async () => BigInt(10) ** BigInt(9));
    await sendWalletTransaction(client, { externalId: "minipay" } as never, { account, chain: celo, to: account, data: "0x12", feeCurrency: usdm }, readBalance);
    expect(sendTransaction).toHaveBeenCalledWith(expect.objectContaining({ type: "legacy", feeCurrency: usdm }));
  });

  it("drops the fee-coin hint for wallets other than MiniPay", async () => {
    const sendTransaction = vi.fn(async (_request: unknown) => "0xhash" as const);
    const client = { sendTransaction } as unknown as WalletClient;
    await sendWalletTransaction(client, { externalId: "metamask" } as never, { account, chain: celo, to: account, data: "0x12", feeCurrency: STABLECOINS[42220].USDM.feeCurrency });
    expect(sendTransaction.mock.calls[0][0]).not.toHaveProperty("feeCurrency");
  });

  it("keeps MiniPay's error code and reason but not addresses or amounts", () => {
    const error = { name: "InternalRpcError", code: -32603, shortMessage: "An internal error was received.", cause: { message: "gas estimation failed for 0x00000000000000000000000000000000000000aa: insufficient balance 123456789 in fee currency" } };
    const detail = walletErrorDetail(error);
    expect(detail).toContain("InternalRpcError");
    expect(detail).toContain("-32603");
    expect(detail).toContain("insufficient balance");
    expect(detail).not.toContain("00aa");
    expect(detail).not.toContain("123456789");
  });
});

describe("the Celo fee cap (D239)", () => {
  const account = "0x00000000000000000000000000000000000000aa" as const;
  const CAP = { maxFeePerGas: parseGwei("401"), maxPriorityFeePerGas: parseGwei("1") };
  beforeEach(() => { fees.read.mockClear(); fees.read.mockImplementation(async () => CAP); });

  it("never reads the base fee under the 200 gwei floor", async () => {
    const actual = await vi.importActual<typeof import("@/lib/celo-fees")>("@/lib/celo-fees");
    const client = (base: bigint | null) => ({ getBlock: async () => ({ baseFeePerGas: base }), estimateMaxPriorityFeePerGas: async () => parseGwei("1") }) as never;
    expect(await actual.celoFees(client(parseGwei("25")))).toEqual({ maxFeePerGas: parseGwei("401"), maxPriorityFeePerGas: parseGwei("1") });
    expect(await actual.celoFees(client(null))).toEqual({ maxFeePerGas: parseGwei("401"), maxPriorityFeePerGas: parseGwei("1") });
    expect(await actual.celoFees(client(parseGwei("300")))).toEqual({ maxFeePerGas: parseGwei("601"), maxPriorityFeePerGas: parseGwei("1") });
    expect(realCeloFees).toBe(fees.read);
  });

  it("sets the cap on a MetaMask (or any non-MiniPay) Celo write", async () => {
    const writeContract = vi.fn(async (_request: unknown) => "0xhash" as const);
    await writeWalletContract({ writeContract } as unknown as WalletClient, { externalId: "metamask" } as never, { account, chain: celo, address: account, abi: [], functionName: "pay" });
    expect(writeContract.mock.calls[0][0]).toMatchObject(CAP);
    const sendTransaction = vi.fn(async (_request: unknown) => "0xhash" as const);
    await sendWalletTransaction({ sendTransaction } as unknown as WalletClient, null, { account, chain: celo, to: account, data: "0x12" });
    expect(sendTransaction.mock.calls[0][0]).toMatchObject(CAP);
  });

  it("still caps above the floor when the fee can't be read", async () => {
    fees.read.mockImplementationOnce(async () => { throw new Error("HTTP request failed"); });
    const writeContract = vi.fn(async (_request: unknown) => "0xhash" as const);
    await writeWalletContract({ writeContract } as unknown as WalletClient, null, { account, chain: celo, address: account, abi: [], functionName: "pay" });
    expect(writeContract.mock.calls[0][0]).toMatchObject({ maxFeePerGas: parseGwei("400") });
  });

  it("leaves a request with its own fees, another chain, and MiniPay alone", async () => {
    const writeContract = vi.fn(async (_request: unknown) => "0xhash" as const);
    const client = { writeContract } as unknown as WalletClient;
    await writeWalletContract(client, null, { account, chain: celo, address: account, abi: [], functionName: "pay", maxFeePerGas: BigInt(7) });
    expect(writeContract.mock.calls[0][0]).toMatchObject({ maxFeePerGas: BigInt(7) });
    await writeWalletContract(client, null, { account, chain: celoSepolia, address: account, abi: [], functionName: "pay" });
    expect(writeContract.mock.calls[1][0]).not.toHaveProperty("maxFeePerGas");
    await writeWalletContract(client, { externalId: "minipay" } as never, { account, chain: celo, address: account, abi: [], functionName: "pay" }, async () => BigInt(0));
    expect(writeContract.mock.calls[2][0]).not.toHaveProperty("maxFeePerGas");
    expect(writeContract.mock.calls[2][0]).toMatchObject({ type: "legacy" });
    expect(fees.read).not.toHaveBeenCalled();
  });
});
