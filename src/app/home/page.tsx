import { Suspense } from "react";
import { connection } from "next/server";

import { AppShell } from "@/components/home/app-shell";
import { Greeting, HomePrompt, HomePromptProvider, NewBuildButton } from "@/components/home/home-prompt";
import { ProjectGrid, ProjectGridSkeleton, ProjectsEmpty, ProjectsError } from "@/components/home/projects";
import { InviteFriendsCard } from "@/components/referral/invite-card";
import { TodayBuildCard } from "@/components/daily/today-card";
import { CheckInCard } from "@/components/credits/check-in-card";
import { ConfirmApprovalsCard } from "@/components/hackathon/confirm-approvals-card";
import { FreeCreditsCard } from "@/components/credits/free-credits-card";
import { StartCredits } from "@/components/credits/start-credits";
import { getCredits, needsStartCredits } from "@/server/credits";
import { gameTemplateStarters } from "@/server/agent/game-templates";
import { freePolicy } from "@/server/credits/free-grants";
import { loadProjects, loadSession } from "@/server/home-data";
import { dailyBuildEnabled } from "@/server/daily-build/rules";

export const metadata = { title: "Home · GoodBuild" };

/** Logged-in home (design/app/b-home.html). */
export default function HomePage() {
  return (
    <HomePromptProvider>
      <AppShell active="home" newBuild={<NewBuildButton />}>
        <Suspense fallback={<div className="skeleton mb-8 h-[176px] rounded-card motion-reduce:animate-none" />}>
          <StreakFirst />
        </Suspense>
        {/* D231: "Get your free credits" for anyone who hasn't had the 40-credit welcome. Hidden once it's paid. */}
        <div className="mb-8 empty:hidden">
          <FreeCreditsCard welcomeOnly />
        </div>
        {/* D249: hackathon approvals that were never recorded on Celo. */}
        <div className="mb-8 empty:hidden">
          <ConfirmApprovalsCard />
        </div>
        {/* D240: verified people who were never counted on the GoodDollar Builders board, once. */}
        <div className="mb-8 empty:hidden">
          <CheckInCard />
        </div>
        <Greeting />
        <h1 className="display mt-3 text-[36px] font-extrabold sm:text-[48px]">
          What are we
          <br />
          building today?
        </h1>
        <Suspense fallback={<div className="skeleton mt-8 h-[176px] rounded-card motion-reduce:animate-none" />}>
          <Prompt />
        </Suspense>

        <div className="mt-12 flex items-end justify-between">
          <h2 className="display text-[20px] font-bold">Your projects</h2>
        </div>
        <Suspense fallback={<ProjectGridSkeleton />}>
          <Projects />
        </Suspense>
        <InviteFriendsCard />
        <Suspense fallback={null}>
          <StartCreditsGate />
        </Suspense>
      </AppShell>
    </HomePromptProvider>
  );
}

/**
 * D205: the streak card, first on Home. DAILY_BUILD is a runtime variable (it is not passed to the Docker build), so it
 * is read after `connection()` inside Suspense. Read in the page body it would be baked into the prerendered shell as
 * "off" and the card would never show in production.
 */
async function StreakFirst() {
  await connection();
  return dailyBuildEnabled() ? <TodayBuildCard className="mb-8" /> : null;
}

async function Prompt() {
  const session = await loadSession();
  const credits = await getCredits(session.user.id);
  return <HomePrompt balanceGd={credits.balanceGd} gameTemplates={gameTemplateStarters()} />;
}

async function Projects() {
  const result = await loadProjects();
  if ("error" in result) return <ProjectsError detail={result.error} />;
  if (result.projects.length === 0) return <ProjectsEmpty />;
  return <ProjectGrid projects={result.projects} />;
}

/** The "get credits" pop-up, for someone with nothing to spend who has never bought any (D131). */
async function StartCreditsGate() {
  const session = await loadSession();
  if (!(await needsStartCredits(session.user.id))) return null;
  return <StartCredits freeCredits={freePolicy(process.env) === "verified"} />;
}
