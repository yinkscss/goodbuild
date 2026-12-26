import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { PublishModal } from "./publish-modal";
import { usePublish } from "./use-publish";

const INFO = { slug: "my-shop", url: "https://my-shop.example", domain: "example", live: false, disabled: false, addressLocked: true, publishedVersion: null, currentVersion: 2, undeployed: [], hasApp: true };

function Harness({ onFix }: { onFix: (prompt: string) => void }) {
  const publish = usePublish("p1", 2, true);
  return <PublishModal open onOpenChange={() => {}} publish={publish} projectBusy={false} onFix={onFix} />;
}

afterEach(() => vi.unstubAllGlobals());

it("says in plain words why a contract that could lose money can't be published, and sends it to the builder (D270)", async () => {
  const message = "This app's contract on Celo could lose people's money or lock it in for good.";
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === "POST"
      ? Response.json({ error: "money_at_risk", message, details: ["Shop.pay: compare the amount"] }, { status: 422 })
      : Response.json(INFO)));
  const user = userEvent.setup();
  const onFix = vi.fn();
  render(<Harness onFix={onFix} />);
  await user.click(await screen.findByRole("checkbox"));
  await user.click(screen.getByRole("button", { name: /^Publish/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  await user.click(screen.getByRole("button", { name: "Ask the builder to fix it" }));
  expect(onFix.mock.calls[0][0]).toMatch(/contract on Celo could lose[\s\S]*Shop\.pay/);
  expect(onFix.mock.calls[0][0]).not.toMatch(/build errors/);
});
