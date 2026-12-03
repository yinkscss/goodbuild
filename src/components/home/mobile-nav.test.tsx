import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { AuthContextProvider, unconfiguredAuth } from "@/lib/auth/context";
import type { AuthApi } from "@/lib/auth/types";
import { SendGateProvider } from "@/components/auth/send-gate";
import { avatarFor } from "@/lib/avatar";
import { MobileTopBar } from "./mobile-nav";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }));

const ADDRESS = "0x7a3f9b21e44d0c6a58f2e9d17b3a0c8e5f21c91e";

function renderBar(auth: AuthApi) {
  return render(
    <AuthContextProvider value={auth}>
      <SendGateProvider>
        <MobileTopBar active="home" balanceMicro={1_200_000} />
      </SendGateProvider>
    </AuthContextProvider>,
  );
}

const signedIn: AuthApi = {
  ...unconfiguredAuth,
  configured: true,
  user: { id: "u1", wallet: ADDRESS, walletKind: "embedded", verified: true },
  signOut: vi.fn(async () => {}),
};

describe("MobileTopBar", () => {
  it("opens the menu with Hackathon and Referrals first and the credits balance", async () => {
    renderBar(signedIn);
    await userEvent.click(screen.getByRole("button", { name: "Open menu" }));
    const menu = screen.getByRole("navigation", { name: "Menu" });
    const links = within(menu).getAllByRole("link").map((a) => a.textContent);
    expect(links.slice(0, 3)).toEqual(["Home", "Hackathon", "Referrals"]);
    expect(within(menu).getByRole("link", { name: /Credits/ })).toHaveTextContent("120");
    expect(within(menu).getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
  });

  it("shows the wallet's picture and opens a sheet with the address and sign out", async () => {
    const { container } = renderBar(signedIn);
    expect(container.querySelector(`img[src="${avatarFor(ADDRESS)}"]`)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Your profile and wallet/ }));
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText("0x7a3f…c91e")).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: "Sign out" }));
    expect(signedIn.signOut).toHaveBeenCalled();
  });

  it("offers Connect wallet instead of a picture when signed out", () => {
    renderBar(unconfiguredAuth);
    expect(screen.getByRole("button", { name: "Connect wallet" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Your profile/ })).not.toBeInTheDocument();
  });
});
