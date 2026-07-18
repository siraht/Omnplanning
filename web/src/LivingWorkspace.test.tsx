// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LivingWorkspace } from "./LivingWorkspace";
import type { PlanningWorld } from "./types";

function worldFixture(): PlanningWorld {
  return {
    case: { id: "case-1", userGoal: "Keep the plan alive", status: "active", domainTags: [], horizon: { label: "Six weeks" } },
    outcome: { targetOutcome: "Deliver", minimumAcceptableResult: "One pilot", successCriteria: [], resolutionRule: "Accepted delivery" },
    currentReality: { baselineState: "Planning", resources: [], constraints: [], knownFacts: [], unknowns: [] },
    routes: [{
      id: "route-1", interventionPolicy: "Run a pilot", pathNarrative: "Test", leadingIndicators: [], decisionTriggers: [],
      outcomeProbabilityAssessment: { eventDefinition: "Delivered", valueMode: "unquantified", uncertaintyStatus: "unknown", semantics: "route_outcome_under_policy", assumptionSet: [], evidenceBasis: [], calibrationScope: { status: "insufficient_history" } }, utility: { expectedUtility: 0, terms: [] }
    }],
    tasks: [{ id: "task-1", label: "Run the test", status: "known" }], evidence: [], decisions: [],
    reinterviewQueue: [{ id: "prompt-1", question: "What changed?", reason: "Reality may have drifted.", affectedUncertainty: "scope", expectedDecisionImpact: "medium", urgency: "medium", answerSchema: { answerType: "text" }, status: "pending" }],
    monitoring: { tripwires: ["Capacity changed"], stopLosses: [], reinterviewCadence: "weekly", checks: [{ id: "check-1", kind: "tripwire", label: "Capacity", condition: "Capacity changed", status: "overdue", routeIds: ["route-1"], taskIds: ["task-1"], evidenceIds: [] }] },
    planVersions: [], computationRuns: []
  };
}

afterEach(cleanup);

describe("living workspace navigation", () => {
  it("keeps tasks, guide, dependencies, monitoring, and reinterview in one keyboard-native tab set", () => {
    render(<LivingWorkspace world={worldFixture()} refresh={vi.fn(async () => undefined)} />);
    expect(screen.getByRole("heading", { name: "Work that currently follows from the plan" })).toBeInTheDocument();
    expect(screen.getByLabelText("2 open review signals")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Guide/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Dependencies/ }));
    expect(screen.getByRole("heading", { name: "No approved route graph yet" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Monitoring/ }));
    expect(screen.getByRole("heading", { name: "Track a condition" })).toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole("tab", { name: /Monitoring/ }), { key: "ArrowRight" });
    expect(screen.getByRole("heading", { name: "1 question awaiting you" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Reinterview/ })).toHaveFocus();
  });
});
