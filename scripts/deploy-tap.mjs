// Deploys GoodBuildTap (D255): the tap logic, then GoodBuildTapProxy in front of it, whose upgrade is owned by
// TAP_ADMIN (the owner's admin wallet). The deploying key only pays gas and gets no rights. Dry run by default.
//
//   node scripts/compile-credits.mjs
//   TAP_ADMIN=0x… TAP_NETWORK=celo CONFIRM_MAINNET=yes KEY_FILE=/run/secrets/gas_wallet_key node scripts/deploy-tap.mjs --send
//
// TAP_NETWORK: "celo" (mainnet, 42220) or "celo-sepolia" (default). The key comes from KEY_FILE (a file, never printed)
// or DEPLOYER_PRIVATE_KEY. ARTIFACTS: the folder holding GoodBuildTap.json and GoodBuildTapProxy.json.
import fs from "node:fs";
import path from "node:path";
import { createPublicClient, createWalletClient, formatEther, getAddress, http, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { celo, celoSepolia } from "viem/chains";

const dir = process.env.ARTIFACTS ?? path.resolve(import.meta.dirname, "../contracts/build");
const chain = { celo, "celo-sepolia": celoSepolia }[process.env.TAP_NETWORK ?? "celo-sepolia"];
if (!chain) throw new Error("TAP_NETWORK must be celo or celo-sepolia");
const admin = getAddress(process.env.TAP_ADMIN ?? "");
const logicArt = JSON.parse(fs.readFileSync(path.join(dir, "GoodBuildTap.json"), "utf8"));
const proxyArt = JSON.parse(fs.readFileSync(path.join(dir, "GoodBuildTapProxy.json"), "utf8"));
const key = (process.env.KEY_FILE ? fs.readFileSync(process.env.KEY_FILE, "utf8") : process.env.DEPLOYER_PRIVATE_KEY ?? "").trim();
if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error("No deployer key (KEY_FILE or DEPLOYER_PRIVATE_KEY)");
const account = privateKeyToAccount(key);
const rpc = process.env.CELO_RPC_URL ? http(process.env.CELO_RPC_URL) : http();
const pub = createPublicClient({ chain, transport: rpc });
console.log(`Network ${chain.name} (${chain.id}); deployer ${account.address} holds ${formatEther(await pub.getBalance({ address: account.address }))} CELO; upgrade admin ${admin}`);
if (!process.argv.includes("--send")) {
  console.log("Dry run. Add --send to deploy.");
  process.exit(0);
}
if (chain.id === 42220 && process.env.CONFIRM_MAINNET !== "yes") throw new Error("Mainnet deploy needs CONFIRM_MAINNET=yes");
const wallet = createWalletClient({ account, chain, transport: rpc });
const deploy = async (name, art, args) => {
  const hash = await wallet.deployContract({ abi: art.abi, bytecode: art.bytecode, args });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success" || !r.contractAddress) throw new Error(`${name} deploy failed (${hash})`);
  console.log(`${name} at ${r.contractAddress} (tx ${hash}, block ${r.blockNumber})`);
  return r;
};
const logic = (await deploy("GoodBuildTap (logic)", logicArt, [])).contractAddress;
const proxyReceipt = await deploy("GoodBuildTapProxy (the address apps use)", proxyArt, [logic, admin]);
const proxy = proxyReceipt.contractAddress;
// The ProxyAdmin's address is in the proxy's ERC-1967 admin slot; read it back with the block, so a lagging node can't miss it.
const ADMIN_SLOT = "0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103";
const proxyAdmin = getAddress(`0x${(await pub.getStorageAt({ address: proxy, slot: ADMIN_SLOT, blockNumber: proxyReceipt.blockNumber })).slice(-40)}`);
const owner = await pub.readContract({ address: proxyAdmin, abi: parseAbi(["function owner() view returns (address)"]), functionName: "owner", blockNumber: proxyReceipt.blockNumber });
console.log(`ProxyAdmin ${proxyAdmin}, owned by ${owner}`);
if (getAddress(owner) !== admin) throw new Error("The ProxyAdmin's owner isn't TAP_ADMIN");
console.log(`Set on the server: TAP_CONTRACT_${chain.id}=${proxy}. Verify on Sourcify, and ask the S5 organisers to register ${proxy}.`);
