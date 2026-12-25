import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

type Tap = { ok: true; hash: string } | { ok: false };
const HASH = "0x" + "a".repeat(64);
const checkIn = vi.hoisted(() => vi.fn(async (): Promise<Tap> => ({ ok: true, hash: "0x" + "a".repeat(64) })));
vi.mock("@/components/credits/use-claim-checkin", () => ({ useClaimTap: () => checkIn }));

import { GithubCard, type GithubChallengeJson } from "./github-card";

const base: GithubChallengeJson = { on: true, connected: true, login: "ada", next: { projectId: "p1", name: "Lights Off" }, done: [], unrecorded: false };
const reply = (body: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

describe("the GitHub challenge card (D266)", () => {
  beforeEach(() => {
    checkIn.mockClear();
    window.localStorage.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("says nothing when GitHub isn't set up, or before the first app is built", () => {
    const off = render(<GithubCard initial={{ ...base, on: false }} />);
    expect(off.container).toBeEmptyDOMElement();
    const none = render(<GithubCard initial={{ ...base, next: null }} />);
    expect(none.container).toBeEmptyDOMElement();
  });

  it("asks to connect first, says the code will be public, and comes back to the challenge", () => {
    render(<GithubCard initial={{ ...base, connected: false }} />);
    expect(screen.getByRole("link", { name: "Connect GitHub" })).toHaveAttribute("href", "/api/github/connect?returnTo=%2Fhome%2Fdaily");
    expect(screen.getByText(/code will be public/)).toBeInTheDocument();
  });

  it("sends the app, shows the repository, and records it on Celo", async () => {
    reply({ ...base, next: null, done: [{ projectId: "p1", name: "Lights Off", url: "https://github.com/ada/lights-off" }] });
    render(<GithubCard initial={base} />);
    expect(screen.getByText("Anyone will be able to see this app’s code.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Put Lights Off on GitHub" }));
    expect(await screen.findByRole("link", { name: /Lights Off/ })).toHaveAttribute("href", "https://github.com/ada/lights-off");
    expect(screen.getByText("1 app on your GitHub")).toBeInTheDocument();
    expect(checkIn).toHaveBeenCalledWith("github");
  });

  it("keeps a way to record it on Celo when the wallet tap didn't go through, even after the page is closed", async () => {
    const done = { ...base, next: null, done: [{ projectId: "p1", name: "Lights Off", url: "https://github.com/ada/lights-off" }], unrecorded: true };
    reply(done);
    checkIn.mockResolvedValueOnce({ ok: false });
    const first = render(<GithubCard initial={base} />);
    await userEvent.click(screen.getByRole("button", { name: "Put Lights Off on GitHub" }));
    await screen.findByRole("button", { name: "Record it on Celo" });
    first.unmount();
    render(<GithubCard initial={done} />);
    await userEvent.click(screen.getByRole("button", { name: "Record it on Celo" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Record it on Celo" })).toBeNull());
    expect(checkIn).toHaveBeenCalledTimes(2);
  });

  it("says to check the wallet while the first tap is waiting", async () => {
    reply({ ...base, next: null, done: [{ projectId: "p1", name: "Lights Off", url: "https://github.com/ada/lights-off" }], unrecorded: true });
    let answer: (tap: Tap) => void = () => {};
    checkIn.mockImplementationOnce(() => new Promise<Tap>((resolve) => (answer = resolve)));
    render(<GithubCard initial={base} />);
    await userEvent.click(screen.getByRole("button", { name: "Put Lights Off on GitHub" }));
    expect(await screen.findByRole("button", { name: "Check your wallet…" })).toBeDisabled();
    answer({ ok: true, hash: HASH });
    await waitFor(() => expect(screen.queryByRole("button", { name: /wallet|Celo/ })).toBeNull());
  });

  it("never asks for a second check-in when the first one's note got lost: it keeps the note and sends it again", async () => {
    const done = { ...base, next: null, done: [{ projectId: "p1", name: "Lights Off", url: "https://github.com/ada/lights-off" }], unrecorded: true };
    const notes: unknown[] = [];
    let up = false;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== "PATCH") return new Response(JSON.stringify(done));
      notes.push(JSON.parse(String(init.body)));
      return new Response("{}", { status: up ? 200 : 503 });
    }));
    const first = render(<GithubCard initial={done} />);
    await userEvent.click(screen.getByRole("button", { name: "Record it on Celo" }));
    await waitFor(() => expect(notes).toEqual([{ projectId: "p1", txHash: HASH }]));
    first.unmount();
    // The page opens again: the server still says unrecorded, but this device knows better.
    up = true;
    render(<GithubCard />);
    expect(await screen.findByText("1 app on your GitHub")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record it on Celo" })).toBeNull();
    await waitFor(() => expect(window.localStorage.length).toBe(0));
    expect(notes.length).toBeGreaterThan(1);
    expect(checkIn).toHaveBeenCalledTimes(1);
  });

  it("says what went wrong, and offers Connect again when GitHub dropped the access", async () => {
    reply({ error: "github_connect", message: "Connect GitHub first." }, 409);
    render(<GithubCard initial={base} />);
    await userEvent.click(screen.getByRole("button", { name: /Put Lights Off/ }));
    await waitFor(() => expect(screen.getByRole("link", { name: "Connect GitHub" })).toBeInTheDocument());
    expect(screen.getByRole("alert")).toHaveTextContent("Connect GitHub first.");
    expect(checkIn).not.toHaveBeenCalled();
  });
});
