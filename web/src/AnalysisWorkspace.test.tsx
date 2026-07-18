// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AnalysisWorkspace } from "./AnalysisWorkspace";
import type { PlanningWorld } from "./types";

const world = {
  case: { id: "case-analysis" },
  routes: [{ id: "route-a" }, { id: "route-b" }]
} as PlanningWorld;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("advanced analysis contract lab", () => {
  it("requires declared inputs and shows the non-mutating result semantics", async () => {
    const calls: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      calls.push(body);
      return new Response(JSON.stringify({
        committed: false,
        result: {
          contractVersion: "1.0",
          kernel: "finite_state_viability",
          status: "completed",
          mode: "robust_nondeterministic",
          guarantee: "Exact finite-horizon backward viability for the declared finite transition relation.",
          initialStateViable: true
        }
      }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    render(<AnalysisWorkspace world={world} />);
    expect(screen.getByRole("button", { name: "Preview without committing" })).toBeDisabled();
    fireEvent.click(screen.getByRole("tab", { name: "Finite-state viability" }));
    const request = {
      contractVersion: "1.0", kernel: "finite_state_viability", mode: "robust_nondeterministic", horizonSteps: 2,
      initialStateId: "safe", states: [{ id: "safe", label: "Safe" }], safeStateIds: ["safe"],
      controls: [{ id: "hold", label: "Hold" }], transitions: [{ fromStateId: "safe", controlId: "hold", toStateId: "safe" }]
    };
    fireEvent.change(screen.getByLabelText("Typed analysis request"), { target: { value: JSON.stringify(request, null, 2) } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Preview without committing" }));
    expect(await screen.findByText("robust_nondeterministic")).toBeInTheDocument();
    expect(screen.getByText("No plan mutation")).toBeInTheDocument();
    expect(screen.getAllByText(/Exact finite-horizon backward viability/)).toHaveLength(2);
    await waitFor(() => expect(calls).toEqual([{ caseId: "case-analysis", request }]));
  });
});
