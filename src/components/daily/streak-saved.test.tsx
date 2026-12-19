import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { StreakSavedNote } from "./streak-saved";

describe("StreakSavedNote (D245)", () => {
  it("apologises and says the streak is safe", () => {
    render(<StreakSavedNote streak={10} />);
    expect(screen.getByText("Sorry, that was our fault")).toBeTruthy();
    expect(screen.getByText(/Your 10-day streak is safe\. Build today to keep it going\./)).toBeTruthy();
  });
});
