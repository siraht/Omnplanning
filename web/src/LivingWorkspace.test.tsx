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

  it("maps the latest approved project critical path onto live one-time and recurring tasks", () => {
    const world = worldFixture();
    world.tasks = [
      { id: "project:site:task:discover", label: "Discover requirements", status: "known" },
      { id: "project:site:task:publish@y1o1", label: "Publish review · year 1, occurrence 1", status: "known" },
      { id: "project:site:task:side", label: "Parallel side work", status: "known" }
    ];
    world.computationRuns = [
      {
        id: "project:site:run:old", methodUsed: "bounded_exhaustive_project_route_analysis",
        outputs: { project: { projectId: "site", title: "Old site plan" }, analysis: { selectedRouteId: "old", selectedRoute: { criticalPathTaskIds: ["side"], criticalPathHours: 2 } } }
      },
      {
        id: "project:site:run:new", methodUsed: "bounded_exhaustive_project_route_analysis",
        outputs: { project: { projectId: "site", title: "Website launch" }, analysis: { selectedRouteId: "route-a", selectedRoute: { criticalPathTaskIds: ["discover", "publish"], criticalPathHours: 34 } } }
      }
    ];
    render(<LivingWorkspace world={world} refresh={vi.fn(async () => undefined)} />);
    expect(screen.getByLabelText("Critical source step 1 of 2")).toHaveTextContent("Website launch · 34 declared hours");
    expect(screen.getByLabelText("Critical source step 2 of 2")).toHaveTextContent("recurring occurrence");
    expect(screen.queryByText("Old site plan")).not.toBeInTheDocument();
    expect(screen.getByText("Parallel side work").closest("article")).not.toHaveClass("task-card--critical");
  });
});
