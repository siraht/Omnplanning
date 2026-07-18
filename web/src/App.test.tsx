// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, RoutePlanner } from "./App";
import type { PlanningWorld } from "./types";

describe("Omnplanning browser workspace", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            api: "ok",
            engine: { protocolVersion: "1.0.0" },
            omndiction: { capabilities: [{ id: "financial_runway", status: "available" }] }
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("opens with a labeled goal workflow and truthful local status", async () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: /turn a consequential goal/i })).toBeInTheDocument();
    expect(screen.getByLabelText("Your goal")).toBeRequired();
    expect(screen.getByLabelText("Planning lens")).toHaveValue("business_launch");
    await waitFor(() => expect(screen.getByText("Local runtime ready")).toBeInTheDocument());
  });

  it("does not claim that a workspace exists when no local case is saved", () => {
    render(<App />);
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /begin planning/i })).toBeDisabled();
  });

  it("offers optional interview refinements before compilation review", async () => {
    localStorage.setItem("omnplanning.caseId", "case-optional");
    localStorage.setItem("omnplanning.interviewId", "interview-optional");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        const body = url.includes("/api/interviews/")
          ? {
              interviewId: "interview-optional",
              caseId: "case-optional",
              mode: "adaptive",
              status: "ready",
              optionalQuestions: [
                {
                  id: "utility_priorities",
                  prompt: "Besides achieving the outcome, which tradeoffs matter most?",
                  why: "Route recommendations require user-confirmed values.",
                  affectedFields: ["utilityPreferences"],
                  answerType: "list",
                  requiredForCompile: false,
                  examples: ["Preserve cash"]
                }
              ]
            }
          : { api: "ok", omndiction: { capabilities: [] } };
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      })
    );
    render(<App />);
    expect(await screen.findByRole("heading", { name: /which tradeoffs matter most/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /review without optional details/i })).toBeInTheDocument();
  });

  it("previews and explicitly approves the exact route worksheet", async () => {
    const world = {
      case: {
        id: "case-route-plan",
        userGoal: "Choose a route",
        status: "draft",
        horizon: { label: "Six weeks", startsAt: "2026-07-01T00:00:00Z", endsAt: "2026-08-12T00:00:00Z" },
        domainTags: ["decision_evaluation"]
      },
      outcome: {
        targetOutcome: "Choose a route",
        successCriteria: ["Decision recorded"],
        minimumAcceptableResult: "One bounded route",
        resolutionRule: "Resolve from an accepted decision record"
      },
      currentReality: { baselineState: "Two routes exist", resources: [], constraints: [], knownFacts: [], unknowns: [] },
      routes: ["a", "b"].map((id) => ({
        id: `route-${id}`,
        pathNarrative: `Route ${id}`,
        interventionPolicy: `Policy ${id.toUpperCase()}`,
        outcomeProbabilityAssessment: {
          eventDefinition: "Bounded result",
          valueMode: "unquantified" as const,
          qualitativeStatus: "insufficient_history",
          uncertaintyStatus: "unknown",
          semantics: "route_outcome_under_policy",
          assumptionSet: ["Unquantified"],
          evidenceBasis: [],
          calibrationScope: { status: "insufficient_history" }
        },
        leadingIndicators: [],
        decisionTriggers: [],
        utility: { expectedUtility: 0, terms: [] }
      })),
      tasks: [], evidence: [], decisions: [], reinterviewQueue: [],
      monitoring: { tripwires: [], stopLosses: [], reinterviewCadence: "weekly" },
      planVersions: []
    } as unknown as PlanningWorld;
    const calls: Array<Record<string, unknown>> = [];
    let latestResult: Record<string, unknown> | undefined;
    vi.stubGlobal("fetch", vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      calls.push(body);
      const routePlanning = body.routePlanning as Record<string, unknown>;
      const requestedRoutes = routePlanning.routes as Array<{ routeId: string; workItems: Array<{ id: string; label: string }> }>;
      const result = {
        contractVersion: "1.0",
        requestHash: "abcdef1234567890",
        requestSnapshot: routePlanning,
        semantics: "constraint-first route comparison; measures are utility/loss quantities, never probabilities",
        preferenceContract: { confirmed: true, terms: [], riskAversion: 0.2 },
        plans: requestedRoutes.map((route, index) => ({
          routeId: route.routeId,
          feasibility: "feasible",
          schedule: {
            schedulingDirection: "backward",
            scheduledTasks: [{ taskId: route.workItems[0].id, startPeriod: index + 1, endPeriod: index + 1, durationPeriods: 1 }],
            unscheduledTasks: [], diagnostics: []
          },
          nodes: route.workItems,
          hardConstraintFailures: [], softConstraintResults: [], robustness: "moderate",
          measures: Object.fromEntries(["net_utility", "regret", "robust_utility"].map((kind) => [kind, {
            kind, value: kind === "regret" ? 5 : 60 - index * 10, unit: "utility_points",
            direction: kind === "regret" ? "minimize" : "maximize", semantics: `${kind}; not a probability`
          }]))
        })),
        comparison: {
          decisionRule: "max_net_utility", recommendedRouteId: "route-a", recommendationStatus: "stable",
          feasibleRouteIds: ["route-a", "route-b"], sensitivityWinners: ["route-a"], reversalConditions: []
        },
        diagnostics: []
      };
      latestResult = result;
      return new Response(JSON.stringify({
        caseId: world.case.id,
        committed: body.approve === true,
        proposedChangesRequireApproval: true,
        routePlanning: result
      }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const refresh = vi.fn(async () => undefined);
    render(<RoutePlanner world={world} refresh={refresh} />);

    fireEvent.change(screen.getByLabelText("Planning weeks"), { target: { value: "9" } });
    fireEvent.change(screen.getByLabelText("Focus hours / week"), { target: { value: "7" } });
    fireEvent.change(screen.getByLabelText(/Unavailable weeks/i), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText("Decision rule"), { target: { value: "minimax_regret" } });
    fireEvent.change(screen.getByLabelText("Outcome-value weight"), { target: { value: "70" } });
    fireEvent.click(screen.getByLabelText(/I reviewed these planning assumptions/i));
    fireEvent.click(screen.getByRole("button", { name: /preview route plan/i }));
    expect(await screen.findByText(/constraint-first route comparison/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /approve route plan/i })).toBeInTheDocument();
    expect(calls[0]).toMatchObject({ approve: false, routePlanning: { preferences: { confirmed: true } } });

    fireEvent.click(screen.getByRole("button", { name: /approve route plan/i }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(calls[1]).toMatchObject({ approve: true, routePlanning: calls[0].routePlanning });

    cleanup();
    const persistedWorld = {
      ...world,
      computationRuns: [{
        id: "route-run",
        methodUsed: "omnplanning:backwards_route_planner",
        outputs: { routePlanning: latestResult }
      }]
    } as unknown as PlanningWorld;
    render(<RoutePlanner world={persistedWorld} refresh={refresh} />);
    expect(screen.getByLabelText("Planning weeks")).toHaveValue(9);
    expect(screen.getByLabelText("Focus hours / week")).toHaveValue(7);
    expect(screen.getByLabelText(/Unavailable weeks/i)).toHaveValue("4");
    expect(screen.getByLabelText("Decision rule")).toHaveValue("minimax_regret");
    expect(screen.getByLabelText("Outcome-value weight")).toHaveValue(70);
    expect(screen.getByText(/Loaded the assumptions from the last approved route plan/i)).toBeInTheDocument();
  });
});
