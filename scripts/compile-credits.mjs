// Compiles contracts/GoodBuildCredits.sol with the pinned solc and writes contracts/build/GoodBuildCredits.json
// ({ abi, bytecode }). paris EVM and OpenZeppelin 5.1.0 (D17): no MCOPY, so it runs on every Celo node.
// Usage: node scripts/compile-credits.mjs
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const solc = require("solc");
const root = path.resolve(import.meta.dirname, "..");
const SOURCE = "contracts/GoodBuildCredits.sol";

function findImports(p) {
  if (p.includes("..")) return { error: `Invalid import ${p}` };
  const real = p.replace("@openzeppelin/contracts/", "@openzeppelin/contracts-paris/");
  try {
    return { contents: fs.readFileSync(path.join(root, "node_modules", real), "utf8") };
  } catch {
    return { error: `Not found: ${p}` };
  }
}

function compileFile(source, contract) {
  const input = {
    language: "Solidity",
    sources: { [source]: { content: fs.readFileSync(path.join(root, source), "utf8") } },
    settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "paris", outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } },
  };
  const out = JSON.parse(solc.compile(JSON.stringify(input), { import: findImports }));
  const errors = (out.errors ?? []).filter((e) => e.severity === "error");
  if (errors.length) throw new Error(errors.map((e) => e.formattedMessage).join("\n"));
  const c = out.contracts[source][contract];
  return { abi: c.abi, bytecode: `0x${c.evm.bytecode.object}` };
}

export const compileCredits = () => compileFile(SOURCE, "GoodBuildCredits");
/** The activity registry (D156), compiled the same way. */
export const compileRegistry = () => compileFile("contracts/GoodBuildRegistry.sol", "GoodBuildRegistry");
/** The free-credit check-in (D192), compiled the same way. */
export const compileClaims = () => compileFile("contracts/GoodBuildClaims.sol", "GoodBuildClaims");
/** The daily build (D197): one completion per day, optionally deploying the day's product with CREATE2. */
export const compileDaily = () => compileFile("contracts/GoodBuildDaily.sol", "GoodBuildDaily");
/** One-tap cash out (D201): G$ to exactly the USDC Paycrest asked for, in one transaction. */
export const compileCashout = () => compileFile("contracts/GoodBuildCashout.sol", "GoodBuildCashout");
/** The tap router (D256): every tap in a GoodBuild app goes through it, so it counts as GoodBuild activity. */
export const compileTap = () => compileFile("contracts/GoodBuildTap.sol", "GoodBuildTap");
/** Its fixed address: an upgradeable proxy whose admin is the owner's wallet (D256). */
export const compileTapProxy = () => compileFile("contracts/GoodBuildTapProxy.sol", "GoodBuildTapProxy");
/** Every play of a GoodBuild game, and the G$ store in it (D275). */
export const compileArcade = () => compileFile("contracts/GoodBuildArcade.sol", "GoodBuildArcade");
/** Test apps for the tap router: one that trusts it, one that doesn't. */
export const compileTapTestApp = (name) => compileFile("scripts/solidity/goodbuild/TapTestApps.sol", name);
/** Test stand-ins for the cash out's token, broker and router. */
export const compileCashoutMock = (name) => compileFile("scripts/solidity/goodbuild/CashoutMocks.sol", name);
/** The Sepolia stand-in for G$ (ERC-677 transferAndCall, faucet), compiled for tests and the Sepolia rehearsal. */
export const compileTestGd = () => compileFile("scripts/solidity/goodbuild/TestGoodDollar.sol", "TestGoodDollar");

if (process.argv[1] === import.meta.filename) {
  const artifact = compileCredits();
  fs.mkdirSync(path.join(root, "contracts/build"), { recursive: true });
  fs.writeFileSync(path.join(root, "contracts/build/GoodBuildCredits.json"), JSON.stringify(artifact));
  console.log(`GoodBuildCredits compiled: ${(artifact.bytecode.length - 2) / 2} bytes`);
  const registry = compileRegistry();
  fs.writeFileSync(path.join(root, "contracts/build/GoodBuildRegistry.json"), JSON.stringify(registry));
  console.log(`GoodBuildRegistry compiled: ${(registry.bytecode.length - 2) / 2} bytes`);
  const claims = compileClaims();
  fs.writeFileSync(path.join(root, "contracts/build/GoodBuildClaims.json"), JSON.stringify(claims));
  console.log(`GoodBuildClaims compiled: ${(claims.bytecode.length - 2) / 2} bytes`);
  const daily = compileDaily();
  fs.writeFileSync(path.join(root, "contracts/build/GoodBuildDaily.json"), JSON.stringify(daily));
  console.log(`GoodBuildDaily compiled: ${(daily.bytecode.length - 2) / 2} bytes`);
  const cashout = compileCashout();
  fs.writeFileSync(path.join(root, "contracts/build/GoodBuildCashout.json"), JSON.stringify(cashout));
  console.log(`GoodBuildCashout compiled: ${(cashout.bytecode.length - 2) / 2} bytes`);
  const tap = compileTap();
  fs.writeFileSync(path.join(root, "contracts/build/GoodBuildTap.json"), JSON.stringify(tap));
  console.log(`GoodBuildTap compiled: ${(tap.bytecode.length - 2) / 2} bytes`);
  const tapProxy = compileTapProxy();
  fs.writeFileSync(path.join(root, "contracts/build/GoodBuildTapProxy.json"), JSON.stringify(tapProxy));
  console.log(`GoodBuildTapProxy compiled: ${(tapProxy.bytecode.length - 2) / 2} bytes`);
  const arcade = compileArcade();
  fs.writeFileSync(path.join(root, "contracts/build/GoodBuildArcade.json"), JSON.stringify(arcade));
  console.log(`GoodBuildArcade compiled: ${(arcade.bytecode.length - 2) / 2} bytes`);
}
