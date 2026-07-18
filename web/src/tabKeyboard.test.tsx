// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { activateTabFromKeyboard } from "./tabKeyboard";

function Tabs() {
  const [selected, setSelected] = useState("one");
  const tabs = ["one", "two", "three"];
  return <div role="tablist" aria-label="Test tabs" onKeyDown={activateTabFromKeyboard}>{tabs.map((tab) => (
    <button key={tab} role="tab" tabIndex={selected === tab ? 0 : -1} aria-selected={selected === tab} onClick={() => setSelected(tab)}>{tab}</button>
  ))}</div>;
}

describe("ARIA tab keyboard behavior", () => {
  it("wraps arrows and supports Home and End while activating the focused tab", () => {
    render(<Tabs />);
    const one = screen.getByRole("tab", { name: "one" });
    one.focus();
    fireEvent.keyDown(one, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "two" })).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "two" }));
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(screen.getByRole("tab", { name: "three" })).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "one" })).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(screen.getByRole("tab", { name: "one" })).toHaveAttribute("aria-selected", "true");
  });
});
