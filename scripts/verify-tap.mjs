// Submits GoodBuildTap, GoodBuildTapProxy and the ProxyAdmin the proxy created (D256) to Sourcify, using the exact
// standard JSON scripts/compile-credits.mjs compiles with (paris, 200 runs, OpenZeppelin 5.1.0 from contracts-paris).
//
//   node scripts/verify-tap.mjs <logic> <logicTx> <proxy> <proxyTx> <proxyAdmin>
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const solc = require("solc");
const root = path.resolve(import.meta.dirname, "..");
const [logic, logicTx, proxy, proxyTx, proxyAdmin] = process.argv.slice(2);
if (!proxyAdmin) throw new Error("usage: verify-tap.mjs <logic> <logicTx> <proxy> <proxyTx> <proxyAdmin>");

const sources = {};
const read = (p) => fs.readFileSync(path.join(root, "node_modules", p.replace("@openzeppelin/contracts/", "@openzeppelin/contracts-paris/")), "utf8");
function findImports(p) {
  if (p.includes("..")) return { error: `Invalid import ${p}` };
  try {
    const contents = read(p);
    sources[p] = { content: contents };
    return { contents };
  } catch {
    return { error: `Not found: ${p}` };
  }
}
for (const f of ["contracts/GoodBuildTap.sol", "contracts/GoodBuildTapProxy.sol"]) sources[f] = { content: fs.readFileSync(path.join(root, f), "utf8") };
const settings = { optimizer: { enabled: true, runs: 200 }, evmVersion: "paris", outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } };
const out = JSON.parse(solc.compile(JSON.stringify({ language: "Solidity", sources: { ...sources }, settings }), { import: findImports }));
const errors = (out.errors ?? []).filter((e) => e.severity === "error");
if (errors.length) throw new Error(errors.map((e) => e.formattedMessage).join("\n"));
const stdJsonInput = { language: "Solidity", sources, settings };
const compilerVersion = solc.version().replace(/\.Emscripten\.clang$/, "");

async function submit(address, contractIdentifier, creationTransactionHash) {
  const res = await fetch(`https://sourcify.dev/server/v2/verify/42220/${address}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ stdJsonInput, compilerVersion, contractIdentifier, creationTransactionHash }) });
  const body = await res.json().catch(() => ({}));
  if (!body.verificationId) return console.log(`${contractIdentifier} ${address}: ${res.status} ${JSON.stringify(body).slice(0, 300)}`);
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 3000));
    const job = await (await fetch(`https://sourcify.dev/server/v2/verify/${body.verificationId}`)).json();
    if (job.isJobCompleted) return console.log(`${contractIdentifier} ${address}: ${job.contract?.match ?? "failed"} ${job.error ? JSON.stringify(job.error).slice(0, 300) : ""}`);
  }
  console.log(`${contractIdentifier} ${address}: still checking`);
}

console.log(`solc ${compilerVersion}`);
await submit(logic, "contracts/GoodBuildTap.sol:GoodBuildTap", logicTx);
await submit(proxy, "contracts/GoodBuildTapProxy.sol:GoodBuildTapProxy", proxyTx);
await submit(proxyAdmin, "@openzeppelin/contracts/proxy/transparent/ProxyAdmin.sol:ProxyAdmin", proxyTx);
