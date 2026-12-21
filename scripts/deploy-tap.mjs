// Deploys GoodBuildTap (D255): every tap in a GoodBuild app goes through it so it counts as GoodBuild activity. No constructor arguments, no owner. Dry run by default.
//
//   node scripts/compile-credits.mjs
//   DEPLOYER_PRIVATE_KEY=0x… CONFIRM_MAINNET=yes TAP_NETWORK=celo node scripts/deploy-tap.mjs --send
//
// TAP_NETWORK: "celo" (mainnet, 42220) or "celo-sepolia" (default). The deployer key pays gas only.
import fs from "node:fs";
import path from "node:path";
import { createPublicClient, createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { celo, celoSepolia } from "viem/chains";

const root = path.resolve(import.meta.dirname, "..");
const chain = { celo, "celo-sepolia": celoSepolia }[process.env.TAP_NETWORK ?? "celo-sepolia"];
if (!chain) throw new Error("TAP_NETWORK must be celo or celo-sepolia");
const artifact = JSON.parse(fs.readFileSync(path.join(root, "contracts/build/GoodBuildTap.json"), "utf8"));
console.log(`Network ${chain.name} (${chain.id}); GoodBuildTap, ${(artifact.bytecode.length - 2) / 2} bytes`);
if (!process.argv.includes("--send")) {
  console.log("Dry run. Add --send (and DEPLOYER_PRIVATE_KEY) to deploy.");
  process.exit(0);
}
if (chain.id === 42220 && process.env.CONFIRM_MAINNET !== "yes") throw new Error("Mainnet deploy needs CONFIRM_MAINNET=yes");
if (!process.env.DEPLOYER_PRIVATE_KEY) throw new Error("DEPLOYER_PRIVATE_KEY is required");
const account = privateKeyToAccount(process.env.DEPLOYER_PRIVATE_KEY);
const rpc = process.env.CELO_RPC_URL ? http(process.env.CELO_RPC_URL) : http();
const pub = createPublicClient({ chain, transport: rpc });
const wallet = createWalletClient({ account, chain, transport: rpc });
const hash = await wallet.deployContract({ abi: artifact.abi, bytecode: artifact.bytecode });
console.log(`Sent ${hash}, waiting…`);
const receipt = await pub.waitForTransactionReceipt({ hash });
if (receipt.status !== "success" || !receipt.contractAddress) throw new Error("Deploy failed");
console.log(`GoodBuildTap at ${receipt.contractAddress} (block ${receipt.blockNumber}).`);
console.log(`Set on the server: TAP_CONTRACT_${chain.id}=${receipt.contractAddress}. Then verify the source on Sourcify, and ask the S5 organizers to register this address for GoodBuildIt.`);
