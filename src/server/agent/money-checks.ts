/**
 * Ways a contract can lose or trap people's money, read from the compiled code (D270).
 *
 * `custodyOf` says that a contract holds other people's money, and the exploit tests say that the attacks somebody
 * thought of were tried. Those tests are written by the same model that wrote the contract, so a mistake it didn't see
 * is a test it didn't write. These checks don't depend on it: each one is a fixed rule over the compiler's AST.
 *
 * - `ignored-amount`: a payment is accepted and something is settled on a path where the amount received is never looked at.
 * - `spends-others`: `transferFrom(x, ...)` where a stranger chooses x, so they can spend an approval somebody else gave.
 * - `open-when-unset`: a permission check that is skipped while the operator, owner or list behind it isn't set yet.
 * - `no-way-out`: tokens or CELO come in and nothing in the contract sends them out, or `withdraw` can only fail.
 * - `readable-secret`: a payout unlocked by a code that is stored on chain as it is, where everyone can read it.
 * - `missing-result`: the compiler says a function can end without its answer (solc 6321), e.g. a winner that is never returned.
 *
 * Every rule is written to stay quiet on sound code, because the mainnet gate refuses a deploy on any of them and there is
 * no "deploy anyway". So they miss things. Known limits (D270): a pot that one person can hold up by not paying, a price in
 * the wrong decimals, money marked as settled that stays inside, an owner who can take too much, a rule hidden behind
 * another contract. A clean result is not an audit and nothing may present it as one.
 */

type Json = Record<string, unknown>;

export type MoneyRule = "ignored-amount" | "spends-others" | "open-when-unset" | "no-way-out" | "readable-secret" | "missing-result";

export interface MoneyIssue {
  rule: MoneyRule;
  file: string;
  line?: number;
  contract: string;
  fn: string;
  /** For the builder: what is wrong and what to do instead. */
  message: string;
}

export interface MoneySource {
  file: string;
  ast: Json;
  content?: string;
}

/** Whose value an expression is: the caller, this contract, something the caller typed in, something stored, or unknown. */
type Whose = "sender" | "this" | "arg" | "stored" | "other";
type Env = Map<number, Whose>;
interface Literal {
  e: Json;
  neg: boolean;
  env: Env;
}
interface Fn {
  node: Json;
  owner: Json;
}

const list = (v: unknown): Json[] => (Array.isArray(v) ? (v.filter(Boolean) as Json[]) : []);
const type = (n: Json | undefined) => String((n?.typeDescriptions as Json | undefined)?.typeString ?? "");
const params = (fn: Json) => list((fn.parameters as Json | undefined)?.parameters);
const ref = (n: Json | undefined) => Number(n?.referencedDeclaration ?? NaN);

const MAX_DEPTH = 12;
const MAX_ALTERNATIVES = 32;
/** Hooks a token calls after it has moved the money, and which parameters are the payer and the amount. */
const HOOKS: Record<string, { from: number; amount: number }> = { onTokenTransfer: { from: 0, amount: 1 }, onTransferReceived: { from: 1, amount: 2 }, tokensReceived: { from: 1, amount: 3 } };
const PULLS = new Set(["transferFrom", "safeTransferFrom", "trySafeTransferFrom"]);
const OUTS = new Set(["transfer", "safeTransfer", "trySafeTransfer", "transferAndCall", "transferAndCallRelaxed", "approve", "forceApprove", "approveAndCall", "safeIncreaseAllowance", "increaseAllowance", "burn"]);
const SIGNATURES = new Set(["recover", "tryRecover", "ecrecover", "isValidSignatureNow", "isValidSignature", "permit"]);
const EXIT_NAME = /^(withdraw|refund|claim|redeem|unstake|reclaim|takeBack|cashOut)/;

function eachNode(node: unknown, visit: (n: Json) => boolean | void) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) return node.forEach((c) => eachNode(c, visit));
  if (visit(node as Json) === false) return;
  for (const value of Object.values(node as Json)) if (value && typeof value === "object") eachNode(value, visit);
}

function some(node: unknown, test: (n: Json) => boolean): boolean {
  let found = false;
  eachNode(node, (n) => {
    if (found) return false;
    if (test(n)) found = true;
  });
  return found;
}

/** Drops parentheses. */
function bare(e: Json | undefined): Json {
  let out = e ?? {};
  while (out.nodeType === "TupleExpression" && list(out.components).length === 1) out = list(out.components)[0];
  return out;
}

const isCast = (e: Json) => e.nodeType === "FunctionCall" && e.kind === "typeConversion";
/** Drops parentheses and conversions: `address(gd)` is `gd`. */
function core(e: Json | undefined): Json {
  let out = bare(e);
  while (isCast(out) && list(out.arguments).length === 1) out = bare(list(out.arguments)[0]);
  return out;
}

const isZero = (e: Json | undefined) => {
  const c = core(e);
  return c.nodeType === "Literal" && /^(0|0x0+|)$/.test(String(c.value ?? "x"));
};

/** The function a call goes to, without `{value: x}`. */
const calleeOf = (call: Json): Json => {
  const e = bare(call.expression as Json);
  return e.nodeType === "FunctionCallOptions" ? bare(e.expression as Json) : e;
};
const sendsValue = (call: Json) => {
  const e = bare(call.expression as Json);
  return e.nodeType === "FunctionCallOptions" && ((e.names as string[]) ?? []).includes("value");
};
const calls = (n: Json, name: string) => n.nodeType === "FunctionCall" && calleeOf(n).nodeType === "Identifier" && calleeOf(n).name === name;
const isRevertCall = (n: Json) => n.nodeType === "RevertStatement" || (n.nodeType === "ExpressionStatement" && calls(n.expression as Json, "revert"));

/** One contract as it is deployed: its own functions and everything it inherits, with overrides resolved. */
class Contract {
  readonly bases: Json[];

  constructor(
    readonly node: Json,
    readonly decls: Map<number, Json>,
    readonly parents: Map<number, Json>,
  ) {
    this.bases = ((node.linearizedBaseContracts as number[]) ?? []).map((id) => decls.get(id)).filter((b): b is Json => Boolean(b));
  }

  private signature = (fn: Json) => `${fn.name}(${params(fn).map(type).join(",")})`;

  /** The version of a function or modifier that runs in this contract. */
  latest(decl: Json): Json {
    const owner = this.parents.get(Number(decl.id));
    if (!owner || !this.bases.includes(owner) || decl.kind === "constructor") return decl;
    const wanted = this.signature(decl);
    for (const base of this.bases) {
      const match = list(base.nodes).find((n) => n.nodeType === decl.nodeType && this.signature(n) === wanted && n.body);
      if (match) return match;
    }
    return decl;
  }

  /** What can be called from outside, the newest override of each. */
  entries(): Fn[] {
    const out = new Map<string, Fn>();
    for (const owner of this.bases) {
      if (owner.contractKind === "interface") continue;
      for (const node of list(owner.nodes)) {
        if (node.nodeType !== "FunctionDefinition" || !node.body) continue;
        if (node.kind === "constructor" || !["external", "public"].includes(String(node.visibility))) continue;
        const key = node.kind === "function" ? this.signature(node) : String(node.kind);
        if (!out.has(key)) out.set(key, { node, owner });
      }
    }
    return [...out.values()];
  }

  isState(id: number) {
    const d = this.decls.get(id);
    return d?.nodeType === "VariableDeclaration" && d.stateVariable === true;
  }

  /** A call that runs code we have, in this contract's context: internal, `super.`, a free function or a library. */
  target(call: Json): { fn: Json; args: Array<Json | undefined> } | null {
    if (call.nodeType !== "FunctionCall" || call.kind !== "functionCall") return null;
    const callee = calleeOf(call);
    let fn = this.decls.get(ref(callee));
    if (fn?.nodeType !== "FunctionDefinition") return null;
    const given = list(call.arguments);
    const names = (call.names as string[]) ?? [];
    let args: Array<Json | undefined> = names.length ? params(fn).map((p) => given[names.indexOf(String(p.name))]) : given;
    if (callee.nodeType === "Identifier") fn = this.latest(fn);
    else if (callee.nodeType === "MemberAccess") {
      const owner = this.parents.get(Number(fn.id));
      const on = callee.expression as Json;
      const viaSuper = on.nodeType === "Identifier" && on.name === "super";
      const ownerIsLibrary = owner?.contractKind === "library" || !owner;
      const byName = on.nodeType === "Identifier" && this.decls.get(ref(on))?.nodeType === "ContractDefinition";
      if (!viaSuper && !ownerIsLibrary && !(byName && owner && this.bases.includes(owner))) return null; // another contract
      if (params(fn).length === args.length + 1) args = [on, ...args]; // using X for Y
    } else return null;
    return fn.body ? { fn, args } : null;
  }

  whose(e: Json | undefined, env: Env): Whose {
    const n = core(e);
    switch (n.nodeType) {
      case "Identifier": {
        if (n.name === "this") return "this";
        const id = ref(n);
        return env.get(id) ?? (this.isState(id) ? "stored" : "other");
      }
      case "MemberAccess": {
        const on = core(n.expression as Json);
        if (on.nodeType === "Identifier" && on.name === "msg") return n.memberName === "sender" ? "sender" : n.memberName === "data" ? "arg" : "other";
        const base = this.whose(on, env);
        return base === "arg" || base === "stored" ? base : "other";
      }
      case "IndexAccess":
      case "IndexRangeAccess": {
        const base = this.whose(n.baseExpression as Json, env);
        return base === "arg" || base === "stored" ? base : "other";
      }
      case "FunctionCall": {
        const callee = calleeOf(n);
        if (callee.name === "_msgSender" || callee.memberName === "_msgSender") return "sender";
        if (callee.nodeType === "MemberAccess" && callee.memberName === "decode") return this.whose(list(n.arguments)[0], env);
        return "other";
      }
      case "Conditional": {
        const both = [this.whose(n.trueExpression as Json, env), this.whose(n.falseExpression as Json, env)];
        return both.includes("arg") ? "arg" : both[0] === both[1] ? both[0] : "other";
      }
      default:
        return "other";
    }
  }

  /** Does this expression look at who is calling, directly or through a function such as `_isOperator()`? */
  asksSender(e: unknown, env: Env, depth = 0): boolean {
    return some(e, (n) => {
      if (["Identifier", "MemberAccess", "FunctionCall"].includes(String(n.nodeType)) && !isCast(n) && this.whose(n, env) === "sender") return true;
      if (depth > 3) return false;
      const to = this.target(n);
      return Boolean(to) && this.asksSender(to!.fn.body, new Map(), depth + 1);
    });
  }

  /** Is the value read from storage somewhere in here? */
  readsState(e: unknown, env: Env): boolean {
    return some(e, (n) => n.nodeType === "Identifier" && this.whose(n, env) === "stored");
  }

  /** A condition as "any of these groups", each group being "all of these". `neg` asks when it is false. */
  cases(e: Json | undefined, neg: boolean, env: Env, depth = 0): Literal[][] {
    const n = bare(e);
    if (n.nodeType === "UnaryOperation" && n.operator === "!") return this.cases(n.subExpression as Json, !neg, env, depth);
    if (n.nodeType === "BinaryOperation" && (n.operator === "&&" || n.operator === "||")) {
      const a = this.cases(n.leftExpression as Json, neg, env, depth);
      const b = this.cases(n.rightExpression as Json, neg, env, depth);
      return (n.operator === "||") !== neg ? [...a, ...b].slice(0, MAX_ALTERNATIVES) : both(a, b);
    }
    // `if (!_allowed()) revert`, where _allowed is one line: read that line.
    const to = depth < 4 ? this.target(n) : null;
    const body = to ? list((to.fn.body as Json).statements) : [];
    if (to && body.length === 1 && body[0].nodeType === "Return" && type(n) === "bool") return this.cases(body[0].expression as Json, neg, this.bind(to, env), depth + 1);
    return [[{ e: n, neg, env }]];
  }

  bind(to: { fn: Json; args: Array<Json | undefined> }, env: Env): Env {
    return new Map(params(to.fn).map((p, i) => [Number(p.id), this.whose(to.args[i], env)]));
  }

  /** True for "the caller is not who they should be". `strict` leaves out comparisons such as an allowance. */
  refusesStrangers({ e, neg, env }: Literal, strict = false): boolean {
    if (e.nodeType === "BinaryOperation") {
      const op = String(e.operator);
      if (!this.asksSender(e, env)) return false;
      if (op === "!=" || op === "==") {
        const differs = (op === "!=") !== neg;
        const sides = [e.leftExpression as Json, e.rightExpression as Json];
        if (differs) return !sides.some(isZero);
        // `seatOf[caller] == 0`: not a member.
        return sides.some(isZero) && !sides.some((s) => this.whose(s, env) === "sender");
      }
      return !strict && !some(e, (n) => n.nodeType === "MemberAccess" && n.memberName === "timestamp");
    }
    return neg && this.asksSender(e, env);
  }

  /** `team.length > 0`, `owner != address(0)`: true only once a stored setting has been set. Returns its name. */
  settingIsSet({ e, neg, env }: Literal): string | null {
    if (e.nodeType !== "BinaryOperation") return null;
    let op = String(e.operator);
    let left = e.leftExpression as Json;
    let right = e.rightExpression as Json;
    if (isZero(left)) {
      [left, right] = [right, left];
      op = { "<": ">", ">": "<", "<=": ">=", ">=": "<=" }[op] ?? op;
    }
    const one = core(right).nodeType === "Literal" && core(right).value === "1";
    const set = isZero(right) ? ((op === "!=" || op === ">") && !neg) || ((op === "==" || op === "<=") && neg) : one && ((op === ">=" && !neg) || (op === "<" && neg));
    if (!set) return null;
    let x = core(left);
    if (x.nodeType === "MemberAccess" && x.memberName === "length") x = core(x.expression as Json);
    if (x.nodeType === "Identifier" && this.isState(ref(x)) && !env.has(ref(x))) return String(x.name);
    const to = this.target(x);
    return to && !params(to.fn).length && this.readsState(to.fn.body, new Map()) ? String(to.fn.name) : null;
  }
}

function both(a: Literal[][], b: Literal[][]): Literal[][] {
  const out: Literal[][] = [];
  for (const x of a) for (const y of b) if (out.length < MAX_ALTERNATIVES) out.push([...x, ...y]);
  return out;
}

interface Pull {
  node: Json;
  from: Whose;
  to: Whose;
  toNode: Json;
  token: Json;
  amount?: Json;
  /** An NFT, not an amount of money. */
  nft: boolean;
}
/** What happens when one function is called from outside, through everything it calls inside the contract. */
interface Trace {
  pulls: Pull[];
  /** Tokens leaving: the token expression of each. */
  outs: Json[];
  nativeOut: boolean;
  signature: boolean;
  /** "Refuses when all of these are true", with the branches around it in `path`. */
  guards: Array<{ when: Literal[]; path: Literal[]; node: Json }>;
  /** The caller is looked at to choose a branch. */
  branchesOnCaller: boolean;
  /** Credits or marks something under a key the caller typed in. */
  creditsArg: boolean;
}

function trace(c: Contract, entry: Json): Trace {
  const t: Trace = { pulls: [], outs: [], nativeOut: false, signature: false, guards: [], branchesOnCaller: false, creditsArg: false };
  const seen = new Set<string>();

  const run = (fn: Json, env: Env, depth: number) => {
    const key = `${fn.id}:${params(fn).map((p) => env.get(Number(p.id))).join()}`;
    if (depth > MAX_DEPTH || seen.has(key)) return;
    seen.add(key);
    for (const m of list(fn.modifiers)) {
      const decl = c.decls.get(ref(m.modifierName as Json));
      if (decl?.nodeType !== "ModifierDefinition") continue;
      const mod = c.latest(decl);
      block(mod.body as Json, new Map(params(mod).map((p, i) => [Number(p.id), c.whose(list(m.arguments)[i], env)])), [[]], depth);
    }
    block(fn.body as Json, env, [[]], depth);
  };

  const guard = (cond: Json | undefined, neg: boolean, env: Env, path: Literal[][], node: Json) => {
    for (const when of c.cases(cond, neg, env)) for (const p of path) t.guards.push({ when, path: p, node });
  };

  const expression = (e: Json | undefined, env: Env, path: Literal[][], depth: number) =>
    eachNode(e, (n) => {
      if (n.nodeType === "Assignment") {
        const lhs = bare(n.leftHandSide as Json);
        if (lhs.nodeType === "Identifier" && env.has(ref(lhs))) {
          const now = c.whose(n.rightHandSide as Json, env);
          if (env.get(ref(lhs)) !== "arg") env.set(ref(lhs), now);
        }
        if (some(lhs, (x) => x.nodeType === "IndexAccess" && c.whose(x.indexExpression as Json, env) === "arg" && c.whose(x.baseExpression as Json, env) === "stored")) t.creditsArg = true;
      }
      if (n.nodeType !== "FunctionCall") return;
      const args = list(n.arguments);
      const callee = calleeOf(n);
      const name = String(callee.memberName ?? callee.name ?? "");
      if (sendsValue(n)) t.nativeOut = true;
      if (SIGNATURES.has(name)) t.signature = true;
      if (callee.nodeType === "Identifier" && name === "require") guard(args[0], true, env, path, n);
      if (callee.nodeType === "MemberAccess") {
        const on = callee.expression as Json;
        const onName = on.nodeType === "Identifier" ? String(on.name) : "";
        const library = c.decls.get(ref(on))?.contractKind === "library";
        const [token, rest] = library ? [args[0], args.slice(1)] : [on, args];
        if ((name === "transfer" || name === "send") && rest.length === 1 && !library) t.nativeOut = true;
        else if (onName !== "super" && onName !== "this" && token) {
          if (PULLS.has(name) && rest.length >= 3) {
            const from = c.whose(rest[0], env);
            if (from === "this") t.outs.push(token);
            else t.pulls.push({ node: n, from, to: c.whose(rest[1], env), toNode: rest[1], token, amount: rest[2], nft: /721|1155|nft/i.test(type(token)) });
            return; // what the library does inside is the same transfer
          }
          if (OUTS.has(name) && rest.length >= 1) {
            t.outs.push(token);
            return;
          }
        }
      }
      const to = c.target(n);
      if (to) run(to.fn, c.bind(to, env), depth + 1);
    });

  /** Always ends the function here. */
  const ends = (s: Json | undefined): boolean => {
    if (!s) return false;
    if (s.nodeType === "Return" || isRevertCall(s)) return true;
    if (s.nodeType === "Block" || s.nodeType === "UncheckedBlock") return list(s.statements).some(ends);
    return s.nodeType === "IfStatement" && ends(s.trueBody as Json) && ends(s.falseBody as Json);
  };
  const refuses = (s: Json | undefined): boolean => {
    if (!s) return false;
    const inside = s.nodeType === "Block" ? list(s.statements) : [s];
    return inside.length > 0 && isRevertCall(inside[inside.length - 1]);
  };

  /** Walks a statement, and returns the conditions that hold for whatever comes after it. */
  const statement = (s: Json, env: Env, path: Literal[][], depth: number): Literal[][] => {
    switch (s.nodeType) {
      case "Block":
      case "UncheckedBlock":
        block(s, env, path, depth);
        return path;
      case "IfStatement": {
        const cond = s.condition as Json;
        expression(cond, env, path, depth);
        if (refuses(s.trueBody as Json)) guard(cond, false, env, path, s);
        else {
          if (c.cases(cond, true, env).some((g) => g.some((l) => c.refusesStrangers(l)))) t.branchesOnCaller = true;
          statement(s.trueBody as Json, env, both(path, c.cases(cond, false, env)), depth);
        }
        const otherwise = both(path, c.cases(cond, true, env));
        if (s.falseBody) {
          if (refuses(s.falseBody as Json)) guard(cond, true, env, path, s);
          else statement(s.falseBody as Json, env, otherwise, depth);
        }
        // `if (count == 0) { _; return; }` and the like: the rest only runs when it was false.
        return !refuses(s.trueBody as Json) && ends(s.trueBody as Json) ? otherwise : path;
      }
      case "ForStatement":
        if (s.initializationExpression) statement(s.initializationExpression as Json, env, path, depth);
        expression(s.condition as Json, env, path, depth);
        statement(s.body as Json, env, path, depth);
        if (s.loopExpression) statement(s.loopExpression as Json, env, path, depth);
        return path;
      case "WhileStatement":
      case "DoWhileStatement":
        expression(s.condition as Json, env, path, depth);
        statement(s.body as Json, env, path, depth);
        return path;
      case "TryStatement":
        expression(s.externalCall as Json, env, path, depth);
        for (const clause of list(s.clauses)) block(clause.block as Json, env, path, depth);
        return path;
      case "VariableDeclarationStatement": {
        const value = s.initialValue as Json | undefined;
        const declared = (s.declarations as Array<Json | null>) ?? [];
        const parts = bare(value).nodeType === "TupleExpression" ? ((bare(value).components as Array<Json | null>) ?? []) : null;
        declared.forEach((d, i) => d && env.set(Number(d.id), c.whose((parts ? parts[i] : value) ?? undefined, env)));
        expression(value, env, path, depth);
        return path;
      }
      case "InlineAssembly":
        // Only a library's own assembly gets this far (the guardrails refuse it in a project): OpenZeppelin's sendValue.
        if (some(s.AST, (n) => n.nodeType === "YulFunctionCall" && (n.functionName as Json)?.name === "call" && (list(n.arguments)[2] as Json)?.value !== "0")) t.nativeOut = true;
        return path;
      case "RevertStatement":
      case "EmitStatement":
      case "PlaceholderStatement":
        return path;
      default:
        expression(s, env, path, depth);
        return path;
    }
  };
  function block(b: Json | undefined, env: Env, path: Literal[][], depth: number) {
    let now = path;
    for (const s of list(b?.statements)) now = statement(s, env, now, depth);
  }

  run(entry, new Map(params(entry).map((p) => [Number(p.id), "arg" as Whose])), 0);
  return t;
}

/* ---------- was the amount looked at? ---------- */

/** What one path did, as bits. */
const COMPARED = 1; // the amount was compared, credited, sent on or handed to other code
const COUNTED = 2; // it was only added to a running total
const CHANGED = 4; // something was stored or sent
const SETTLED = 8; // a record that isn't the payer's own was set to a fixed answer, e.g. paid = true
const FLOOR = 16; // it was only checked against a minimum, which says nothing about a price

/** A smallest allowed amount: `amount < 100`, `amount < MIN_AMOUNT`. A fixed price (`PRICE`) is not one. */
const isFloor = (e: Json) => {
  const n = core(e);
  return n.nodeType === "Literal" || /min|dust|floor|smallest/i.test(String(n.name ?? n.memberName ?? ""));
};

/**
 * The outcomes of every way through a function, following only the amount. Empty when every path fails.
 * `skipPull`: moving the amount in with transferFrom doesn't count as looking at it.
 */
function outcomes(c: Contract, entry: Json, start: { amount: Set<number>; payer: Set<number>; msgValue?: boolean; skipPull?: boolean }): Set<number> {
  const memo = new Map<string, Set<number>>();
  type Vars = { amount: Set<number>; payer: Set<number>; records: Map<number, boolean> };

  const join = (a: Set<number>, b: Set<number>) => {
    const out = new Set<number>();
    for (const x of a) for (const y of b) out.add(x | y);
    return out;
  };
  const isAmount = (e: Json | undefined, v: Vars): boolean => {
    const n = core(e);
    if (n.nodeType === "Identifier") return v.amount.has(ref(n));
    return Boolean(start.msgValue) && n.nodeType === "MemberAccess" && n.memberName === "value" && core(n.expression as Json).name === "msg";
  };
  const isPayer = (e: Json | undefined, v: Vars) => {
    const n = core(e);
    return c.whose(n, new Map()) === "sender" || (n.nodeType === "Identifier" && v.payer.has(ref(n)));
  };
  /** Where a stored value being written lives: null if it isn't storage, otherwise whether it's the payer's own record. */
  const record = (e: Json, v: Vars): { own: boolean; keyed: boolean } | null => {
    let n = bare(e);
    let own = false;
    let keyed = false;
    for (;;) {
      if (n.nodeType === "IndexAccess") {
        keyed = true;
        own ||= isPayer(n.indexExpression as Json, v);
        n = bare(n.baseExpression as Json);
      } else if (n.nodeType === "MemberAccess") n = bare(n.expression as Json);
      else break;
    }
    if (n.nodeType === "Identifier") {
      if (v.records.has(ref(n))) return { own: own || v.records.get(ref(n))!, keyed: true };
      if (c.isState(ref(n))) return { own, keyed };
      return null;
    }
    return n.nodeType === "FunctionCall" ? { own, keyed } : null; // `list.push().x = 1`
  };
  const fixedAnswer = (e: Json | undefined) => {
    const n = core(e);
    if (n.nodeType === "Literal") return n.value === "true" || (n.kind === "number" && !isZero(n)); // `paid = true`, `status = 1`
    return n.nodeType === "MemberAccess" && type(n).startsWith("enum ");
  };

  /** One expression: the possible outcomes of evaluating it. */
  const evaluate = (e: Json | undefined | null, v: Vars, depth: number): Set<number> => {
    if (!e || typeof e !== "object") return new Set([0]);
    const n = e;
    const all = (parts: Array<Json | undefined | null>) => parts.reduce((acc, p) => join(acc, evaluate(p, v, depth)), new Set([0]));
    if (isAmount(n, v)) return new Set([COMPARED]);
    switch (n.nodeType) {
      case "BinaryOperation": {
        const sides = [n.leftExpression as Json, n.rightExpression as Json];
        if (sides.some(isZero) && sides.some((s) => isAmount(s, v))) return new Set([0]); // "is it more than nothing"
        if (["<", "<=", ">", ">="].includes(String(n.operator)) && sides.some(isFloor) && sides.some((s) => isAmount(s, v))) return new Set([FLOOR]);
        return all(sides);
      }
      case "Assignment": {
        const lhs = bare(n.leftHandSide as Json);
        const rhs = n.rightHandSide as Json;
        if (lhs.nodeType === "Identifier" && !c.isState(ref(lhs)) && !v.records.has(ref(lhs))) {
          if (isAmount(rhs, v)) {
            v.amount.add(ref(lhs));
            return new Set([0]);
          }
          return evaluate(rhs, v, depth);
        }
        const where = lhs.nodeType === "TupleExpression" ? { own: false, keyed: false } : record(lhs, v);
        const bits = where ? CHANGED : 0;
        if (n.operator === "+=" && isAmount(rhs, v) && where && !where.keyed) return new Set([bits | COUNTED]);
        const pairs = lhs.nodeType === "TupleExpression" ? list(lhs.components).map((l, i) => [l, list(bare(rhs).components)[i]] as const) : ([[lhs, rhs]] as const);
        const settled = pairs.some(([l, r]) => {
          const to = record(l, v);
          return Boolean(to?.keyed) && !to!.own && fixedAnswer(r);
        });
        return join(new Set([bits | (settled ? SETTLED : 0)]), all([lhs, rhs]));
      }
      case "UnaryOperation":
        return ["++", "--", "delete"].includes(String(n.operator)) && record(n.subExpression as Json, v) ? new Set([CHANGED]) : evaluate(n.subExpression as Json, v, depth);
      case "Conditional":
        return join(evaluate(n.condition as Json, v, depth), new Set([...evaluate(n.trueExpression as Json, v, depth), ...evaluate(n.falseExpression as Json, v, depth)]));
      case "FunctionCall": {
        const callee = calleeOf(n);
        const name = String(callee.memberName ?? callee.name ?? "");
        const args = list(n.arguments);
        if (PULLS.has(name) && start.skipPull) return new Set([CHANGED]);
        // What arrived, measured from the contract's own balance, is as good as the amount.
        if (name === "balanceOf" && args.length === 1 && core(args[0]).name === "this") return new Set([COMPARED]);
        const to = c.target(n);
        if (to && depth < MAX_DEPTH && !OUTS.has(name) && !PULLS.has(name)) {
          const inner = call(to, v, depth + 1);
          const others = to.args.filter((a) => a && !isAmount(a, v)) as Json[];
          return join(all(others), inner);
        }
        const given = all([callee.nodeType === "MemberAccess" ? (callee.expression as Json) : null, ...args, ...list((bare(n.expression as Json) as Json).options)]);
        if (n.kind !== "functionCall") return given;
        const external = callee.nodeType === "MemberAccess" && !/ (view|pure) /.test(type(callee)) && !["encode", "encodePacked", "encodeWithSelector", "encodeCall", "decode", "min", "max", "concat"].includes(name);
        return external ? join(given, new Set([CHANGED])) : given;
      }
      case "MemberAccess":
        return evaluate(n.expression as Json, v, depth);
      case "IndexAccess":
        return all([n.baseExpression as Json, n.indexExpression as Json]);
      case "TupleExpression":
        return all(list(n.components));
      default:
        return new Set([0]);
    }
  };

  const call = (to: { fn: Json; args: Array<Json | undefined> }, v: Vars, depth: number): Set<number> => {
    const next: Vars = { amount: new Set(), payer: new Set(), records: new Map() };
    params(to.fn).forEach((p, i) => {
      const arg = to.args[i];
      if (isAmount(arg, v)) next.amount.add(Number(p.id));
      if (isPayer(arg, v)) next.payer.add(Number(p.id));
      if (p.storageLocation === "storage") next.records.set(Number(p.id), arg ? (record(arg, v)?.own ?? false) : false);
    });
    const key = `${to.fn.id}:${params(to.fn).map((p) => [next.amount.has(Number(p.id)), next.payer.has(Number(p.id)), next.records.get(Number(p.id))].join("")).join()}`;
    const known = memo.get(key);
    if (known) return known;
    memo.set(key, new Set([0])); // a function that calls itself
    const out = body(to.fn, next, depth);
    memo.set(key, out);
    return out;
  };

  const body = (fn: Json, v: Vars, depth: number): Set<number> => {
    const done = new Set<number>();
    for (const p of params(fn)) if (p.storageLocation === "storage" && !v.records.has(Number(p.id))) v.records.set(Number(p.id), false);
    const walk = (s: Json | undefined | null, now: Set<number>): Set<number> => {
      if (!s || !now.size) return now;
      if (isRevertCall(s)) return new Set();
      switch (s.nodeType) {
        case "Block":
        case "UncheckedBlock":
          return list(s.statements).reduce((acc, x) => walk(x, acc), now);
        case "IfStatement": {
          const at = join(now, evaluate(s.condition as Json, v, depth));
          return new Set([...walk(s.trueBody as Json, at), ...(s.falseBody ? walk(s.falseBody as Json, at) : at)]);
        }
        case "ForStatement": {
          const at = join(walk(s.initializationExpression as Json, now), evaluate(s.condition as Json, v, depth));
          return new Set([...at, ...walk(s.loopExpression as Json, walk(s.body as Json, at))]);
        }
        case "WhileStatement":
        case "DoWhileStatement": {
          const at = join(now, evaluate(s.condition as Json, v, depth));
          return new Set([...at, ...walk(s.body as Json, at)]);
        }
        case "TryStatement": {
          const at = join(now, evaluate(s.externalCall as Json, v, depth));
          return new Set(list(s.clauses).flatMap((k) => [...walk(k.block as Json, at)]));
        }
        case "Return":
          for (const x of join(now, evaluate(s.expression as Json, v, depth))) done.add(x);
          return new Set();
        case "VariableDeclarationStatement": {
          const value = s.initialValue as Json | undefined;
          const parts = bare(value).nodeType === "TupleExpression" ? ((bare(value).components as Array<Json | null>) ?? []) : null;
          let at = now;
          ((s.declarations as Array<Json | null>) ?? []).forEach((d, i) => {
            const from = (parts ? parts[i] : value) ?? undefined;
            if (d && isAmount(from, v)) v.amount.add(Number(d.id));
            else if (parts || i === 0) at = join(at, evaluate(from, v, depth));
            if (d && isPayer(from, v)) v.payer.add(Number(d.id));
            if (d?.storageLocation === "storage") v.records.set(Number(d.id), from ? (record(from, v)?.own ?? false) : false);
          });
          return at;
        }
        case "ExpressionStatement": {
          const e = s.expression as Json;
          return isAmount(e, v) ? now : join(now, evaluate(e, v, depth)); // `amount;` only silences a compiler warning
        }
        case "EmitStatement":
          return now; // saying it isn't checking it
        case "InlineAssembly":
        case "PlaceholderStatement":
          return now;
        default:
          return s.nodeType ? join(now, evaluate(s, v, depth)) : now;
      }
    };
    for (const x of walk(fn.body as Json, new Set([0]))) done.add(x);
    return done;
  };

  return body(entry, { amount: new Set(start.amount), payer: new Set(start.payer), records: new Map() }, 0);
}

/* ---------- the rules ---------- */

/**
 * `asts` are the project's own non-test sources, the only ones reported on. `others` are the rest of the compile
 * (OpenZeppelin), read so that inherited code and `onlyOwner` are understood by what they do.
 */
export function moneyIssues(asts: MoneySource[], others: MoneySource[] = [], solc: Array<{ code?: string; file: string; line?: number }> = []): MoneyIssue[] {
  const decls = new Map<number, Json>();
  const parents = new Map<number, Json>();
  const fileOf = new Map<number, MoneySource>();
  for (const s of [...others, ...asts]) {
    for (const top of list(s.ast.nodes)) {
      decls.set(Number(top.id), top);
      if (top.nodeType === "ContractDefinition") {
        for (const m of list(top.nodes)) {
          decls.set(Number(m.id), m);
          parents.set(Number(m.id), top);
        }
      }
    }
  }
  for (const s of asts) for (const top of list(s.ast.nodes)) for (const n of [top, ...list(top.nodes)]) fileOf.set(Number(n.id), s);

  const found = new Map<string, MoneyIssue>();
  const report = (rule: MoneyRule, c: Contract, fn: Json, at: Json, message: string) => {
    const s = fileOf.get(Number(fn.id)) ?? fileOf.get(Number(c.node.id))!;
    const start = Number(String(at.src ?? "").split(":")[0]);
    const line = s.content !== undefined && Number.isFinite(start) && start >= 0 ? Buffer.from(s.content).subarray(0, start).toString().split("\n").length : undefined;
    const contract = String((parents.get(Number(fn.id)) ?? c.node).name);
    const name = fn === c.node ? "" : String(fn.name || fn.kind);
    const key = `${rule}:${s.file}:${contract}:${name}`;
    if (!found.has(key)) found.set(key, { rule, file: s.file, line, contract, fn: name, message: `${contract}${name ? `.${name}` : ""}: ${message}` });
  };

  for (const s of asts) {
    for (const node of list(s.ast.nodes)) {
      if (node.nodeType !== "ContractDefinition" || node.contractKind !== "contract" || node.abstract) continue;
      const c = new Contract(node, decls, parents);
      const entries = c.entries().map((e) => ({ ...e, own: fileOf.has(Number(e.node.id)), reads: ["view", "pure"].includes(String(e.node.stateMutability)) }));
      const traced = entries.filter((e) => !e.reads).map((e) => ({ ...e, t: trace(c, e.node) }));

      for (const { node: fn, own, t } of traced) {
        if (!own) continue;
        ignoredAmount(c, fn, t, report);
        spendsOthers(c, fn, t, report);
        openWhenUnset(c, fn, t, report);
        readableSecret(c, fn, t, report);
      }
      noWayOut(c, traced, report);
      for (const { node: fn, own, owner } of entries) {
        if (!own || owner.contractKind === "library" || !EXIT_NAME.test(String(fn.name)) || list(fn.baseFunctions).length || fn.overrides) continue;
        if (outcomes(c, fn, { amount: new Set(), payer: new Set() }).size === 0) {
          report("no-way-out", c, fn, fn, "This function can only fail, so people who count on it to get their money back can't. Make it pay out what the caller is owed, or remove it and give them another way out.");
        }
      }
    }
  }
  for (const w of solc) {
    const s = asts.find((a) => a.file === w.file);
    if (w.code !== "6321" || !s) continue;
    found.set(`6321:${w.file}:${w.line}`, {
      rule: "missing-result",
      file: w.file,
      line: w.line,
      contract: "",
      fn: "",
      message: "A function that should give an answer can end without returning one, so its caller gets zero or an empty address (for example, no winner is ever chosen and the prize can't be paid). Return the value on every path.",
    });
  }
  return [...found.values()];
}

type Report = (rule: MoneyRule, c: Contract, fn: Json, at: Json, message: string) => void;

function ignoredAmount(c: Contract, fn: Json, t: Trace, report: Report) {
  const bad = (x: number) => Boolean(x & CHANGED) && !(x & COMPARED) && (!(x & (COUNTED | FLOOR)) || Boolean(x & SETTLED));
  const hook = HOOKS[String(fn.name)];
  const ps = params(fn);
  if (hook && ps.length > hook.amount) {
    const ways = outcomes(c, fn, { amount: new Set([Number(ps[hook.amount].id)]), payer: new Set([Number(ps[hook.from].id)]) });
    if ([...ways].some(bad)) {
      report("ignored-amount", c, fn, fn, "On at least one path this accepts a payment and changes something without comparing the amount that arrived with what is owed, so sending 1 unit can settle the whole price. Revert unless amount equals the exact price, or credit only the amount that arrived.");
    }
    return;
  }
  if (fn.stateMutability === "payable" && fn.kind === "function") {
    if ([...outcomes(c, fn, { amount: new Set(), payer: new Set(), msgValue: true })].some(bad)) {
      report("ignored-amount", c, fn, fn, "This takes CELO and changes something without comparing msg.value with what is owed, so any amount settles it. Revert unless msg.value equals the exact price, or credit only msg.value.");
    }
    return;
  }
  // The same mistake with an approval: the caller names the amount, it is pulled in, and a record is marked as paid.
  const named = new Set(t.pulls.filter((p) => p.from === "sender" && !p.nft).map((p) => ref(core(p.amount))).filter((id) => ps.some((p) => Number(p.id) === id)));
  if (!named.size) return;
  if ([...outcomes(c, fn, { amount: named, payer: new Set(), skipPull: true })].some((x) => x & SETTLED && !(x & COMPARED))) {
    report("ignored-amount", c, fn, fn, "The caller chooses how much to pay, and something is marked as settled without comparing that amount with what is owed, so paying 1 unit settles the whole price. Pull the stored price instead of an amount the caller types in, or revert unless they are equal.");
  }
}

/** A check that turns strangers away whatever else is going on. */
function turnsStrangersAway(c: Contract, t: Trace): boolean {
  if (t.signature || t.branchesOnCaller) return true;
  return t.guards.some((g) => g.when.length > 0 && g.when.every((l) => c.refusesStrangers(l)) && !g.path.some((l) => c.settingIsSet(l)));
}

/**
 * A subscription: each payer saved their own amount and receiver, and anyone may trigger the payment when it is due.
 * True only if both come from the payer's own record, only the payer can write that record, and it can't be charged twice:
 * a date in the record is compared with now, and the same date is moved on.
 */
function payersOwnPlan(c: Contract, fn: Json, pull: Pull): boolean {
  const payer = ref(core(list(pull.node.arguments).find((a) => params(fn).some((p) => Number(p.id) === ref(core(a))))));
  if (!Number.isFinite(payer)) return false;
  /** The mapping behind `plans[payer]`, or behind a local that points at it. */
  const recordOf = (e: Json): number | null => {
    if (e.nodeType === "IndexAccess") {
      const base = bare(e.baseExpression as Json);
      return ref(core(e.indexExpression as Json)) === payer && c.isState(ref(base)) ? ref(base) : null;
    }
    let from: Json | undefined;
    eachNode(fn.body, (n) => {
      if (n.nodeType === "VariableDeclarationStatement" && list(n.declarations).some((d) => Number(d.id) === ref(e))) from = n.initialValue as Json;
    });
    return from && bare(from).nodeType === "IndexAccess" ? recordOf(bare(from)) : null;
  };
  const field = (e: Json | undefined) => {
    const n = core(e);
    return n.nodeType === "MemberAccess" ? { record: recordOf(core(n.expression as Json)), name: String(n.memberName) } : null;
  };
  const amount = field(pull.amount);
  const to = field(pull.toNode);
  if (!amount?.record || (pull.to !== "this" && to?.record !== amount.record)) return false;
  const fixed = [amount.name, pull.to === "this" ? "" : to!.name];
  if (some(fn.body, (n) => n.nodeType === "Assignment" && (bare(n.leftHandSide as Json).nodeType === "IndexAccess" || fixed.includes(String(bare(n.leftHandSide as Json).memberName))))) return false;
  const mine = (e: Json) => (field(e)?.record === amount.record ? field(e)!.name : null);
  const now = (e: unknown) => some(e, (n) => n.nodeType === "MemberAccess" && n.memberName === "timestamp");
  /** Dates in the record that a refusal compares with the time now. */
  const dates = new Set<string>();
  eachNode(fn.body, (n) => {
    const stops = (s: Json | undefined): boolean => Boolean(s) && (isRevertCall(s!) || (s!.nodeType === "Block" && list(s!.statements).some(isRevertCall)));
    const cond = n.nodeType === "IfStatement" && stops(n.trueBody as Json) ? n.condition : calls(n, "require") ? list(n.arguments)[0] : null;
    if (cond) {
      eachNode(cond, (x) => {
        if (x.nodeType !== "BinaryOperation" || !["<", "<=", ">", ">="].includes(String(x.operator)) || !now(x)) return;
        eachNode(x, (y) => {
          const name = mine(y);
          if (name) dates.add(name);
        });
      });
    }
  });
  const moved = some(fn.body, (n) => {
    if (n.nodeType !== "Assignment") return false;
    const name = mine(n.leftHandSide as Json);
    if (!name || !dates.has(name)) return false;
    return n.operator === "+=" || now(n.rightHandSide) || some(n.rightHandSide, (x) => x.nodeType === "BinaryOperation" && x.operator === "+" && some(x, (y) => mine(y) === name));
  });
  if (!moved) return false;
  return c.bases.every((b) =>
    list(b.nodes).every((f) => f === fn || !f.body || ["view", "pure"].includes(String(f.stateMutability)) || !some(f.body, (n) => n.nodeType === "IndexAccess" && ref(bare(n.baseExpression as Json)) === amount.record && c.whose(n.indexExpression as Json, new Map()) !== "sender")),
  );
}

function spendsOthers(c: Contract, fn: Json, t: Trace, report: Report) {
  const pull = t.pulls.find((p) => p.from === "arg" && !p.nft && !payersOwnPlan(c, fn, p));
  if (!pull || turnsStrangersAway(c, t)) return;
  report("spends-others", c, fn, fn, "The caller chooses whose tokens are taken (transferFrom with an address from the call), so anyone can spend an approval another person gave this contract. Only pull from _msgSender(). If someone may pay for another person, take the payer from _msgSender() and pass the other person separately.");
}

function openWhenUnset(c: Contract, fn: Json, t: Trace, report: Report) {
  // Customers paying their own money through an optional guest list aren't staff acting on other people's money.
  if (!(t.outs.length || t.nativeOut || t.creditsArg) || t.pulls.some((p) => p.from === "sender") || fn.stateMutability === "payable") return;
  if (t.signature || t.guards.some((g) => !g.path.length && g.when.length > 0 && g.when.every((l) => c.refusesStrangers(l, true)))) return;
  for (const g of t.guards) {
    const all = [...g.path, ...g.when];
    const setting = all.map((l) => c.settingIsSet(l)).find(Boolean);
    if (!setting || !g.when.some((l) => c.refusesStrangers(l, true))) continue;
    report("open-when-unset", c, fn, fn, `The permission check is skipped while ${setting} isn't set, and it isn't set right after the deploy, so anyone can call this until then. Refuse everyone by default: check the owner or operator without the "is it set yet" part.`);
    return;
  }
}

function readableSecret(c: Contract, fn: Json, t: Trace, report: Report) {
  if (!(t.outs.length || t.nativeOut) || t.signature) return;
  if (t.guards.some((g) => g.when.every((l) => c.refusesStrangers(l, true)) && g.when.length)) return;
  const secret = (e: Json) => /^(bytes\d*|string)\b/.test(type(core(e)));
  /** `keccak256(bytes(x))` → x, when x is only converted, not mixed with anything. */
  const hashed = (e: Json): Json | null => (calls(bare(e), "keccak256") ? core(list(bare(e).arguments)[0]) : null);
  for (const g of t.guards) {
    for (const { e, neg, env } of g.when) {
      if (e.nodeType !== "BinaryOperation" || (e.operator !== "!=" || neg) === (e.operator !== "==" || !neg)) continue;
      const sides = [bare(e.leftExpression as Json), bare(e.rightExpression as Json)];
      const plain = sides.every(hashed) ? sides.map((x) => hashed(x)!) : sides;
      const typed = plain.find((x) => c.whose(x, env) === "arg" && secret(x));
      const stored = plain.find((x) => x !== typed && c.whose(x, env) === "stored" && !isZero(x));
      if (!typed || !stored) continue;
      report("readable-secret", c, fn, fn, "This pays out to whoever sends a code that matches the one stored in the contract, and everything stored on chain can be read by anyone. Store keccak256 of the code and hash what the claimer sends, or store the receiver's address, so reading the contract isn't enough to take the money.");
      return;
    }
  }
}

function noWayOut(c: Contract, traced: Array<{ node: Json; own: boolean; t: Trace }>, report: Report) {
  const outs = traced.flatMap((e) => e.t.outs);
  const nativeOut = traced.some((e) => e.t.nativeOut);
  /** The state variable a token is kept in, if it's as plain as that. */
  const kept = (e: Json | undefined) => {
    const n = core(e);
    return n.nodeType === "Identifier" && c.isState(ref(n)) ? ref(n) : null;
  };
  const outTokens = outs.map(kept);
  const leaves = (token: number | null) => outs.length > 0 && (token === null || outTokens.some((o) => o === null || o === token));
  for (const { node: fn, own, t } of traced) {
    if (!own) continue;
    const pull = t.pulls.find((p) => p.to === "this" && !p.nft && !leaves(kept(p.token)));
    const ps = params(fn);
    const hook = HOOKS[String(fn.name)];
    const takesHook = hook && ps.length > hook.amount && [...outcomes(c, fn, { amount: new Set([Number(ps[hook.amount].id)]), payer: new Set() })].some((x) => x & CHANGED);
    if (pull || (takesHook && !outs.length)) {
      report("no-way-out", c, fn, fn, "This contract takes tokens in, and nothing in it ever sends that token out, so every payment is stuck in it for good. Add the way out: the owner's withdraw for sales, or a refund or payout for the people who paid.");
      return;
    }
    if (fn.stateMutability === "payable" && !nativeOut) {
      report("no-way-out", c, fn, fn, "This contract takes CELO in, and nothing in it ever sends CELO out, so every payment is stuck in it for good. Add the way out: the owner's withdraw for sales, or a refund or payout for the people who paid.");
      return;
    }
  }
}

/* ---------- promises about other chains ---------- */

const CHAINS: Record<string, string> = {
  xdc: "XDC", fuse: "Fuse", ethereum: "Ethereum", polygon: "Polygon", solana: "Solana", bitcoin: "Bitcoin", tron: "Tron", bsc: "BNB Chain", bnb: "BNB Chain",
  arbitrum: "Arbitrum", optimism: "Optimism", avalanche: "Avalanche", xrpl: "XRP Ledger", ripple: "XRP Ledger", stellar: "Stellar", lisk: "Lisk", gnosis: "Gnosis",
};

/**
 * Other blockchains a money-holding contract names in its code (functions, fields, variables, events), not in comments.
 * A contract on Celo can't see or move anything on them, so whatever it promises there is done by a person or not at all.
 * That can be an honest business, so it isn't refused: the owner is told before the deploy (exploit-gate.ts).
 */
export function otherChains(asts: MoneySource[]): string[] {
  const out = new Set<string>();
  for (const { ast } of asts) {
    eachNode(ast.nodes, (n) => {
      if (n.nodeType === "ImportDirective" || !["VariableDeclaration", "FunctionDefinition", "EventDefinition", "StructDefinition", "EnumValue", "ContractDefinition"].includes(String(n.nodeType))) return;
      for (const word of String(n.name ?? "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").toLowerCase().split(/[^a-z]+/)) {
        if (Object.hasOwn(CHAINS, word)) out.add(CHAINS[word]);
      }
    });
  }
  return [...out].sort();
}
