import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

type Tap = { ok: true; hash: string } | { ok: false };
const HASH = "0x" + "a".repeat(64);
const checkIn = vi.hoisted(() => vi.fn(async (): Promise<Tap> => ({ ok: true, hash: "0x" + "a".repeat(64) })));
vi.mock("@/components/credits/use-claim-checkin", () => ({ useClaimTap: () => checkIn }));

import { forgetCheckIns } from "./github-check-ins";
import { GithubAfterBuild, GithubCard, type GithubChallengeJson } from "./github-card";

const base: GithubChallengeJson = { on: true, connected: true, login: "ada", next: { projectId: "p1", name: "Lights Off" }, done: [], built: 1, ask: "easy", unrecorded: false };
const reply = (body: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

describe("the GitHub challenge card (D266)", () => {
  beforeEach(() => {
    forgetCheckIns();
    checkIn.mockClear();
    window.localStorage.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("says nothing when GitHub isn't set up", () => {
    const off = render(<GithubCard initial={{ ...base, on: false }} />);
    expect(off.container).toBeEmptyDOMElement();
  });

  it.each([["before the first build", null, 0], ["with an app built", base.next, 1]])("asks only to connect at first, %s, and comes back to the challenge", (_when, next, built) => {
    render(<GithubCard initial={{ ...base, connected: false, login: null, next, built }} />);
    expect(screen.getByRole("heading", { name: "Connect your GitHub" })).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("link", { name: "Connect GitHub" })).toHaveAttribute("href", "/api/github/connect?returnTo=%2Fhome%2Fdaily");
    expect(screen.getByText(/No app is added until you choose/)).toBeInTheDocument();
  });

  it("says GitHub is connected and waits for the first app", () => {
    render(<GithubCard initial={{ ...base, next: null, built: 0 }} />);
    expect(screen.getByText(/You’re in as ada. Build your first app/)).toBeInTheDocument();
    expect(screen.getByText("Connect GitHub")).toHaveTextContent("Connect GitHub, done");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("asks for the first app more plainly as they build, with the button there all along", () => {
    for (const [ask, title] of [["easy", "GitHub is connected"], ["ready", "Your GitHub is ready for an app"], ["now", "Time to add your first app"]] as const) {
      const view = render(<GithubCard initial={{ ...base, built: 4, ask }} />);
      expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Put Lights Off on GitHub" })).toBeEnabled();
      expect(screen.getByText("Anyone will be able to see this app’s code.")).toBeInTheDocument();
      view.unmount();
    }
  });

  it("comes into view once after GitHub, not every time the page is opened again", () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    window.history.replaceState({}, "", "/home/daily?github=failed&x=1");
    const first = render(<GithubCard initial={{ ...base, connected: false, login: null }} />);
    expect(screen.getByRole("alert")).toHaveTextContent("GitHub didn’t connect");
    expect(window.location.search).toBe("?x=1");
    first.unmount();
    render(<GithubCard initial={{ ...base, connected: false, login: null }} />);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(scroll).toHaveBeenCalledTimes(1);
    window.history.replaceState({}, "", "/");
  });

  it("doesn't go back to the first step when the access is lost after an app was added", () => {
    render(<GithubCard initial={{ ...base, connected: false, login: null, done: [{ projectId: "p0", name: "Tray Catch", url: "https://github.com/ada/tray-catch" }], built: 2 }} />);
    expect(screen.getByRole("heading", { name: "1 app on your GitHub" })).toBeInTheDocument();
    expect(screen.queryByText("Add your first app")).toBeNull();
    expect(screen.getByText("Connect it again to add more apps.")).toBeInTheDocument();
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

describe("adding the app right after a build", () => {
  beforeEach(() => {
    forgetCheckIns();
    checkIn.mockClear();
    window.localStorage.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is offered only for the app just built, and only once GitHub is connected", () => {
    for (const initial of [{ ...base, on: false }, { ...base, connected: false }, { ...base, next: { projectId: "p9", name: "Other" } }]) expect(render(<GithubAfterBuild projectId="p1" initial={initial} />).container).toBeEmptyDOMElement();
  });

  it("says nothing to someone who cancelled on GitHub and never connected", async () => {
    window.history.replaceState({}, "", "/home/daily?github=failed");
    reply({ ...base, connected: false, login: null });
    const view = render(<GithubAfterBuild projectId="p1" />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(view.container).toBeEmptyDOMElement();
    window.history.replaceState({}, "", "/");
  });

  it("doesn't let the card ask for a second check-in while the wallet still has the first", async () => {
    const done = { ...base, next: null, done: [{ projectId: "p1", name: "Lights Off", url: "https://github.com/ada/lights-off" }], unrecorded: true };
    reply(done);
    let answer: (tap: Tap) => void = () => {};
    checkIn.mockImplementationOnce(() => new Promise<Tap>((resolve) => (answer = resolve)));
    const after = render(<GithubAfterBuild projectId="p1" initial={base} />);
    await userEvent.click(screen.getByRole("button", { name: /Add Lights Off/ }));
    await waitFor(() => expect(checkIn).toHaveBeenCalledTimes(1));
    after.unmount();
    render(<GithubCard />);
    expect(await screen.findByText("1 app on your GitHub")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check your wallet…" })).toBeDisabled();
    // They said no in the wallet: the card, opened since, offers it again.
    answer({ ok: false });
    await waitFor(() => expect(screen.getByRole("button", { name: "Record it on Celo" })).toBeEnabled());
  });

  it("isn't asked for again by a server answer that left before the check-in arrived", async () => {
    const done = { ...base, next: null, done: [{ projectId: "p1", name: "Lights Off", url: "https://github.com/ada/lights-off" }], unrecorded: true };
    let status: (r: Response) => void = () => {};
    vi.stubGlobal("fetch", vi.fn((_url: string, init?: RequestInit) => (init?.method ? Promise.resolve(new Response(JSON.stringify(done))) : new Promise<Response>((resolve) => (status = resolve)))));
    render(<GithubCard />);
    const after = render(<GithubAfterBuild projectId="p1" initial={base} />);
    await userEvent.click(screen.getByRole("button", { name: /Add Lights Off/ }));
    await waitFor(() => expect(checkIn).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(window.localStorage.length).toBe(0));
    after.unmount();
    status(new Response(JSON.stringify(done)));
    expect(await screen.findByText("1 app on your GitHub")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Celo|wallet/ })).toBeNull();
  });

  it("adds it, links to it and records it on Celo", async () => {
    reply({ ...base, next: null, done: [{ projectId: "p1", name: "Lights Off", url: "https://github.com/ada/lights-off" }] });
    render(<GithubAfterBuild projectId="p1" initial={base} />);
    expect(screen.getByText("Anyone will be able to see this app’s code.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Add Lights Off to your GitHub/ }));
    expect(await screen.findByRole("link", { name: /Lights Off is on your GitHub/ })).toHaveAttribute("href", "https://github.com/ada/lights-off");
    expect(checkIn).toHaveBeenCalledWith("github");
  });

  it("says where to connect again when GitHub dropped the access", async () => {
    reply({ error: "github_connect", message: "Connect GitHub first." }, 409);
    render(<GithubAfterBuild projectId="p1" initial={base} />);
    await userEvent.click(screen.getByRole("button", { name: /Add Lights Off/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("connect it again on your 28-day page");
    expect(screen.queryByRole("button")).toBeNull();
  });
});
