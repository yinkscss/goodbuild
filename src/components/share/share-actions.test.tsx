import * as React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { AuthContextProvider, unconfiguredAuth } from "@/lib/auth/context";
import { PENDING_PROMPT_KEY, readPendingPrompt, savePendingPrompt } from "@/lib/pending-prompt";
import { PENDING_REMIX_KEY } from "@/lib/share";
import { RemixAction, SharePreview } from "./share-actions";

const openConnect = vi.fn();
const push = vi.fn();
vi.mock("@/components/auth/send-gate", () => ({ useSendGate: () => ({ openConnect }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const wallet = "0x1111111111111111111111111111111111111111";
const CODE = "AbCdEfGh_123";
afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  push.mockReset();
  openConnect.mockReset();
});
const ui = (signedIn: boolean, ownProjectId: string | null = null) => (
  <AuthContextProvider value={{ ...unconfiguredAuth, ready: true, user: signedIn ? { id: "u", wallet, walletKind: "embedded", verified: false } : null }}>
    <RemixAction code={CODE} ownProjectId={ownProjectId} />
  </AuthContextProvider>
);

it("signed out: remembers the link and opens sign-in, then remixes once they're back", async () => {
  const f = vi.fn(async () => new Response(JSON.stringify({ id: "new-project" }), { status: 201 }));
  vi.stubGlobal("fetch", f);
  const { rerender } = render(ui(false));
  await userEvent.click(screen.getByRole("button", { name: /Remix this app/ }));
  expect(openConnect).toHaveBeenCalledWith("remix"); // the sheet says "Sign in to remix" (D242)
  expect(f).not.toHaveBeenCalled();
  expect(sessionStorage.getItem(PENDING_REMIX_KEY)).toBe(CODE);

  rerender(ui(true));
  await waitFor(() => expect(push).toHaveBeenCalledWith("/p/new-project"));
  expect(f).toHaveBeenCalledTimes(1);
  expect(f.mock.calls[0]).toEqual([`/api/share/${CODE}/remix`, { method: "POST" }]);
  expect(sessionStorage.getItem(PENDING_REMIX_KEY)).toBeNull();
});

it("signed out: Remix replaces a prompt saved earlier, so only the remix runs after sign-in", async () => {
  savePendingPrompt({ prompt: "a tip jar", templateId: null, network: "celo-sepolia" });
  expect(readPendingPrompt()).not.toBeNull();
  render(ui(false));
  await userEvent.click(screen.getByRole("button", { name: /Remix this app/ }));
  expect(sessionStorage.getItem(PENDING_PROMPT_KEY)).toBeNull();
  expect(sessionStorage.getItem(PENDING_REMIX_KEY)).toBe(CODE);
});

it("signed in without a pending remix: does nothing until tapped, and says why it failed in plain words", async () => {
  const f = vi.fn(async () => new Response(JSON.stringify({ error: "too_many" }), { status: 429 }));
  vi.stubGlobal("fetch", f);
  render(ui(true));
  expect(f).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: /Remix this app/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("You've made a lot of remixes today");
  expect(push).not.toHaveBeenCalled();
});

it("the owner gets Open your app instead of Remix", () => {
  render(ui(true, "mine"));
  expect(screen.getByRole("link", { name: "Open your app" })).toHaveAttribute("href", "/p/mine");
  expect(screen.queryByRole("button", { name: /Remix/ })).not.toBeInTheDocument();
});

it("builds the preview only when asked", async () => {
  const f = vi.fn(async () => new Response(JSON.stringify({ url: "https://pv-x.example/?b=1" })));
  vi.stubGlobal("fetch", f);
  render(<SharePreview code={CODE} name="Club tip jar" />);
  expect(f).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Try it here" }));
  expect(await screen.findByTitle("Club tip jar, a preview")).toHaveAttribute("src", "https://pv-x.example/?b=1");
});
