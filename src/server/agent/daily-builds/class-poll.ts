import type { DailyBuild } from "./types";

const NAME = "Class Poll";
export const POLL_QUESTION = "Where should we hold Saturday’s group read?";
const QUESTION = POLL_QUESTION;
const OPTIONS = ["Main library", "Faculty common room", "Central courtyard"];
const TAGLINE = "Settle the class group chat in one ballot.";

const COPY = `export const NAME = ${JSON.stringify(NAME)};
export const QUESTION = ${JSON.stringify(QUESTION)};
export const OPTIONS = ${JSON.stringify(OPTIONS)} as const;
`;

const CONTRACT = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {GoodPoll} from "./goodbuild/GoodPoll.sol";

contract CampusBallot is GoodPoll {
    constructor(address publisher) GoodPoll(false, publisher) {}
}

contract ClassPoll {
    CampusBallot public immutable ballot;

    constructor() {
        // The factory owns the child and exposes no way to open a second ballot.
        CampusBallot child = new CampusBallot(address(this));
        child.createPoll(unicode${JSON.stringify(QUESTION)}, 3, uint64(block.timestamp + 7 days));
        ballot = child;
    }
}
`;

const APP = String.raw`import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, CircleAlert, Link2, LogOut, Vote } from "lucide-react";
import type { Address, Hash } from "viem";
import { CampusBallotAbi, ClassPollAbi, ClassPollAddress } from "./contracts";
import { RefreshButton } from "./components/ui/refresh-button";
import { chain, publicClient, writeContract } from "./lib/chain";
import { useRead, useTx } from "./lib/hooks";
import { useWallet } from "./lib/useWallet";
import { shortAddress } from "./lib/utils";
import { NAME, OPTIONS, QUESTION } from "./poll/copy";

const id = 1n;
const factory = ClassPollAddress[chain.id];
const deadlineFormat = new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" });

function useBallot() {
  return useRead(async () => {
    if (!factory) throw new Error("The ballot has not been published.");
    const address = await publicClient.readContract({ address: factory, abi: ClassPollAbi, functionName: "ballot", authorizationList: undefined });
    const contract = { address, abi: CampusBallotAbi, authorizationList: undefined } as const;
    const [poll, counts] = await Promise.all([
      publicClient.readContract({ ...contract, functionName: "getPoll", args: [id] }),
      publicClient.readContract({ ...contract, functionName: "results", args: [id] }),
    ]);
    if (poll.choices !== OPTIONS.length || counts.length !== OPTIONS.length) throw new Error("The ballot choices could not be verified.");
    return { address, poll, counts };
  }, [factory], Boolean(factory));
}

function Share() {
  const [message, setMessage] = useState("");
  async function share() {
    const url = new URL(window.location.href);
    url.hash = "";
    try {
      if (navigator.share) {
        await navigator.share({ title: NAME, url: url.href });
      } else {
        await navigator.clipboard.writeText(url.href);
        setMessage("Link copied");
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      setMessage("Copy the link from your address bar.");
    }
  }
  return <div className="share">
    <button type="button" className="quiet" onClick={share}><Link2 size={16} aria-hidden /> Share poll</button>
    <span role="status">{message}</span>
  </div>;
}

function Results({ read, closed }: { read: ReturnType<typeof useBallot>; closed: boolean }) {
  const counts = read.data?.counts;
  const total = counts?.reduce((sum, count) => sum + count, 0n) ?? 0n;
  const pct = (count: bigint) => total ? Number((count * 100n + total / 2n) / total) : 0;
  return <section className="results" aria-labelledby="results-title">
    <header className="result-head">
      <div><div className="live"><i /> {closed ? "Final tally" : "Live on Celo"}</div><h2 id="results-title">{closed ? "Final results" : "Live results"}</h2></div>
      {factory && <RefreshButton label="Refresh results" read={read} className="poll-refresh" />}
    </header>
    {read.error && <p role="alert" className="issue"><CircleAlert size={16} aria-hidden /> Couldn’t load the tally. Use Refresh results to try again.</p>}
    {counts ? <>
      <p className="total" data-testid="vote-total">{total.toLocaleString()} {total === 1n ? "vote" : "votes"} recorded</p>
      {total === 0n && <p className="result-note">No ballots in the box yet.</p>}
      <ul className="tally">
        {OPTIONS.map((option, index) => <li key={option}>
          <div><span>{option}</span><strong>{pct(counts[index])}%</strong></div>
          <div className="track" aria-hidden><div style={{ width: pct(counts[index]) + "%" }} /></div>
          <span className="sr-only">{counts[index].toLocaleString()} {counts[index] === 1n ? "vote" : "votes"}</span>
        </li>)}
      </ul>
    </> : !read.error && <p role="status" className="result-note">{factory ? "Loading the tally…" : "The tally will appear when the poll is published."}</p>}
  </section>;
}

function Ballot({ address, closed, readOnly, wallet }: { address?: Address; closed: boolean; readOnly: boolean; wallet: ReturnType<typeof useWallet> }) {
  const [selected, setSelected] = useState<number | null>(null);
  const [confirmed, setConfirmed] = useState<{ choice: number; hash: Hash }>();
  const [choosing, setChoosing] = useState(false);
  const review = useRef<HTMLDialogElement>(null);
  const reviewTrigger = useRef<HTMLButtonElement>(null);
  const votedNotice = useRef<HTMLHeadingElement>(null);
  const lock = useRef(false);
  const tx = useTx();
  const account = wallet.account;
  const choice = useRead(async () => {
    if (!address || !account) throw new Error("Connect your wallet to check your ballot.");
    const saved = await publicClient.readContract({ address, abi: CampusBallotAbi, functionName: "choiceOf", args: [id, account], authorizationList: undefined });
    return Number(saved);
  }, [address, account], Boolean(address && account));
  const recorded = confirmed?.choice ?? (choice.data !== undefined && choice.data >= 0 ? choice.data : undefined);
  const ready = Boolean(address && wallet.onRightNetwork && choice.data === -1 && !choice.error && !readOnly && !closed && !tx.pending);

  useEffect(() => {
    const dialog = review.current;
    if (choosing && dialog && !dialog.open) dialog.showModal();
    if (!choosing && dialog?.open) dialog.close();
  }, [choosing]);

  useEffect(() => {
    if (confirmed) votedNotice.current?.focus();
  }, [confirmed]);

  async function cast() {
    if (!address || !ready || selected === null || lock.current) return;
    lock.current = true;
    setChoosing(false);
    try {
      const receipt = await tx.run(() => writeContract({
        address, abi: CampusBallotAbi, functionName: "vote", args: [id, selected],
      }));
      if (receipt) setConfirmed({ choice: selected, hash: receipt.transactionHash });
    } finally {
      lock.current = false;
    }
  }

  if (recorded !== undefined) {
    const explorer = chain.blockExplorers?.default.url;
    return <section className="receipt" aria-label="Ballot receipt">
      <span className="stamp" aria-hidden><Check size={26} strokeWidth={2.5} /></span>
      <div><h2 ref={votedNotice} tabIndex={-1}>Vote recorded</h2>
        <p>Your ballot for <strong>{OPTIONS[recorded]}</strong> is on Celo.</p></div>
      {confirmed && explorer && <a className="quiet" href={explorer + "/tx/" + confirmed.hash} target="_blank" rel="noreferrer">View receipt <ArrowUpRight size={16} aria-hidden /></a>}
    </section>;
  }

  return <section className="ballot" aria-labelledby="ballot-title">
    <form onSubmit={(event) => { event.preventDefault(); if (selected !== null && ready) { tx.reset(); setChoosing(true); } }}>
      <fieldset disabled={closed || tx.pending}>
        <legend id="ballot-title">Your ballot</legend>
        {OPTIONS.map((label, index) => <label className="option" key={label} htmlFor={"pick-" + index}>
          <input id={"pick-" + index} type="radio" name="choice" checked={selected === index} onChange={() => setSelected(index)} />
          <span className="option-letter" aria-hidden>{String.fromCharCode(65 + index)}</span>
          <span>{label}</span>
          <span className="option-dot" aria-hidden />
        </label>)}
      </fieldset>
      {!factory ? <p className="helper">This ballot opens when it’s published.</p>
        : closed ? <p className="helper">Voting has closed. You can still see the final tally.</p>
        : readOnly ? <p className="helper">Voting is paused while we check the ballot. Use Refresh results to retry.</p>
        : !account ? <button className="primary" type="button" disabled={wallet.connecting} onClick={() => void wallet.connect()}>{wallet.connecting ? "Connecting…" : "Connect wallet"}</button>
        : wallet.wrongNetwork ? <div className="network">
          <p role="status">Your wallet is on another network.</p>
          <button type="button" className="primary" onClick={() => void wallet.switchNetwork()}>Switch to {wallet.networkName}</button>
        </div>
        : choice.error ? <button type="button" className="primary" onClick={() => void choice.refresh()}>Retry wallet check</button>
        : <button ref={reviewTrigger} className="primary" type="submit" disabled={selected === null || !ready}>
          {tx.pending ? "Waiting for confirmation…" : !wallet.onRightNetwork || !address || choice.loading ? "Checking your ballot…" : "Review vote"}
        </button>}
      {tx.pending && <p className="helper" role="status">Approve the vote in your wallet. Your choice is final once Celo confirms it.</p>}
      {(wallet.error || choice.error || tx.error) && <p className="issue" role="alert"><CircleAlert size={16} aria-hidden /> {tx.error || (choice.error ? "Couldn’t check whether this wallet has voted." : wallet.error)}</p>}
    </form>
    <dialog ref={review} className="review" aria-labelledby="review-title" onClose={() => {
      setChoosing(false);
      reviewTrigger.current?.focus();
    }}>
      <h2 id="review-title">Confirm your vote</h2>
      <p>You picked <strong>{selected === null ? "" : OPTIONS[selected]}</strong>. Your wallet will show the network fee before you sign. One vote per wallet. Votes are public and final.</p>
      <div className="review-actions">
        <button className="quiet" type="button" onClick={() => setChoosing(false)}>Go back</button>
        <button className="primary" type="button" onClick={() => void cast()} disabled={!ready}>Confirm vote</button>
      </div>
    </dialog>
  </section>;
}

export default function App() {
  const wallet = useWallet();
  const read = useBallot();
  const ballot = read.data;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!ballot) return;
    const remaining = Number(ballot.poll.endsAt) * 1000 - Date.now();
    if (remaining < 0) return;
    const timer = window.setTimeout(() => setNow(Date.now()), remaining + 50);
    return () => window.clearTimeout(timer);
  }, [ballot]);
  const closed = Boolean(ballot && Number(ballot.poll.endsAt) * 1000 <= now);
  return <div className="poll">
    <header className="masthead">
      <div className="brand"><span className="mark"><Vote size={22} aria-hidden /></span>{NAME}</div>
      {wallet.account
        ? <div className="account"><span>{shortAddress(wallet.account)}</span><button type="button" className="quiet" aria-label="Disconnect wallet" onClick={() => void wallet.disconnect()}><LogOut size={16} aria-hidden /></button></div>
        : <Share />}
    </header>
    <main className="poll-main">
      <div className="poll-heading">
        <p className="bulletin">Class rep’s ballot</p>
        <h1>{ballot?.poll.question ?? QUESTION}</h1>
        <p className="intro">Before the class group chat goes another 80 messages, pick a spot for the read.</p>
        <div className="poll-meta">
          <span>{closed ? "Closed" : "One vote per wallet"}</span>
          {ballot && !closed && <time dateTime={new Date(Number(ballot.poll.endsAt) * 1000).toISOString()}>Closes {deadlineFormat.format(Number(ballot.poll.endsAt) * 1000)} WAT</time>}
        </div>
      </div>
      <div className="poll-columns">
        <Ballot key={(ballot?.address ?? "unpublished") + ":" + (wallet.account ?? "guest")} address={ballot?.address} closed={closed} readOnly={Boolean(read.error)} wallet={wallet} />
        <Results read={read} closed={closed} />
      </div>
    </main>
    <footer className="poll-footer"><span data-testid="ballot-disclosure">Votes are public and final.</span>{wallet.account && <Share />}</footer>
  </div>;
}
`;

const CSS = String.raw`html { color-scheme: light; }
body { margin: 0; background: #e8eee7; }
.poll {
  --accent: #20604b;
  --ink: #102b24;
  --muted: #405d52;
  --paper: #fbfcf5;
  --rule: #a5b9ae;
  min-height: 100svh;
  color: var(--ink);
  font: 400 0.94rem/1.45 "Avenir Next", "Segoe UI", sans-serif;
  padding: env(safe-area-inset-top) max(18px, env(safe-area-inset-right)) env(safe-area-inset-bottom) max(18px, env(safe-area-inset-left));
}
.poll *, .poll *::before, .poll *::after { box-sizing: border-box; }
.poll button, .poll a { cursor: pointer; }
.poll button:disabled { cursor: default; }
.poll :focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
.masthead, .poll-main, .poll-footer { width: min(100%, 1080px); margin-inline: auto; }
.masthead { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 67px; border-bottom: 1px solid var(--rule); }
.brand, .account { display: flex; gap: 9px; align-items: center; font-weight: 700; }
.brand { font-size: 1.08rem; }
.account { font-size: .83rem; }
.mark { display: grid; place-items: center; width: 34px; height: 34px; color: #fff; background: var(--accent); border-radius: 7px 7px 7px 2px; }
.quiet { display: inline-flex; min-width: 44px; min-height: 44px; gap: 7px; align-items: center; justify-content: center; padding: 0 8px; border: 0; border-radius: 4px; background: transparent; color: var(--accent); font: inherit; font-weight: 700; text-decoration: none; }
.quiet:hover { background: #e1ede3; }
.share { position: relative; }
.share [role="status"]:not(:empty) { display: block; position: absolute; z-index: 2; inset-inline-end: 0; width: max-content; max-width: 200px; padding: 8px 10px; background: var(--ink); color: white; border-radius: 4px; }
.poll-main { padding-block: 20px 16px; }
.bulletin { margin: 0 0 7px; color: var(--accent); font-weight: 700; font-size: .81rem; }
.poll h1, .poll h2 { margin: 0; font-family: Georgia, "Times New Roman", serif; font-weight: 500; }
.poll h1 { max-width: 16ch; font-size: clamp(2rem, 8.7vw, 4.2rem); letter-spacing: -.05em; line-height: .99; text-wrap: balance; overflow-wrap: anywhere; }
.intro { max-width: 42ch; color: var(--muted); margin: 12px 0 8px; }
.poll-meta { display: flex; flex-wrap: wrap; gap: 2px 13px; color: var(--muted); font-size: .76rem; font-weight: 650; }
.poll-meta span { color: var(--accent); }
.poll-columns { display: grid; gap: 12px; margin-top: 17px; align-items: start; }
.ballot, .receipt, .results { min-width: 0; background: var(--paper); border-radius: 10px; padding: 14px; border: 1px solid var(--rule); }
.ballot fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }
.ballot legend, .results h2, .receipt h2, .review h2 { font: 500 1.55rem/1.13 Georgia, serif; letter-spacing: -.03em; }
.ballot legend { padding: 0; margin-bottom: 8px; }
.option { position: relative; display: flex; gap: 9px; align-items: center; min-height: 46px; padding: 5px 9px; margin: 0 0 5px; border: 1px solid var(--rule); border-radius: 5px; cursor: pointer; font-weight: 650; }
.option:hover, .option:has(input:checked) { border-color: var(--accent); background: #e1eee3; }
.option:has(input:focus-visible) { outline: 3px solid var(--accent); outline-offset: 1px; }
.option input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: inherit; }
.option-letter { width: 24px; flex: 0 0 24px; color: var(--accent); font: 700 .78rem/23px ui-monospace, monospace; border: 1px solid var(--rule); text-align: center; border-radius: 3px; }
.option-dot { width: 14px; height: 14px; margin-left: auto; flex: 0 0 14px; border: 1px solid var(--accent); border-radius: 50%; }
.option:has(input:checked) .option-dot { background: var(--accent); box-shadow: inset 0 0 0 3px #e1eee3; }
.primary { display: flex; justify-content: center; align-items: center; min-height: 46px; width: 100%; padding: 7px 14px; border: 0; border-radius: 5px; background: var(--accent); color: white; font: inherit; font-weight: 700; }
.primary:hover:not(:disabled) { box-shadow: inset 0 0 0 200px #0002; }
.primary:disabled { background: #dce7dd; color: var(--muted); }
.ballot .primary { margin-top: 7px; }
.helper, .network p, .result-note { margin: 6px 0 0; color: var(--muted); font-size: .82rem; }
.issue { color: #8c281c; display: flex; gap: 6px; align-items: start; margin: 8px 0 0; font-size: .84rem; }
.issue svg { flex-shrink: 0; margin-top: 2px; }
.review { color: var(--ink); background: var(--paper); width: min(420px, calc(100vw - 32px)); max-height: 90svh; margin: auto; padding: 22px; border: 1px solid var(--rule); border-radius: 10px; }
.review::backdrop { background: #102b24b8; }
.review p { margin: 12px 0; }
.review-actions { display: grid; grid-template-columns: 1fr 1.5fr; gap: 10px; align-items: end; }
.receipt { position: relative; display: grid; grid-template-columns: 44px 1fr; gap: 4px 9px; align-items: start; border: 1px dashed var(--accent); }
.receipt p { margin: 3px 0 0; }
.receipt .quiet { grid-column: 2; justify-self: start; padding: 0; }
.stamp { display: grid; place-items: center; width: 36px; height: 36px; border: 2px solid var(--accent); border-radius: 50%; color: var(--accent); transform: rotate(-11deg); }
@media (prefers-reduced-motion: no-preference) { .stamp { animation: stamp-in 260ms ease-out both; } .track > div { transition: width 240ms ease; } }
@keyframes stamp-in { from { opacity: .2; transform: scale(1.25) rotate(-18deg); } }
.result-head { display: flex; align-items: center; justify-content: space-between; }
.live { display: flex; gap: 6px; align-items: center; color: var(--accent); font-size: .73rem; font-weight: 700; margin-bottom: 2px; }
.live i { width: 7px; height: 7px; background: var(--accent); border-radius: 50%; }
.poll .poll-refresh { min-height: 44px; min-width: 44px; color: var(--accent); }
.total { margin: 5px 0 0; font-size: .78rem; color: var(--muted); }
.tally { list-style: none; margin: 8px 0 0; padding: 0; display: grid; gap: 9px; }
.tally li > div:first-child { display: flex; justify-content: space-between; gap: 6px; font-size: .82rem; }
.tally strong { font-variant-numeric: tabular-nums; }
.track { height: 5px; margin-top: 3px; background: #dce7dd; border-radius: 2px; overflow: hidden; }
.track > div { height: 100%; background: var(--accent); }
.poll-footer { display: flex; align-items: center; justify-content: space-between; min-height: 45px; border-top: 1px solid var(--rule); color: var(--muted); font-size: .79rem; }
@media (min-width: 740px) {
  .poll { padding-inline: max(40px, env(safe-area-inset-left), env(safe-area-inset-right)); }
  .masthead { min-height: 84px; }
  .poll-main { padding-top: clamp(30px, 6vh, 74px); padding-bottom: 35px; }
  .poll-columns { grid-template-columns: 1.18fr 1fr; gap: 22px; margin-top: 24px; }
  .ballot, .receipt, .results { padding: 22px; }
  .option { min-height: 52px; }
  .tally { gap: 13px; }
}
`;

export const classPoll: DailyBuild = {
  id: "class-poll",
  day: 3,
  kind: "app",
  name: NAME,
  tagline: TAGLINE,
  kits: [],
  contract: "poll",
  files: {
    "src/App.tsx": APP,
    "src/styles.css": CSS,
    "src/poll/copy.ts": COPY,
    "contracts/ClassPoll.sol": CONTRACT,
    "contracts/deploy.json": JSON.stringify({ contracts: [{ name: "ClassPoll", args: {} }] }, null, 2),
  },
  slots: [
    { key: "name", label: "Poll name", default: NAME, prompt: "Replace only NAME with a short name for this class ballot.", files: ["src/poll/copy.ts"] },
    { key: "question", label: "Question", default: QUESTION, prompt: "Replace QUESTION and the constructor’s ballot question with the same plain-text question, up to 280 UTF-8 bytes. Preserve the Solidity unicode literal and ballot duration.", files: ["src/poll/copy.ts", "contracts/ClassPoll.sol"] },
    { key: "options", label: "Three choices", default: OPTIONS.join(" · "), prompt: "Replace the three OPTIONS labels in order. Keep exactly three distinct, short labels. Each array position identifies that on-chain choice.", files: ["src/poll/copy.ts"] },
    { key: "accent", label: "Accent colour", default: "#20604b", prompt: "Change only --accent to a dark colour with at least 4.5:1 contrast against white, the paper, and the page background.", files: ["src/styles.css"] },
  ],
  acceptance: [
    { name: "The ballot and share action are visible in the preview", needs: "local", steps: [
      { expect: { role: "heading", name: QUESTION } },
      { click: { role: "radio", name: OPTIONS[0] } },
      { expect: { role: "radio", name: OPTIONS[1] } },
      { expect: { role: "radio", name: OPTIONS[2] } },
      { expect: { role: "heading", name: "Live results" } },
      { expect: { testid: "ballot-disclosure" } },
      { expect: { role: "button", name: "Share poll" } },
    ] },
    { name: "Visitors can read an empty live ballot without a wallet", needs: "deployed", steps: [
      { expect: { role: "heading", name: QUESTION } },
      { expect: { role: "heading", name: "Live results" } },
      { expect: { text: "No ballots in the box yet." } },
      { expect: { role: "button", name: "Share poll" } },
      { expect: { role: "button", name: "Connect wallet" } },
    ] },
    { name: "A wallet reviews one vote, sees its receipt and cannot vote again", needs: "deployed", steps: [
      { connectWallet: true },
      { click: { role: "radio", name: OPTIONS[0] } },
      { click: { role: "button", name: "Review vote" } },
      { expect: { role: "dialog", name: "Confirm your vote" } },
      { click: { role: "button", name: "Go back" } },
      { expect: { text: "No ballots in the box yet." } },
      { click: { role: "button", name: "Review vote" } },
      { click: { role: "button", name: "Confirm vote" } },
      { expect: { role: "heading", name: "Vote recorded" } },
      { expect: { role: "link", name: "View receipt" } },
      { expect: { text: "1 vote recorded" } },
      { expect: { hidden: "Review vote" } },
      { click: { role: "button", name: "Disconnect wallet" } },
      { expect: { role: "button", name: "Connect wallet" } },
      { connectWallet: true },
      { expect: { role: "heading", name: "Vote recorded" } },
      { expect: { text: "Your ballot for " + OPTIONS[0] + " is on Celo." } },
      { expect: { hidden: "Review vote" } },
    ] },
  ],
  title: { from: "./poll/copy", name: "NAME" },
};
