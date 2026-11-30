import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { Composer } from "./chat-panel";

const composer = (think: boolean, onThink = vi.fn()) =>
  render(<Composer assets={[]} assetUrls={{}} onUpload={vi.fn()} onRemove={vi.fn()} onChangeKind={vi.fn()} uploading={false} running={false} estimate={{ buildMicro: 70_000, planMicro: 0 }} availableMicro={1_000_000} onSend={vi.fn()} think={think} onThink={onThink} placeholder="Ask" />);

/** D190: thinking is off by default; the brain pill turns it on, and says it takes longer. */
it("is off by default, turns thinking on, and says it takes longer", () => {
  const onThink = vi.fn();
  const { unmount } = composer(false, onThink);
  const pill = screen.getByRole("button", { name: /Thinking off: fastest/ });
  expect(pill).toHaveAttribute("aria-pressed", "false");
  expect(pill.getAttribute("title")).toMatch(/takes longer/);
  fireEvent.click(pill);
  expect(onThink).toHaveBeenCalledWith(true);
  unmount();
  composer(true);
  expect(screen.getByRole("button", { name: /Thinking on/ })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText("Thinks it through. Takes longer.")).toBeInTheDocument();
});
