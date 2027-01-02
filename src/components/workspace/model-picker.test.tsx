import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Composer } from "./chat-panel";

const setup = (advancedAvailable = false) => {
  const send = vi.fn();
  render(<Composer assets={[]} assetUrls={{}} onUpload={vi.fn()} onRemove={vi.fn()} onChangeKind={vi.fn()} uploading={false} running={false} estimate={{ buildMicro: 70_000, planMicro: 0 }} availableMicro={1_000_000} onSend={send} onThink={vi.fn()} placeholder="Ask" advancedAvailable={advancedAvailable} />);
  return { send, picker: screen.getByRole("combobox", { name: /response quality/i }) };
};

it("defaults to Auto, never exposes model identities, and sends Fast only with the selected message", () => {
  const { send, picker } = setup();
  expect(picker).toHaveValue("auto");
  expect(screen.getByRole("option", { name: /advanced/i })).toBeDisabled();
  expect(screen.getByRole("option", { name: /expert/i })).toBeDisabled();
  fireEvent.change(picker, { target: { value: "fast" } });
  expect(screen.getByText(/Lower-cost text steps/)).toBeInTheDocument();
  fireEvent.change(screen.getByPlaceholderText("Ask"), { target: { value: "Make it green" } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  expect(send).toHaveBeenCalledWith("Make it green", "build", "fast");
  expect(picker).toHaveValue("auto");
  fireEvent.change(screen.getByPlaceholderText("Ask"), { target: { value: "Make it blue" } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  expect(send).toHaveBeenLastCalledWith("Make it blue", "build");
});

it("offers Advanced only on available builds, shows usage warning, blocks a stale selection in Plan mode", () => {
  const { send, picker } = setup(true);
  expect(screen.getByRole("option", { name: "Advanced" })).not.toBeDisabled();
  fireEvent.change(picker, { target: { value: "advanced" } });
  expect(screen.getByText("Higher credit usage")).toBeInTheDocument();
  fireEvent.change(screen.getByPlaceholderText("Ask"), { target: { value: "Change the app" } });
  fireEvent.click(screen.getByRole("radio", { name: "plan" }));
  expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("radio", { name: "build" }));
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  expect(send).toHaveBeenCalledWith("Change the app", "build", "advanced");
});


it("lets a stale Advanced selection recover when a question opens", () => {
  const send = vi.fn();
  const view = (answeringQuestion: boolean) => <Composer assets={[]} assetUrls={{}} onUpload={vi.fn()} onRemove={vi.fn()} onChangeKind={vi.fn()} uploading={false} running={false} estimate={{buildMicro:70000, planMicro:0}} availableMicro={1_000_000} onSend={send} placeholder="Ask" advancedAvailable answeringQuestion={answeringQuestion} />;
  const { rerender } = render(view(false));
  const picker = screen.getByRole("combobox");
  fireEvent.change(picker, {target:{value:"advanced"}});
  fireEvent.change(screen.getByPlaceholderText("Ask"),{target:{value:"My answer"}});
  rerender(view(true));
  expect(picker).not.toBeDisabled();
  expect(screen.getByRole("button",{name:"Send"})).toBeDisabled();
  fireEvent.change(picker,{target:{value:"auto"}});
  fireEvent.click(screen.getByRole("button",{name:"Send"}));
  expect(send).toHaveBeenCalledWith("My answer","build");
});

it("forwards a selected Fast mode if a plan question opens before sending", () => {
  const send = vi.fn();
  const view = (answeringQuestion: boolean) => <Composer assets={[]} assetUrls={{}} onUpload={vi.fn()} onRemove={vi.fn()} onChangeKind={vi.fn()} uploading={false} running={false} estimate={{buildMicro:70000, planMicro:0}} availableMicro={1_000_000} onSend={send} placeholder="Ask" advancedAvailable answeringQuestion={answeringQuestion} />;
  const {rerender}=render(view(false));
  fireEvent.change(screen.getByRole("combobox"),{target:{value:"fast"}});
  rerender(view(true));
  fireEvent.change(screen.getByPlaceholderText("Ask"),{target:{value:"A different build request"}});
  fireEvent.click(screen.getByRole("button",{name:"Send"}));
  expect(send).toHaveBeenCalledWith("A different build request","build","fast");
});
