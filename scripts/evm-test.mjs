// Run generated contract tests in a local in-memory EVM (P16), in a child process so a
// looping test can't block the web server. Reads {tests, abis, targets, enums} JSON on stdin and writes
// {results, untested} JSON. Each test contract's `test*()` functions run in a fresh EVM: deploy the
// test contract, call setUp() if present, then the test. A test passes when it doesn't revert.
//
// D280: a test function with parameters is a fuzz test, run FUZZ_RUNS times with edge values and then
// random ones. The values come from a seed made of the test's name, so the same files always give the
// same result (a resumed build and the deploy gate both run the tests again). warp(seconds) in Test.sol
// moves the clock. `untested` lists the project's own state-changing functions that no passing test
// called successfully.
import { createEVM } from "@ethereumjs/evm";
import { Common, Hardfork, Mainnet } from "@ethereumjs/common";
import { createAddressFromString, createZeroAddress, hexToBytes, bytesToHex } from "@ethereumjs/util";
import { decodeErrorResult, encodeFunctionData, keccak256 } from "viem";

const GAS = 30_000_000n;
/** Native CELO each test contract starts with. */
const TEST_CELO = 1_000n * 10n ** 18n;
const CALLER = createAddressFromString("0x1000000000000000000000000000000000000001");
/** Tests see a realistic clock (block.timestamp = TIMESTAMP), so "an expired deadline" can be expressed. */
export const TIMESTAMP = 1_750_000_000n;
/** Times each fuzz test runs, edge values first. A count, never a time limit, so results repeat. */
export const FUZZ_RUNS = 24;
/** Test.sol's warp(seconds) calls this address. Only this runner has it: on a real network nothing is there. */
const CLOCK = createAddressFromString("0x000000000000000000000000000000000c10c000");
const MAX_WARP = 100n * 365n * 86_400n;
// Same shape as @ethereumjs/evm's defaultBlock(), with a real timestamp and number. One per test: warp() moves it.
const newBlock = () => ({
  header: {
    number: 1n,
    coinbase: createZeroAddress(),
    timestamp: TIMESTAMP,
    difficulty: 0n,
    prevRandao: new Uint8Array(32),
    gasLimit: GAS,
    baseFeePerGas: undefined,
    slotNumber: 0n,
    getBlobGasPrice: () => undefined,
  },
});

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => (raw += c));
process.stdin.on("end", () => {
  main(JSON.parse(raw)).then(
    (out) => process.stdout.write(JSON.stringify(out)),
    (e) => process.stdout.write(JSON.stringify({ fatal: String(e?.stack ?? e) })),
  );
});

/** A small seeded generator (a hash chain that starts from the test's name), so "random" values are the same every run. */
function randomFrom(seed) {
  let state = BigInt(keccak256(new TextEncoder().encode(seed)));
  return () => (state = BigInt(keccak256(`0x${state.toString(16).padStart(64, "0")}`)));
}

/**
 * A value for one parameter: `run` 0 to 2 are the edges (zero, one, the largest), later runs are random at every size.
 * `enums` is how many choices each enum has: the ABI calls an enum uint8, and Solidity refuses a number past its last choice.
 */
function fuzzValue(input, run, next, enums) {
  const array = /^(.*)\[(\d*)\]$/.exec(input.type);
  if (array) {
    const length = array[2] ? Number(array[2]) : run === 0 ? 0 : Number(next() % 4n);
    return Array.from({ length }, () => fuzzValue({ ...input, type: array[1] }, run, next, enums));
  }
  if (input.type === "tuple") {
    const values = (input.components ?? []).map((c) => fuzzValue(c, run, next, enums));
    return (input.components ?? []).every((c) => c.name) ? Object.fromEntries(input.components.map((c, i) => [c.name, values[i]])) : values;
  }
  const choices = enums[(input.internalType ?? "").replace(/^enum /, "").replace(/\[.*$/, "")];
  if (choices && input.type === "uint8") return [0n, 1n % BigInt(choices), BigInt(choices) - 1n][run] ?? next() % BigInt(choices);
  const int = /^(u?)int(\d*)$/.exec(input.type);
  if (int) {
    const bits = BigInt(int[2] || 256) - (int[1] ? 0n : 1n);
    const max = (1n << bits) - 1n;
    if (run < 3) return [0n, 1n, max][run];
    if (run === 3 && !int[1]) return -max - 1n; // the smallest: negating it overflows
    const value = next() % (1n << ((next() % bits) + 1n));
    return !int[1] && next() % 2n ? -value : value;
  }
  if (input.type === "bool") return run < 2 ? run === 1 : next() % 2n === 1n;
  const word = next().toString(16).padStart(64, "0");
  if (input.type === "address") return run === 0 ? `0x${"0".repeat(40)}` : `0x${word.slice(24)}`;
  const fixed = /^bytes(\d+)$/.exec(input.type);
  if (fixed) return run === 0 ? `0x${"00".repeat(Number(fixed[1]))}` : `0x${word.slice(0, Number(fixed[1]) * 2)}`;
  if (input.type === "bytes") return run === 0 ? "0x" : `0x${word}`;
  if (input.type === "string") return run === 0 ? "" : word.slice(0, 1 + Number(next() % 40n));
  throw new Error(`this test never ran: GoodBuild can't make up a ${input.type} to pass in. Give the test numbers, addresses, bytes, strings, arrays or structs of those, and make the ${input.type} inside it`);
}

const showValue = (v) => (typeof v === "bigint" ? v.toString() : JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)));

/**
 * Notes which of the project's functions are called and don't revert. A contract is recognised when it is created
 * (its creation code starts with the compiled code), so proxies and clones count for the contract behind them.
 */
function watchCalls(evm, targets) {
  const deployed = new Map();
  const open = [];
  const called = [];
  evm.events.on("beforeMessage", (message, resolve) => {
    const data = message.data ?? new Uint8Array();
    if (!message.to) {
      const code = bytesToHex(data).slice(2);
      open.push({ target: targets.find((t) => code.startsWith(t.bytecode)), mark: called.length });
    } else {
      const target = deployed.get((message.codeAddress ?? message.to).toString());
      open.push({ key: target && data.length >= 4 ? `${target.file}:${target.name}:${bytesToHex(data.slice(0, 4))}` : undefined, mark: called.length });
    }
    resolve?.();
  });
  evm.events.on("afterMessage", (result, resolve) => {
    const frame = open.pop();
    if (result.execResult.exceptionError) called.length = frame.mark; // undone, with everything it called
    else if (frame.key) called.push(frame.key);
    else if (frame.target && result.createdAddress) deployed.set(result.createdAddress.toString(), frame.target);
    resolve?.();
  });
  return called;
}

async function freshEvm(block) {
  // Cancun: solc targets it and OpenZeppelin 5 uses MCOPY.
  // A test contract carries the creation code of every contract it deploys, so a DAO's test (a token and a
  // Governor) passes the 24 KB cap though nothing in it is too big (D165). Test contracts are never deployed,
  // and each real contract's own size is checked against the cap by GoodBuild's checks (checks.ts).
  const clock = ({ data }) => {
    const seconds = data.length === 32 ? BigInt(bytesToHex(data)) : 0n;
    // Celo makes a block a second, so the block number moves with the clock (a Governor may count either).
    block.header.timestamp += seconds > MAX_WARP ? MAX_WARP : seconds;
    block.header.number += seconds > MAX_WARP ? MAX_WARP : seconds;
    return { executionGasUsed: 0n, returnValue: new Uint8Array() };
  };
  return createEVM({ common: new Common({ chain: Mainnet, hardfork: Hardfork.Cancun }), allowUnlimitedContractSize: true, allowUnlimitedInitCodeSize: true, customPrecompiles: [{ address: CLOCK, function: clock }] });
}

/** Every custom error in every compiled ABI, plus the test helpers', for readable reverts. */
function errorAbi(abis) {
  const seen = new Set();
  const out = [];
  for (const abi of abis) {
    for (const item of abi ?? []) {
      if (item.type !== "error") continue;
      const key = `${item.name}(${(item.inputs ?? []).map((i) => i.type).join(",")})`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

function describeRevert(bytes, errors) {
  const hex = bytesToHex(bytes);
  if (hex === "0x") return "reverted with no reason (out of gas, a failed require without message, or an invalid opcode)";
  try {
    const d = decodeErrorResult({ abi: errors, data: hex });
    const args = (d.args ?? []).map((a) => (typeof a === "bigint" ? a.toString() : String(a)));
    return `${d.errorName}(${args.join(", ")})`;
  } catch {
    return `reverted with unknown error data ${hex.slice(0, 74)}`;
  }
}

async function call(evm, block, to, data) {
  return evm.runCall({ block, caller: CALLER, origin: CALLER, to, data: hexToBytes(data), gasLimit: GAS, skipBalance: true });
}

/** One run of one test in a fresh EVM. `reason` is set when it failed. */
async function runOnce(t, fn, args, errors, targets) {
  const block = newBlock();
  const evm = await freshEvm(block);
  const called = watchCalls(evm, targets);
  const created = await evm.runCall({ block, caller: CALLER, origin: CALLER, data: hexToBytes(`0x${t.bytecode}`), gasLimit: GAS, skipBalance: true });
  if (created.execResult.exceptionError || !created.createdAddress) {
    return { called: [], reason: `deploying the test contract failed: ${describeRevert(created.execResult.returnValue, errors)}` };
  }
  const at = created.createdAddress;
  // The test contract starts with native CELO, so tests can tip, pay and escrow (use fund() to hand some to an actor).
  await evm.stateManager.modifyAccountFields(at, { balance: TEST_CELO });
  if ((t.abi ?? []).some((i) => i.type === "function" && i.name === "setUp" && (i.inputs ?? []).length === 0)) {
    const s = await call(evm, block, at, encodeFunctionData({ abi: t.abi, functionName: "setUp" }));
    if (s.execResult.exceptionError) return { called: [], reason: `setUp() failed: ${describeRevert(s.execResult.returnValue, errors)}` };
  }
  const r = await call(evm, block, at, encodeFunctionData({ abi: [fn], functionName: fn.name, args }));
  const gasUsed = Number(r.execResult.executionGasUsed);
  return r.execResult.exceptionError ? { called: [], gasUsed, reason: describeRevert(r.execResult.returnValue, errors) } : { called, gasUsed };
}

async function main({ tests, abis, targets = [], enums = {} }) {
  const errors = errorAbi(abis);
  const results = [];
  const covered = new Set();
  for (const t of tests) {
    const fns = (t.abi ?? []).filter((i) => i.type === "function" && /^test/.test(i.name));
    if (!fns.length) {
      results.push({ contract: t.name, file: t.file, test: "(none)", ok: false, reason: "no test functions: name them test...()" });
      continue;
    }
    for (const fn of fns) {
      const inputs = fn.inputs ?? [];
      const next = randomFrom(`${t.name}.${fn.name}(${inputs.map((i) => i.type).join(",")})`);
      const runs = inputs.length ? FUZZ_RUNS : 1;
      let last;
      let ran = 0;
      for (let run = 0; run < runs; run++) {
        let args;
        try {
          args = inputs.map((i) => fuzzValue(i, run, next, enums));
        } catch (e) {
          last = { called: [], reason: String(e?.message ?? e).split("\n")[0] };
          break;
        }
        ran++;
        try {
          last = await runOnce(t, fn, args, errors, targets);
        } catch (e) {
          if (!inputs.length) throw e;
          last = { called: [], reason: String(e?.message ?? e).split("\n")[0] };
        }
        for (const key of last.called) covered.add(key);
        if (last.reason) {
          if (inputs.length) last.reason += ` (with ${inputs.map((i, n) => `${i.name || `value ${n + 1}`} = ${showValue(args[n])}`).join(", ")})`;
          break;
        }
      }
      results.push({ contract: t.name, file: t.file, test: fn.name, ok: !last.reason, ...(last.gasUsed === undefined ? {} : { gasUsed: last.gasUsed }), ...(inputs.length ? { runs: ran } : {}), ...(last.reason ? { reason: last.reason } : {}) });
    }
  }
  const untested = targets
    .map((t) => ({ contract: t.name, file: t.file, functions: t.functions.filter((f) => !covered.has(`${t.file}:${t.name}:${f.selector}`)).map((f) => f.name) }))
    .filter((t) => t.functions.length);
  return { results, untested };
}
