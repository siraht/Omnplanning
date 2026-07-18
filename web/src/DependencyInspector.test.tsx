// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DependencyInspector } from "./DependencyInspector";
import type { PlanningWorld } from "./types";

function worldWithRoutePlan(): PlanningWorld {
  return {
    case: { id: "case-1", userGoal: "Ship a bounded pilot", status: "active", domainTags: [], horizon: { label: "Six weeks" } },
    outcome: { targetOutcome: "Ship", minimumAcceptableResult: "One pilot", successCriteria: [], resolutionRule: "Accepted delivery" },
    currentReality: { baselineState: "Ready", resources: [], constraints: [], knownFacts: [], unknowns: [] },
    routes: [{
      id: "route-1", interventionPolicy: "Run the pilot", pathNarrative: "Test then deliver", leadingIndicators: [], decisionTriggers: [],
      outcomeProbabilityAssessment: { eventDefinition: "Delivered", valueMode: "unquantified", uncertaintyStatus: "unknown", semantics: "route_outcome_under_policy", assumptionSet: [], evidenceBasis: [], calibrationScope: { status: "insufficient_history" } },
      utility: { expectedUtility: 0, terms: [] }
    }],
    tasks: [], evidence: [], decisions: [], reinterviewQueue: [], monitoring: { tripwires: [], stopLosses: [], reinterviewCadence: "weekly" }, planVersions: [],
    computationRuns: [{
      id: "run-1", methodUsed: "omnplanning:backwards_route_planner", outputs: { routePlanning: {
        contractVersion: "1.0", requestHash: "hash", semantics: "constraint-first", preferenceContract: { confirmed: true, terms: [], riskAversion: 0.2 },
        plans: [{
          routeId: "route-1", feasibility: "feasible",
          schedule: { schedulingDirection: "backward", scheduledTasks: [{ taskId: "test", startPeriod: 1, endPeriod: 1, durationPeriods: 1 }, { taskId: "deliver", startPeriod: 2, endPeriod: 2, durationPeriods: 1 }], unscheduledTasks: [], diagnostics: [] },
          nodes: [
            { id: "milestone", routeId: "route-1", kind: "milestone", label: "Pilot accepted", duePeriod: 2, dependencies: [], traceability: { outcomeContractId: "outcome", riskIds: [], evidenceIds: [], maintenanceIds: [], stopLossIds: [] } },
            { id: "test", routeId: "route-1", kind: "task", label: "Run reversible test", duePeriod: 1, dependencies: [], traceability: { outcomeContractId: "outcome", milestoneId: "milestone", riskIds: ["risk"], evidenceIds: ["proof"], maintenanceIds: ["maintain"], stopLossIds: ["stop"] } },
            { id: "deliver", routeId: "route-1", kind: "task", label: "Deliver pilot", duePeriod: 2, dependencies: ["test"], traceability: { outcomeContractId: "outcome", milestoneId: "milestone", riskIds: ["risk"], evidenceIds: ["proof"], maintenanceIds: ["maintain"], stopLossIds: ["stop"] } },
            { id: "risk", routeId: "route-1", kind: "risk", label: "Capacity risk", dependencies: [], traceability: { outcomeContractId: "outcome", riskIds: ["risk"], evidenceIds: [], maintenanceIds: [], stopLossIds: [] } },
            { id: "proof", routeId: "route-1", kind: "evidence", label: "Signed acceptance", dependencies: [], traceability: { outcomeContractId: "outcome", riskIds: [], evidenceIds: ["proof"], maintenanceIds: [], stopLossIds: [] } },
            { id: "maintain", routeId: "route-1", kind: "maintenance", label: "Maintain delivery", dependencies: ["deliver"], traceability: { outcomeContractId: "outcome", milestoneId: "milestone", riskIds: [], evidenceIds: [], maintenanceIds: [], stopLossIds: [] } },
            { id: "stop", routeId: "route-1", kind: "stop_loss", label: "Stop on overload", dependencies: [], traceability: { outcomeContractId: "outcome", riskIds: [], evidenceIds: [], maintenanceIds: [], stopLossIds: ["stop"] } }
          ],
          hardConstraintFailures: [], softConstraintResults: [], measures: {}, robustness: "moderate"
        }],
        comparison: { decisionRule: "max_net_utility", recommendedRouteId: "route-1", recommendationStatus: "stable", feasibleRouteIds: ["route-1"], sensitivityWinners: ["route-1"], reversalConditions: [] }, diagnostics: []
      } }
    }]
  } as unknown as PlanningWorld;
}

afterEach(cleanup);

describe("dependency inspector", () => {
  it("shows ordered prerequisites, schedule periods, and named traces", () => {
    render(<DependencyInspector world={worldWithRoutePlan()} />);
    expect(screen.getByRole("heading", { name: "How the approved work hangs together" })).toBeInTheDocument();
    expect(screen.getByText("← Run reversible test")).toBeInTheDocument();
    expect(screen.getByText("Week 2")).toBeInTheDocument();
    expect(screen.getByText("2 dependency links")).toBeInTheDocument();
    expect(screen.getByText("Supporting graph nodes (4)")).toBeInTheDocument();
  });

  it("explains the empty state instead of inventing a graph", () => {
    const world = worldWithRoutePlan();
    world.computationRuns = [];
    render(<DependencyInspector world={world} />);
    expect(screen.getByRole("heading", { name: "No approved route graph yet" })).toBeInTheDocument();
    expect(screen.getByText("Build and approve a route plan first.")).toBeInTheDocument();
  });
});
