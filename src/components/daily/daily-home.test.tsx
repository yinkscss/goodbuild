import { describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";

vi.mock("./use-daily-run", () => ({ useDailyRun: () => ({ steps: [], error: null, result: null, running: false, run: vi.fn() }), useSavedTxRecovery: () => ({ recovering: false }), readSavedTx: () => null }));
vi.mock("./name-gate", () => ({ NameGate: ({ children }: { children: React.ReactNode }) => <>{children}</>, useNameGuard: () => (fn: () => void) => fn() }));
vi.mock("./cash-out", () => ({ CashOutSheet: ({ open }: { open: boolean }) => (open ? <div role="dialog" aria-label="Cash out sheet" /> : null) }));
vi.mock("./verify-step", () => ({ VerifyStep: () => null }));
vi.mock("./bonus-card", () => ({ BonusCards: () => null }));
vi.mock("@/lib/auth/context", () => ({ useAuth: () => ({ user: null, wallet: null }) }));

import { CASH_OUT_EVENT, openCashOut } from "@/components/home/nav";
import { DailyHome } from "./daily-home";
import type { DailyJson } from "./use-daily";

const data: DailyJson = {
  status: { enabled: true, verified: true, rewardsOn: true, streak: 0, nextDay: 1, doneToday: false, todayNaira: 350, earnedGd: 0, cashOutMinNaira: 1000, completed: [] },
  products: [{ id: "p1", day: 1, kind: "game", name: "Product 1", tagline: "Tagline", slots: [], sentence: "", image: null }],
  earnedNaira: 0,
};

describe("the Cash out links", () => {
  it("open the sheet when you are already on the 28-day page (a same-page link doesn't remount it)", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    render(<DailyHome initial={data} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => openCashOut());
    expect(screen.getByRole("dialog", { name: "Cash out sheet" })).toBeInTheDocument();
    expect(CASH_OUT_EVENT).toBe("gb:cash-out");
    vi.unstubAllGlobals();
  });

  it("open it on arrival with ?cashout=1", () => {
    window.history.pushState({}, "", "/home/daily?cashout=1");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    render(<DailyHome initial={data} />);
    expect(screen.getByRole("dialog", { name: "Cash out sheet" })).toBeInTheDocument();
    window.history.pushState({}, "", "/");
    vi.unstubAllGlobals();
  });
});
