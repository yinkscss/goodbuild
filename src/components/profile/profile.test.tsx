import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/auth/send-gate", () => ({ useSendGate: () => ({ openConnect: vi.fn() }) }));

import { StartDayButton } from "@/components/daily/streak-view";
import { NameGate, useNameGuard } from "@/components/daily/name-gate";
import { ProfileSheet } from "@/components/home/mobile-nav";
import { AuthContextProvider, unconfiguredAuth } from "@/lib/auth/context";
import type { AuthApi, SessionUser } from "@/lib/auth/types";
import { AvatarPicker } from "./avatar-picker";
import { ProfileEditorDialog } from "./profile-editor";

const WALLET = "0x7a3f9b21e44d0c6a58f2e9d17b3a0c8e5f21c91e";
const base: SessionUser = { id: "u1", wallet: WALLET, walletKind: "embedded", verified: true, email: "ada@example.com" };

/** A session user held in state, so a save changes what every component under it shows. */
function Session({ start, children, seen }: { start: SessionUser; children: React.ReactNode; seen?: (u: SessionUser | null) => void }) {
  const [user, setUser] = React.useState<SessionUser | null>(start);
  seen?.(user);
  const value: AuthApi = { ...unconfiguredAuth, ready: true, user, wallet: null, updateProfile: (p) => setUser((u) => (u ? { ...u, ...p } : u)) };
  return <AuthContextProvider value={value}>{children}</AuthContextProvider>;
}

type Call = { body: Record<string, unknown> };
let calls: Call[];
let reply: () => Response;
beforeEach(() => {
  calls = [];
  reply = () => new Response(JSON.stringify({ displayName: "Tobi", avatar: null }), { status: 200 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      calls.push({ body });
      const res = reply();
      return res.ok ? new Response(JSON.stringify({ displayName: body.displayName ?? null, avatar: body.avatar ?? null }), { status: 200 }) : res;
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("the avatar picker", () => {
  it("shows the eight pictures, marks the current one, and reports the choice", async () => {
    const onChange = vi.fn();
    render(<AvatarPicker value="avatar-2" onChange={onChange} />);
    const all = screen.getAllByRole("radio");
    expect(all).toHaveLength(8);
    expect(screen.getByRole("radio", { name: "Picture 2" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Picture 5" })).not.toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "Picture 5" }));
    expect(onChange).toHaveBeenCalledWith("avatar-5");
  });
});

describe("the profile sheet", () => {
  const open = (user: SessionUser) =>
    render(
      <Session start={user}>
        <ProfileSheet open onOpenChange={() => {}} balanceMicro={0} />
      </Session>,
    );

  it("titles the sheet with the wallet kind until there is a name, then with the name", () => {
    const { unmount } = open(base);
    expect(screen.getByText("Email wallet")).toBeInTheDocument();
    unmount();
    open({ ...base, displayName: "Tobi" });
    expect(screen.getByText("Tobi")).toBeInTheDocument();
    expect(screen.queryByText("Email wallet")).toBeNull();
    // The email is never shown as the name.
    expect(document.body.textContent).not.toContain("ada@example.com");
  });

  it("turns the title into an input, saves the name, and shows it everywhere at once", async () => {
    open({ ...base, displayName: "Tobi" });
    await userEvent.click(screen.getByRole("button", { name: "Edit your name" }));
    const input = screen.getByLabelText("Your name");
    expect(input).toHaveValue("Tobi");
    await userEvent.clear(input);
    await userEvent.type(input, "  Ada   Obi ");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByText("Ada Obi")).toBeInTheDocument());
    expect(calls).toEqual([{ body: { displayName: "Ada Obi" } }]);
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    expect(screen.queryByLabelText("Your name")).toBeNull();
  });

  it("cancels without saving", async () => {
    open({ ...base, displayName: "Tobi" });
    await userEvent.click(screen.getByRole("button", { name: "Edit your name" }));
    await userEvent.type(screen.getByLabelText("Your name"), "xyz");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("Tobi")).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it("explains a bad name in plain words and does not ask the server", async () => {
    open({ ...base, displayName: "Tobi" });
    await userEvent.click(screen.getByRole("button", { name: "Edit your name" }));
    const input = screen.getByLabelText("Your name");
    await userEvent.clear(input);
    await userEvent.type(input, "ada@x.com");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A name can't be a link, an email or a wallet address.");
    expect(calls).toHaveLength(0);
  });

  it("puts the old name back and says so when the save fails", async () => {
    reply = () => new Response(JSON.stringify({ error: "internal_error" }), { status: 500 });
    open({ ...base, displayName: "Tobi" });
    await userEvent.click(screen.getByRole("button", { name: "Edit your name" }));
    const input = screen.getByLabelText("Your name");
    await userEvent.clear(input);
    await userEvent.type(input, "Ada");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't save that. Try again.");
    // Rolled back: the saved name is still Tobi, and Ada was never shown as saved.
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("Tobi")).toBeInTheDocument();
    expect(screen.queryByText("Saved")).toBeNull();
  });

  it("opens the picker from the big picture, ringed on the current one, and saves the new one", async () => {
    open({ ...base, displayName: "Tobi", avatar: "avatar-3" });
    const head = screen.getByRole("button", { name: "Change your picture" });
    expect(head.querySelector("img")).toHaveAttribute("src", "/avatars/avatar-3.jpg");
    await userEvent.click(head);
    expect(screen.getByRole("radio", { name: "Picture 3" })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "Picture 6" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls).toEqual([{ body: { avatar: "avatar-6" } }]));
    await waitFor(() => expect(screen.getByRole("button", { name: "Change your picture" }).querySelector("img")).toHaveAttribute("src", "/avatars/avatar-6.jpg"));
  });

  it("falls back to the wallet's own default picture when none was chosen", () => {
    open(base);
    expect(screen.getByRole("button", { name: "Change your picture" }).querySelector("img")?.getAttribute("src")).toMatch(/^\/avatars\/avatar-[1-8]\.jpg$/);
  });
});

describe("the desktop editor dialog", () => {
  it("saves the picture and name together and closes", async () => {
    const onOpenChange = vi.fn();
    render(
      <Session start={{ ...base, displayName: "Tobi" }}>
        <ProfileEditorDialog open onOpenChange={onOpenChange} />
      </Session>,
    );
    await userEvent.click(screen.getByRole("radio", { name: "Picture 4" }));
    const input = screen.getByLabelText("Your name");
    await userEvent.clear(input);
    await userEvent.type(input, "Ada");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls).toEqual([{ body: { displayName: "Ada", avatar: "avatar-4" } }]));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });
});

describe("the name question on the 28-day build", () => {
  function Build({ onBuild }: { onBuild: () => void }) {
    const guard = useNameGuard();
    return <button onClick={() => guard(onBuild)}>Build today</button>;
  }
  const page = (user: SessionUser, onBuild = vi.fn()) => {
    render(
      <Session start={user}>
        <NameGate>
          <Build onBuild={onBuild} />
        </NameGate>
      </Session>,
    );
    return onBuild;
  };

  it("asks the first time without a name, with a picture already chosen and no name filled in", async () => {
    page(base);
    expect(await screen.findByText("What should we call you?")).toBeInTheDocument();
    expect(screen.getByLabelText("Your name")).toHaveValue("");
    expect(screen.getAllByRole("radio").filter((r) => r.getAttribute("aria-checked") === "true")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /Start my streak/ })).toBeInTheDocument();
  });

  it("does not start the build until a valid name is saved, then starts it", async () => {
    const onBuild = page(base);
    await screen.findByText("What should we call you?");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByText("What should we call you?")).toBeNull());
    await userEvent.click(screen.getByRole("button", { name: "Build today" }));
    expect(onBuild).not.toHaveBeenCalled();
    expect(await screen.findByText("What should we call you?")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Start my streak/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Type a name.");
    expect(onBuild).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);

    await userEvent.type(screen.getByLabelText("Your name"), "Tobi");
    await userEvent.click(screen.getByRole("radio", { name: "Picture 7" }));
    await userEvent.click(screen.getByRole("button", { name: /Start my streak/ }));
    await waitFor(() => expect(onBuild).toHaveBeenCalledTimes(1));
    expect(calls).toEqual([{ body: { displayName: "Tobi", avatar: "avatar-7" } }]);
    expect(screen.queryByText("What should we call you?")).toBeNull();
  });

  it("keeps the question open with the reason when the save fails, and does not start", async () => {
    reply = () => new Response(JSON.stringify({ error: "invalid", message: "Keep it to 32 characters or fewer." }), { status: 400 });
    const onBuild = page(base);
    await userEvent.type(await screen.findByLabelText("Your name"), "Tobi");
    await userEvent.click(screen.getByRole("button", { name: /Start my streak/ }));
    expect(await screen.findByText("Keep it to 32 characters or fewer.")).toBeInTheDocument();
    expect(screen.getByText("What should we call you?")).toBeInTheDocument();
    expect(onBuild).not.toHaveBeenCalled();
  });

  it("never asks someone who has a name, and builds straight away", async () => {
    const onBuild = page({ ...base, displayName: "Tobi" });
    await userEvent.click(screen.getByRole("button", { name: "Build today" }));
    expect(onBuild).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("What should we call you?")).toBeNull();
  });

  it("also asks before \"Start day N\" opens the day page (D205)", async () => {
    const onStart = vi.fn();
    render(
      <Session start={base}>
        <NameGate>
          <StartDayButton day={3} onStart={onStart} />
        </NameGate>
      </Session>,
    );
    await screen.findByText("What should we call you?");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByText("What should we call you?")).toBeNull());
    await userEvent.click(screen.getByRole("button", { name: /Start day 3/ }));
    expect(onStart).not.toHaveBeenCalled();
    await userEvent.type(await screen.findByLabelText("Your name"), "Tobi");
    await userEvent.click(screen.getByRole("button", { name: /Start my streak/ }));
    await waitFor(() => expect(onStart).toHaveBeenCalledTimes(1));
  });
});
