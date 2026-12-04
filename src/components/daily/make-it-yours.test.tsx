import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { MakeItYours, swatchesFor } from "./make-it-yours";

const slots = [
  { key: "name", label: "Game name", default: "After the Bell" },
  { key: "papers", label: "What to break", default: "Exam papers" },
  { key: "accent", label: "Accent colour", default: "#f6a65f" },
];
const values = { name: "After the Bell", papers: "Exam papers", accent: "#f6a65f" };

describe("MakeItYours", () => {
  it("shows one sentence with each part as an editable highlighted span, never a form", () => {
    const onChange = vi.fn();
    const { container } = render(<MakeItYours sentence="A brick breaker called {name} where you break {papers}, in {accent}." slots={slots} values={values} onChange={onChange} />);
    expect(container.querySelector("p")?.textContent).toBe("A brick breaker called After the Bell where you break Exam papers, in this colour.");
    const part = screen.getByRole("textbox", { name: "What to break" });
    expect(part).toHaveAttribute("contenteditable", "true");
    part.textContent = "Lab reports";
    fireEvent.input(part);
    expect(onChange).toHaveBeenCalledWith("papers", "Lab reports");
    expect(container.querySelector('input[type="text"], textarea')).toBeNull();
  });

  it("offers the colour as five swatches, the product's own first, plus More, never a hex box", async () => {
    const onChange = vi.fn();
    render(<MakeItYours sentence="{name} in {accent}." slots={slots} values={values} onChange={onChange} />);
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(5);
    expect(radios[0]).toHaveAttribute("aria-checked", "true");
    await userEvent.click(radios[2]);
    expect(onChange).toHaveBeenCalledWith("accent", swatchesFor("#f6a65f")[2]);
    expect(screen.getByText("More")).toBeInTheDocument();
    expect(screen.getByLabelText("Accent colour: pick any colour")).toHaveAttribute("type", "color");
  });

  it("makes five distinct swatches at the original's lightness", () => {
    const s = swatchesFor("#20604b");
    expect(s).toHaveLength(5);
    expect(new Set(s).size).toBe(5);
    expect(s[0]).toBe("#20604b");
  });
});
