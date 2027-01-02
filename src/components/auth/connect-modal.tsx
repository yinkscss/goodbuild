"use client";

import * as React from "react";
import { ArrowLeft, ChevronRight, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth/context";
import { lastMagicApp, PARTNERS, partnerSignInLabel, type Partner, type PartnerId } from "@/lib/auth/partners";
import type { Attestation, ExternalWalletId, WalletDetectionId } from "@/lib/auth/types";
import { shortAddress } from "@/lib/format";
import { cn } from "@/lib/utils";

const WALLETS: Array<{ id: WalletDetectionId; name: string; hint: string; tile: string; letter: string }> = [
  { id: "metamask", name: "MetaMask", hint: "Extension or app", tile: "#F6851B", letter: "M" },
  { id: "okx", name: "OKX Wallet", hint: "Extension or app", tile: "#000000", letter: "O" },
  { id: "minipay", name: "MiniPay", hint: "Celo wallet", tile: "#35D07F", letter: "M" },
  { id: "valora", name: "Valora", hint: "Celo wallet", tile: "#35D07F", letter: "V" },
  { id: "walletconnect", name: "WalletConnect", hint: "Any other wallet", tile: "#3B99FC", letter: "W" },
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Why the sign-in sheet opened (D242): each way in gets its own title and line, in plain words. */
export type SignInReason = "send" | "remix" | "connect" | "invite" | "approve";

const SIGN_IN_COPY: Record<SignInReason, { eyebrow: string; title: string; line: string }> = {
  send: { eyebrow: "One step before we build", title: "Sign in to send", line: "Your prompt is saved. We'll send it as soon as you're in." },
  remix: { eyebrow: "One step before your copy", title: "Sign in to remix", line: "Your copy is made as soon as you're in." },
  connect: { eyebrow: "Welcome to GoodBuild", title: "Sign in to GoodBuild", line: "Use your email or a wallet. It's free." },
  invite: { eyebrow: "Welcome to GoodBuild", title: "Sign in to start", line: "Use your email or a wallet. The next step opens as soon as you're in." },
  approve: { eyebrow: "One step before you approve", title: "Sign in to approve", line: "Use your email or a wallet. Your approvals open as soon as you're in." },
};

export function isSignInReason(value: unknown): value is SignInReason {
  return typeof value === "string" && Object.hasOwn(SIGN_IN_COPY, value);
}

/** Below 640 px the sheet sits on the bottom edge, full width, and stays above the on-screen keyboard. */
const PHONE_SHEET =
  "max-sm:top-auto max-sm:bottom-[var(--keyboard,0px)] max-sm:left-0 max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:max-h-[calc(100dvh-24px-var(--keyboard,0px))] max-sm:animate-sheet";

/** The height the on-screen keyboard covers. Phones lay it over the page, so `bottom: 0` and `dvh` don't know about it. */
function useKeyboardInset(open: boolean) {
  const [inset, setInset] = React.useState(0);
  React.useEffect(() => {
    const view = window.visualViewport;
    if (!open || !view) return;
    const measure = () => {
      // Zoomed in by hand, the visible part is smaller with no keyboard up.
      const covered = view.scale > 1.01 ? 0 : window.innerHeight - view.height - view.offsetTop;
      setInset(covered > 80 ? Math.round(covered) : 0);
    };
    measure();
    view.addEventListener("resize", measure);
    view.addEventListener("scroll", measure);
    return () => {
      view.removeEventListener("resize", measure);
      view.removeEventListener("scroll", measure);
    };
  }, [open]);
  return inset;
}

/**
 * The sign-in sheet, titled for the way in (D242): email OTP that creates an embedded wallet, or an external wallet;
 * then a gasless SIWE signature. Sign-in requires the 18+ / not-a-US-person attestation (D10).
 * One job per step (D279): the ways in, then a partner's email, then the code.
 */
export function ConnectModal({
  open,
  onOpenChange,
  reason = "connect",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reason?: SignInReason;
}) {
  const auth = useAuth();
  const busy = ["sending-code", "awaiting-device", "verifying-code", "connecting", "signing"].includes(auth.phase);
  const keyboard = useKeyboardInset(open);

  // Close once signed in; the gate then sends the saved prompt.
  React.useEffect(() => {
    if (open && auth.user) onOpenChange(false);
  }, [open, auth.user, onOpenChange]);

  function handleOpenChange(next: boolean) {
    if (!next) auth.reset();
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className={cn("sm:w-[440px]", PHONE_SHEET)}
        style={{ "--keyboard": `${keyboard}px` } as React.CSSProperties}
        onInteractOutside={(e) => busy && e.preventDefault()}
        onOpenAutoFocus={(e) => {
          // On a touch screen, focusing the email field would open the keyboard over the other ways in.
          if (!window.matchMedia?.("(pointer: coarse)").matches) return;
          e.preventDefault();
          (e.currentTarget as HTMLElement | null)?.focus();
        }}
      >
        {/* Form state lives in the body, which unmounts on close, so each open starts fresh. */}
        <ConnectModalBody reason={reason} busy={busy} />
      </DialogContent>
    </Dialog>
  );
}

const FIELD =
  "h-13 w-full rounded-block bg-canvas px-4 text-base outline-none transition-shadow duration-200 ease-gb placeholder:text-grey-400 focus-visible:shadow-focus";

/** A problem in plain words, next to what it is about. */
function Problem({ id, className, children }: { id?: string; className?: string; children: React.ReactNode }) {
  return (
    <p id={id} className={cn("flex items-start gap-2 text-[13px] text-danger", className)} role="alert">
      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-danger" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

/** A new user's visit to the partner is not the existing member's GoodBuild sign-in. */
function PartnerReferralLink({ partner }: { partner: Partner }) {
  if (!partner.referralUrl) return null;
  return (
    <p className="mt-1 px-1 text-xs text-grey-600">
      New to {partner.name}?{" "}
      <a href={partner.referralUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center text-violet font-medium underline underline-offset-2 outline-none focus-visible:shadow-focus">
        Join {partner.name}
      </a>
    </p>
  );
}

function ConnectModalBody({ reason, busy }: { reason: SignInReason; busy: boolean }) {
  const auth = useAuth();
  const ended = auth.sessionEnded ?? null;
  const copy = SIGN_IN_COPY[reason];
  const [email, setEmail] = React.useState(ended?.email ?? "");
  const [code, setCode] = React.useState("");
  const [attested, setAttested] = React.useState(false);
  const [problem, setProblem] = React.useState<{ at: "field" | "tick"; text: string } | null>(null);
  const offered = auth.partners ?? [];
  // App-specific rows are only useful inside those wallets. WalletConnect stays available to
  // Valora users whose browser doesn't expose a positive Valora signal.
  const wallets = WALLETS.filter(({ id }) => (id !== "minipay" && id !== "valora") || auth.detected[id] === true);
  // "Continue with <partner>" (D234, D279): the email form signs in with the person's wallet from that partner. Someone
  // who came in that way last time lands on it again, while the partner is still offered.
  const [via, setVia] = React.useState<PartnerId | null>(() => offered.find((id) => id === lastMagicApp()) ?? null);
  /** They tapped into the partner's step, so its field takes the focus. Landing there on open doesn't raise the keyboard. */
  const [tapped, setTapped] = React.useState(false);
  /** The code was asked for with the box ticked, so the code step doesn't show it again. */
  const [tickedBefore, setTickedBefore] = React.useState(false);
  const partner: Partner | null = via ? PARTNERS[via] : null;
  const fieldId = React.useId();
  const topRef = React.useRef<HTMLDivElement>(null);
  const attestRef = React.useRef<HTMLInputElement>(null);
  const tickRef = React.useRef<HTMLDivElement>(null);
  const noticeRef = React.useRef<HTMLDivElement>(null);

  const attestation: Attestation = { ageOk: attested, notUsPerson: attested };
  const awaitingCode = auth.phase === "awaiting-code" || auth.phase === "verifying-code";
  const waiting = auth.phase === "awaiting-device" || auth.phase === "connecting" || auth.phase === "signing";
  const working = auth.phase === "sending-code" || auth.phase === "verifying-code" || auth.phase === "awaiting-device";
  const authError = problem ? null : auth.error;
  const step = awaitingCode ? "code" : (via ?? "start");

  /** Counts presses without the 18+ tick. Each one brings the box and its message into view. */
  const [missedTicks, setMissedTicks] = React.useState(0);
  React.useEffect(() => {
    // After the message is on the page, so both fit.
    if (missedTicks) tickRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [missedTicks]);
  // Someone who tapped a wallet lower down still sees what happened.
  React.useEffect(() => {
    if (waiting || authError) noticeRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [waiting, authError]);
  // A new step starts at its top.
  React.useEffect(() => {
    const sheet = topRef.current?.closest('[role="dialog"]');
    if (sheet) sheet.scrollTop = 0;
  }, [step]);

  function requireAttestation(): boolean {
    if (attested) return true;
    setProblem({ at: "tick", text: "Please confirm you're 18 or older and not a US person." });
    attestRef.current?.focus();
    setMissedTicks((n) => n + 1);
    return false;
  }

  async function onEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    setProblem(null);
    if (!awaitingCode) {
      if (!EMAIL_RE.test(email.trim())) return setProblem({ at: "field", text: "Enter a valid email address." });
      if (!requireAttestation()) return;
      setTickedBefore(true);
      setCode("");
      if (via) await auth.sendEmailCode(email.trim(), via);
      else await auth.sendEmailCode(email.trim());
    } else {
      if (!/^\d{6}$/.test(code)) return setProblem({ at: "field", text: "Enter the 6-digit code from your email." });
      if (!requireAttestation()) return;
      await auth.verifyEmailCode(code, attestation);
    }
  }

  function startOver() {
    auth.reset();
    setProblem(null);
    setCode("");
  }

  function choosePartner(next: PartnerId | null) {
    startOver();
    setVia(next);
    setTapped(next !== null);
  }

  function onWallet(id: ExternalWalletId) {
    setProblem(null);
    if (!requireAttestation()) return;
    void auth.connectWallet(id, attestation);
  }

  if (!auth.configured) {
    return (
      <>
        <Heading eyebrow={copy.eyebrow} title={copy.title}>{copy.line}</Heading>
        <div className="mt-5 rounded-block bg-tint p-4 text-sm text-violet-ink">
          Sign-in isn&apos;t set up on this deployment yet (no Magic key).{reason === "send" && " Your prompt stays saved in this tab."}
        </div>
      </>
    );
  }

  const fieldProblem = problem?.at === "field" ? problem.text : null;
  const tickProblem = problem?.at === "tick" ? problem.text : null;

  // One row, so the field, the tick and the button all fit above a phone's keyboard.
  const partnerMark = partner && (
    <>
      <button
        type="button"
        aria-label="Back"
        disabled={busy}
        onClick={() => choosePartner(null)}
        className="relative grid size-8 shrink-0 place-items-center rounded-full bg-canvas text-grey-600 transition-colors duration-200 ease-gb outline-none after:absolute after:-inset-1.5 hover:bg-tint hover:text-violet focus-visible:shadow-focus disabled:opacity-45"
      >
        <ArrowLeft className="size-4" aria-hidden />
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element -- a small static partner mark */}
      <img src={partner.logo} alt="" className="size-11 shrink-0 rounded-[14px] bg-canvas p-1.5" />
    </>
  );

  const heading = awaitingCode ? (
    <Heading eyebrow="Almost there" title="Check your email">
      We sent a 6-digit code to {email ? <b className="font-medium text-ink">{email}</b> : "your email"}.
    </Heading>
  ) : ended ? (
    // An ended session (D236) wins over the way in: the person was here a moment ago.
    <Heading eyebrow="Welcome back" title="Sign in again" mark={partnerMark}>
      You were signed out after a while away. Sign in again to carry on. Your apps and credits are safe.
    </Heading>
  ) : partner ? (
    <Heading eyebrow={copy.eyebrow} title={`Sign in with ${partner.name}`} mark={partnerMark}>
      {partner.line}
      {reason === "send" ? " Your prompt is saved." : reason === "remix" ? ` ${copy.line}` : null}
    </Heading>
  ) : (
    <Heading eyebrow={copy.eyebrow} title={copy.title}>{copy.line}</Heading>
  );

  return (
    <div ref={topRef}>
      {heading}

      {!awaitingCode && !partner && auth.wallet && !auth.user && auth.phase !== "connecting" && (
        <Button
          variant="secondary"
          className="mt-5 min-h-13 w-full justify-between"
          disabled={busy}
          onClick={() => requireAttestation() && auth.signInWithConnectedWallet(attestation)}
        >
          <span className="flex items-center gap-2">
            <span className="size-2 rounded-full bg-pink" aria-hidden />
            Continue as {shortAddress(auth.wallet.address)}
          </span>
          <span className="text-xs text-grey-600">{auth.wallet.label}</span>
        </Button>
      )}

      <form onSubmit={onEmailSubmit} className="mt-5" noValidate>
        <label htmlFor={fieldId} className="mb-2 block text-[13px] font-semibold">
          {awaitingCode ? "6-digit code" : partner ? `Your ${partner.name} email` : "Email address"}
        </label>
        {awaitingCode ? (
          <input
            key="code"
            id={fieldId}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            enterKeyHint="done"
            autoFocus
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            aria-invalid={Boolean(fieldProblem)}
            aria-describedby={fieldProblem ? `${fieldId}-problem` : undefined}
            placeholder="000000"
            // The size is forced past the 16px that phones give every input. The spacing also follows the last digit, so the same space goes in front to keep it centred.
            className={cn(FIELD, "h-16 pr-4 pl-[calc(1rem+0.35em)] text-center font-mono text-[26px]! tracking-[0.35em]")}
          />
        ) : (
          <input
            key={`email-${via ?? "own"}`}
            id={fieldId}
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="go"
            autoFocus={tapped}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={Boolean(fieldProblem)}
            aria-describedby={fieldProblem ? `${fieldId}-problem` : undefined}
            placeholder="you@example.com"
            className={FIELD}
          />
        )}
        {fieldProblem && <Problem id={`${fieldId}-problem`} className="mt-2">{fieldProblem}</Problem>}

        {!(awaitingCode && tickedBefore) && (
          <div ref={tickRef} className="mt-1.5">
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[13px]">
              <input
                ref={attestRef}
                type="checkbox"
                checked={attested}
                aria-invalid={Boolean(tickProblem)}
                aria-describedby={tickProblem ? `${fieldId}-tick` : undefined}
                onChange={(e) => {
                  setAttested(e.target.checked);
                  if (e.target.checked && tickProblem) setProblem(null);
                }}
                className="size-5 shrink-0 accent-violet"
              />
              <span>I&apos;m 18 or older and not a US person.</span>
            </label>
            {tickProblem && <Problem id={`${fieldId}-tick`} className="pb-3">{tickProblem}</Problem>}
          </div>
        )}

        <Button type="submit" variant="primary" className={cn("min-h-13 w-full text-[15px]", awaitingCode && tickedBefore ? "mt-3" : "mt-1")} disabled={busy}>
          {working && <Loader2 className="animate-spin" aria-label="Working" />}
          {awaitingCode ? "Verify code" : partner ? "Continue" : "Continue with email"}
        </Button>
      </form>

      <div ref={noticeRef} className="scroll-my-4">
        {auth.phase === "awaiting-device" && (
          <p className="mt-3 flex items-start gap-2 rounded-block bg-tint px-4 py-3 text-sm text-violet-ink" role="status">
            <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-violet" aria-hidden />
            <span>
              Check your email for <b className="font-semibold">{email}</b> and tap the link to approve this device. Then come back here and
              we&apos;ll send your 6-digit code.{" "}
              <button type="button" className="font-medium text-violet underline underline-offset-2" onClick={startOver}>
                Start over
              </button>
            </span>
          </p>
        )}
        {(auth.phase === "connecting" || auth.phase === "signing") && (
          <p className="mt-3 flex items-center gap-2 rounded-block bg-tint px-4 py-3 text-sm text-violet-ink" role="status">
            <Loader2 className="size-4 shrink-0 animate-spin text-violet" aria-hidden />
            {auth.phase === "connecting" ? "Check your wallet to connect." : "Approve the sign-in message. It's free and sends no transaction."}
          </p>
        )}
        {authError && <Problem className="mt-3 rounded-block bg-canvas px-4 py-3 text-sm text-ink">{authError}</Problem>}
      </div>

      {awaitingCode ? (
        <button
          type="button"
          disabled={busy}
          className="mx-auto mt-2 flex min-h-11 items-center rounded-full px-4 text-sm font-medium text-violet outline-none hover:underline focus-visible:shadow-focus disabled:opacity-45"
          onClick={startOver}
        >
          Use a different email
        </button>
      ) : partner ? (
        <div className="mt-4 text-[13px] text-grey-600">
          <p>We&apos;ll email you a 6-digit code.</p>
          {partner.note && (
            <p className="mt-1">
              {partner.note}{" "}
              <button type="button" disabled={busy} className="font-medium text-violet underline underline-offset-2" onClick={() => choosePartner(null)}>
                Connect it instead
              </button>
            </p>
          )}
          <PartnerReferralLink partner={partner} />
        </div>
      ) : (
        <>
          {offered.length > 0 && (
            <ul className="mt-3 space-y-2">
              {offered.map((id) => (
                <li key={id}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => choosePartner(id)}
                    className="flex min-h-15 w-full items-center gap-3 rounded-block bg-tint px-3 py-2.5 text-left transition-colors duration-200 ease-gb outline-none hover:bg-violet-soft focus-visible:shadow-focus disabled:opacity-55"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- a small static partner mark */}
                    <img src={PARTNERS[id].logo} alt="" className="size-9 rounded-[12px] bg-surface p-1" />
                    <span className="flex-1">
                      <span className="block text-sm font-semibold">{partnerSignInLabel(id)}</span>
                      <span className="block text-xs text-grey-600">{PARTNERS[id].hint}</span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-violet" aria-hidden />
                  </button>
                  <PartnerReferralLink partner={PARTNERS[id]} />
                </li>
              ))}
            </ul>
          )}

          <p className="mt-5 mb-2 text-[13px] font-semibold" id={`${fieldId}-wallets`}>Or connect a wallet</p>
          {/* Two across from 360 px. A narrower phone gets one across, so no name is cut. */}
          <ul className="grid grid-cols-[repeat(auto-fit,minmax(148px,1fr))] gap-2" aria-labelledby={`${fieldId}-wallets`}>
            {wallets.map((w) => {
              const isDetected = Boolean(auth.detected[w.id]);
              return (
                <li key={w.id} className={cn(w.id === "walletconnect" && wallets.length % 2 === 1 && "col-span-full")}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onWallet(w.id === "valora" ? "walletconnect" : w.id)}
                    className="flex h-full min-h-14 w-full items-center gap-2 rounded-block bg-canvas px-2 py-2 text-left transition-colors duration-200 ease-gb outline-none hover:bg-tint focus-visible:shadow-focus disabled:opacity-55"
                  >
                    <span
                      className="grid size-7 shrink-0 place-items-center rounded-[9px] text-xs font-bold text-white"
                      style={{ background: w.tile }}
                      aria-hidden
                    >
                      {w.letter}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] leading-tight font-semibold tracking-[-0.01em]">{w.name}</span>
                      {isDetected ? (
                        <span className="block text-[11px] font-semibold text-violet">Detected</span>
                      ) : (
                        <span className="block text-[11px] text-grey-600">{w.hint}</span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

function Heading({ eyebrow, title, mark, children }: { eyebrow: string; title: string; mark?: React.ReactNode; children: React.ReactNode }) {
  return (
    <>
      {mark ? (
        <div className="flex min-h-11 items-center gap-3 pr-10">
          {mark}
          <DialogTitle className="display text-[18px] font-extrabold sm:text-[20px]">{title}</DialogTitle>
        </div>
      ) : (
        <>
          <p className="eyebrow pr-10">{eyebrow}</p>
          <DialogTitle className="display mt-2 pr-10 text-[24px] font-extrabold text-balance sm:text-[28px]">{title}</DialogTitle>
        </>
      )}
      <DialogDescription className={cn("text-sm text-pretty text-grey-600", mark ? "mt-3" : "mt-2")}>{children}</DialogDescription>
    </>
  );
}
