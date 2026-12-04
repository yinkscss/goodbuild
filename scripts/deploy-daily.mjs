// Deploys GoodBuildDaily (D197): the 28-day build's one transaction a day. Dry run by default.
//
//   node scripts/compile-credits.mjs
//   DAILY_ADMIN=0x… DEPLOYER_KEY_FILE=/run/secrets/gas_wallet_key CONFIRM_MAINNET=yes DAILY_NETWORK=celo node scripts/deploy-daily.mjs --send
//
// DAILY_ADMIN can only pause new completions and hand the role on. The deployer key pays gas only; it comes from a key
// file (DEPLOYER_KEY_FILE) or DEPLOYER_PRIVATE_KEY, and is never printed.
import fs from "node:fs";
import path from "node:path";
import { createPublicClient, createWalletClient, getAddress, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { celo, celoSepolia } from "viem/chains";

const root = path.resolve(import.meta.dirname, "..");
const chain = { celo, "celo-sepolia": celoSepolia }[process.env.DAILY_NETWORK ?? "celo-sepolia"];
if (!chain) throw new Error("DAILY_NETWORK must be celo or celo-sepolia");
if (!/^0x[0-9a-fA-F]{40}$/.test(process.env.DAILY_ADMIN ?? "")) throw new Error("DAILY_ADMIN (the admin wallet) is required");
const admin = getAddress(process.env.DAILY_ADMIN);
const artifact = JSON.parse(fs.readFileSync(path.join(root, "contracts/build/GoodBuildDaily.json"), "utf8"));
console.log(`Network ${chain.name} (${chain.id}); GoodBuildDaily, ${(artifact.bytecode.length - 2) / 2} bytes; admin ${admin}`);
if (!process.argv.includes("--send")) {
  console.log("Dry run. Add --send (and a deployer key) to deploy.");
  process.exit(0);
}
if (chain.id === 42220 && process.env.CONFIRM_MAINNET !== "yes") throw new Error("Mainnet deploy needs CONFIRM_MAINNET=yes");
const key = (process.env.DEPLOYER_KEY_FILE ? fs.readFileSync(process.env.DEPLOYER_KEY_FILE, "utf8") : process.env.DEPLOYER_PRIVATE_KEY ?? "").trim();
if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error("A deployer key is required (DEPLOYER_KEY_FILE or DEPLOYER_PRIVATE_KEY)");
const account = privateKeyToAccount(key);
const rpc = process.env.CELO_RPC_URL ? http(process.env.CELO_RPC_URL) : http();
const pub = createPublicClient({ chain, transport: rpc });
const wallet = createWalletClient({ account, chain, transport: rpc });
const hash = await wallet.deployContract({ abi: artifact.abi, bytecode: artifact.bytecode, args: [admin] });
console.log(`Sent ${hash}, waiting…`);
const receipt = await pub.waitForTransactionReceipt({ hash });
if (receipt.status !== "success" || !receipt.contractAddress) throw new Error("Deploy failed");
const readAdmin = await pub.readContract({ address: receipt.contractAddress, abi: artifact.abi, functionName: "admin" });
console.log(`Admin read back from the chain: ${readAdmin}`);
console.log(`Set on the server: DAILY_CONTRACT_${chain.id}=${receipt.contractAddress} (block ${receipt.blockNumber}).`);
