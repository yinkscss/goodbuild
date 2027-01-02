import { Suspense } from "react";
import { notFound } from "next/navigation";

import { ComposerPreview } from "./composer-preview";
import { AirtimePreview } from "./airtime-preview";
import { CreditsPreview } from "./credits-preview";
import { AuthPreview } from "./auth-preview";
import { DeployPreview } from "./deploy-preview";
import { CashOutPreview } from "./cashout-preview";
import { DailyPreview } from "./daily-preview";
import { HeaderPreview } from "./header-preview";
import { MiniPayPreview } from "./minipay-preview";
import { NextStepsPreview } from "./next-steps-preview";
import { OnboardPreview } from "./onboard-preview";

/**
 * Development-only design preview of the auth UI with a mocked adapter, so the
 * connect modal and wallet states can be reviewed without a Magic key.
 * Try ?state=modal | one-partner | no-partner | code | device | ended | connecting | error | connected | wrong-network.
 * MiniPay guide (D88): ?minipay=deploy | publish | ready.
 * Chat next steps (D176): ?next=logo | logo-added | publish | publish-contract.
 * Phone header (D195): ?header=signed-in | signed-out | wrong-network | named | profile-unnamed | profile-named | profile-edit-name | profile-picker | profile-save-fails.
 * Name and picture question (D204): ?onboard=arrive | day | named | fails.
 * One-tap cash out (D210, GoodCash): ?cashout=add-bank | confirm | ready | quoting | edit | short | error | network-fee | not-verified | fees-changed | wallet | converting | paid | refunded | expired | failed | closed | paycrest-ready.
 * Airtime for G$ (D203): ?airtime=blank | form | other | not-enough | error | paying | wallet | sending | done | refunding | refunded | late | failed.
 * 28-day build (D197, D205): ?daily=home | home-done | home-saved | home-window | window | window-closed | path | done | saved | deep | fresh | unverified | finished | level-up | day-28 | day-28-no-pot | round-two | round-two-back | day | reward; add "-nudge" (Cash Out Week card or line, D227) or "-nudge-after" (after the week) to any of them.
 * Deploy modal (M5): ?deploy=ready | preparing | signing | broadcasting | second | opcode | failed | manifest | done | done-busy. 404s in production.
 */
export default function PreviewPage({ searchParams }: PageProps<"/dev/preview">) {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <Suspense>
      <Preview searchParams={searchParams} />
    </Suspense>
  );
}

async function Preview({ searchParams }: { searchParams: PageProps<"/dev/preview">["searchParams"] }) {
  const { state, deploy, minipay, next, header, daily, cashout, airtime, onboard, credits, composer } = await searchParams;
  if (typeof composer === "string") return <ComposerPreview advanced={composer === "advanced"} />;
  if (typeof credits === "string") return <CreditsPreview state={credits} />;
  if (typeof onboard === "string") return <OnboardPreview state={onboard} />;
  if (typeof airtime === "string") return <AirtimePreview state={airtime} />;
  if (typeof cashout === "string") return <CashOutPreview state={cashout} />;
  if (typeof daily === "string") return <DailyPreview state={daily} />;
  if (typeof header === "string") return <HeaderPreview state={header} />;
  if (typeof next === "string") return <NextStepsPreview state={next} />;
  if (typeof deploy === "string") return <DeployPreview state={deploy} />;
  if (typeof minipay === "string") return <MiniPayPreview state={minipay} />;
  return <AuthPreview state={typeof state === "string" ? state : "modal"} />;
}
