// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MethodWorkspace } from "./MethodWorkspace";
import type { PlanningWorld } from "./types";

const world = { case: { id: "case-methods" } } as PlanningWorld;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("planning method foundry", () => {
  it("requires explicit confirmation and explains each method without mutating the case", async () => {
    const calls: Array<Record<string, unknown>> = [];
    const handoff = vi.fn();
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      if (String(input).includes("/methods/tasks/preview")) return new Response(JSON.stringify({
        committed: false,
        requestId: "illustrative-method-lab:case-methods",
        requestHash: "1234567890abcdef",
        selectedMethod: "goal_regression",
        sourceGuarantee: "exact",
        proposalHash: "abcdef1234567890",
        semantics: "method-derived task proposal; no candidate is approved project or case state",
        taskCandidates: [
          { candidateId: "method-goal-investigate-1", sourceMethod: "goal_regression", sourceId: "investigate", occurrence: 1, label: "Investigate", dependencyCandidateIds: [], declaredCost: 1, selectedByDefault: true, missingProjectFields: ["owner", "completion_evidence"] },
          { candidateId: "method-goal-execute-1", sourceMethod: "goal_regression", sourceId: "execute", occurrence: 1, label: "Execute", dependencyCandidateIds: ["method-goal-investigate-1"], declaredCost: 2, selectedByDefault: true, missingProjectFields: ["owner", "completion_evidence"] }
        ],
        warnings: ["Method costs retain their declared units."],
        handoffBoundary: "Complete every missing project field before analysis or approval."
      }), { status: 200, headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify({
        committed: false,
        result: {
          requestId: "illustrative-method-lab:case-methods",
          requestHash: "1234567890abcdef",
          semantics: "planning method outputs; costs, durations, slack, and reachability are not probabilities",
          composition: ["goal_regression: 2 explicit graph additions; exact"],
          results: [
            {
              method: "goal_regression",
              status: "completed",
              guarantee: "exact",
              semantics: "minimum declared action cost; not an outcome probability",
              additions: ["Required action: investigate", "Required action: execute"],
              diagnostics: ["Expanded two states."],
              output: { actionIds: ["investigate", "execute"], totalCost: 3 }
            }
          ]
        }
      }), { status: 200, headers: { "content-type": "application/json" } });
    }));

    render(<MethodWorkspace world={world} onSendToProject={handoff} />);
    const run = screen.getByRole("button", { name: "Analyze without committing" });
    expect(run).toBeDisabled();
    expect((screen.getByLabelText("Planning method request") as HTMLTextAreaElement).value).toContain(
      "illustrative-method-lab:case-methods"
    );
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(run);

    expect(await screen.findByText("goal regression")).toBeInTheDocument();
    expect(screen.getByText("1/1")).toBeInTheDocument();
    expect(screen.queryByText("No method analysis yet.")).not.toBeInTheDocument();
    expect(screen.getByText(/costs, durations, slack, and reachability are not probabilities/)).toBeInTheDocument();
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toHaveProperty("request.methods", [
      "goal_regression",
      "htn_decomposition",
      "and_or",
      "critical_path",
      "partial_order",
      "temporal_network",
      "state_reachability"
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Preview task handoff" }));
    expect(await screen.findByText("Investigate")).toBeInTheDocument();
    expect(screen.getByText(/execute · 1 declared prerequisite · cost 2/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Send 2 selected tasks to Project build" }));
    expect(handoff).toHaveBeenCalledWith(expect.objectContaining({
      proposalHash: "abcdef1234567890",
      tasks: [
        expect.objectContaining({ candidateId: "method-goal-investigate-1", label: "Investigate", dependencyCandidateIds: [] }),
        expect.objectContaining({ candidateId: "method-goal-execute-1", label: "Execute", dependencyCandidateIds: ["method-goal-investigate-1"] })
      ]
    }));
    expect(calls).toHaveLength(2);
  });
});
