import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { GrowCardView, type GrowJson } from "./grow-card";

const data: GrowJson = {
  on: true,
  friends: 2,
  nextTarget: 3,
  waitingDays: 1,
  waitingNaira: 500,
  apps: [
    { projectId: "p1", name: "Ajo Circle", slug: "ajo-circle", url: "https://ajo-circle.goodbuildit.app", friendPath: "/f/ajo-circle" },
    { projectId: "p2", name: "Quiz Night", slug: "quiz-night", url: "https://quiz-night.goodbuildit.app", friendPath: "/f/quiz-night" },
  ],
};

describe("GrowCardView (D258)", () => {
  it("shows the friends so far, the G$ waiting, and shares the picked app's friend page", () => {
    render(<GrowCardView data={data} picked="p2" onPick={() => {}} copied={false} onCopied={() => {}} />);
    expect(screen.getByText("2 of 3 friends joined")).toBeTruthy();
    expect(screen.getByText(/₦500 of G\$ is waiting/)).toBeTruthy();
    const wa = screen.getByRole("link", { name: "Share on WhatsApp" }).getAttribute("href") ?? "";
    expect(decodeURIComponent(wa)).toContain("Quiz Night");
    expect(decodeURIComponent(wa)).toContain("/f/quiz-night");
    expect(screen.getByRole("button", { name: "Quiz Night" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("asks for a published app when there is none", () => {
    render(<GrowCardView data={{ ...data, apps: [] }} picked={null} onPick={() => {}} copied={false} onCopied={() => {}} />);
    expect(screen.getByText("Publish an app first, then share it here.")).toBeTruthy();
  });
});
