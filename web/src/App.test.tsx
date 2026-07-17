// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";

describe("Omnplanning browser workspace", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            api: "ok",
            engine: { protocolVersion: "1.0.0" },
            omndiction: { capabilities: [{ id: "financial_runway", status: "available" }] }
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("opens with a labeled goal workflow and truthful local status", async () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: /turn a consequential goal/i })).toBeInTheDocument();
    expect(screen.getByLabelText("Your goal")).toBeRequired();
    expect(screen.getByLabelText("Planning lens")).toHaveValue("business_launch");
    await waitFor(() => expect(screen.getByText("Local runtime ready")).toBeInTheDocument());
  });

  it("does not claim that a workspace exists when no local case is saved", () => {
    render(<App />);
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /begin planning/i })).toBeDisabled();
  });
});
