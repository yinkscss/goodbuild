// Deploys GoodBuildCashout (D199): one-tap cash out, G$ to exactly the USDC Paycrest asked for. Dry run by default.
//
//   node scripts/compile-credits.mjs
//   CASHOUT_ADMIN=0x… DEPLOYER_KEY_FILE=/run/secrets/gas_wallet_key CONFIRM_MAINNET=yes node scripts/deploy-cashout.mjs --send
//
// Celo mainnet only: the route (GoodDollar's Mento broker, then Uniswap v3 USDm/USDC 0.01%) exists only there. The admin
// can only pause new cash outs and hand the role on. The deployer key pays gas only and is never printed.
import fs from "node:fs";
import path from "node:path";
import { createPublicClient, createWalletClient, getAddress, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { celo } from "viem/chains";

// Same values as src/lib/cashout/contract.ts (verified on-chain, 4 Dec 2026).
const CELO = {
  gd: "0x62B8B11039FcfE5aB0C56E502b1C372A3d2a9c7A",
  usdm: "0x765DE816845861e75A25fCA122bb6898B8B1282a",
  usdc: "0xcebA9300f2b948710d2653dD7B07f33A8B32118C",
  gdBroker: "0x88de45906D4F5a57315c133620cfa484cB297541",
  gdExchangeProvider: "0x2fFBB49055d487DdBBb0C052Cd7c2a02A7971e41",
  gdExchangeId: "0xba77f5c7bb3317643c6d81d1ef3f9913561741d92095f88efa402faf2cbe9124",
  uniswapRouter02: "0x5615CDAb10dc425a742d643d949a7F474C01abc4",
  usdmUsdcFee: 100,
};

const root = path.resolve(import.meta.dirname, "..");
if (!/^0x[0-9a-fA-F]{40}$/.test(process.env.CASHOUT_ADMIN ?? "")) throw new Error("CASHOUT_ADMIN (the admin wallet) is required");
const admin = getAddress(process.env.CASHOUT_ADMIN);
const artifact = JSON.parse(fs.readFileSync(path.join(root, "contracts/build/GoodBuildCashout.json"), "utf8"));
const args = [admin, CELO.gd, CELO.usdm, CELO.usdc, CELO.gdBroker, CELO.gdExchangeProvider, CELO.gdExchangeId, CELO.uniswapRouter02, CELO.usdmUsdcFee];
console.log(`Network Celo (42220); GoodBuildCashout, ${(artifact.bytecode.length - 2) / 2} bytes; admin ${admin}`);
if (!process.argv.includes("--send")) {
  console.log("Dry run. Add --send (and a deployer key) to deploy.");
  process.exit(0);
}
if (process.env.CONFIRM_MAINNET !== "yes") throw new Error("Mainnet deploy needs CONFIRM_MAINNET=yes");
const key = (process.env.DEPLOYER_KEY_FILE ? fs.readFileSync(process.env.DEPLOYER_KEY_FILE, "utf8") : process.env.DEPLOYER_PRIVATE_KEY ?? "").trim();
if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error("A deployer key is required (DEPLOYER_KEY_FILE or DEPLOYER_PRIVATE_KEY)");
const account = privateKeyToAccount(key);
const rpc = process.env.CELO_RPC_URL ? http(process.env.CELO_RPC_URL) : http();
const pub = createPublicClient({ chain: celo, transport: rpc });
const wallet = createWalletClient({ account, chain: celo, transport: rpc });
const hash = await wallet.deployContract({ abi: artifact.abi, bytecode: artifact.bytecode, args });
console.log(`Sent ${hash}, waiting…`);
const receipt = await pub.waitForTransactionReceipt({ hash });
if (receipt.status !== "success" || !receipt.contractAddress) throw new Error("Deploy failed");
// Read back after a short wait: a just-mined contract can be missing on another RPC node for a moment.
let readAdmin = null;
for (let i = 0; i < 10 && !readAdmin; i++) {
  try {
    readAdmin = await pub.readContract({ address: receipt.contractAddress, abi: artifact.abi, functionName: "admin" });
  } catch {
    await new Promise((r) => setTimeout(r, 3000));
  }
}
console.log(`Admin read back from the chain: ${readAdmin ?? "not yet readable, check on Celoscan"}`);
console.log(`Set on the server: CASHOUT_CONTRACT_42220=${receipt.contractAddress} (block ${receipt.blockNumber}).`);
