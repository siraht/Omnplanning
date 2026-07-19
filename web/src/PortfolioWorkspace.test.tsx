// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PortfolioWorkspace } from "./PortfolioWorkspace";
import type { PlanningWorld } from "./types";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function world(id: string, goal: string, routeId: string): PlanningWorld {
  return {
    case: { id, userGoal: goal, horizon: { label: "12 weeks" }, domainTags: ["test"], status: "active" },
    routes: [{
      id: routeId,
      pathNarrative: `Route for ${goal}`,
      interventionPolicy: `Execute ${goal}`,
      utility: { expectedUtility: 70, terms: [] },
      outcomeProbabilityAssessment: { eventDefinition: goal, valueMode: "unquantified", uncertaintyStatus: "wide", semantics: "route_outcome_under_policy", assumptionSet: [], evidenceBasis: [], calibrationScope: { status: "insufficient_history" } },
      leadingIndicators: [], decisionTriggers: []
    }],
    tasks: [{ id: `task-${id}`, label: `Start ${goal}`, status: "known", layer: "operational", type: "task" }]
  } as unknown as PlanningWorld;
}

const first = world("case-a", "Protect financial runway", "route-a");
const second = world("case-b", "Build acquisition skill", "route-b");
const summaries = [
  { id: "case-a", userGoal: first.case.userGoal, status: "active", updatedAt: "2026-07-18T00:00:00.000Z", horizon: { label: "12 weeks" }, versionCount: 1 },
  { id: "case-b", userGoal: second.case.userGoal, status: "active", updatedAt: "2026-07-18T00:00:00.000Z", horizon: { label: "12 weeks" }, versionCount: 1 }
];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("portfolio workspace", () => {
  it("authors real case routes, previews the complete tree, and explicitly approves the exact focus set", async () => {
    const requests: Array<{ url: string; body?: any }> = [];
    const preview = {
      portfolioId: "portfolio-2026-07-18", committed: false, previewHash: "preview-hash", approvalBoundary: "Approval binds exact snapshots.",
      request: {} as any,
      analysis: {
        status: "completed", semantics: "declared utilities; no value is a probability", diagnostics: ["Enumerated all 2 focus sets."],
        combinationCountExact: "2", feasibleCount: 2,
        selected: { selectionId: "selected", selections: { "case-a": "route-a", "case-b": "route-b" }, feasible: true, infeasibilityReasons: [], expectedUtility: 140, worstStateUtility: 115, maximumRegret: 0, peakResourceUtilization: .5, reinforcementUtility: 0 },
        selections: [], paretoSelectionIds: ["selected"], reversalConditions: ["focus-time has slack"], opportunityCosts: []
      }
    };
    const inspection = {
      status: "approved",
      stored: { id: "portfolio-2026-07-18", request: { name: "My active focus portfolio", outcome: "Shared outcome" }, currentVersionId: "version-1", updatedAt: "2026-07-18T00:00:00.000Z" },
      approvedVersion: { id: "version-1", createdAt: "2026-07-18T00:00:00.000Z", changeSummary: "Approved", request: {}, analysis: preview.analysis },
      changedCases: [], focusSet: preview.analysis.selected.selections,
      calendar: [{ caseId: "case-a", caseLabel: first.case.userGoal, routeId: "route-a", routeLabel: "Execute runway", resourceId: "focus-time", period: 1, demand: 2 }],
      nextActions: [{ caseId: "case-a", caseLabel: first.case.userGoal, taskId: "task-case-a", title: "Start runway", executionStatus: "queued" }]
    };
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      requests.push({ url, body });
      if (url === "/api/cases") return json({ cases: summaries });
      if (url === "/api/portfolios" && !init?.method) return json({ portfolios: [] });
      if (url === "/api/cases/case-a") return json({ world: first });
      if (url === "/api/cases/case-b") return json({ world: second });
      if (url === "/api/portfolios/drafts") {
        preview.request = body.request;
        return json({ committed: true, portfolio: { status: "draft" }, preview }, 201);
      }
      if (url.endsWith("/approve")) {
        inspection.stored.request = body.request;
        Object.assign(inspection, {
          governance: body.request.program,
          goals: body.request.goals,
          timeline: [{ caseId: "case-a", caseLabel: first.case.userGoal, routeId: "route-a", routeLabel: "Execute runway", startPeriod: 1, endPeriod: 8, deadlinePeriod: 8, startsAfter: [] }],
          versionHistory: [{ id: "version-1", parentVersionId: null, createdAt: "2026-07-18T00:00:00.000Z", changeSummary: "Approved", requestHash: "request", analysisHash: "analysis", selections: preview.analysis.selected.selections }]
        });
        return json({ committed: true, inspection });
      }
      return json({ portfolios: [] });
    }));

    render(<PortfolioWorkspace />);
    const include = await screen.findAllByRole("checkbox", { name: "Include" });
    fireEvent.click(include[0]); fireEvent.click(include[1]);
    fireEvent.click(screen.getByRole("button", { name: "Add condition" }));
    fireEvent.change(screen.getByLabelText("Condition"), { target: { value: "Calendar blocks are protected" } });
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "secured" } });
    fireEvent.change(screen.getByLabelText("Why this condition matters"), { target: { value: "The declared capacity depends on it." } });
    fireEvent.click(screen.getByRole("button", { name: "Add goal" }));
    fireEvent.change(screen.getByLabelText("Goal"), { target: { value: "Build a durable operating system" } });
    fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "outcome" } });
    fireEvent.change(screen.getByLabelText("Condition IDs · comma separated"), { target: { value: "condition-1" } });
    fireEvent.change(screen.getByLabelText("Total budget"), { target: { value: "1000" } });
    fireEvent.click(screen.getAllByRole("checkbox", { name: "Required floor" })[0]);
    fireEvent.click(screen.getByRole("checkbox", { name: /I reviewed every declared value/ }));
    const submit = screen.getByRole("button", { name: "Save draft and preview every focus set" });
    const invalid = Array.from(submit.closest("form")!.querySelectorAll("input,textarea,select")).filter((element) => !(element as HTMLInputElement).checkValidity()).map((element) => element.outerHTML);
    expect(invalid).toEqual([]);
    fireEvent.click(submit);

    await waitFor(() => expect(requests.some((item) => item.url === "/api/portfolios/drafts")).toBe(true));
    expect(await screen.findByRole("heading", { name: "A jointly feasible focus set exists." })).toBeInTheDocument();
    const draftRequest = requests.find((item) => item.url === "/api/portfolios/drafts")?.body.request;
    expect(draftRequest).toMatchObject({
      cases: [
        { caseId: "case-a", required: true, routes: [{ id: "route-a", scenarioUtility: { base: 70, stress: 55 }, schedule: { startPeriod: 1, endPeriod: 8, deadlinePeriod: 8, startsAfter: [] } }] },
        { caseId: "case-b", routes: [{ id: "route-b", schedule: { startPeriod: 1, endPeriod: 8, deadlinePeriod: 8, startsAfter: [] } }] }
      ],
      resources: expect.arrayContaining([expect.objectContaining({ id: "cash", capacity: 1000 })]),
      scenarios: [{ id: "base", weight: 2 }, { id: "stress", weight: 1 }],
      program: expect.objectContaining({
        accountableOwner: "Me",
        reviewCadencePeriods: 1,
        targetPeriod: 8,
        supportingConditions: [expect.objectContaining({ id: "condition-1", label: "Calendar blocks are protected", status: "secured", requiredForApproval: true })]
      }),
      goals: [expect.objectContaining({ id: "goal-1", label: "Build a durable operating system", kind: "outcome", supportingConditionIds: ["condition-1"] })]
    });
    expect(screen.getByText(/no value is a probability/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Compare the recommendation with ranked feasible sets" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Approve this exact focus set" }));
    expect(await screen.findByText("Approved focus set")).toBeInTheDocument();
    expect(screen.getByText("Cross-case calendar")).toBeInTheDocument();
    expect(screen.getByText("Unified next actions")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Me is accountable" })).toBeInTheDocument();
    expect(screen.getByText("Calendar blocks are protected")).toBeInTheDocument();
    expect(screen.getByText("Build a durable operating system")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Route windows, deadlines, and precedence" })).toBeInTheDocument();
    await waitFor(() => expect(requests.some((item) => item.url.endsWith("/approve") && item.body.previewHash === "preview-hash")).toBe(true));
  });

  it("opens a stale saved portfolio without hiding which member case changed", async () => {
    const summary = { id: "stale-program", name: "Stale program", outcome: "Coordinate", status: "stale", memberCount: 2, currentVersionId: "version-1", updatedAt: "2026-07-18T00:00:00.000Z", changedCaseCount: 1 };
    const inspection = {
      status: "stale",
      stored: { id: summary.id, request: { portfolioId: summary.id, name: summary.name, outcome: summary.outcome }, currentVersionId: "version-1", updatedAt: summary.updatedAt },
      approvedVersion: null,
      changedCases: [{ caseId: "case-a", approvedVersionId: "old", currentVersionId: "new" }],
      focusSet: {}, calendar: [], nextActions: []
    };
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url === "/api/cases") return json({ cases: summaries });
      if (url === "/api/portfolios") return json({ portfolios: [summary] });
      if (url === "/api/cases/case-a") return json({ world: first });
      if (url === "/api/cases/case-b") return json({ world: second });
      if (url === "/api/portfolios/stale-program") return json(inspection);
      return json({});
    }));
    render(<PortfolioWorkspace />);
    fireEvent.click(await screen.findByRole("button", { name: /Stale program/ }));
    expect(await screen.findByText("Reanalysis required")).toBeInTheDocument();
    expect(screen.getByText(/case-a: old → new/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit and reanalyze" })).toBeInTheDocument();
  });
});
