import * as React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { AuthContextProvider, unconfiguredAuth } from "@/lib/auth/context";
import type { AuthApi } from "@/lib/auth/types";
import { PENDING_PROMPT_KEY } from "@/lib/pending-prompt";
import { SendGateProvider, useSendGate } from "./send-gate";
import { WalletButton } from "./wallet-button";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

function makeAuth(overrides: Partial<AuthApi> = {}): AuthApi {
  return {
    ...unconfiguredAuth,
    configured: true,
    ready: true,
    sendEmailCode: vi.fn(async () => {}),
    verifyEmailCode: vi.fn(async () => {}),
    connectWallet: vi.fn(async () => {}),
    signInWithConnectedWallet: vi.fn(async () => {}),
    reset: vi.fn(),
    signOut: vi.fn(async () => {}),
    switchChain: vi.fn(async () => {}),
    ...overrides,
  };
}

function SendButton() {
  const { send } = useSendGate();
  return (
    <button onClick={() => send({ prompt: "A tip jar", templateId: "tip-jar", network: "celo-sepolia", attachment: null })}>
      send
    </button>
  );
}

function Harness({ auth }: { auth: AuthApi }) {
  return (
    <AuthContextProvider value={auth}>
      <SendGateProvider>
        <SendButton />
        <WalletButton />
      </SendGateProvider>
    </AuthContextProvider>
  );
}

beforeEach(() => {
  sessionStorage.clear();
  push.mockReset();
  vi.unstubAllGlobals();
});

describe("prompt gating", () => {
  it("shows the prompt at once while sending, and a repeat Send doesn't create a second project", async () => {
    let finish: (r: Response) => void = () => undefined;
    const fetchMock = vi.fn<(url: string) => Promise<Response>>(() => new Promise((r) => (finish = r)));
    vi.stubGlobal("fetch", fetchMock);
    render(<Harness auth={makeAuth({ user: { id: "u1", wallet: "0xabc", walletKind: "external" } as never })} />);
    await userEvent.click(screen.getByText("send"));
    expect(await screen.findByText(/Getting started/)).toBeInTheDocument();
    expect(screen.getByText("A tip jar")).toBeInTheDocument();
    await userEvent.click(screen.getByText("send"));
    expect(fetchMock.mock.calls.filter(([u]) => String(u) === "/api/projects")).toHaveLength(1);
    finish(new Response(JSON.stringify({ id: "p1", name: "Tip" }), { status: 201 }));
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/p/p1"));
    await vi.waitFor(() => expect(screen.queryByText(/Getting started/)).not.toBeInTheDocument());
  });

  it("logged-out Send saves the prompt and opens the connect modal", async () => {
    render(<Harness auth={makeAuth()} />);
    await userEvent.click(screen.getByText("send"));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText(/your prompt is saved/i)).toBeInTheDocument();
    expect(JSON.parse(sessionStorage.getItem(PENDING_PROMPT_KEY)!).prompt).toBe("A tip jar");
  });

  it("after sign-in it creates the project with the saved prompt and routes to it", async () => {
    const fetchMock = vi.fn(async () => Response.json({ id: "p-123", name: "Community tip jar" }, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const { rerender } = render(<Harness auth={makeAuth()} />);
    await userEvent.click(screen.getByText("send"));

    const signedIn = makeAuth({
      user: { id: "u1", wallet: "0x7a30000000000000000000000000000000e41c", walletKind: "embedded", verified: false },
      wallet: { address: "0x7a30000000000000000000000000000000e41c", chainId: 11142220, kind: "embedded", label: "Email wallet" },
    });
    rerender(<Harness auth={signedIn} />);

    await waitFor(() => expect(push).toHaveBeenCalledWith("/p/p-123"));
    // The wallet menu also asks /api/mainnet whether the switch is open for this viewer; that isn't the call under test.
    const created = (fetchMock.mock.calls as unknown as Array<[string, RequestInit]>).find(([u]) => String(u) === "/api/projects")!;
    const init = created[1];
    expect(JSON.parse(String(init.body))).toMatchObject({ prompt: "A tip jar", templateId: "tip-jar" });
    expect(sessionStorage.getItem(PENDING_PROMPT_KEY)).toBeNull();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("signed-in Send goes straight through", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ id: "p-9", name: "x" }, { status: 201 })));
    render(
      <Harness
        auth={makeAuth({
          user: { id: "u1", wallet: "0xabc", walletKind: "external", verified: false },
          wallet: { address: "0xabc0000000000000000000000000000000000001", chainId: 11142220, kind: "external", label: "MetaMask" },
        })}
      />,
    );
    await userEvent.click(screen.getByText("send"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/p/p-9"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("connect modal", () => {
  async function openModal(auth: AuthApi) {
    render(<Harness auth={auth} />);
    await userEvent.click(screen.getByRole("button", { name: /connect wallet/i }));
    return screen.findByRole("dialog");
  }

  it("requires the 18+ / not-US attestation before connecting a wallet", async () => {
    const auth = makeAuth({ detected: { metamask: true } });
    await openModal(auth);
    expect(screen.getByText("Detected")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /metamask/i }));
    expect(auth.connectWallet).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/18 or older/);
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(screen.getByRole("button", { name: /metamask/i }));
    expect(auth.connectWallet).toHaveBeenCalledWith("metamask", { ageOk: true, notUsPerson: true });
  });

  it("offers OKX Wallet, marks it detected, and connects it with the attestation (D92)", async () => {
    const auth = makeAuth({ detected: { okx: true } });
    await openModal(auth);
    const okx = screen.getByRole("button", { name: /okx wallet/i });
    expect(okx).toHaveTextContent("Detected");
    // Only OKX is detected here, so the other rows show no chip.
    expect(screen.getAllByText("Detected")).toHaveLength(1);
    await userEvent.click(okx);
    expect(auth.connectWallet).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/18 or older/);
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(screen.getByRole("button", { name: /okx wallet/i }));
    expect(auth.connectWallet).toHaveBeenCalledWith("okx", { ageOk: true, notUsPerson: true });
  });

  it("hides both app-specific wallet choices in an ordinary browser", async () => {
    await openModal(makeAuth({ partners: ["gooddrops"] }));
    expect(screen.queryByRole("button", { name: /minipay|valora/i })).toBeNull();
    for (const name of [/metamask/i, /okx wallet/i, /walletconnect/i, /continue with email/i, /sign in with gooddrops/i]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
  });

  it("shows MiniPay only when detected, and connects the MiniPay wallet", async () => {
    const auth = makeAuth({ detected: { minipay: true, valora: false } });
    await openModal(auth);
    const minipay = screen.getByRole("button", { name: /minipay/i });
    expect(minipay).toHaveTextContent("Detected");
    expect(screen.queryByRole("button", { name: /valora/i })).toBeNull();
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(minipay);
    expect(auth.connectWallet).toHaveBeenCalledWith("minipay", { ageOk: true, notUsPerson: true });
  });

  it("shows Valora only when detected and uses its supported WalletConnect rail", async () => {
    const auth = makeAuth({ detected: { valora: true, minipay: false } });
    await openModal(auth);
    const valora = screen.getByRole("button", { name: /valora/i });
    expect(valora).toHaveTextContent("Detected");
    expect(screen.queryByRole("button", { name: /minipay/i })).toBeNull();
    expect(screen.getByRole("button", { name: /walletconnect/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(valora);
    expect(auth.connectWallet).toHaveBeenCalledWith("walletconnect", { ageOk: true, notUsPerson: true });
  });

  it("validates the email and sends the code", async () => {
    const auth = makeAuth();
    await openModal(auth);
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.type(screen.getByLabelText(/email address/i), "ada@lagos");
    await userEvent.click(screen.getByRole("button", { name: /continue with email/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(/valid email/);
    await userEvent.type(screen.getByLabelText(/email address/i), "builders.xyz");
    await userEvent.click(screen.getByRole("button", { name: /continue with email/i }));
    expect(auth.sendEmailCode).toHaveBeenCalledWith("ada@lagosbuilders.xyz");
  });

  it("offers Sign in with GoodDrops and sends the code through GoodDrops' Magic app (D234)", async () => {
    localStorage.clear();
    const auth = makeAuth({ partners: ["gooddrops"] });
    await openModal(auth);
    const referral = screen.getByRole("link", { name: /join gooddrops/i });
    expect(referral).toHaveAttribute("href", "https://www.gooddrops.xyz/?via=goodbuild");
    expect(referral).toHaveAttribute("target", "_blank");
    expect(referral).toHaveAttribute("rel", "noopener noreferrer");
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(screen.getByRole("button", { name: /sign in with goodDrops/i }));
    expect(screen.getByRole("link", { name: /join gooddrops/i })).toHaveAttribute("href", "https://www.gooddrops.xyz/?via=goodbuild");
    await userEvent.type(screen.getByLabelText(/your gooddrops email/i), "ada@lagosbuilders.xyz");
    await userEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    expect(auth.sendEmailCode).toHaveBeenCalledWith("ada@lagosbuilders.xyz", "gooddrops");
    await userEvent.click(screen.getByRole("button", { name: /^back$/i }));
    expect(screen.getByLabelText(/email address/i)).toBeInTheDocument();
  });

  it("hides Sign in with GoodDrops when it is switched off", async () => {
    await openModal(makeAuth());
    expect(screen.queryByRole("button", { name: /sign in with gooddrops/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /join gooddrops/i })).toBeNull();
  });

  it("offers Continue with GoodCash next to GoodDrops and sends the code through GoodCash's Magic app (D279)", async () => {
    localStorage.clear();
    const auth = makeAuth({ partners: ["gooddrops", "goodcash"] });
    await openModal(auth);
    expect(screen.getByRole("button", { name: /sign in with gooddrops/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(screen.getByRole("button", { name: /continue with goodcash/i }));
    expect(screen.getByRole("dialog")).toHaveAccessibleName("Sign in with GoodCash");
    // One job per step: the other ways in wait behind Back.
    expect(screen.queryByRole("button", { name: /metamask/i })).toBeNull();
    // Not every GoodCash member is face-checked, so the words never promise it.
    expect(screen.queryByText(/face check/i)).toBeNull();
    // Passkey and wallet-app members can't use an email code, and the form says so.
    expect(screen.getByText(/passkey won't work here/i)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/your goodcash email/i), "ada@lagosbuilders.xyz");
    await userEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    expect(auth.sendEmailCode).toHaveBeenCalledWith("ada@lagosbuilders.xyz", "goodcash");
  });

  it("brings the 18+ box into view when someone continues without ticking it", async () => {
    localStorage.clear();
    const seen: string[] = [];
    const before = Element.prototype.scrollIntoView;
    // The message must already be on the page, or it would push the box back out of view.
    Element.prototype.scrollIntoView = function (this: Element) {
      seen.push(`${this.textContent} | ${screen.queryByRole("alert")?.textContent}`);
    };
    try {
      const auth = makeAuth({ partners: ["gooddrops", "goodcash"] });
      await openModal(auth);
      await userEvent.click(screen.getByRole("button", { name: /continue with goodcash/i }));
      await userEvent.type(screen.getByLabelText(/your goodcash email/i), "ada@lagosbuilders.xyz");
      await userEvent.click(screen.getByRole("button", { name: /^continue$/i }));
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatch(/18 or older.*\| Please confirm you're 18/);
      expect(auth.sendEmailCode).not.toHaveBeenCalled();
    } finally {
      Element.prototype.scrollIntoView = before;
    }
  });

  it("goes back from GoodCash to the wallets for someone who uses a wallet app there", async () => {
    localStorage.clear();
    await openModal(makeAuth({ partners: ["goodcash"] }));
    await userEvent.click(screen.getByRole("button", { name: /continue with goodcash/i }));
    await userEvent.click(screen.getByRole("button", { name: /connect it instead/i }));
    expect(screen.getByRole("button", { name: /metamask/i })).toBeInTheDocument();
  });

  it("shows only the code on the code step, and asks for the tick again only if it wasn't given", async () => {
    localStorage.clear();
    const auth = makeAuth({ partners: ["goodcash"] });
    const view = render(<Harness auth={auth} />);
    await userEvent.click(screen.getByRole("button", { name: /connect wallet/i }));
    await userEvent.click(await screen.findByRole("checkbox"));
    await userEvent.type(screen.getByLabelText(/email address/i), "ada@lagosbuilders.xyz");
    await userEvent.click(screen.getByRole("button", { name: /continue with email/i }));
    const verifyEmailCode = vi.fn(async () => {});
    view.rerender(<Harness auth={{ ...auth, phase: "awaiting-code", verifyEmailCode }} />);
    expect(screen.getByRole("dialog")).toHaveAccessibleName("Check your email");
    expect(screen.getByText("ada@lagosbuilders.xyz")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /metamask|goodcash/i })).toBeNull();
    await userEvent.type(screen.getByLabelText(/6-digit code/i), "123456");
    await userEvent.click(screen.getByRole("button", { name: /verify code/i }));
    expect(verifyEmailCode).toHaveBeenCalledWith("123456", { ageOk: true, notUsPerson: true });
  });

  it("doesn't raise the keyboard over the ways in when it opens on a touch screen", async () => {
    localStorage.clear();
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(pointer: coarse)" }));
    const dialog = await openModal(makeAuth());
    expect(dialog).toHaveFocus();
  });

  it("shows only the partners that are switched on", async () => {
    localStorage.clear();
    await openModal(makeAuth({ partners: ["gooddrops"] }));
    expect(screen.queryByRole("button", { name: /continue with goodcash/i })).toBeNull();
  });

  it("opens on the partner used last time, but not once that partner is switched off", async () => {
    localStorage.setItem("gb:login", "goodcash");
    await openModal(makeAuth({ partners: ["gooddrops", "goodcash"] }));
    expect(screen.getByLabelText(/your goodcash email/i)).toBeInTheDocument();
    cleanup();
    await openModal(makeAuth({ partners: ["gooddrops"] }));
    expect(screen.getByLabelText(/email address/i)).toBeInTheDocument();
    localStorage.clear();
  });

  it("names a partner's wallet on the wallet button", async () => {
    render(<Harness auth={makeAuth({ user: { id: "u1", wallet: "0x7a3c91d0b5e2f4a6c8e0d2b4f6a8c0e2d4b6e41c", walletKind: "embedded", magicApp: "goodcash", verified: false } })} />);
    await userEvent.click(screen.getByRole("button", { name: /0x7a3c|wallet/i }));
    expect(await screen.findByText(/GoodCash wallet/)).toBeInTheDocument();
  });

  it("verifies a 6-digit code with the attestation", async () => {
    const auth = makeAuth({ phase: "awaiting-code" });
    await openModal(auth);
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.type(screen.getByLabelText(/6-digit code/i), "12a3456");
    await userEvent.click(screen.getByRole("button", { name: /verify code/i }));
    expect(auth.verifyEmailCode).toHaveBeenCalledWith("123456", { ageOk: true, notUsPerson: true });
  });

  it("asks to approve the device from the email, with the wallets paused and a way to start over", async () => {
    const auth = makeAuth({ phase: "awaiting-device" });
    await openModal(auth);
    expect(screen.getByRole("status")).toHaveTextContent(/tap the link to approve this device/);
    expect(screen.getByRole("button", { name: /continue with email/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /metamask/i })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: /start over/i }));
    expect(auth.reset).toHaveBeenCalled();
  });

  it("explains when sign-in isn't configured", async () => {
    await openModal({ ...unconfiguredAuth });
    expect(screen.getByText(/isn't set up on this deployment/i)).toBeInTheDocument();
  });
});

describe("sign-in sheet title (D242)", () => {
  function Opener({ reason }: { reason?: string }) {
    const { openConnect } = useSendGate();
    if (reason === "event") {
      // A caller that passes the click straight through: the event must not become the reason.
      return <button onClick={openConnect as unknown as React.MouseEventHandler}>open</button>;
    }
    return <button onClick={() => openConnect(reason as Parameters<typeof openConnect>[0])}>open</button>;
  }
  const gate = (reason: string | undefined, auth: AuthApi) => (
    <AuthContextProvider value={auth}>
      <SendGateProvider>
        <Opener reason={reason} />
        <SendButton />
      </SendGateProvider>
    </AuthContextProvider>
  );
  async function openWith(reason: string | undefined, auth: AuthApi = makeAuth()) {
    const view = render(gate(reason, auth));
    await userEvent.click(screen.getByRole("button", { name: "open" }));
    return Object.assign(await screen.findByRole("dialog"), { view });
  }

  it.each([
    ["remix", "Sign in to remix", "Your copy is made as soon as you're in."],
    ["connect", "Sign in to GoodBuild", "Use your email or a wallet. It's free."],
    ["invite", "Sign in to start", "The next step opens as soon as you're in."],
    ["approve", "Sign in to approve", "Your approvals open as soon as you're in."],
  ])("%s gets its own title and line", async (reason, title, line) => {
    const dialog = await openWith(reason);
    expect(dialog).toHaveAccessibleName(title);
    expect(screen.getByText(new RegExp(line.replace(/[.?]/g, "\\$&")))).toBeInTheDocument();
    expect(screen.queryByText("Sign in to send")).not.toBeInTheDocument();
  });

  it("no reason falls back to the plain sign-in title", async () => {
    expect(await openWith(undefined)).toHaveAccessibleName("Sign in to GoodBuild");
  });

  it("a click event passed through is not taken as a reason", async () => {
    expect(await openWith("event")).toHaveAccessibleName("Sign in to GoodBuild");
  });

  it("Send keeps Sign in to send, with the prompt saved", async () => {
    render(<Harness auth={makeAuth()} />);
    await userEvent.click(screen.getByRole("button", { name: "send" }));
    expect(await screen.findByRole("dialog")).toHaveAccessibleName("Sign in to send");
    expect(screen.getByText(/Your prompt is saved/)).toBeInTheDocument();
  });

  it("an ended session still says Sign in again, whatever the way in (D236)", async () => {
    const { view } = await openWith("remix");
    view.rerender(gate("remix", makeAuth({ sessionEnded: { email: "a@b.co" } })));
    expect(await screen.findByRole("dialog")).toHaveAccessibleName("Sign in again");
    expect(screen.queryByText("Sign in to remix")).not.toBeInTheDocument();
  });
});

describe("wallet button", () => {
  const user = { id: "u1", wallet: "0x7a3", walletKind: "external" as const, verified: false };
  const wallet = { address: "0x7a30000000000000000000000000000000e41c" as const, kind: "external" as const, label: "MetaMask" };

  it("shows Check your wallet while connecting", () => {
    render(<Harness auth={makeAuth({ phase: "connecting" })} />);
    expect(screen.getByRole("button", { name: /check your wallet/i })).toBeDisabled();
  });

  it("shows the address and network when connected", () => {
    render(<Harness auth={makeAuth({ user, wallet: { ...wallet, chainId: 42220 } })} />);
    expect(screen.getByText("0x7a3…e41c")).toBeInTheDocument();
    expect(screen.getByText("Celo")).toBeInTheDocument();
  });

  it("still shows the signed-in account when the browser wallet is disconnected", () => {
    render(<Harness auth={makeAuth({ user: { ...user, wallet: wallet.address }, wallet: null })} />);
    expect(screen.getByText("0x7a3…e41c")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /connect wallet/i })).not.toBeInTheDocument();
  });

  it("shows Switch to Celo on the wrong network and switches", async () => {
    const auth = makeAuth({ user, wallet: { ...wallet, chainId: 1 } });
    render(<Harness auth={auth} />);
    await userEvent.click(screen.getByRole("button", { name: /switch to celo/i }));
    expect(auth.switchChain).toHaveBeenCalledWith(42220);
  });
});

void React;
