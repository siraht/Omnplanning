// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OutcomeContractEditor } from "./OutcomeContractEditor";
import type { PlanningWorld } from "./types";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("outcome contract editor", () => {
  it("previews the exact revision and approves only its returned hash", async () => {
    const world = {
      case: { id: "case-outcome", userGoal: "Pay off debt", status: "active", horizon: { label: "One year" }, domainTags: ["debt_payoff"] },
      outcome: {
        targetOutcome: "Pay off debt",
        minimumAcceptableResult: "Pay off high-interest debt",
        successCriteria: ["High-interest balances are zero"],
        resolutionRule: "Resolve from creditor statements"
      },
      currentReality: { baselineState: "Three cards", resources: [], constraints: [], knownFacts: [], unknowns: [] },
      routes: [{ id: "route-1", interventionPolicy: "Avalanche" }], tasks: [], evidence: [], decisions: [], reinterviewQueue: [],
      monitoring: { tripwires: [], stopLosses: [], reinterviewCadence: "monthly" }, planVersions: []
    } as unknown as PlanningWorld;
    const requests: Array<Record<string, unknown>> = [];
    const preview = {
      contractVersion: "1.0" as const,
      caseId: world.case.id,
      baseWorldHash: "base-world-hash-123456",
      before: world.outcome,
      after: { ...world.outcome, resolutionRule: "Resolve from statements and a bank balance of at least $2,000" },
      invalidatedRouteAssessmentIds: ["assessment-1"],
      previewHash: "preview-hash-123456"
    };
    vi.stubGlobal("fetch", vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      requests.push(body);
      return new Response(JSON.stringify({ caseId: world.case.id, committed: body.approve === true, proposedChangesRequireApproval: true, preview }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }));
    const refresh = vi.fn(async () => undefined);
    render(<OutcomeContractEditor world={world} refresh={refresh} />);
    fireEvent.change(screen.getByLabelText("Frozen resolution rule"), { target: { value: preview.after.resolutionRule } });
    fireEvent.click(screen.getByRole("button", { name: /preview exact revision/i }));
    expect(await screen.findByText(/1 route assessment will become unquantified/i)).toBeInTheDocument();
    expect(requests[0]).toMatchObject({ approve: false, revision: { resolutionRule: preview.after.resolutionRule } });
    fireEvent.click(screen.getByRole("button", { name: /approve exact revision/i }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(requests[1]).toEqual({ revision: preview.after, approve: true, previewHash: preview.previewHash });
  });

  it("clears a stale preview when any field changes", async () => {
    const world = {
      case: { id: "case-outcome", userGoal: "Goal", horizon: {}, domainTags: [] },
      outcome: { targetOutcome: "Goal", minimumAcceptableResult: "Minimum", successCriteria: ["Criterion"], resolutionRule: "Rule" }
    } as unknown as PlanningWorld;
    const preview = {
      contractVersion: "1.0", caseId: "case-outcome", baseWorldHash: "base", before: world.outcome,
      after: { ...world.outcome, resolutionRule: "New rule" }, invalidatedRouteAssessmentIds: [], previewHash: "preview"
    };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ preview }), { status: 200, headers: { "content-type": "application/json" } })));
    render(<OutcomeContractEditor world={world} refresh={async () => undefined} />);
    fireEvent.change(screen.getByLabelText("Frozen resolution rule"), { target: { value: "New rule" } });
    fireEvent.click(screen.getByRole("button", { name: /preview exact revision/i }));
    expect(await screen.findByRole("button", { name: /approve exact revision/i })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Target outcome"), { target: { value: "Changed goal" } });
    expect(screen.queryByRole("button", { name: /approve exact revision/i })).not.toBeInTheDocument();
  });
});
