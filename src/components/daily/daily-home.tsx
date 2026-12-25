"use client";

import * as React from "react";
import Image from "next/image";
import { ArrowLeft, ArrowRight, Check, Copy, Gamepad2, LayoutGrid, Loader2, Trophy } from "lucide-react";

import { useAuth } from "@/lib/auth/context";
import { CASH_OUT_EVENT } from "@/components/home/nav";
import { roundEnd } from "@/lib/daily/quest-types";
import { cn } from "@/lib/utils";
import { ShareRow } from "./bonus-card";
import { GithubAfterBuild, type GithubChallengeJson } from "./github-card";
import { rewardNote } from "./reward-note";
import { RewardWindowText } from "./reward-window";
import { CashOutSheet } from "./cash-out";
import { useCanCashOut } from "./cashout-nudge";
import { NUDGE } from "@/lib/cashout/cashout-week";
import { NameGate, useNameGuard } from "./name-gate";
import { MakeItYours } from "./make-it-yours";
import { StreakView } from "./streak-view";
import { VerifyStep } from "./verify-step";
import { builtPosition, naira, positionOf, useDaily, type DailyJson, type DailyProductJson } from "./use-daily";
import { readSavedTx, useDailyRun, useSavedTxRecovery, type RunResult, type RunStep } from "./use-daily-run";

type HomeProps = { initial?: DailyJson | null; preview?: { open?: number; result?: RunResult; onboard?: boolean } };

/** The 28-day build (D196, D197), behind the "What should we call you?" question (D204). */
export function DailyHome(props: HomeProps) {
  return (
    <NameGate forceOpen={props.preview?.onboard}>
      <DailyPath {...props} />
    </NameGate>
  );
}

function DailyPath({ initial, preview }: HomeProps) {
  const { data: live, reload } = useDaily(!initial);
  const data = live ?? initial ?? null;
  const [open, setOpen] = React.useState<number | null>(preview?.open ?? null);
  // `?cashout=1` (the Cash out links in the top bar, the menu and Home) opens the sheet straight away.
  const [cashOut, setCashOut] = React.useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("cashout"));
  React.useEffect(() => {
    const open = () => setCashOut(true);
    window.addEventListener(CASH_OUT_EVENT, open);
    return () => window.removeEventListener(CASH_OUT_EVENT, open);
  }, []);
  // A build this browser already sent but never saw counted: count it now, and refresh when it is.
  const { recovering } = useSavedTxRecovery(() => void reload());

  if (!data) return <div className="skeleton mt-8 h-[420px] rounded-card motion-reduce:animate-none" />;
  if (!data.status.enabled)
    return (
      <div className="mt-8 rounded-card bg-surface p-6 shadow-card">
        <p className="eyebrow">28-day build</p>
        <h2 className="mt-2 text-lg font-semibold">Opening soon</h2>
        <p className="mt-1 text-sm text-grey-600">A finished app or game to ship every day, and G$ for every day you do. Check back soon.</p>
      </div>
    );

  const product = open ? data.products.find((p) => p.day === open) : undefined;
  if (open && product) return <DayView product={product} data={data} recovering={recovering} onVerified={reload} previewResult={preview?.result} onBack={() => (setOpen(null), void reload())} onCashOut={() => setCashOut(true)} cashOutOpen={cashOut} closeCashOut={() => setCashOut(false)} />;

  return (
    <>
      {recovering && (
        <p role="status" className="mx-auto mb-3 flex w-full max-w-[560px] items-center gap-2 rounded-[16px] bg-surface p-3 text-sm shadow-card">
          <Loader2 className="size-4 shrink-0 animate-spin text-violet" aria-hidden /> Finishing your last build on Celo. Nothing more is sent from your wallet.
        </p>
      )}
      <StreakView data={data} onOpenDay={setOpen} onCashOut={() => setCashOut(true)} onReload={() => void reload()} onVerified={reload} />
      <CashOutSheet open={cashOut} onOpenChange={setCashOut} minNaira={data.status.cashOutMinNaira} />
    </>
  );
}

function DayView({ product, data, recovering = false, onVerified, previewResult, onBack, onCashOut, cashOutOpen, closeCashOut }: { product: DailyProductJson; data: DailyJson; recovering?: boolean; onVerified: () => unknown; previewResult?: RunResult; onBack: () => void; onCashOut: () => void; cashOutOpen: boolean; closeCashOut: () => void }) {
  const [values, setValues] = React.useState<Record<string, string>>(() => Object.fromEntries(product.slots.map((s) => [s.key, s.default])));
  const auth = useAuth();
  // A transaction was sent and not counted yet: the button finishes that one, it never builds or sends again.
  const sent = readSavedTx(auth.wallet?.address ?? auth.user?.wallet) !== null;
  const run = useDailyRun({ onCounted: onBack });
  // Renewed in place after an "expired" error: hide the button once GoodDollar has sent them back verified.
  const [renewed, setRenewed] = React.useState(false);
  const guard = useNameGuard();
  const isToday = data.status.nextDay === product.day && !data.status.doneToday;
  const builtOn = data.status.completed.find((c) => c.day === product.day);
  const blocked = !data.status.verified ? "Verify to build today" : builtOn ? `Built on ${builtOn.gdDay}.` : data.status.doneToday ? "You've built today. Come back tomorrow." : !isToday ? "This isn't today's quest." : null;
  const dayNumber = isToday ? positionOf(data.status) : builtPosition(data.status, product.day);

  const result = run.result ?? previewResult;
  if (result) return <Reward product={product} dayNumber={dayNumber ?? undefined} result={result} onBack={onBack} onCashOut={onCashOut} cashOutOpen={cashOutOpen} closeCashOut={closeCashOut} minNaira={data.status.cashOutMinNaira} share={data.status.verified && data.status.enabled ? { paidToday: Boolean(data.status.sharePaidToday), pending: Boolean(data.status.sharePending) } : null} github={data.github} />;

  return (
    <div>
      <button type="button" onClick={onBack} className="inline-flex items-center gap-2 rounded-full bg-surface px-3.5 py-2 text-sm font-medium shadow-card outline-none focus-visible:shadow-focus">
        <ArrowLeft className="size-4" /> Back
      </button>
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="rounded-card bg-surface p-6 shadow-card">
          <p className="eyebrow flex items-center gap-2">
            {product.kind === "game" ? <Gamepad2 className="size-3.5" /> : <LayoutGrid className="size-3.5" />} {dayNumber ? `Day ${dayNumber} of ${roundEnd(dayNumber, data.products.length)} · ` : ""}{isToday && data.status.quest ? `${data.status.quest.label} quest` : product.kind === "game" ? "Game" : "App"}
          </p>
          <h2 className="display mt-2 text-[26px] leading-[.95] font-extrabold text-violet-ink sm:text-[30px]">{product.name}</h2>
          <p className="mt-2 text-sm text-grey-600">{product.tagline}</p>
          {run.running || run.error ? (
            <Steps steps={run.steps} error={run.error} />
          ) : (
            <>
              <p className="eyebrow mt-6">Make it yours</p>
              <MakeItYours sentence={product.sentence} slots={product.slots} values={values} onChange={(key, v) => setValues((cur) => ({ ...cur, [key]: v }))} />
              <p className="mt-3 flex items-center gap-2 text-xs text-grey-600">
                <span className="size-2 rounded-full bg-pink motion-safe:animate-pulse" aria-hidden /> Tap a highlighted part to change it. Your changes go in instantly.
              </p>
            </>
          )}
          {(!data.status.verified || (run.needsVerify && !renewed)) && <VerifyStep onVerified={() => (setRenewed(true), onVerified())} className="mt-6" />}
          <div className="mt-6 flex items-center justify-between text-xs text-grey-600">
            <span>{data.status.window ? <>Free · <RewardWindowText status={data.status} /></> : `Free · earns about ${naira(data.status.todayNaira)} in G$`}</span>
            <span>Celo</span>
          </div>
          <button
            type="button"
            disabled={Boolean(blocked) || run.running || recovering}
            onClick={() => guard(() => void run.run({ day: product.day, name: values.name ?? product.name, changes: values }))}
            className="mt-3 inline-flex w-full items-center justify-between rounded-full bg-violet py-1.5 pr-1.5 pl-5 text-sm font-semibold text-white outline-none focus-visible:shadow-focus disabled:opacity-45"
          >
            {run.running ? "Building…" : recovering ? "Finishing your last build…" : sent && !blocked ? "Finish today's build" : run.error ? "Try again" : blocked ?? "Build today"}
            <span className="grid size-8 place-items-center rounded-full bg-pink text-violet-ink" aria-hidden>
              {run.running ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
            </span>
          </button>
        </div>
        <div className="overflow-hidden rounded-card bg-surface shadow-card">
          <div className="flex items-center gap-1.5 bg-tint px-3 py-2.5">
            <i className="size-1.5 rounded-full bg-grey-400" />
            <i className="size-1.5 rounded-full bg-grey-400" />
            <i className="size-1.5 rounded-full bg-grey-400" />
            <span className="ml-auto text-[11px] font-semibold text-grey-600">What you&apos;ll ship today</span>
          </div>
          {product.image ? (
            <Image src={product.image} alt={`${product.name}, as designed`} width={390} height={844} className="mx-auto h-auto max-h-[560px] w-auto" />
          ) : (
            <div className="grid h-[320px] place-items-center text-sm text-grey-600">Preview coming soon</div>
          )}
        </div>
      </div>
    </div>
  );
}

function Steps({ steps, error }: { steps: RunStep[]; error: string | null }) {
  return (
    <div className="mt-5">
      <ol className="divide-y divide-hairline rounded-[16px] bg-canvas px-4">
        {steps.map((s) => (
          <li key={s.key} className={cn("flex gap-3 py-3", s.state === "pending" && "opacity-45")}>
            <span
              className={cn(
                "mt-0.5 grid size-[22px] shrink-0 place-items-center rounded-full text-[11px]",
                s.state === "ok" ? "bg-success text-white" : s.state === "failed" ? "bg-danger text-white" : s.state === "skipped" ? "bg-tint text-grey-600" : "bg-tint text-violet",
              )}
              aria-hidden
            >
              {s.state === "run" ? <Loader2 className="size-3.5 animate-spin" /> : s.state === "ok" ? <Check className="size-3.5" /> : s.state === "failed" ? "!" : s.state === "skipped" ? "–" : ""}
            </span>
            <span>
              <span className="block text-sm font-semibold">{s.title}</span>
              <span className="block text-xs text-grey-600">{s.detail}</span>
            </span>
          </li>
        ))}
      </ol>
      {error && (
        <p role="alert" className="mt-3 flex items-start gap-2 rounded-[14px] bg-surface p-3 text-sm shadow-card">
          <span className="mt-1.5 size-2 shrink-0 rounded-full bg-danger" aria-hidden />
          {error}
        </p>
      )}
    </div>
  );
}

export function Reward({ product, dayNumber, result, onBack, onCashOut, cashOutOpen, closeCashOut, minNaira, share, github }: { product: DailyProductJson; dayNumber?: number; result: RunResult; onBack: () => void; onCashOut: () => void; cashOutOpen: boolean; closeCashOut: () => void; minNaira: number; share: { paidToday: boolean; pending: boolean } | null; github?: GithubChallengeJson }) {
  const [copied, setCopied] = React.useState(false);
  const [shown, setShown] = React.useState<"idle" | "busy" | "done" | string>("idle");
  const paid = result.reward.status === "confirmed";
  // Cash Out Week (D227): after a paid reward, for people GoodCash would cash out now. Asked once the reward has landed.
  const canCashOut = useCanCashOut(paid);
  return (
    <div className="mx-auto max-w-[520px] text-center">
      <div className="mx-auto mt-4 grid size-[132px] place-items-center rounded-full bg-surface shadow-card ring-8 ring-violet">
        <span className="display text-[44px] leading-none text-violet-ink">{result.streak}</span>
      </div>
      <p className="eyebrow mt-3">Day streak</p>
      <h2 className="display mt-3 text-[26px] leading-[.95] font-extrabold text-violet-ink">{dayNumber ? `Day ${dayNumber}` : "Your build"} is live</h2>
      <p className="mx-auto mt-2 max-w-[34ch] text-sm text-grey-600">
        {result.name || product.name} is on Celo. Share the link so friends can {product.kind === "game" ? "play" : "use it"}. The next day opens tomorrow.
      </p>
      <div className="mt-5 grid grid-cols-2 gap-2">
        <div className="rounded-[16px] bg-surface p-3 text-left shadow-card">
          <b className="display block text-[20px] text-violet">{paid ? `+${Math.round(result.reward.amountGd).toLocaleString("en-US")}` : result.naira > 0 ? naira(result.naira) : result.reward.reason === "bank_closed" || result.reward.reason === "bank_empty" ? "Streak +1" : "You're in"}</b>
          <small className="text-[11px] text-grey-600">{paid ? `G$, about ${naira(result.naira)}` : `Today counts. ${rewardNote(result.reward)}`}</small>
        </div>
        <div className="rounded-[16px] bg-surface p-3 text-left shadow-card">
          <b className="display block text-[20px] text-violet">{dayNumber ?? result.streak}/28</b>
          <small className="text-[11px] text-grey-600">builds shipped</small>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={!result.url}
          onClick={() => result.url && void navigator.clipboard?.writeText(result.url).then(() => setCopied(true)).catch(() => {})}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-violet py-3 text-sm font-semibold text-white outline-none focus-visible:shadow-focus disabled:opacity-45"
        >
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? "Link copied" : "Share link"}
        </button>
        <button
          type="button"
          disabled={shown === "busy" || shown === "done"}
          onClick={async () => {
            setShown("busy");
            const res = await fetch("/api/daily/showcase", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ projectId: result.projectId }) });
            const json = (await res.json().catch(() => ({}))) as { message?: string };
            setShown(res.ok ? "done" : json.message ?? "Couldn't add it. Try again.");
          }}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-surface py-3 text-sm font-semibold shadow-card outline-none focus-visible:shadow-focus disabled:opacity-60"
        >
          <Trophy className="size-4 text-violet" /> {shown === "done" ? "In the showcase" : shown === "busy" ? "Adding…" : "Add to showcase"}
        </button>
      </div>
      {shown !== "idle" && shown !== "busy" && shown !== "done" && <p className="mt-2 text-xs text-danger">{shown}</p>}
      {result.url && <p className="mt-3 truncate font-mono text-xs text-grey-600">{result.url}</p>}
      {share && result.url && result.name && (
        // The post bonus (D216) right where people are proudest of the build, not only on the streak page.
        <ul className="mt-4 rounded-[20px] bg-surface p-4 text-left shadow-card">
          <ShareRow app={{ name: result.name, url: result.url }} day={dayNumber ?? result.streak} paidToday={share.paidToday} pending={share.pending} />
        </ul>
      )}
      <GithubAfterBuild projectId={result.projectId} initial={github} />
      <button type="button" onClick={onCashOut} className="mt-4 w-full rounded-[20px] bg-surface p-4 text-left text-sm shadow-card outline-none focus-visible:shadow-focus">
        <span className="font-semibold">Cash out to your bank</span>
        <span className="block text-xs text-grey-600">{paid && canCashOut ? NUDGE.afterReward : "Straight from your own wallet, in one tap."}</span>
      </button>
      <button type="button" onClick={onBack} className="mt-3 px-3 py-3 text-sm font-semibold text-violet">
        Back
      </button>
      <CashOutSheet open={cashOutOpen} onOpenChange={(v) => (v ? onCashOut() : closeCashOut())} minNaira={minNaira} />
    </div>
  );
}
