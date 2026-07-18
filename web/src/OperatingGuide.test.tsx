// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OperatingGuide } from "./OperatingGuide";
import type { OperatingGuide as OperatingGuideContract, PlanningWorld } from "./types";

const route = {
  routeId: "route-1",
  label: "Run a bounded direct pilot",
  feasibility: "feasible" as const,
  decisionPosition: "recommended_by_confirmed_rule" as const,
  currentPosture: "commit" as const,
  postureReason: "The confirmed decision rule has a stable recommendation and no linked stop condition is triggered.",
  backwardsPhases: [{
    milestoneId: "milestone-1", label: "Pilot accepted", duePeriod: 6, distanceFromOutcome: 0,
    successEvidence: "A signed acceptance artifact satisfies the frozen rubric",
    workItems: [{
      id: "task-1", label: "Run the bounded pilot", kind: "task" as const, status: "queued" as const,
      startPeriod: 5, endPeriod: 5, duePeriod: 6, dependencies: [], resourceRequirements: { focus: 8 },
      riskIds: ["risk-1"], evidenceIds: ["evidence-1"], maintenanceIds: ["maintain-1"], stopLossIds: ["stop-1"]
    }]
  }],
  commitmentLadder: [
    { posture: "probe" as const, available: true, active: false, action: "Resolve evidence.", gate: "Review the artifact.", sourceIds: ["evidence-1"] },
    { posture: "hedge" as const, available: true, active: false, action: "Preserve the option.", gate: "Approve a new comparison.", sourceIds: ["task-1"] },
    { posture: "commit" as const, available: true, active: true, action: "Execute in dependency order.", gate: "No stop-loss is triggered.", sourceIds: ["task-1"] },
    { posture: "maintain" as const, available: true, active: false, action: "Maintain the result.", gate: "Review weekly.", sourceIds: ["maintain-1"] },
    { posture: "exit" as const, available: true, active: false, action: "Pause and replan.", gate: "Capacity is breached twice.", sourceIds: ["stop-1"] }
  ],
  evidenceGates: [{ id: "evidence-1", label: "Pilot acceptance evidence", resolutionRule: "Review against the frozen rubric", supportedWorkItemIds: ["task-1"] }],
  risks: [{ id: "risk-1", label: "Capacity overload", mitigation: "Keep scope bounded", threatenedWorkItemIds: ["task-1"] }],
  stopConditions: [{ id: "stop-1", label: "Stop on overload", trigger: "Capacity is breached twice", affectedWorkItemIds: ["task-1"], monitoringStatus: "watching" as const }],
  monitoringChecks: [{ id: "check-1", kind: "tripwire" as const, label: "Weekly load", condition: "Load exceeds the cap", status: "watching" as const, taskIds: ["task-1"], evidenceIds: [] }],
  hardConstraintFailures: []
};

const guide: OperatingGuideContract = {
  contractVersion: "1.0",
  caseId: "case-1",
  goal: "Ship a bounded pilot",
  generatedAt: "2026-07-17T12:00:00.000Z",
  source: { computationRunId: "run-1", requestHash: "1234567890abcdef1234567890abcdef", worldVersionId: "version-1" },
  semantics: "approved deterministic operating view; contains no inferred outcome probabilities",
  periodLabel: "week",
  decision: { rule: "max_net_utility", recommendationStatus: "stable", recommendedRouteId: "route-1", sensitivityWinners: ["route-1"] },
  routes: [route, { ...route, routeId: "route-2", label: "Run a partner pilot", decisionPosition: "feasible_alternative", currentPosture: "hedge", postureReason: "Preserve the feasible alternative." }]
};

const world = {
  case: { id: "case-1", userGoal: "Ship a bounded pilot", status: "active", domainTags: [], horizon: { label: "Six weeks" } },
  planVersions: [{ id: "version-1", createdAt: "2026-07-17T12:00:00.000Z", trigger: "approved_replan", changeSummary: "Approved route plan", tags: [] }],
  computationRuns: [{ id: "run-1", methodUsed: "omnplanning:backwards_route_planner", outputs: {} }]
} as unknown as PlanningWorld;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("operating guide browser", () => {
  it("renders the approved posture, backwards phases, playbook, route switch, and exports", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(guide), { status: 200, headers: { "content-type": "application/json" } })));
    render(<OperatingGuide world={world} />);

    expect(screen.getByText("Building the operating view…")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Operate from the plan without losing why" })).toBeInTheDocument();
    expect(screen.getByText("Current", { selector: "em" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Pilot accepted" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Pilot acceptance evidence" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Guide .md" })).toHaveAttribute("href", "/api/cases/case-1/exports/operating-guide.md");
    expect(screen.getByRole("link", { name: "Graph .mmd" })).toHaveAttribute("href", "/api/cases/case-1/exports/graph.mmd");
    expect(screen.getByRole("link", { name: "Calendar .ics" })).toHaveAttribute("href", "/api/cases/case-1/exports/calendar.ics");

    fireEvent.click(screen.getByRole("button", { name: /Run a partner pilot/ }));
    expect(screen.getByText("Preserve the feasible alternative.")).toBeInTheDocument();
  });

  it("turns a missing approved plan into an actionable empty state", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    render(<OperatingGuide world={{ ...world, computationRuns: [] }} />);
    expect(await screen.findByText("No approved operating guide yet.")).toBeInTheDocument();
    expect(screen.getByText("Approve a backwards route plan before opening the operating guide.")).toBeInTheDocument();
    expect(screen.getByText(/Open Plan routes/)).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });
});
