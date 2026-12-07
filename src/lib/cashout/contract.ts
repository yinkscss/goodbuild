import { parseAbi, type Address, type Hex } from "viem";

/**
 * One-tap cash out (D201). Addresses verified on Celo mainnet on 4 Dec 2026:
 * - G$, CUSD (now "USDm"), MentoBroker, MentoExchangeProvider and CUSDExchangeId from GoodDollar's
 *   releases/deployment.json ("production-celo"); the broker lists exactly that provider (getExchangeProviders), and
 *   getAmountIn(G$ -> USDm, 1 USDm) answered ~8,827 G$.
 * - USDC from Paycrest's GET /v2/tokens?network=celo and its symbol()/decimals() on-chain (USDC, 6).
 * - Uniswap v3 on Celo: factory getPool(USDm, USDC, 100) = 0x3475…F1E0 (the only pool with liquidity, about $320 on
 *   4 Dec 2026), QuoterV2 quoted 5 USDC for 5.0001 USDm, SwapRouter02 has code. Mento's own v2 pools have no USDm/USDC
 *   pair (BiPoolManager.getExchanges), so the second hop goes through Uniswap.
 * - G$ supports EIP-2612: DOMAIN_SEPARATOR matches name "GoodDollar", version "1", chain 42220; permit() exists
 *   (a bad signature reverts with "ECDSA: invalid signature").
 */
export const CELO = {
  chainId: 42220,
  gd: "0x62B8B11039FcfE5aB0C56E502b1C372A3d2a9c7A",
  usdm: "0x765DE816845861e75A25fCA122bb6898B8B1282a",
  usdc: "0xcebA9300f2b948710d2653dD7B07f33A8B32118C",
  gdBroker: "0x88de45906D4F5a57315c133620cfa484cB297541",
  gdExchangeProvider: "0x2fFBB49055d487DdBBb0C052Cd7c2a02A7971e41",
  gdExchangeId: "0xba77f5c7bb3317643c6d81d1ef3f9913561741d92095f88efa402faf2cbe9124",
  uniswapRouter02: "0x5615CDAb10dc425a742d643d949a7F474C01abc4",
  uniswapQuoterV2: "0x82825d0554fA07f7FC52Ab63c961F330fdEFa8E8",
  usdmUsdcFee: 100,
} as const satisfies Record<string, Address | Hex | number>;

/** G$'s EIP-712 domain for permit, read back from its DOMAIN_SEPARATOR. */
export const GD_PERMIT_DOMAIN = { name: "GoodDollar", version: "1", chainId: CELO.chainId, verifyingContract: CELO.gd } as const;
export const PERMIT_TYPES = {
  Permit: [
    { name: "owner", type: "address" },
    { name: "spender", type: "address" },
    { name: "value", type: "uint256" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

export const CASHOUT_ABI = parseAbi([
  "struct Permit { uint256 value; uint256 deadline; uint8 v; bytes32 r; bytes32 s; }",
  "function cashOut(uint256 maxGdIn, uint256 usdmMax, uint256 usdcOut, address payTo, bytes32 orderRef, Permit p) returns (uint256 gdSpent)",
  "function paused() view returns (bool)",
  "function admin() view returns (address)",
  "function setPaused(bool p)",
  "function setAdmin(address next)",
  "event CashedOut(address indexed account, bytes32 indexed orderRef, uint256 gdIn, uint256 usdcOut, address payTo)",
]);

export const ERC20_ABI = parseAbi([
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function balanceOf(address a) view returns (uint256)",
  "function nonces(address owner) view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)",
]);

export const BROKER_ABI = parseAbi([
  "function getAmountIn(address exchangeProvider, bytes32 exchangeId, address tokenIn, address tokenOut, uint256 amountOut) view returns (uint256)",
]);

export const QUOTER_ABI = parseAbi([
  "function quoteExactOutputSingle((address tokenIn, address tokenOut, uint256 amount, uint24 fee, uint160 sqrtPriceLimitX96) params) returns (uint256 amountIn, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)",
]);

/**
 * The deployed GoodBuildCashout, or null until `deploy/launch-cashout.sh` sets it. Server only, read at runtime (not a
 * NEXT_PUBLIC_ variable, which Next would bake in at build time): the browser gets the address from /api/cashout/start.
 */
export function cashoutContract(env: Record<string, string | undefined> = process.env): Address | null {
  const a = env.CASHOUT_CONTRACT_42220?.trim();
  return a && /^0x[0-9a-fA-F]{40}$/.test(a) ? (a as Address) : null;
}

/** No permit: the wallet already allowed GoodBuildCashout to pull its G$. */
export const ZERO_PERMIT = { value: BigInt(0), deadline: BigInt(0), v: 0, r: `0x${"0".repeat(64)}`, s: `0x${"0".repeat(64)}` } as const;
