"use client";

import * as React from "react";
import Image from "next/image";
import { ArrowLeft, ArrowRight, Check, Copy, Gamepad2, LayoutGrid, Loader2, Lock, Trophy } from "lucide-react";

import { useAuth } from "@/lib/auth/context";
import { cn } from "@/lib/utils";
import { CashOutSheet } from "./cash-out";
import { NameGate, useNameGuard } from "./name-gate";
import { MakeItYours } from "./make-it-yours";
import { StreakDots } from "./streak-dots";
import { gd, naira, useDaily, type DailyJson, type DailyProductJson } from "./use-daily";
import { useDailyRun, type RunResult, type RunStep } from "./use-daily-run";

/** "Day 4, Tobi" (D204): the name they gave, never their email or wallet. */
export function greeting(name: string | null, day: number | null): string {
  if (!name) return "28-day build";
  return day ? `Day ${day}, ${name}` : `Well done, ${name}`;
}

const CHESTS: Record<number, string> = { 7: "Day 7", 14: "Day 14", 21: "Day 21", 28: "Finish" };

/** The 28-day build (D196, D197): the path, a day with its highlighted parts, the one-tap run and the reward. */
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
  const [cashOut, setCashOut] = React.useState(false);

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
  if (open && product) return <DayView product={product} data={data} previewResult={preview?.result} onBack={() => (setOpen(null), void reload())} onCashOut={() => setCashOut(true)} cashOutOpen={cashOut} closeCashOut={() => setCashOut(false)} />;

  const done = data.status.completed.map((c) => c.day);
  return (
    <>
      <PathHeader data={data} onCashOut={() => setCashOut(true)} />
      <ol className="mt-6 grid gap-2.5 sm:grid-cols-2">
        {Array.from({ length: 28 }, (_, i) => i + 1).map((day) => {
          const p = data.products.find((x) => x.day === day);
          const isDone = done.includes(day);
          const isNext = data.status.nextDay === day;
          return (
            <li key={day} className="min-w-0">
              <button
                type="button"
                onClick={() => p && setOpen(day)}
                disabled={!p}
                className={cn(
                  "flex w-full items-center gap-3 rounded-[18px] p-3 text-left outline-none focus-visible:shadow-focus",
                  isNext ? "bg-surface shadow-card ring-2 ring-violet" : p ? "bg-surface shadow-card" : "border border-dashed border-ink/20",
                )}
              >
                <span className={cn("grid size-10 shrink-0 place-items-center rounded-[12px] font-display text-[13px]", isDone ? "bg-violet text-white" : "bg-tint text-violet")}>{isDone ? <Check className="size-4" /> : day}</span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{p?.name ?? "Coming soon"}</span>
                  <span className="block truncate text-xs text-grey-600">{p?.tagline ?? "Being built now"}</span>
                </span>
                <span className="ml-auto flex shrink-0 gap-1">
                  {p && <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", p.kind === "game" ? "bg-pink/20 text-violet-ink" : "bg-tint text-violet")}>{p.kind === "game" ? "Game" : "App"}</span>}
                  {isNext && !data.status.doneToday && <span className="rounded-full bg-tint px-2 py-0.5 text-[11px] font-semibold text-violet">Today</span>}
                  {!isNext && CHESTS[day] && !isDone && <span className="rounded-full bg-ink px-2 py-0.5 text-[11px] font-semibold text-canvas">{CHESTS[day]}</span>}
                  {!p && <Lock className="size-3.5 text-grey-400" aria-hidden />}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <StreakDots className="sr-only" done={done} today={data.status.nextDay} />
      <CashOutSheet open={cashOut} onOpenChange={setCashOut} minNaira={data.status.cashOutMinNaira} />
    </>
  );
}

function PathHeader({ data, onCashOut }: { data: DailyJson; onCashOut: () => void }) {
  const { status } = data;
  const name = useAuth().user?.displayName ?? null;
  const done = status.completed.map((c) => c.day);
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,2.1fr)_minmax(0,1fr)]">
      <div className="rounded-card bg-surface p-6 shadow-card">
        <p className="eyebrow break-words">{greeting(name, status.doneToday ? null : status.nextDay)}</p>
        <h1 className="display mt-2 text-[28px] leading-[.95] font-extrabold text-violet-ink sm:text-[40px]">14 games. 14 apps. One a day.</h1>
        <p className="mt-3 max-w-[60ch] text-sm text-grey-600">Each one is already built. Change the highlighted parts and tap once: it goes live on Celo from your own wallet, and you earn G$ worth {naira(status.todayNaira)} today.</p>
        <StreakDots className="mt-5" done={done} today={status.doneToday ? null : status.nextDay} />
        {!status.verified && <p className="mt-4 rounded-[14px] bg-tint px-3 py-2.5 text-[13px] text-violet">The 28-day build is for GoodDollar-verified people. Do your face check first, then come back.</p>}
      </div>
      <div className="grid gap-4">
        <div className="rounded-card bg-surface p-5 shadow-card">
          <p className="eyebrow">Day streak</p>
          <p className="mt-1 flex items-baseline gap-2">
            <span className="display text-[44px] leading-none text-violet">{status.streak}</span>
            <span className="text-sm text-grey-600">{status.doneToday ? "built today" : "days"}</span>
          </p>
        </div>
        <button type="button" onClick={onCashOut} className="rounded-card bg-surface p-5 text-left shadow-card outline-none focus-visible:shadow-focus">
          <p className="eyebrow">Your G$ from building</p>
          <p className="mt-1 display text-[28px] leading-none text-violet">{gd(status.earnedGd)}</p>
          <p className="mt-2 text-xs text-grey-600">Cash out to your bank from {naira(status.cashOutMinNaira)}.</p>
        </button>
      </div>
    </div>
  );
}

function DayView({ product, data, previewResult, onBack, onCashOut, cashOutOpen, closeCashOut }: { product: DailyProductJson; data: DailyJson; previewResult?: RunResult; onBack: () => void; onCashOut: () => void; cashOutOpen: boolean; closeCashOut: () => void }) {
  const [values, setValues] = React.useState<Record<string, string>>(() => Object.fromEntries(product.slots.map((s) => [s.key, s.default])));
  const run = useDailyRun();
  const guard = useNameGuard();
  const isToday = data.status.nextDay === product.day && !data.status.doneToday;
  const builtOn = data.status.completed.find((c) => c.day === product.day);
  const blocked = !data.status.verified ? "Do your GoodDollar face check first." : builtOn ? `Built on ${builtOn.gdDay}.` : data.status.doneToday ? "You've built today. Come back tomorrow." : !isToday ? `Opens after day ${product.day - 1}.` : null;

  const result = run.result ?? previewResult;
  if (result) return <Reward product={product} result={result} onBack={onBack} onCashOut={onCashOut} cashOutOpen={cashOutOpen} closeCashOut={closeCashOut} minNaira={data.status.cashOutMinNaira} />;

  return (
    <div>
      <button type="button" onClick={onBack} className="inline-flex items-center gap-2 rounded-full bg-surface px-3.5 py-2 text-sm font-medium shadow-card outline-none focus-visible:shadow-focus">
        <ArrowLeft className="size-4" /> The 28 days
      </button>
      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="rounded-card bg-surface p-6 shadow-card">
          <p className="eyebrow flex items-center gap-2">
            {product.kind === "game" ? <Gamepad2 className="size-3.5" /> : <LayoutGrid className="size-3.5" />} Day {product.day} of 28 · {product.kind === "game" ? "Game" : "App"}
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
                <span className="size-2 rounded-full bg-pink motion-safe:animate-pulse" aria-hidden /> Tap a highlighted part to change it. The AI makes that change for you.
              </p>
            </>
          )}
          <div className="mt-6 flex items-center justify-between text-xs text-grey-600">
            <span>Free · earns about {naira(data.status.todayNaira)} in G$</span>
            <span>Celo</span>
          </div>
          <button
            type="button"
            disabled={Boolean(blocked) || run.running}
            onClick={() => guard(() => void run.run({ day: product.day, name: values.name ?? product.name, changes: values }))}
            className="mt-3 inline-flex w-full items-center justify-between rounded-full bg-violet py-1.5 pr-1.5 pl-5 text-sm font-semibold text-white outline-none focus-visible:shadow-focus disabled:opacity-45"
          >
            {run.running ? "Building…" : run.error ? "Try again" : blocked ?? "Build today"}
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

function Reward({ product, result, onBack, onCashOut, cashOutOpen, closeCashOut, minNaira }: { product: DailyProductJson; result: RunResult; onBack: () => void; onCashOut: () => void; cashOutOpen: boolean; closeCashOut: () => void; minNaira: number }) {
  const [copied, setCopied] = React.useState(false);
  const [shown, setShown] = React.useState<"idle" | "busy" | "done" | string>("idle");
  const paid = result.reward.status === "confirmed";
  return (
    <div className="mx-auto max-w-[520px] text-center">
      <div className="mx-auto mt-4 grid size-[132px] place-items-center rounded-full bg-surface shadow-card ring-8 ring-violet">
        <span className="display text-[44px] leading-none text-violet-ink">{result.streak}</span>
      </div>
      <p className="eyebrow mt-3">Day streak</p>
      <h2 className="display mt-3 text-[26px] leading-[.95] font-extrabold text-violet-ink">Day {product.day} is live</h2>
      <p className="mx-auto mt-2 max-w-[34ch] text-sm text-grey-600">
        {result.name || product.name} is on Celo. Share the link so friends can {product.kind === "game" ? "play" : "use it"}. The next day opens tomorrow.
      </p>
      <div className="mt-5 grid grid-cols-2 gap-2">
        <div className="rounded-[16px] bg-surface p-3 text-left shadow-card">
          <b className="display block text-[20px] text-violet">{paid ? `+${Math.round(result.reward.amountGd).toLocaleString("en-US")}` : naira(result.naira)}</b>
          <small className="text-[11px] text-grey-600">{paid ? `G$, about ${naira(result.naira)}` : "Today counts. G$ rewards are paused right now."}</small>
        </div>
        <div className="rounded-[16px] bg-surface p-3 text-left shadow-card">
          <b className="display block text-[20px] text-violet">{product.day}/28</b>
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
      <button type="button" onClick={onCashOut} className="mt-4 w-full rounded-[20px] bg-surface p-4 text-left text-sm shadow-card outline-none focus-visible:shadow-focus">
        <span className="font-semibold">Cash out to your bank</span>
        <span className="block text-xs text-grey-600">From {naira(minNaira)}, straight from your own wallet.</span>
      </button>
      <button type="button" onClick={onBack} className="mt-3 px-3 py-3 text-sm font-semibold text-violet">
        Back to the 28 days
      </button>
      <CashOutSheet open={cashOutOpen} onOpenChange={(v) => (v ? onCashOut() : closeCashOut())} minNaira={minNaira} />
    </div>
  );
}
