import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { TurnRecord } from "@/lib/turn-types";

const sheet = vi.fn();
vi.mock("@/components/credits/add-credits", () => ({ AddCreditsSheet: (props: { suggestedMicro?: number }) => (sheet(props), null) }));
import { Composer } from "./chat-panel";
import { TurnError } from "./turn-view";

/** D138, D184: running out of credits is one card with one button, and the composer offers Add credits & build. */
const paused: TurnRecord = {
  kind: "turn",
  mode: "build",
  steps: [],
  log: [],
  changes: [],
  chargedMicro: 0,
  status: "needs_fix",
  paused: "credits",
  error: "This build paused because your credits ran out.",
};

function composer(availableMicro: number | null, buildMicro = 740_000) {
  render(
    <Composer
      assets={[]}
      assetUrls={{}}
      onUpload={vi.fn()}
      onRemove={vi.fn()}
      onChangeKind={vi.fn()}
      uploading={false}
      running={false}
      estimate={{ buildMicro, planMicro: 0 }}
      availableMicro={availableMicro}
      onSend={vi.fn()}
      placeholder="Ask"
    />,
  );
}

describe("out of credits (D138, D184)", () => {
  it("a stopped build shows the one card: Add credits, or Carry on once the credit is in", () => {
    const onFix = vi.fn();
    const { unmount } = render(<TurnError record={paused} onFix={onFix} disabled={false} continueCost={{ needMicro: 740_000, haveMicro: 220_000 }} />);
    expect(screen.getByText("Out of credits")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add credits" })).toBeInTheDocument();
    expect(screen.queryByText(/Paused/)).toBeNull();
    unmount();
    render(<TurnError record={paused} onFix={onFix} disabled={false} continueCost={{ needMicro: 740_000, haveMicro: 900_000 }} />);
    fireEvent.click(screen.getByRole("button", { name: "Carry on" }));
    expect(onFix).toHaveBeenCalledOnce();
  });

  it("other problems keep their one Fix it for me button", () => {
    render(<TurnError record={{ ...paused, paused: undefined }} onFix={vi.fn()} disabled={false} continueCost={{ needMicro: 740_000, haveMicro: 0 }} />);
    expect(screen.getByRole("button", { name: "Fix it for me" })).toBeInTheDocument();
  });

  it("the composer shows the estimate against the balance, with no pause wording", () => {
    composer(400_000);
    expect(screen.getByRole("status")).toHaveTextContent("≈ 74 credits · you have 40");
    expect(screen.queryByText(/pause/)).toBeNull();
  });

  it("suggests enough to clear an overdraft and still start, so paying never brings the card straight back", () => {
    render(<TurnError record={paused} onFix={vi.fn()} disabled={false} continueCost={{ needMicro: 120_000, haveMicro: -200_000 }} />);
    expect(sheet).toHaveBeenLastCalledWith(expect.objectContaining({ suggestedMicro: 550_000 }));
  });

});
