import type { Step } from "../acceptance";
import type { DailyBuild } from "./types";
import { appSafetyTests } from "./app-safety-tests";

type Slot = DailyBuild["slots"][number];

interface Product {
  day: DailyBuild["day"];
  id: string;
  name: string;
  tagline: string;
  heading: string;
  context: string;
  note: string;
  empty: string;
  ledger: string;
  actionTitle: string;
  metricLabels: [string, string?, string?];
  units?: ("gd" | "count" | "date" | "block")[];
  rowUnit?: "gd" | "count";
  states?: string[];
  mark: string;
  progress?: string;
  theme: [accent: string, canvas: string, tint: string, display: string];
  skin: string;
  contract: NonNullable<DailyBuild["contract"]>;
  contractName: string;
  solidity: string;
  manifest?: { name: string; args: Record<string, string> }[];
  actions: string;
  main: { action: string; done: string; fields?: [label: string, value: string][] };
}

export function campusApp(product: Product): DailyBuild {
  const { id, day, name, tagline, heading, context, note, empty, ledger, actionTitle, metricLabels,
    units, rowUnit, states, mark, progress, theme, skin, contract, contractName, solidity, manifest, actions, main } = product;
  const copy = "src/product/copy.ts";
  const css = "src/styles.css";
  const [accent, canvas, tint, display] = theme;
  const local: Step[] = [
    { expect: { role: "heading", name: heading } },
    { expect: { role: "heading", name: ledger } },
    { expect: { role: "button", name: "Share link" } },
    { expect: { text: "Live values open when this app is published." } },
  ];
  const deployed: Step[] = [
    { expect: { testid: "live-metric" } },
    { expect: { role: "button", name: "Connect wallet" } },
    { connectWallet: true as const },
    ...(main.fields ?? []).map(([label, value]) => ({ fill: { label }, value })),
    { click: { role: "button", name: main.action } },
    { expect: { role: "dialog", name: "Review transaction" } },
    { click: { role: "button", name: "Confirm in wallet" } },
    { expect: { role: "heading", name: main.done } },
    { expect: { role: "link", name: "View receipt" } },
  ];
  return {
    id, day, name, tagline, kind: "app", contract, kits: [],
    title: { from: "./product/copy", name: "NAME" },
    files: {
      [copy]: [
        ["NAME", name], ["HEADING", heading], ["CONTEXT", context], ["INTRO", tagline],
      ].map(([key, value]) => "export const " + key + " = " + JSON.stringify(value) + ";").join("\n"),
      "src/product/config.ts": `import { ${contractName}Abi, ${contractName}Address } from "../contracts";
import { chain } from "../lib/chain";
import { toHex } from "viem";
import type { Action, Field, Snapshot } from "./types";
import { amount, integer, text, walletAddress } from "./types";

export const address = ${contractName}Address[chain.id];
export const abi = ${contractName}Abi;
export const display = ${JSON.stringify({ note, empty, ledger, actionTitle, metricLabels, units, rowUnit, states, mark, progress }, null, 2)};
export function actions(data: Snapshot, account: string): Action[] {
${actions}
}
`,
      "src/product/types.ts": TYPES,
      "src/App.tsx": APP,
      [css]: CSS + `
.product { --accent: ${accent}; --canvas: ${canvas}; --tint: ${tint}; --display: ${display}; }
` + skin,
      ["contracts/" + contractName + ".sol"]: solidity,
      ...appSafetyTests(contractName),
      "contracts/deploy.json": JSON.stringify({ contracts: manifest ?? [{ name: contractName, args: { gd_: "${GOODDOLLAR}" } }] }, null, 2),
    },
    slots: [
      slot("name", "App name", name, "Replace only NAME with a short name for this campus app.", copy),
      slot("heading", "Main headline", heading, "Replace only HEADING with a short headline for the same campus workflow.", copy),
      slot("intro", "Intro line", tagline, "Replace only INTRO with one sentence for the same audience. Preserve the payment and access rules.", copy),
      slot("accent", "Accent colour", accent, "Replace only --accent with a dark colour giving at least 4.5:1 against white, --canvas and --tint.", css),
    ],
    acceptance: [
      { name: "Visitors can read and share the product preview", needs: "local", steps: local },
      { name: main.done + " with a confirmed Celo receipt", needs: "deployed", steps: deployed },
    ],
  };
}

function slot(key: string, label: string, value: string, prompt: string, file: string): Slot {
  return { key, label, default: value, prompt, files: [file] };
}

const TYPES = String.raw`import { getAddress, isAddress, parseUnits, zeroAddress, type Address } from "viem";

export interface Entry {
  id: bigint;
  title: string;
  person: string;
  amount: bigint;
  state: number;
}

export interface Snapshot {
  metrics: readonly [bigint, bigint, bigint, bigint];
  rows: readonly Entry[];
}

export interface Field {
  key: string;
  label: string;
  kind: "amount" | "integer" | "text" | "address";
  example?: string;
  optional?: boolean;
}

type Values = Record<string, string>;

export interface Action {
  button: string;
  done: string;
  method: string;
  to?: Address;
  signature?: string;
  detail?: string;
  fields?: Field[];
  args?: (values: Values) => readonly unknown[];
  spend?: (values: Values) => bigint;
}

export function amount(value: string) {
  const raw = value.trim();
  if (!/^\d{1,12}(\.\d{1,18})?$/.test(raw)) throw new Error("Enter an amount in G$ with up to 18 decimal places.");
  const parsed = parseUnits(raw, 18);
  if (parsed <= 0n) throw new Error("Enter an amount greater than zero.");
  return parsed;
}

export function integer(value: string) {
  const raw = value.trim();
  if (!/^\d{1,78}$/.test(raw) || BigInt(raw) >= 2n ** 256n) throw new Error("Enter a valid whole number.");
  return BigInt(raw);
}

export function text(value: string, max = 96) {
  const clean = value.trim();
  if (!clean || new TextEncoder().encode(clean).length > max) throw new Error("Enter between 1 and " + max + " UTF-8 bytes.");
  return clean;
}

export function walletAddress(value: string, optional = false) {
  const raw = value.trim();
  if (optional && !raw) return zeroAddress;
  if (!isAddress(raw, { strict: false }) || raw.toLowerCase() === zeroAddress) throw new Error("Enter a valid Celo wallet address.");
  return getAddress(raw);
}
`;

const APP = String.raw`import { useEffect, useRef, useState, type FormEvent } from "react";
import { erc20Abi, formatUnits, parseAbi, zeroAddress, type Hash } from "viem";
import { RefreshButton } from "./components/ui/refresh-button";
import { chain, publicClient, writeContract } from "./lib/chain";
import { gdAddress, useGdBalance } from "./lib/goodbuild/gooddollar";
import { walletState } from "./lib/goodbuild/wallet";
import { useRead, useTx } from "./lib/hooks";
import { useWallet } from "./lib/useWallet";
import { shortAddress } from "./lib/utils";
import { CONTEXT, HEADING, INTRO, NAME } from "./product/copy";
import { abi, actions, address, display } from "./product/config";
import type { Action, Field, Snapshot } from "./product/types";

const view: { note: string; empty: string; ledger: string; actionTitle: string; metricLabels: string[];
  units?: string[]; rowUnit?: string; states?: string[]; mark: string; progress?: string } = display;

function number(value: bigint, unit?: string) {
  if (unit === "gd") {
    const [whole, fraction] = formatUnits(value, 18).split(".");
    const suffix = fraction ? "." + fraction : "";
    return BigInt(whole).toLocaleString("en-NG") + suffix + " G$";
  }
  if (unit === "date") return value ? new Intl.DateTimeFormat("en-NG", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos",
  }).format(Number(value) * 1000) + " WAT" : "—";
  if (unit === "block") return "#" + value.toLocaleString("en-NG");
  return value.toLocaleString("en-NG");
}

function Share() {
  const [message, setMessage] = useState("");
  async function share() {
    const url = new URL(window.location.href);
    url.hash = "";
    try {
      if (navigator.share) await navigator.share({ title: NAME, url: url.href });
      else {
        await navigator.clipboard.writeText(url.href);
        setMessage("Link copied.");
      }
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) setMessage("Copy the link from your address bar.");
    }
  }
  return <div className="share">
    <button type="button" className="quiet" onClick={() => void share()}>Share link <span aria-hidden>↗</span></button>
    <span className="share-status" role="status">{message}</span>
  </div>;
}

function Input({ field }: { field: Field }) {
  const decimal = field.kind === "amount";
  const multiline = field.kind === "text" && field.key === "message";
  const shared = { name: field.key, placeholder: field.example, required: !field.optional };
  return <label className="field"><span>{field.label}{field.optional ? " (optional)" : ""}</span>
    {multiline ? <textarea {...shared} rows={2} maxLength={96} /> :
      <input {...shared} inputMode={decimal ? "decimal" : field.kind === "integer" ? "numeric" : "text"}
        autoComplete="off" spellCheck={false} maxLength={96} />}
  </label>;
}

type Review = { action: Action; args: readonly unknown[]; spend: bigint };

function Transactions({ available, data, wallet }: { available: boolean; data?: Snapshot; wallet: ReturnType<typeof useWallet> }) {
  const tx = useTx();
  const balance = useGdBalance();
  const [review, setReview] = useState<Review>();
  const [receipt, setReceipt] = useState<{ hash: Hash; title: string }>();
  const [validation, setValidation] = useState("");
  const [phase, setPhase] = useState("");
  const [selected, setSelected] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const receiptHeading = useRef<HTMLHeadingElement>(null);
  const lock = useRef(false);
  const account = wallet.account;
  const choices = data && account ? actions(data, account) : [];
  const action = choices.find((item) => item.button === selected) ?? choices[0];
  const canWrite = Boolean(available && address && account && wallet.onRightNetwork && data);

  useEffect(() => {
    if (review && dialog.current && !dialog.current.open) dialog.current.showModal();
    if (!review && dialog.current?.open) dialog.current.close();
  }, [review]);

  useEffect(() => {
    if (receipt) receiptHeading.current?.focus();
  }, [receipt]);

  function prepare(event: FormEvent<HTMLFormElement>, item: Action) {
    event.preventDefault();
    if (!canWrite || tx.pending) return;
    tx.reset();
    setValidation("");
    try {
      const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
      const spend = item.spend?.(values) ?? 0n;
      const args = item.args?.(values) ?? [];
      if (spend && (!gdAddress || (balance.balance !== null && balance.balance < spend))) {
        throw new Error(gdAddress ? "Your wallet balance is below this amount." : "G$ is unavailable on this network.");
      }
      trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setReview({ action: item, args, spend });
    } catch (error) {
      setValidation(error instanceof Error ? error.message : "Check the details and try again.");
    }
  }

  async function send() {
    if (!review || !canWrite || !address || !account || lock.current) return;
    lock.current = true;
    setReview(undefined);
    const { action, args, spend } = review;
    try {
      const confirmed = await tx.run(async () => {
        if (spend && gdAddress) {
          const allowance = await publicClient.readContract({ address: gdAddress, abi: erc20Abi, functionName: "allowance", args: [account, address], authorizationList: undefined });
          if (allowance < spend) {
            setPhase("Approve the exact G$ amount in your wallet.");
            const approval = await writeContract({ address: gdAddress, abi: erc20Abi, functionName: "approve", args: [address, spend] });
            if (approval.status !== "success") throw new Error("The G$ approval did not confirm.");
          }
        }
        if (walletState().account !== account || walletState().chainId !== chain.id) throw new Error("The connected wallet or network changed. Review the transaction again.");
        setPhase("Sign in your wallet and wait for Celo to confirm.");
        return writeContract({ address: action.to ?? address, abi: action.signature ? parseAbi([action.signature]) : abi, functionName: action.method, args });
      });
      if (confirmed) setReceipt({ hash: confirmed.transactionHash, title: action.done });
    } finally {
      setPhase("");
      lock.current = false;
    }
  }

  return <section className="work panel" aria-labelledby="work-title">
    <h2 id="work-title">{view.actionTitle}</h2>
    {!address ? <p className="state">Wallet actions open when this app is published.</p>
      : !account ? <><p className="state">Connect a wallet on {wallet.networkName} to continue.</p>
          <button type="button" className="primary" disabled={wallet.connecting} onClick={() => void wallet.connect()}>{wallet.connecting ? "Check your wallet…" : "Connect wallet"}</button></>
      : wallet.wrongNetwork ? <><p className="state" role="status">Your wallet is on another network.</p>
          <button type="button" className="primary" onClick={() => void wallet.switchNetwork()}>Switch to {wallet.networkName}</button></>
      : !wallet.onRightNetwork || !data ? <p className="state" role="status">{available ? "Checking your wallet and the live record…" : "Refresh the live record to continue."}</p>
      : action ? <>
        {choices.length > 1 && <label className="field choice"><span>Choose an action</span>
          <select value={action.button} disabled={tx.pending} onChange={(event) => { setSelected(event.target.value); setValidation(""); tx.reset(); }}>
            {choices.map((item) => <option key={item.button}>{item.button}</option>)}
          </select>
        </label>}
        <form key={action.button} onSubmit={(event) => prepare(event, action)}>
          {action.fields?.map((field) => <Input key={field.key} field={field} />)}
          {action.detail && <p className="state">{action.detail}</p>}
          <button className="primary" type="submit" disabled={tx.pending}>{tx.pending ? "Waiting for confirmation…" : action.button}</button>
        </form>
        {balance.formatted && <p className="balance">Wallet balance {balance.formatted} G$</p>}
      </> : <p className="state">There’s no action available for this wallet right now. Check the live record for updates.</p>}
    {phase && <p className="state" role="status">{phase}</p>}
    {(validation || tx.error || wallet.error) && <p className="error" role="alert">{validation || tx.error || wallet.error}</p>}
    {receipt && <div className="receipt">
      <span aria-hidden>✓</span><div><h3 tabIndex={-1} ref={receiptHeading}>{receipt.title}</h3>
      <a href={chain.blockExplorers.default.url + "/tx/" + receipt.hash} target="_blank" rel="noreferrer">View receipt ↗</a></div>
    </div>}
    <dialog ref={dialog} aria-labelledby="review-title" onClose={() => { setReview(undefined); trigger.current?.focus(); }}>
      <h2 id="review-title">Review transaction</h2>
      <p>{review?.action.button}{review?.spend ? " · " + number(review.spend, "gd") : ""}</p>
      <p>{review?.spend ? "Your wallet may ask you to approve the exact G$ amount first. " : ""}Review the network fee in your wallet before signing.</p>
      <div className="dialog-actions">
        <button className="quiet" type="button" autoFocus onClick={() => dialog.current?.close()}>Go back</button>
        <button className="primary" type="button" onClick={() => void send()} disabled={!canWrite}>Confirm in wallet</button>
      </div>
    </dialog>
  </section>;
}

function Board({ wallet }: { wallet: ReturnType<typeof useWallet> }) {
  const account = wallet.account ?? zeroAddress;
  const read = useRead<Snapshot>(async () => {
    if (!address) throw new Error("This app opens when published.");
    const [metrics, rows] = await publicClient.readContract({ address, abi, functionName: "dashboard",
      args: [account], authorizationList: undefined });
    return { metrics, rows };
  }, [account], Boolean(address));

  return <main className="stage" id="board">
    <section className="intro panel" aria-labelledby="main-title">
      <div className="context">{CONTEXT}</div>
      <h1 id="main-title">{HEADING}</h1>
      <p>{INTRO}</p>
      <div className="sigil" aria-hidden><span>{view.mark}</span></div>
    </section>
    <section className="metrics panel" aria-label="Live figures">
      {read.data ? <dl>
        {view.metricLabels.map((label, index) => <div key={label}>
          <dt>{label}</dt><dd data-testid={index === 0 ? "live-metric" : undefined}>{number(read.data!.metrics[index], view.units?.[index])}</dd>
        </div>)}
      </dl> : <p role="status">{address ? (read.error ? "Figures unavailable." : "Reading live figures…") : "Live values open when this app is published."}</p>}
      {view.progress && read.data && <label className="progress">
        <span className="visually-hidden">{view.progress}</span>
        <progress value={Number(read.data.metrics[0])} max={Number(read.data.metrics[1])} />
      </label>}
      {address && <RefreshButton read={read} label="Refresh live record" className="refresh" />}
    </section>
    <Transactions available={!read.error} data={read.data} wallet={wallet} />
    <section className="ledger panel" aria-labelledby="ledger-title">
      <h2 id="ledger-title">{view.ledger}</h2>
      {read.error && <p className="error" role="alert">The live record couldn’t load. Use Refresh live record to try again.</p>}
      {read.data?.rows.length ? <ol>
        {read.data.rows.map((row) => <li key={[row.id, row.person, row.state].join(":")}>
          <div><strong>{row.title}</strong><div className="entry-meta">
            <span>#{String(row.id)}</span>{row.person !== zeroAddress && <span>{shortAddress(row.person)}</span>}
            {view.states?.[row.state] && <span>{view.states[row.state]}</span>}
          </div></div>
          {view.rowUnit && <span className="entry-amount">{number(row.amount, view.rowUnit)}</span>}
        </li>)}
      </ol> : !read.error && <p className="empty">{read.loading ? "Checking for updates…" : view.empty}</p>}
    </section>
    <aside className="note">{view.note}</aside>
  </main>;
}

export default function App() {
  const wallet = useWallet();
  return <div className="product">
    <a className="skip" href="#board">Skip to app</a>
    <header className="top">
      <div className="brand"><span aria-hidden>{view.mark}</span>{NAME}</div>
      <div className="top-actions">
        <Share />
        {wallet.account && <button className="quiet disconnect" aria-label="Disconnect wallet" type="button"
          onClick={() => void wallet.disconnect()}>{shortAddress(wallet.account)} <span aria-hidden>×</span></button>}
      </div>
    </header>
    <Board key={wallet.account ?? "guest"} wallet={wallet} />
  </div>;
}
`;

const CSS = String.raw`html { color-scheme: light; }
body { margin: 0; }
.product {
  --ink: #171623; --muted: #514e5c; --rule: #ddd9df;
  min-height: 100svh; background: var(--canvas); color: var(--ink);
  font: 400 1rem/1.5 "Avenir Next", "Segoe UI", sans-serif;
  padding: 0 max(16px, env(safe-area-inset-right)) 28px max(16px, env(safe-area-inset-left));
}
.product *, .product *::before, .product *::after { box-sizing: border-box; }
.product :focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
.product button, .product input, .product textarea, .product select { font: inherit; }
.product button { cursor: pointer; }
.product button:disabled { cursor: default; background: #e9e6eb; color: #514e5c; }
.product a { color: var(--accent); }
.product .skip { position: absolute; top: 6px; left: 8px; padding: 8px; background: white; z-index: 10; }
.product .skip:not(:focus) { clip-path: inset(50%); width: 1px; height: 1px; }
.top, .stage { max-width: 1080px; margin-inline: auto; }
.top { min-height: 66px; display: flex; align-items: center; justify-content: space-between; gap: 8px; border-bottom: 1px solid var(--rule); }
.brand, .top-actions { display: flex; align-items: center; gap: 8px; min-width: 0; }
.brand { font-weight: 800; letter-spacing: -.02em; overflow-wrap: anywhere; }
.brand > span { flex: none; font-family: Georgia, serif; min-width: 32px; display: grid; place-items: center; aspect-ratio: 1; border-radius: 10px; background: var(--accent); color: white; }
.top-actions .quiet { white-space: nowrap; }
.share { position: relative; }
.share-status:not(:empty) { position: absolute; z-index: 2; inset-inline-end: 0; width: 180px; border-radius: 10px; padding: 8px 10px; background: white; box-shadow: 0 8px 32px #17162328; }
.stage { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; padding-block: 16px 0; }
.panel { min-width: 0; margin: 0; padding: 17px; background: white; border-radius: 20px; box-shadow: 0 12px 35px -28px #19142470; }
.intro { grid-area: intro; position: relative; overflow: hidden; isolation: isolate; background: var(--tint); min-height: 175px; }
.context { font-weight: 740; color: var(--accent); font-size: .86rem; margin-bottom: 7px; }
.product h1, .product h2, .product h3, .product p { margin: 0; }
.product h1, .product h2 { font-family: var(--display); }
.product h1 { font-size: clamp(2.35rem, 10vw, 5.6rem); line-height: .99; letter-spacing: -.06em; max-width: 17ch; overflow-wrap: anywhere; }
.product h2 { font-size: clamp(1.32rem, 4vw, 1.8rem); line-height: 1.12; letter-spacing: -.034em; }
.intro p { max-width: 44ch; margin-top: 10px; }
.sigil { position: absolute; z-index: -1; right: -8px; bottom: -18px; width: 110px; height: 110px; opacity: .17; color: var(--accent); display: grid; place-items: center; font: 700 4.5rem/1 Georgia, serif; pointer-events: none; }
.metrics { grid-area: metrics; position: relative; display: flex; align-items: center; justify-content: space-between; gap: 6px; padding-block: 12px; }
.metrics dl { display: flex; flex-wrap: wrap; gap: 8px 18px; margin: 0; width: 100%; }
.metrics dl > div { min-width: 0; }
.metrics dt { font-weight: 650; font-size: .76rem; color: var(--muted); }
.metrics dd { margin: 0; font-weight: 820; font-size: 1.25rem; letter-spacing: -.035em; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.progress { flex: 1 0 100%; display: grid; }
.progress progress { width: 100%; height: 10px; accent-color: var(--accent); }
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.metrics .refresh { color: var(--accent); flex: none; width: 44px; min-height: 44px; }
.work { grid-area: work; }
.ledger { grid-area: ledger; }
.note { grid-area: note; color: var(--muted); font-size: .85rem; padding: 3px 5px; }
.stage { grid-template-areas: "intro" "metrics" "work" "ledger" "note"; }
.work .state, .work .error, .work .balance, .ledger .error, .ledger .empty { margin: 8px 0; font-size: .9rem; }
.state, .balance, .empty { color: var(--muted); }
.error { color: #862538; background: #fff2f4; border-radius: 10px; padding: 8px 10px; overflow-wrap: anywhere; }
.primary, .quiet { min-height: 44px; border: 0; padding: 7px 13px; border-radius: 999px; font-weight: 720 !important; }
.primary { background: var(--accent); color: white; width: 100%; margin-top: 5px; }
.primary:hover:enabled { box-shadow: inset 0 0 0 100px #0002; }
.quiet { background: transparent; color: var(--accent); }
.quiet:hover { background: var(--tint); }
.field { display: grid; gap: 4px; margin: 8px 0; font-weight: 675; font-size: .86rem; }
.field input, .field textarea, .field select { display: block; width: 100%; min-width: 0; min-height: 44px; padding: 8px 10px; color: var(--ink); border: 1px solid #9e98a8; border-radius: 11px; background: white; font-size: 1rem; }
.field input::placeholder, .field textarea::placeholder { color: var(--muted); opacity: 1; }
.ledger ol { list-style: none; padding: 0; margin: 9px 0 0; }
.ledger li { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; border-top: 1px solid var(--rule); padding-block: 9px; overflow-wrap: anywhere; }
.entry-meta { display: flex; flex-wrap: wrap; gap: 2px 10px; color: var(--muted); font-size: .76rem; }
.entry-amount { font-weight: 730; color: var(--accent); flex: 0 1 auto; text-align: end; }
.receipt { display: grid; grid-template-columns: 30px 1fr; align-items: start; gap: 9px; margin-top: 10px; padding: 9px; border: 1px dashed var(--accent); border-radius: 13px; background: var(--tint); }
.receipt > span { display: grid; place-items: center; border-radius: 50%; background: var(--accent); color: white; width: 28px; aspect-ratio: 1; }
.receipt h3 { font-size: 1rem; }
.receipt a { display: inline-flex; align-items: center; min-height: 44px; font-weight: 700; }
.product dialog { width: min(440px, calc(100% - 32px)); max-height: 90vh; margin: auto; color: var(--ink); border: 0; border-radius: 20px; padding: 20px; overscroll-behavior: contain; }
.product dialog::backdrop { background: #171623aa; }
.product dialog p { margin-top: 10px; }
.dialog-actions { display: flex; align-items: baseline; gap: 6px; margin-top: 10px; }
.dialog-actions .quiet { flex: none; }
@media (max-width: 460px) {
  .top-actions { gap: 2px; }
  .top-actions .quiet { font-size: .78rem; padding-inline: 6px; }
  .disconnect span { font-size: .95rem; }
}
@media (min-width: 730px) {
  .product { padding-inline: max(32px, env(safe-area-inset-left), env(safe-area-inset-right)); }
  .top { min-height: 76px; }
  .stage { padding-top: 32px; gap: 16px; grid-template-columns: minmax(0, 1.18fr) minmax(0, 1fr);
    grid-template-areas: "intro metrics" "intro work" "ledger work" "note note"; align-items: start; }
  .panel { padding: 23px; }
  .intro { min-height: 272px; align-self: stretch; padding: 29px; }
  .sigil { width: 220px; height: 220px; font-size: 9rem; }
  .metrics dd { font-size: 1.62rem; }
}
@media (prefers-reduced-motion: reduce) {
  .product *, .product *::before, .product *::after { scroll-behavior: auto !important; animation: none !important; transition: none !important; }
}
`;
