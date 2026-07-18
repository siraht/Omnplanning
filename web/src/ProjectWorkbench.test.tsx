// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProjectWorkbench } from "./ProjectWorkbench";

const corpus = {
  contractVersion: "1.0",
  corpusId: "browser-project-corpus",
  projects: [{
    projectId: "website-build",
    title: "Build a complete website",
    outcome: "A verified, client-approved site is live.",
    currentState: "No site exists.",
    successCriteria: ["Production checks pass"],
    decisions: [{ id: "content", question: "How should content be delivered?", options: [{ id: "phased", label: "Phased delivery" }, { id: "complete", label: "Complete before launch" }] }],
    tasks: Array.from({ length: 10 }, (_, index) => ({ id: `task-${index + 1}`, kind: "atomic" }))
  }]
};

const analysis = {
  corpusId: corpus.corpusId,
  requestHash: "1234567890abcdef",
  committed: false,
  semantics: "bounded exhaustive project-route analysis; declared scores are not probabilities",
  summary: { projects: 1, completed: 1, infeasible: 0, budgetExhausted: 0, declaredAtomicTasks: 10, routeCombinations: 2, feasibleRoutes: 1 },
  projects: [{
    projectId: "website-build",
    title: "Build a complete website",
    status: "completed",
    diagnostics: [],
    hierarchyDepth: 2,
    declaredTaskCount: 11,
    declaredAtomicTaskCount: 10,
    routeCombinationCount: 2,
    feasibleRouteCount: 1,
    selectedRouteId: "content=phased",
    selectedRoute: {
      routeId: "content=phased",
      selections: { content: "phased" },
      feasible: true,
      infeasibilityReasons: [],
      activeAtomicTaskIds: ["task-1"],
      atomicTaskCount: 10,
      totalTaskHours: 20,
      criticalPathHours: 12,
      criticalPathTaskIds: ["task-1"],
      totalCost: 500,
      routeRisk: 20,
      evidenceStrength: 80,
      reversibility: 75,
      gates: [{ kind: "approval", taskId: "task-1", owner: "client", criterion: "Prototype accepted", status: "pending" }],
      expectedUtility: 84,
      worstStateUtility: 78,
      maximumRegret: 3
    },
    routes: [
      { routeId: "content=phased", selections: { content: "phased" }, feasible: true, infeasibilityReasons: [], activeAtomicTaskIds: ["task-1"], atomicTaskCount: 10, totalTaskHours: 20, criticalPathHours: 12, criticalPathTaskIds: ["task-1"], totalCost: 500, routeRisk: 20, evidenceStrength: 80, reversibility: 75, gates: [], expectedUtility: 84, worstStateUtility: 78, maximumRegret: 3 },
      { routeId: "content=complete", selections: { content: "complete" }, feasible: false, infeasibilityReasons: ["Cost exceeds cap"], activeAtomicTaskIds: ["task-1"], atomicTaskCount: 10, totalTaskHours: 20, criticalPathHours: 12, criticalPathTaskIds: ["task-1"], totalCost: 2500, routeRisk: 10, evidenceStrength: 90, reversibility: 60, gates: [], expectedUtility: 80, worstStateUtility: 79, maximumRegret: 5 }
    ],
    workBreakdown: [{ id: "delivery", label: "Delivery", kind: "summary", workstream: "Delivery", owner: "operator", children: [{ id: "task-1", label: "Approve the responsive prototype", kind: "atomic", workstream: "Design", owner: "designer", estimatedHours: 4, deliverable: "Approved prototype", children: [] }] }]
  }]
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("project route atlas", () => {
  it("loads a packaged corpus, enumerates routes, and exposes the selected work and gates", async () => {
    const requests: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const path = String(input);
      requests.push(path);
      const body = path.includes("/analyze") ? analysis : corpus;
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }));

    render(<ProjectWorkbench onClose={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Load 20-project field test" }));
    expect(await screen.findByText("browser-project-corpus")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Analyze every declared route/ }));

    expect(await screen.findByRole("heading", { name: "Build a complete website" })).toBeInTheDocument();
    expect(screen.getByText("Phased delivery")).toBeInTheDocument();
    expect(screen.getByText("Prototype accepted")).toBeInTheDocument();
    expect(screen.getAllByText("Approve the responsive prototype")).toHaveLength(2);
    expect(screen.getByText(/Cost exceeds cap/)).toBeInTheDocument();
    await waitFor(() => expect(requests).toEqual([
      "/api/projects/examples/twenty-projects",
      "/api/projects/analyze"
    ]));
  });
});
