import * as React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ShareModal, useShare } from "./share-modal";

afterEach(() => vi.unstubAllGlobals());

function Harness({ hasVersion = true }: { hasVersion?: boolean }) {
  const share = useShare("p1", true);
  return <ShareModal share={share} open onOpenChange={() => undefined} projectName="Club tip jar" hasVersion={hasVersion} />;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

it("offers a link in plain words, makes it, and can stop sharing after asking", async () => {
  const shared = { code: "AbCdEfGh_123", versionNumber: 2, currentVersion: 2, remixCount: 0 };
  const f = vi.fn(async (_url: string, init?: RequestInit) => {
    if (!init?.method) return json({ share: null });
    if (init.method === "POST") return json({ share: shared });
    return json({ share: null });
  });
  vi.stubGlobal("fetch", f);
  render(<Harness />);
  await userEvent.click(await screen.findByRole("button", { name: "Get a link" }));
  expect(await screen.findByText(/\/s\/AbCdEfGh_123$/)).toBeInTheDocument();
  expect(screen.getByText("Nobody has remixed it yet.")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Stop sharing" }));
  expect(screen.getByText(/The link stops working/)).toBeInTheDocument();
  await userEvent.click(screen.getAllByRole("button", { name: "Stop sharing" }).at(-1)!);
  expect(await screen.findByRole("button", { name: "Get a link" })).toBeInTheDocument();
  expect(f.mock.calls.map((c) => c[1]?.method ?? "GET")).toEqual(["GET", "POST", "DELETE"]);
});

it("offers to share the newest version when the link is behind", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => json({ share: { code: "AbCdEfGh_123", versionNumber: 1, currentVersion: 3, remixCount: 2 } })));
  render(<Harness />);
  expect(await screen.findByRole("button", { name: "Share my newest version" })).toBeInTheDocument();
  expect(screen.getByText(/2 people have remixed it/)).toBeInTheDocument();
});

it("can't share before anything is built", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => json({ share: null })));
  render(<Harness hasVersion={false} />);
  expect(await screen.findByRole("button", { name: "Get a link" })).toBeDisabled();
});
