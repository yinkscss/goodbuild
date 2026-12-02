"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Flame, Loader2, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useSendCheckIn } from "./use-claim-checkin";
import { UbiClaimError, useClaimUbi } from "./use-claim-ubi";

interface DailyStatusJson {
  enabled: boolean;
  verified: boolean;
  claimedToday: boolean;
  streak: number;
  freezes: number;
  lifetimeDays: number;
  level: string;
  nextLevel: { name: string; daysLeft: number } | null;
  todayCredits: number;
}
interface DailyResultJson {
  creditsMicro: number;
  streak: number;
  level: string;
  chestCredits: number;
  usedFreeze: boolean;
  earnedFreeze: boolean;
  poolEmpty: boolean;
}

const creditsText = (micro: number) => Math.round(micro / 10_000);

/**
 * "Claim today" (D194): one tap claims today's G$ UBI (when it isn't claimed yet), checks in from the person's own
 * wallet, then adds the day to the streak and drops the day's credits. Shows nothing unless the feature is on and the
 * person is verified, so it is safe to place anywhere.
 */
export function ClaimTodayCard() {
  const router = useRouter();
  const claimUbi = useClaimUbi();
  const sendCheckIn = useSendCheckIn();
  const [status, setStatus] = React.useState<DailyStatusJson | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [step, setStep] = React.useState<"ubi" | "wallet" | "adding" | null>(null);
  const [note, setNote] = React.useState<{ text: string; tone: "ok" | "error" } | null>(null);

  const refresh = React.useCallback(async () => {
    const res = await fetch("/api/credits/daily", { cache: "no-store", credentials: "same-origin" }).catch(() => null);
    if (res?.ok) setStatus((await res.json()) as DailyStatusJson);
  }, []);
  React.useEffect(() => {
    void Promise.resolve().then(refresh);
  }, [refresh]);

  async function claim() {
    setBusy(true);
    setNote(null);
    try {
      setStep("ubi");
      try {
        await claimUbi();
      } catch (error) {
        // Nothing is sent when today's G$ is already claimed, so an error here is a real one.
        setNote({ text: error instanceof UbiClaimError ? error.message : "We couldn't claim your G$. Try again in a moment.", tone: "error" });
        return;
      }
      setStep("wallet");
      const hash = await sendCheckIn("daily");
      if (!hash) {
        setNote({ text: "We couldn't send your check-in. Confirm it in your wallet, or try again in a moment.", tone: "error" });
        return;
      }
      setStep("adding");
      let body: Partial<DailyResultJson> & { error?: string; message?: string } = {};
      let ok = false;
      // The server waits for a few blocks, so a first answer of "still confirming" is normal.
      for (let i = 0; i < 12; i++) {
        const res = await fetch("/api/credits/daily", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ txHash: hash }) });
        body = (await res.json().catch(() => ({}))) as typeof body;
        ok = res.ok;
        if (res.ok || body.error !== "pending") break;
        await new Promise((t) => setTimeout(t, 3000));
      }
      if (!ok) {
        setNote({ text: body.message ?? "We couldn't add your day. Try again.", tone: "error" });
      } else {
        const bits = [`Day ${body.streak}.`, body.creditsMicro ? `+${creditsText(body.creditsMicro)} credits.` : "Your day counted."];
        if (body.chestCredits) bits.push(`Chest: ${body.chestCredits} credits.`);
        if (body.earnedFreeze) bits.push("You earned a streak shield.");
        if (body.usedFreeze) bits.push("A shield saved your streak.");
        if (body.poolEmpty) bits.push("This month's free credits are used up, but your streak still counts.");
        setNote({ text: bits.join(" "), tone: "ok" });
      }
      await refresh();
      router.refresh();
    } finally {
      setBusy(false);
      setStep(null);
    }
  }

  if (!status?.enabled || !status.verified) return null;
  const label = busy
    ? step === "ubi"
      ? "Claiming your G$…"
      : step === "wallet"
        ? "Confirm in your wallet…"
        : "Adding your day…"
    : status.claimedToday
      ? "Claimed today"
      : `Claim today · +${status.todayCredits} credits`;

  return (
    <section className="mt-8 flex flex-col gap-4 rounded-card bg-surface p-6 shadow-card sm:flex-row sm:items-center sm:justify-between" aria-label="Claim today">
      <div className="flex items-center gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-block bg-tint text-violet" aria-hidden>
          <Flame className="size-6" />
        </span>
        <div>
          <p className="text-xs font-semibold tracking-[.14em] text-grey-400 uppercase">{status.level}</p>
          <p className="display text-[22px] font-extrabold">{status.streak > 0 ? `${status.streak}-day streak` : "Start your streak"}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-grey-600">
            {status.freezes > 0 && (
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="size-4" aria-hidden /> {status.freezes} {status.freezes === 1 ? "shield" : "shields"}
              </span>
            )}
            {status.nextLevel && <span>{status.nextLevel.daysLeft} days to {status.nextLevel.name}</span>}
          </p>
          {note && (
            <p role={note.tone === "error" ? "alert" : "status"} className={note.tone === "error" ? "mt-2 text-sm text-danger" : "mt-2 text-sm text-grey-600"}>
              {note.text}
            </p>
          )}
        </div>
      </div>
      <Button variant="primary" disabled={busy || status.claimedToday} onClick={() => void claim()}>
        {busy && <Loader2 className="animate-spin motion-reduce:animate-none" />}
        {label}
      </Button>
    </section>
  );
}
