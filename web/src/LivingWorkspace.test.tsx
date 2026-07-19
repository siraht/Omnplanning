// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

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

  it("requires accepted evidence coverage for every project completion requirement", async () => {
    const world = worldFixture();
    world.tasks = [{
      id: "project:site:task:publish", label: "Publish the site", status: "known",
      completionContract: {
        deliverable: "Accepted production site", requiredEvidence: ["Accessibility report", "Client acceptance"],
        projectId: "site", sourceTaskId: "publish", approvedPreviewHash: "preview-hash"
      },
      execution: { status: "in_progress", updatedAt: "2026-07-18T00:00:00.000Z", rationale: "Deployment started.", completionEvidenceIds: [] }
    }];
    world.evidence = [
      { id: "a11y", observation: "Accessibility audit has no critical findings.", reviewStatus: "no_change" },
      { id: "acceptance", observation: "Client signed production acceptance.", reviewStatus: "applied" }
    ];
    let submitted: any;
    vi.stubGlobal("fetch", vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      submitted = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ committed: true }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const refresh = vi.fn(async () => undefined);
    render(<LivingWorkspace world={world} refresh={refresh} />);
    expect(screen.getByText("Deliverable · Accepted production site")).toBeInTheDocument();
    const complete = screen.getByRole("button", { name: "Complete with evidence" });
    expect(complete).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Evidence for Accessibility report"), { target: { value: "a11y" } });
    expect(complete).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Evidence for Client acceptance"), { target: { value: "acceptance" } });
    fireEvent.change(screen.getByLabelText("Transition rationale"), { target: { value: "Every declared proof item was reviewed." } });
    expect(complete).toBeEnabled();
    fireEvent.click(complete);
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(submitted).toMatchObject({
      status: "completed",
      completionEvidenceIds: ["a11y", "acceptance"],
      completionEvidenceClaims: [
        { requirement: "Accessibility report", evidenceId: "a11y" },
        { requirement: "Client acceptance", evidenceId: "acceptance" }
      ]
    });
  });

  it("shows unfinished graph prerequisites and disables premature starts", () => {
    const world = worldFixture();
    world.tasks = [
      { id: "research", label: "Research the constraint", status: "known", execution: { status: "in_progress", updatedAt: "2026-07-18T00:00:00.000Z", rationale: "Researching.", completionEvidenceIds: [] } },
      { id: "build", label: "Build the solution", status: "known", execution: { status: "queued", updatedAt: "2026-07-18T00:00:00.000Z", rationale: "Waiting.", completionEvidenceIds: [] } }
    ];
    world.graph = {
      nodes: world.tasks.map((task) => ({ id: task.id, type: "task", label: task.label, execution: task.execution })),
      edges: [{ fromNodeId: "research", toNodeId: "build", type: "enables" }]
    };
    render(<LivingWorkspace world={world} refresh={vi.fn(async () => undefined)} />);
    const buildCard = screen.getByText("Build the solution").closest("article")!;
    expect(within(buildCard).getByRole("note")).toHaveTextContent("Research the constraint · in progress");
    expect(within(buildCard).getByRole("button", { name: "Start task" })).toBeDisabled();
  });

  it("resolves a pending external gate through exact accepted evidence mapping", async () => {
    const world = worldFixture();
    world.tasks = [{
      id: "project:site:task:approve", label: "Obtain launch approval", status: "known",
      execution: { status: "blocked", updatedAt: "2026-07-18T00:00:00.000Z", rationale: "Client approval is pending.", completionEvidenceIds: [] },
      activationGates: [{
        id: "approval:approve", kind: "approval", owner: "client", criterion: "Launch accepted",
        requiredEvidence: ["Signed launch approval"], status: "pending"
      }]
    }];
    world.evidence = [{ id: "signed", observation: "Client signed launch approval.", reviewStatus: "no_change" }];
    let path = "";
    let submitted: any;
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      path = String(input);
      submitted = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ committed: true }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const refresh = vi.fn(async () => undefined);
    render(<LivingWorkspace world={world} refresh={refresh} />);
    expect(screen.getByRole("button", { name: "Resume task" })).toBeDisabled();
    const resolve = screen.getByRole("button", { name: "Resolve gate with evidence" });
    expect(resolve).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Evidence for Signed launch approval"), { target: { value: "signed" } });
    fireEvent.change(screen.getByLabelText("Gate resolution rationale"), { target: { value: "The signed approval was reviewed." } });
    expect(resolve).toBeEnabled();
    fireEvent.click(resolve);
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(path).toBe("/api/tasks/project%3Asite%3Atask%3Aapprove/gates/approval%3Aapprove/resolve");
    expect(submitted).toMatchObject({
      caseId: "case-1",
      rationale: "The signed approval was reviewed.",
      evidenceClaims: [{ requirement: "Signed launch approval", evidenceId: "signed" }]
    });
  });
});
