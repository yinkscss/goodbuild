"use client";
import * as React from "react";
import { useAuth } from "@/lib/auth/context";
import { useSendGate } from "@/components/auth/send-gate";
import { useGoodIdVerify } from "@/components/auth/use-goodid-verify";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { allocateHackathonRewards } from "@/lib/hackathon-rewards";
import { MAX_APPROVALS_PER_PERSON, type VoteStatus } from "@/lib/hackathon-vote";
import { FlowstateVote } from "./flowstate-vote";
import { ProjectVoteLink } from "./project-vote-link";
import { useClaimTap } from "@/components/credits/use-claim-checkin";
import { ConfirmApprovalsCard, ConfirmOrCheckIn } from "./confirm-approvals-card";
import { CheckInCard } from "@/components/credits/check-in-card";
import { HACKATHON, HACKATHON_CLOSE } from "@/lib/hackathon-events";

type SendGateOpen = ReturnType<typeof useSendGate>["openConnect"];
type Entry = { id: string; alias: string; title: string; pitch: string; liveUrl: string; sourceUrl: string; approvals: number; remixOf?: { name: string; creator: string | null } | null };

/** D238: a remix says so, so voters and judges see it is a copy of someone else's app. */
function RemixNote({ remixOf }: { remixOf: Entry["remixOf"] }) {
  if (!remixOf) return null;
  return (
    <p className="mt-1 inline-flex rounded-full bg-tint px-3 py-1 text-xs font-medium text-violet">
      Remixed from {remixOf.name}
      {remixOf.creator ? ` by ${remixOf.creator}` : ""}
    </p>
  );
}

/** Each hackathon remembers its own picked project across the GoodDollar trip (D160). */
const PENDING_KEY = "gb:hk-vote:pending";
const EMPTY: VoteStatus = { max: MAX_APPROVALS_PER_PERSON, used: 0, entryIds: [], signedIn: false, verified: false, voted: false };

function readPending(): string | null {
  try {
    return sessionStorage.getItem(PENDING_KEY);
  } catch {
    return null;
  }
}
function writePending(id: string | null) {
  try {
    if (id) sessionStorage.setItem(PENDING_KEY, id);
    else sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // Storage blocked: the pop-up just doesn't reopen after the GoodDollar trip.
  }
}

/**
 * Projects people can approve, with the approval limits (D155). Used on the public /hackathon page
 * and in the app's Vote tab. Someone who hasn't finished the steps (email, GoodDollar, FlowState) gets
 * a small pop-up with the steps, then one click to approve. The project they picked is remembered
 * across the GoodDollar trip.
 */
/** Read the clock only when someone taps Approve. */
const approvalsClosed = () => Date.now() >= HACKATHON_CLOSE.getTime();

export function VoteList() {
  const { user, ready } = useAuth();
  const claimTap = useClaimTap();
  const { openConnect } = useSendGate();
  const [entries, setEntries] = React.useState<Entry[] | null>(null);
  const [status, setStatus] = React.useState<VoteStatus>(EMPTY);
  const [statusUser, setStatusUser] = React.useState<typeof user | undefined>(undefined);
  const [picked, setPicked] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState("");
  /** An approval was saved this visit: offer to record it on Celo (D244). */
  const [approvedNow, setApprovedNow] = React.useState(false);
  /** Set by the first saved approval and never cleared, so the welcome-back card doesn't return after "Not now". */
  const [approvedThisVisit, setApprovedThisVisit] = React.useState(false);
  const shareLinkHandled = React.useRef(false);
  const [sharedId, setSharedId] = React.useState<string | null>(null);

  const loadEntries = React.useCallback(async () => {
    try {
      const res = await fetch("/api/hackathon/projects", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setEntries((await res.json()) as Entry[]);
    } catch {
      setError("The projects couldn’t load. Reload to try again.");
    }
  }, []);
  const loadStatus = React.useCallback(async (): Promise<VoteStatus> => {
    let next: VoteStatus;
    try {
      const res = await fetch("/api/hackathon/votes", { cache: "no-store" });
      if (!res.ok) throw new Error();
      next = (await res.json()) as VoteStatus;
    } catch {
      setError("Your approval status couldn’t load. Reload to try again.");
      return EMPTY;
    }
    if (next.judge) {
      writePending(null);
      setPicked(null);
    }
    setStatus(next);
    setStatusUser(user);
    return next;
  }, [user]);

  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data after mount
    void loadEntries();
  }, [loadEntries]);
  React.useEffect(() => {
    if (!ready) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data after mount
    void loadStatus().then((next) => {
      const pending = readPending();
      if (pending && user && !next.judge) setPicked(pending);
    });
  }, [ready, user, loadStatus]);

  React.useEffect(() => {
    if (!entries || shareLinkHandled.current) return;
    shareLinkHandled.current = true;
    const requested = new URLSearchParams(window.location.search).get("vote");
    if (requested && entries.some((entry) => entry.id === requested)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- a shared URL selects its project on arrival
      setSharedId(requested);
    }
  }, [entries]);

  // Published projects first by rank, then ideas that have no live app yet (they can't be approved).
  const ladder = entries ? allocateHackathonRewards(entries).map((entry) => ({ entry })) : [];
  const ready_ = status.signedIn && (status.judge || (status.verified && status.voted));
  const left = status.max - status.used;

  async function approve(id: string) {
    const keepDialogOpen = picked === id;
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      // D250: approving is the on-chain tap. Judges approve without one. A "no" in the wallet saves nothing; a tap that
      // stops on GoodBuild's side (a fee we couldn't cover, a timeout) still saves the approval, and the card below asks again.
      // The server's own refusals first, so nobody confirms in their wallet and then hears "you can't".
      if (status.max - status.used <= 0) throw new Error(`You’ve used all ${status.max} of your approvals.`);
      if (status.ownEntryId === id) throw new Error("You cannot approve your own project.");
      if (approvalsClosed()) throw new Error("Approvals are closed.");
      let txHash: string | undefined;
      let tapped = status.judge;
      if (!status.judge) {
        setNotice("Confirm in your wallet to approve. The network fee is tiny, and we cover it if your wallet is short.");
        const tap = await claimTap("approve");
        if (tap.ok) {
          txHash = tap.hash;
          tapped = true;
        } else if (tap.refused) {
          throw new Error("Approving needs one tap in your wallet. Tap Approve again and confirm it.");
        }
      }
      setNotice("Saving your approval…");
      const res = await fetch("/api/hackathon/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(txHash ? { entryId: id, txHash } : { entryId: id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message ?? "We couldn’t save that approval. Please try again.");
      setNotice(
        `Approval added${tapped ? " and recorded on Celo" : ""}. You’ve used ${data.used} of ${data.max} total` +
          `; ${data.entryApprovals} on this project.`,
      );
      // The old after-approval card only shows when the tap didn't go through.
      setApprovedNow(!tapped);
      setApprovedThisVisit(true);
      await Promise.all([loadEntries(), loadStatus()]);
    } catch (e) {
      setNotice("");
      setError((e as Error).message);
    } finally {
      setBusyId(null);
      writePending(null);
      if (!keepDialogOpen) setPicked(null);
    }
  }

  function choose(id: string) {
    setError("");
    setNotice("");
    if (ready_) {
      void approve(id);
      return;
    }
    writePending(id);
    setPicked(id);
  }

  if (!entries || !ready || (user && statusUser !== user)) return <p role="status" className="text-sm text-grey-600">{error || "Loading projects…"}</p>;
  const pickedEntry = ladder.find((r) => r.entry.id === picked)?.entry ?? null;
  const sharedEntry = sharedId ? entries.find((e) => e.id === sharedId) ?? null : null;

  if (sharedEntry) {
    return (
      <ProjectView
        entry={sharedEntry}
        status={status}
        busy={busyId !== null}
        refresh={loadStatus}
        onApprove={() => void approve(sharedEntry.id)}
        openConnect={openConnect}
        error={error}
        notice={notice}
        approvedNow={approvedNow}
        allHref={HACKATHON.votePage}
      />
    );
  }

  return (
    <div>
      {/* D244: the welcome-back check-in where approvers actually are, not only on /home. Gives way to the approval prompt. */}
      {/* D250: approvals saved without their on-chain tap first; otherwise D244's welcome-back check-in. */}
      {!approvedThisVisit && (
        <div className="mb-4 empty:hidden">
          <ConfirmOrCheckIn checkIn={<CheckInCard />} />
        </div>
      )}
      <div className="rounded-block bg-tint p-4 text-sm">
        <p className="font-semibold">
          {status.signedIn && (status.judge || status.verified)
            ? `${status.used} of ${status.max} approvals used`
            : `You get ${status.max} approvals`}
        </p>
        <p className="mt-1 text-grey-600">
          Add one approval at a time. You can put all {status.max} on one project or spread them around. Voting closes at the end of {HACKATHON.closesLabel}.
        </p>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      {notice && <p role="status" className="mt-3 text-sm text-violet">{notice}</p>}
      {!picked && approvedNow && <div className="mt-3"><ConfirmApprovalsCard /></div>}
      {ladder.length === 0 ? (
        <p className="mt-4 text-sm text-grey-600">No projects yet. The first idea or app to be added shows up here.</p>
      ) : (
        <ul className="m-0 mt-4 grid list-none gap-3 p-0 sm:grid-cols-2">
          {ladder.map(({ entry }) => {
            const mine = status.entryIds.filter((id) => id === entry.id).length;
            const out = (status.judge || status.verified) && left <= 0;
            return (
              <li key={entry.id} id={entry.id} className="flex flex-col gap-3 rounded-card bg-surface p-5 shadow-card">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <small className="text-grey-600">{entry.rank ? `#${entry.rank}` : "Idea"} · by {entry.alias}</small>
                    {mine > 0 && <p className="mt-1 text-xs font-medium text-violet">You: {mine} {mine === 1 ? "approval" : "approvals"} here</p>}
                  </div>
                  <strong className="whitespace-nowrap text-sm">
                    {entry.approvals} {entry.approvals === 1 ? "approval" : "approvals"}
                  </strong>
                </div>
                <div>
                  <h3 className="text-lg font-semibold">{entry.title}</h3>
                  <RemixNote remixOf={entry.remixOf} />
                  <p className="mt-1 text-sm text-grey-600">{entry.pitch}</p>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  {entry.liveUrl ? (
                    <a className="font-medium text-violet underline-offset-4 hover:underline" href={entry.liveUrl} target="_blank" rel="noreferrer">
                      Try the app ↗
                    </a>
                  ) : (
                    <span className="text-grey-600">Building soon</span>
                  )}
                  {entry.sourceUrl && (
                    <a className="font-medium text-violet underline-offset-4 hover:underline" href={entry.sourceUrl} target="_blank" rel="noreferrer">
                      Source code ↗
                    </a>
                  )}
                  <ProjectVoteLink entryId={entry.id} compact />
                </div>
                <button
                  type="button"
                  className="mt-auto w-fit rounded-full bg-violet px-5 py-2.5 text-sm font-medium text-white outline-none focus-visible:shadow-focus disabled:opacity-50"
                  disabled={!entry.liveUrl || out || busyId !== null}
                  onClick={() => choose(entry.id)}
                >
                  {busyId === entry.id
                    ? "Saving…"
                    : !entry.liveUrl
                      ? "Not live yet"
                      : out
                        ? "No approvals left"
                        : mine > 0
                          ? "Add 1 more approval"
                          : "Add 1 approval"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <StepsDialog
        entry={pickedEntry}
        status={status}
        busy={busyId !== null}
        refresh={loadStatus}
        onApprove={() => pickedEntry && void approve(pickedEntry.id)}
        approvedNow={approvedNow}
        onClose={() => {
          writePending(null);
          setPicked(null);
        }}
        openConnect={openConnect}
      />
    </div>
  );
}

function StepsDialog({
  entry,
  status,
  busy,
  refresh,
  onApprove,
  approvedNow,
  onClose,
  openConnect,
}: {
  entry: Entry | null;
  status: VoteStatus;
  busy: boolean;
  refresh: () => Promise<VoteStatus | void> | void;
  onApprove: () => void;
  approvedNow: boolean;
  onClose: () => void;
  openConnect: SendGateOpen;
}) {
  const verify = useVerifyForVotes(refresh, () => `${window.location.origin}${window.location.pathname}#vote`);
  return (
    <Dialog open={Boolean(entry)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogTitle className="pr-10 text-xl font-semibold">Verify, then approve {entry?.title ?? "this project"}</DialogTitle>
        <ApprovalSteps entry={entry} status={status} busy={busy} refresh={refresh} onApprove={onApprove} openConnect={openConnect} verify={verify} />
        {/* D244: the approval was saved behind this pop-up; ask here, where the person is looking. */}
        {approvedNow && <div className="mt-3"><ConfirmApprovalsCard /></div>}
      </DialogContent>
    </Dialog>
  );
}

function useVerifyForVotes(refresh: () => Promise<VoteStatus | void> | void, returnTo: () => string) {
  return useGoodIdVerify(
    () => void refresh(),
    returnTo,
    async () => {
      const next = await refresh();
      if (next?.checkFailed) throw new Error("We couldn’t reach Celo to check your verification. Press Verify to try again.");
      return Boolean(next?.verified);
    },
  );
}

/** What a friend's shared link opens: the project itself, then the steps to approve it, on the page (not in a pop-up). */
function ProjectView({
  entry,
  status,
  busy,
  refresh,
  onApprove,
  openConnect,
  error,
  notice,
  approvedNow,
  allHref,
}: {
  entry: Entry;
  status: VoteStatus;
  busy: boolean;
  refresh: () => Promise<VoteStatus | void> | void;
  onApprove: () => void;
  openConnect: SendGateOpen;
  error: string;
  notice: string;
  approvedNow: boolean;
  allHref: string;
}) {
  // Back from GoodDollar, the same address (with the shared project in it) opens again.
  const verify = useVerifyForVotes(refresh, () => `${window.location.origin}${window.location.pathname}${window.location.search}`);
  // The list sits low on a campus page, below its intro. A friend's link lands on the project, not the top of the page.
  const top = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    top.current?.scrollIntoView?.({ block: "start" });
  }, []);
  return (
    <div ref={top} className="mx-auto max-w-[640px] scroll-mt-20">
      <div className="rounded-card bg-surface p-6 shadow-card sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-wide text-violet">A friend asked for your approval</p>
        <h2 className="mt-2 text-2xl font-bold">{entry.title}</h2>
        <RemixNote remixOf={entry.remixOf} />
        <small className="text-grey-600">by {entry.alias} · {entry.approvals} {entry.approvals === 1 ? "approval" : "approvals"}</small>
        <p className="mt-3 text-base text-grey-600">{entry.pitch}</p>
        <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {entry.liveUrl ? (
            <a className="font-medium text-violet underline-offset-4 hover:underline" href={entry.liveUrl} target="_blank" rel="noreferrer">Try the app ↗</a>
          ) : (
            <span className="text-grey-600">Building soon</span>
          )}
          {entry.sourceUrl && (
            <a className="font-medium text-violet underline-offset-4 hover:underline" href={entry.sourceUrl} target="_blank" rel="noreferrer">Source code ↗</a>
          )}
        </div>
      </div>
      <div className="mt-4 rounded-card bg-surface p-6 shadow-card sm:p-8">
        <h3 className="text-lg font-semibold">{status.judge ? "Approve this project" : "Three quick steps to approve it"}</h3>
        <ApprovalSteps entry={entry} status={status} busy={busy} refresh={refresh} onApprove={onApprove} openConnect={openConnect} verify={verify} />
        {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
        {notice && <p role="status" className="mt-3 text-sm text-violet">{notice}</p>}
        {approvedNow && <div className="mt-3"><ConfirmApprovalsCard /></div>}
      </div>
      <a href={allHref} className="mt-4 inline-block text-sm font-medium text-violet underline-offset-4 hover:underline">See all projects →</a>
    </div>
  );
}

function ApprovalSteps({
  entry,
  status,
  busy,
  refresh,
  onApprove,
  openConnect,
  verify,
}: {
  entry: Entry | null;
  status: VoteStatus;
  busy: boolean;
  refresh: () => Promise<VoteStatus | void> | void;
  onApprove: () => void;
  openConnect: SendGateOpen;
  verify: ReturnType<typeof useGoodIdVerify>;
}) {
  const allDone = status.signedIn && (status.judge || (status.verified && status.voted));
  const entryApprovals = entry
    ? status.entryIds.filter((id) => id === entry.id).length
    : 0;
  const approvalsLeft = status.max - status.used;
  return (
    <>
      <p className="mt-1 text-sm text-grey-600">
        {approvalsLeft > 0
          ? `You have ${approvalsLeft} approval${approvalsLeft === 1 ? "" : "s"} left. Add one per click; you can put several on ${entry?.title ?? "this project"}.`
          : `You’ve used all ${status.max} approvals.`}
      </p>
      {entryApprovals > 0 && (
        <p className="text-sm text-violet">
          You’ve assigned {entryApprovals} {entryApprovals === 1 ? "approval" : "approvals"} to this project so far.
        </p>
      )}
      {!status.judge && <ol className="m-0 mt-5 grid list-none gap-3 p-0">
        <Step n={1} done={status.signedIn} title="Sign in" note="With your email (we create a wallet for you) or your own wallet.">
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BTN} onClick={() => openConnect("approve")}>Continue with email</button>
            <button type="button" className={BTN_SECONDARY} onClick={() => openConnect("approve")}>Connect a wallet</button>
          </div>
        </Step>
        <Step n={2} done={status.verified} title="Verify with GoodDollar" note="A free face check that proves you’re one person.">
          <button type="button" className={BTN} disabled={!status.signedIn || verify.busy} onClick={() => void verify.verify()}>
            {verify.busy ? "Checking…" : "Verify"}
          </button>
          {verify.note && (
            <p role="alert" className="mt-2 text-xs text-danger">
              {verify.note}
              {verify.showLinkGuide && " If you verified with another wallet, link it first, then try again."}
            </p>
          )}
        </Step>
        <Step n={3} done={status.voted} title="Support us">
          {status.signedIn && status.verified ? <FlowstateVote label="Support" onConfirmed={() => void refresh()} /> : <p className="text-xs text-grey-600">Finish the steps above first.</p>}
        </Step>
      </ol>}
      <button
        type="button"
        className="mt-5 w-full rounded-full bg-ink px-5 py-3 text-sm font-medium text-white outline-none focus-visible:shadow-focus disabled:opacity-40"
        disabled={!allDone || busy || approvalsLeft <= 0}
        onClick={onApprove}
      >
        {approvalsLeft <= 0
          ? `All ${status.max} approvals used`
          : allDone
            ? `${entryApprovals > 0 ? "Add 1 more approval to" : "Add 1 approval to"} ${entry?.title ?? "this project"}`
            : "Finish verification, then add an approval"}
      </button>
    </>
  );
}

const BTN = "rounded-full bg-violet px-4 py-2 text-sm font-medium text-white outline-none focus-visible:shadow-focus disabled:opacity-50";
const BTN_SECONDARY = "rounded-full bg-surface px-4 py-2 text-sm font-medium text-violet outline-none focus-visible:shadow-focus disabled:opacity-50";

function Step({ n, done, title, note, children }: { n: number; done: boolean; title: string; note?: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3 rounded-block bg-tint p-4">
      <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold ${done ? "bg-success text-white" : "bg-surface text-violet"}`}>
        {done ? "✓" : n}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{title}</p>
        {note ? <p className="mb-2 text-xs text-grey-600">{note}</p> : <div className="mb-2" />}
        {!done && children}
      </div>
    </li>
  );
}
