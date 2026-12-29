// Deploys GoodBuildArcade (D275): every play of a GoodBuild game, and the G$ store in it. Dry run by default.
//
//   node scripts/compile-credits.mjs
//   ARCADE_ADMIN=0x… DEPLOYER_KEY_FILE=/run/secrets/gas_wallet_key CONFIRM_MAINNET=yes node scripts/deploy-arcade.mjs --send
//
// Celo mainnet only, because the store takes the real G$. ARCADE_ADMIN can add items, set prices and pause buying; it
// never holds anyone's G$. The deployer key pays gas only, gets no rights and is never printed.
import fs from "node:fs";
import path from "node:path";
import { createPublicClient, createWalletClient, getAddress, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { celo } from "viem/chains";

/** G$ on Celo, the same value as src/lib/cashout/contract.ts. */
const GD = "0x62B8B11039FcfE5aB0C56E502b1C372A3d2a9c7A";

const root = path.resolve(import.meta.dirname, "..");
if (!/^0x[0-9a-fA-F]{40}$/.test(process.env.ARCADE_ADMIN ?? "")) throw new Error("ARCADE_ADMIN (the admin wallet) is required");
const admin = getAddress(process.env.ARCADE_ADMIN);
const artifact = JSON.parse(fs.readFileSync(path.join(root, "contracts/build/GoodBuildArcade.json"), "utf8"));
console.log(`Network Celo (42220); GoodBuildArcade, ${(artifact.bytecode.length - 2) / 2} bytes; admin ${admin}; G$ ${GD}`);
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
const hash = await wallet.deployContract({ abi: artifact.abi, bytecode: artifact.bytecode, args: [admin, GD] });
console.log(`Sent ${hash}, waiting…`);
const receipt = await pub.waitForTransactionReceipt({ hash });
if (receipt.status !== "success" || !receipt.contractAddress) throw new Error("Deploy failed");
// Read back after a short wait: a just-mined contract can be missing on another RPC node for a moment.
let owner = null;
for (let i = 0; i < 10 && !owner; i++) {
  try {
    owner = await pub.readContract({ address: receipt.contractAddress, abi: artifact.abi, functionName: "owner" });
  } catch {
    await new Promise((r) => setTimeout(r, 3000));
  }
}
console.log(`GoodBuildArcade at ${receipt.contractAddress} (block ${receipt.blockNumber}); owner read back: ${owner ?? "not yet readable, check on Celoscan"}`);
if (owner && getAddress(owner) !== admin) throw new Error("The owner isn't ARCADE_ADMIN");
