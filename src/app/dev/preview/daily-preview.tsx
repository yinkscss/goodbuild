"use client";

import { TopUpForm } from "@/components/ai-credits/top-up-form";
import { BankForm } from "@/components/hackathon/bank-form";
import { SendGateProvider } from "@/components/auth/send-gate";
import { NudgeOverride } from "@/components/daily/cashout-nudge";
import { DailyHome } from "@/components/daily/daily-home";
import { TodayBuildCard } from "@/components/daily/today-card";
import type { DailyJson, DailyProductJson } from "@/components/daily/use-daily";
import { HomeTopBar } from "@/components/home/top-bar";
import { SHELL_CONTENT, SHELL_MAIN } from "@/components/home/nav";
import { AuthContextProvider, unconfiguredAuth } from "@/lib/auth/context";
import type { AuthApi } from "@/lib/auth/types";
import { cn } from "@/lib/utils";

const wallet = { address: "0x7a3f9b21e44d0c6a58f2e9d17b3a0c8e5f21c91e" as const, kind: "embedded" as const, label: "Email wallet" };
const auth: AuthApi = { ...unconfiguredAuth, configured: true, ready: true, user: { id: "u1", wallet: wallet.address, walletKind: "embedded", verified: true, displayName: "Tobi" }, wallet: { ...wallet, chainId: 42220 } };

/** Example data only (marked as such): 78 products, as many as the real ones, with names and taglines as long as the real ones. */
const NAMES = [
  ["Tray Catch", "Keep the puff-puff coming and the peppers off your tray."],
  ["Grotto Glide", "Pilot the fieldwork drone through the glowing survey tunnel."],
  ["Class Poll", "Settle the class group chat in one ballot, with a funded reward for the winning choice."],
  ["After the Bell", "Clear the desk before the next paper lands."],
  ["Department Task Board", "Post a task with a funded reward. Submit your work by task number and get paid when the poster approves it."],
  ["Dues & Decisions", "Fund the club’s G$ balance. Members can propose spending and approve it through an on-chain vote."],
];
const SENTENCE = "A poll called {name} that asks {question}, in {accent}.";
const PRODUCTS: DailyProductJson[] = Array.from({ length: 78 }, (_, i) => {
  const [name, tagline] = NAMES[i % NAMES.length];
  return {
    id: `p${i + 1}`,
    day: i + 1,
    kind: i % 2 ? "game" : "app",
    name: i < NAMES.length ? name : `${name} ${i + 1}`,
    tagline,
    image: ["/daily/lights-off.jpg", "/daily/crew-pass.jpg", "/daily/boss-bash.jpg", "/daily/safe-trade.jpg"][i % 4],
    sentence: SENTENCE,
    slots: [
      { key: "name", label: "Poll name", default: name },
      { key: "question", label: "Question", default: "Where should we hold Saturday’s group read?" },
      { key: "accent", label: "Accent colour", default: "#20604b" },
    ],
  };
});

const live = () => ({ opensAt: new Date(Date.now() - 48 * 60_000).toISOString(), closesAt: new Date(Date.now() + 42 * 60_000).toISOString() });
const LEVELS_NOW = [149, 224, 299, 373, 500, 600, 700, 800];
type Bank = NonNullable<DailyJson["status"]["bank"]>;
const potBank = (over: Partial<Bank>): Bank => ({ gdDay: "2027-01-02", phase: "open", ...live(), amountGd: 150_000, builders: 9, shareGd: 3219, shareNaira: 500, lastShareNaira: null, levelNaira: LEVELS_NOW, pot: { amountGd: 150_000, builders: 9 }, mine: "none", ...over });

const done = (n: number) => Array.from({ length: n }, (_, i) => ({ day: i + 1, projectId: i % 5 === 4 ? null : `00000000-0000-0000-0000-0000000000${String(i).padStart(2, "0")}`, gdDay: new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10), deployed: null }));
const dataFor = (over: Partial<DailyJson["status"]>, extra: Partial<DailyJson> = {}): DailyJson => ({
  status: { enabled: true, verified: true, rewardsOn: true, streak: 2, nextDay: 17, position: 3, quest: { type: "play", label: "Play", line: "Ship a game people play with G$.", target: null, productId: "p17", level: 2 }, doneToday: false, todayNaira: 350, earnedGd: 3_142, cashOutMinNaira: 1000, completed: done(2), ...over },
  products: PRODUCTS,
  earnedNaira: 1_480,
  nextOpensAt: new Date(Date.now() + 4 * 3600_000 + 12 * 60_000).toISOString(),
  builtToday: 23,
  github: { on: true, connected: true, login: "tobi", next: { projectId: "00000000-0000-0000-0000-000000000001", name: "Grotto Glide" }, done: [{ projectId: "00000000-0000-0000-0000-000000000000", name: "Tray Catch", url: "https://github.com/tobi/tray-catch" }], built: 2, ask: "easy", unrecorded: false },
  ...extra,
});

/** Connected, with one app to add and none added yet. The project is the one the "reward" preview just built. */
const GITHUB: NonNullable<DailyJson["github"]> = { on: true, connected: true, login: "tobi", next: { projectId: "00000000-0000-0000-0000-000000000000", name: "Class Poll" }, done: [], built: 2, ask: "easy", unrecorded: false };

const STATES: Record<string, DailyJson> = {
  path: dataFor({}),
  reward: dataFor({}, { github: GITHUB }),
  /** Today is built: tomorrow teased. */
  done: dataFor({ streak: 3, nextDay: 0, position: 4, quest: null, doneToday: true, completed: done(3) }),
  github: dataFor({}, { github: { on: true, connected: false, login: null, next: { projectId: "00000000-0000-0000-0000-000000000001", name: "Grotto Glide" }, done: [], built: 2, ask: "easy", unrecorded: false } }),
  /** The GitHub challenge's steps after connecting (D266): nothing built yet, then a slowly growing ask. */
  "github-first": dataFor({ streak: 0, nextDay: 4, position: 1, completed: [], earnedGd: 0 }, { github: { ...GITHUB, next: null, built: 0 } }),
  "github-easy": dataFor({}, { github: GITHUB }),
  "github-ready": dataFor({}, { github: { ...GITHUB, built: 3, ask: "ready" } }),
  "github-now": dataFor({}, { github: { ...GITHUB, built: 4, ask: "now" } }),
  /** A day missed because GoodBuild failed (D245): the apology shows. */
  saved: dataFor({ streak: 10, streakSaved: true, nextDay: 11, position: 11, doneToday: false, completed: done(10) }),
  /** A long way in: many completed days. */
  deep: dataFor({ streak: 17, nextDay: 25, position: 18, quest: { type: "move", label: "Move", line: "Ship an app that moves.", target: null, productId: "p25" }, doneToday: false, earnedGd: 48_200, completed: done(17) }, { earnedNaira: 22_600 }),
  finished: dataFor({ streak: 28, nextDay: null, position: null, quest: null, doneToday: true, completed: done(78) }),
  /** D267: a new level after a week, day 28 with and without the Level 5 pot, and the second 28 days. */
  "level-up": dataFor({ newLevel: 3, streak: 14, nextDay: 0, position: 15, quest: null, doneToday: true, completed: done(14), bankToday: true, window: live(), bank: { ...potBank({}), amountGd: 150_000, builders: 106, shareGd: 1923, shareNaira: 299, level: { level: 3, streak: 14, daysToNext: 7, days: 14, back: 1 }, mine: "in" } }),
  "day-28": dataFor({ newLevel: 5, streak: 28, nextDay: 0, position: 29, quest: null, doneToday: true, reached28Today: true, completed: done(28), bankToday: true, window: live(), bank: potBank({ level: { level: 5, streak: 28, daysToNext: 7, days: 28, back: 5, aimNaira: 500 }, mine: "in" }) }),
  "day-28-no-pot": dataFor({ streak: 28, nextDay: 0, position: 29, quest: null, doneToday: true, reached28Today: true, completed: done(28), bankToday: true, window: live(), bank: { ...potBank({ level: { level: 4, streak: 28, daysToNext: null, days: 28, back: 4 }, mine: "in", shareGd: 2400, shareNaira: 373 }), pot: null, levelNaira: LEVELS_NOW.slice(0, 4) } }),
  "round-two": dataFor({ streak: 36, nextDay: 37, position: 37, completed: done(36), bankToday: true, window: live(), bank: potBank({ level: { level: 6, streak: 37, daysToNext: 5, days: 37, back: 5, aimNaira: 600 }, shareGd: 3863, shareNaira: 600 }) }),
  "round-two-back": dataFor({ streak: 0, nextDay: 37, position: 37, completed: done(36), bankToday: true, window: live(), bank: potBank({ level: { level: 5, streak: 1, daysToNext: 7, days: 28, back: 5, aimNaira: 500 } }) }),
  unverified: dataFor({ verified: false, streak: 0, nextDay: 1, position: 1, quest: null, completed: [], earnedGd: 0 }, { earnedNaira: 0 }),
  /** The reward window (D258): open now, with two rewards held before it (the apology card shows +₦200). */
  window: dataFor({ window: { opensAt: new Date(Date.now() - 48 * 60_000).toISOString(), closesAt: new Date(Date.now() + 42 * 60_000).toISOString() }, stipendNaira: 100, owedNaira: 200, heldBefore: 2 }),
  /** The reward window, closed for today, for someone with nothing held: the new-times card. */
  "window-closed": dataFor({ window: { opensAt: new Date(Date.now() - 4 * 3600_000).toISOString(), closesAt: new Date(Date.now() - 150 * 60_000).toISOString() }, stipendNaira: 100, owedNaira: 0, heldBefore: 0 }),
  /** The daily reward bank (D261), in each state. */
  "bank-before": dataFor({ bankToday: true, window: { opensAt: "2027-01-10T12:00:00.000Z", closesAt: "2027-01-10T13:30:00.000Z" }, owedNaira: 200, bank: { gdDay: "2026-12-23", phase: "before", opensAt: "2027-01-10T12:00:00.000Z", closesAt: "2027-01-10T13:30:00.000Z", amountGd: 100_000, builders: 106, shareGd: 943, shareNaira: 147, lastShareNaira: 199, lastByLevel: true, level: { level: 3, streak: 17, daysToNext: 4 }, levelNaira: null, mine: "none" } }),
  "bank-keep": dataFor({ bankToday: true, window: { opensAt: "2027-01-10T12:00:00.000Z", closesAt: "2027-01-10T13:30:00.000Z" }, owedNaira: 200, bank: { gdDay: "2026-12-23", phase: "before", opensAt: "2027-01-10T12:00:00.000Z", closesAt: "2027-01-10T13:30:00.000Z", amountGd: 100_000, builders: 106, shareGd: 943, shareNaira: 147, lastShareNaira: 199, lastByLevel: true, level: { level: 2, streak: 7, daysToNext: 7, keep: 5 }, levelNaira: null, mine: "none" } }),
  "bank-open": dataFor({ bankToday: true, window: { opensAt: new Date(Date.now() - 48 * 60_000).toISOString(), closesAt: new Date(Date.now() + 42 * 60_000).toISOString() }, owedNaira: 200, bank: { gdDay: "2026-12-23", phase: "open", opensAt: new Date(Date.now() - 48 * 60_000).toISOString(), closesAt: new Date(Date.now() + 42 * 60_000).toISOString(), amountGd: 150_000, builders: 106, shareGd: 961, shareNaira: 149, lastShareNaira: 161, level: { level: 1, streak: 5, daysToNext: 2 }, levelNaira: [149, 224, 299, 373], mine: "none" } }),
  "bank-in": dataFor({ bankToday: true, window: { opensAt: new Date(Date.now() - 48 * 60_000).toISOString(), closesAt: new Date(Date.now() + 42 * 60_000).toISOString() }, owedNaira: 200, bank: { gdDay: "2026-12-23", phase: "open", opensAt: new Date(Date.now() - 48 * 60_000).toISOString(), closesAt: new Date(Date.now() + 42 * 60_000).toISOString(), amountGd: 150_000, builders: 106, shareGd: 1442, shareNaira: 224, lastShareNaira: 161, level: { level: 2, streak: 7, daysToNext: 7 }, levelNaira: [149, 224, 299, 373], mine: "in" }, doneToday: true, nextDay: 0 }),
  "bank-shared": dataFor({ bankToday: true, window: { opensAt: new Date(Date.now() - 4 * 3600_000).toISOString(), closesAt: new Date(Date.now() - 150 * 60_000).toISOString() }, owedNaira: 200, bank: { gdDay: "2026-12-23", phase: "shared", opensAt: new Date(Date.now() - 4 * 3600_000).toISOString(), closesAt: new Date(Date.now() - 150 * 60_000).toISOString(), amountGd: 150_000, builders: 106, shareGd: 1923, shareNaira: 299, lastShareNaira: 161, level: { level: 3, streak: 17, daysToNext: 4 }, levelNaira: [149, 224, 299, 373], mine: "paid" }, doneToday: true, nextDay: 0 }),
  "bank-none": dataFor({ bankToday: true, window: { opensAt: new Date(Date.now() - 48 * 60_000).toISOString(), closesAt: new Date(Date.now() + 42 * 60_000).toISOString() }, owedNaira: 200, bank: { gdDay: "2026-12-23", phase: "none", opensAt: new Date(Date.now() - 48 * 60_000).toISOString(), closesAt: new Date(Date.now() + 42 * 60_000).toISOString(), amountGd: 0, builders: 106, shareGd: 943, shareNaira: 147, lastShareNaira: 161, mine: "none" } }),
  fresh: dataFor({ streak: 0, nextDay: 4, position: 1, quest: { type: "ship", label: "Ship", line: "Ship a working app on Celo.", target: null, productId: "p4" }, completed: [], earnedGd: 0 }, { earnedNaira: 0 }),
};

/** D197, D205: the 28-day build screens for design review, with example data and no database. */
export function DailyPreview({ state: raw }: { state: string }) {
  // Cash Out Week (D227): "-nudge" shows the card or line as if GoodCash would cash this wallet out; "-nudge-after" is the
  // same after the week ends (nothing shows). Without either, the nudge stays hidden.
  const nudge = raw.endsWith("-nudge-after") ? { canCashOut: true, now: Date.parse("2026-12-16T09:00:00Z") } : raw.endsWith("-nudge") ? { canCashOut: true, now: Date.parse("2026-12-12T09:00:00Z") } : { canCashOut: false };
  const state = raw.replace(/-nudge(-after)?$/, "");
  const data = STATES[state] ?? STATES.path;
  const reward = { projectId: "00000000-0000-0000-0000-000000000000", streak: 3, naira: 350, url: "https://class-poll-7k2q.goodbuildit.xyz", reward: { status: "confirmed" as const, amountGd: 2161 } };
  const body =
    state === "bank-admin" ? (
      <div className="mx-auto max-w-[560px] p-4">
        <BankForm started bankGd={100_000} potGd={150_000} price={0.15581} capNaira={500} levelCounts={[43, 30, 34, 20, 9, 0, 0, 0]} funding={{ bankDay: "2026-12-23", bankGd: 100_000, potGd: 28_971, potFullGd: 28_971, heldGd: 96_000, heldPeople: 33, sharesGd: 0, paybackGd: 20_000, walletGd: 1_700, walletCelo: 0.43, addGd: 214_300, addCelo: 9.8, debtNaira: 54_000, builders: 106 }} />
      </div>
    ) : state === "ai-credits" || state === "ai-credits-full" ? (
      <div className="mx-auto max-w-[560px] p-4">
        <TopUpForm setUp gateway={state === "ai-credits" ? "ready" : "down"} status={{ buyer: "0x1111111111111111111111111111111111111111", availableUsd: state === "ai-credits" ? 1.42 : 9.8, reservedUsd: 1, usdPerGd: 0.00011, minGd: 955, maxGd: state === "ai-credits" ? 62_000 : 0 }} />
      </div>
    ) : state === "home" ? (
      <div className={cn(SHELL_CONTENT, "max-w-[920px]")}>
        <TodayBuildCard initial={STATES.path} />
        <h1 className="display mt-8 text-[36px] font-extrabold">What are we building today?</h1>
      </div>
    ) : state === "home-window" ? (
      <div className={cn(SHELL_CONTENT, "max-w-[920px]")}>
        <TodayBuildCard initial={STATES.window} />
      </div>
    ) : state.startsWith("home-bank") ? (
      <div className={cn(SHELL_CONTENT, "max-w-[920px]")}>
        <TodayBuildCard initial={STATES[state.slice(5)]} />
      </div>
    ) : state === "home-saved" ? (
      <div className={cn(SHELL_CONTENT, "max-w-[920px]")}>
        <TodayBuildCard initial={STATES.saved} />
      </div>
    ) : state === "home-done" ? (
      <div className={cn(SHELL_CONTENT, "max-w-[920px]")}>
        <TodayBuildCard initial={STATES.done} />
        <h1 className="display mt-8 text-[36px] font-extrabold">What are we building today?</h1>
      </div>
    ) : (
      <div className={cn(SHELL_CONTENT, "max-w-[1100px]")}>
        <DailyHome initial={data} preview={state === "day" ? { open: 3 } : state === "reward" ? { open: 3, result: { ...reward } } : undefined} />
      </div>
    );
  return (
    <NudgeOverride.Provider value={nudge}>
    <AuthContextProvider value={auth}>
      <SendGateProvider>
        <div className="flex min-h-dvh">
          <main className={SHELL_MAIN}>
            <HomeTopBar active="daily" daily={{ streak: 2 }} balanceGd={null} usdPerGd={null} balanceMicro={1_200_000} />
            {body}
          </main>
        </div>
      </SendGateProvider>
    </AuthContextProvider>
    </NudgeOverride.Provider>
  );
}

/** The usual day-3 data, for the name question preview (D204). */
export const DATA: DailyJson = STATES.path;
