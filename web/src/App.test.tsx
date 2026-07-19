// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, EvidenceView, RoutePlanner } from "./App";
import type { EvidenceProposal, PlanningWorld } from "./types";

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
    expect(screen.getByLabelText("Interview depth")).toHaveValue("deep");
    await waitFor(() => expect(screen.getByText("Local runtime ready")).toBeInTheDocument());
  });

  it("opens and closes the project route atlas from one unambiguous global control", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Project route lab" }));
    expect(await screen.findByRole("heading", { name: /Inspect the work/ })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Return to planner" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Return to planner" }));
    expect(screen.getByRole("heading", { name: /Turn a consequential goal/ })).toBeInTheDocument();
  });

  it("starts deep fieldwork explicitly and renders its full progress contract", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
      if (body) bodies.push(body);
      const responseBody = url === "/api/health"
        ? { api: "ok", omndiction: { capabilities: [] } }
        : url === "/api/cases" && init?.method === "POST"
          ? { caseId: "case-deep" }
          : url === "/api/interview/start"
            ? {
                interviewId: "interview-deep", caseId: "case-deep", mode: "deep", status: "active",
                progress: { answered: 0, required: 24, total: 24 },
                question: { id: "safety_domains", prompt: "Does this plan involve any sensitive domains?", why: "Set boundaries.", affectedFields: ["domainSafetyProfile"], answerType: "safety_flags", requiredForCompile: true, examples: ["financial"] }
              }
            : url === "/api/interview/interview-deep/mode"
              ? {
                  interviewId: "interview-deep", caseId: "case-deep", mode: "adaptive", status: "active",
                  progress: { answered: 0, required: 9, total: 24 },
                  question: { id: "safety_domains", prompt: "Does this plan involve any sensitive domains?", why: "Set boundaries.", affectedFields: ["domainSafetyProfile"], answerType: "safety_flags", requiredForCompile: true, examples: ["financial"] }
                }
              : { cases: [] };
      return new Response(JSON.stringify(responseBody), { status: url === "/api/cases" && init?.method === "POST" ? 201 : 200, headers: { "content-type": "application/json" } });
    }));
    render(<App />);
    fireEvent.change(screen.getByLabelText("Your goal"), { target: { value: "Build a deeply specified plan" } });
    fireEvent.click(screen.getByRole("button", { name: /begin planning/i }));
    expect(await screen.findByText("Deep planning fieldwork")).toBeInTheDocument();
    expect(screen.getByText("/24")).toBeInTheDocument();
    expect(screen.getByLabelText("Interview mode")).toHaveValue("deep");
    fireEvent.change(screen.getByLabelText("Interview mode"), { target: { value: "adaptive" } });
    await waitFor(() => expect(screen.getByLabelText("Interview mode")).toHaveValue("adaptive"));
    expect(bodies).toEqual(expect.arrayContaining([{ goal: "Build a deeply specified plan", template: "business_launch" }, { caseId: "case-deep", mode: "deep" }]));
    expect(bodies).toEqual(expect.arrayContaining([{ caseId: "case-deep", mode: "adaptive" }]));
  });

  it("revises a recorded answer in place without restarting the interview", async () => {
    localStorage.setItem("omnplanning.caseId", "case-revision");
    localStorage.setItem("omnplanning.interviewId", "interview-revision");
    const bodies: Array<Record<string, unknown>> = [];
    const safetyQuestion = { id: "safety_domains", prompt: "Does this plan involve any sensitive domains?", why: "Set boundaries.", affectedFields: ["domainSafetyProfile"], answerType: "safety_flags", requiredForCompile: true, examples: ["financial"] };
    const nextQuestion = { id: "success_criteria", prompt: "What observable facts would prove the outcome was achieved?", why: "Make success observable.", affectedFields: ["outcome.successCriteria"], answerType: "list", requiredForCompile: true, examples: ["One result"] };
    const state = { interviewId: "interview-revision", caseId: "case-revision", mode: "deep", status: "active", progress: { answered: 1, required: 24, total: 24 }, answers: { safety_domains: ["financial"] }, answeredQuestions: [safetyQuestion], question: nextQuestion };
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (init?.body) bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      const body = url === "/api/health" ? { api: "ok", omndiction: { capabilities: [] } } : state;
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }));
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: `Revise ${safetyQuestion.prompt}` }));
    expect(screen.getByRole("checkbox", { name: "financial" })).toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "employment" }));
    fireEvent.click(screen.getByRole("button", { name: /Save answer revision/ }));
    await waitFor(() => expect(bodies).toEqual(expect.arrayContaining([{ interviewId: "interview-revision", questionId: "safety_domains", answer: ["financial", "employment"] }])));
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

  it("returns from compilation review to revise recorded answers before approval", async () => {
    localStorage.setItem("omnplanning.caseId", "case-review-revision");
    localStorage.setItem("omnplanning.interviewId", "interview-review-revision");
    const question = {
      id: "success_criteria",
      prompt: "What observable facts would prove the outcome was achieved?",
      why: "Make success observable.",
      affectedFields: ["outcome.successCriteria"],
      answerType: "list",
      requiredForCompile: true,
      examples: ["All balances are zero"]
    };
    const state = {
      interviewId: "interview-review-revision",
      caseId: "case-review-revision",
      mode: "adaptive",
      status: "ready",
      progress: { answered: 9, required: 9, total: 11 },
      answers: { success_criteria: ["All balances are zero", "Cash buffer is preserved"] },
      answeredQuestions: [question],
      optionalQuestions: []
    };
    const preview = {
      preview: { outcome: { targetOutcome: "Pay off debt safely" } },
      proposedChanges: {
        targetOutcome: "Pay off debt safely",
        minimumAcceptableResult: "Pay off high-interest debt",
        successCriteria: state.answers.success_criteria,
        horizon: { endsAt: "2027-07-18T00:00:00.000Z" },
        constraints: ["Preserve the cash buffer"],
        resources: ["Monthly debt budget"],
        routePolicies: ["Highest-APR avalanche", "Smallest-balance snowball"],
        remainingQuestions: []
      }
    };
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
      if (body) bodies.push(body);
      const responseBody = url === "/api/health"
        ? { api: "ok", omndiction: { capabilities: [] } }
        : url.includes("/api/interviews/")
          ? state
          : url === "/api/interview/answer"
            ? { ...state, answers: { success_criteria: body?.answer } }
            : url === "/api/compile"
              ? preview
              : {};
      return new Response(JSON.stringify(responseBody), { status: 200, headers: { "content-type": "application/json" } });
    }));

    render(<App />);
    expect(await screen.findByRole("button", { name: /revise recorded answers/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /revise recorded answers/i }));
    const answer = await screen.findByRole("textbox", { name: question.prompt });
    expect(answer).toHaveValue("All balances are zero\nCash buffer is preserved");
    fireEvent.change(answer, { target: { value: "All balances are zero\nCash buffer remains above $2,000" } });
    fireEvent.click(screen.getByRole("button", { name: /save answer revision/i }));
    await waitFor(() => expect(bodies).toEqual(expect.arrayContaining([{
      interviewId: "interview-review-revision",
      questionId: "success_criteria",
      answer: ["All balances are zero", "Cash buffer remains above $2,000"]
    }])));
    expect(await screen.findByRole("button", { name: /revise recorded answers/i })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Target outcome"), { target: { value: "Pay off debt safely while preserving $2,000" } });
    fireEvent.click(screen.getByRole("button", { name: /approve this plan/i }));
    await waitFor(() => expect(bodies).toEqual(expect.arrayContaining([{
      interviewId: "interview-review-revision",
      targetOutcome: "Pay off debt safely while preserving $2,000",
      approve: true
    }])));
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
    let budgetMode = false;
    vi.stubGlobal("fetch", vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      calls.push(body);
      const routePlanning = body.routePlanning as Record<string, unknown>;
      const requestedRoutes = routePlanning.routes as Array<{ routeId: string; workItems: Array<{ id: string; label: string }> }>;
      const result = {
        contractVersion: "1.0",
        baseVersionId: "version-base",
        baseSnapshotHash: "snapshot-hash-base",
        requestHash: "abcdef1234567890",
        previewHash: "preview-hash-abcdef1234567890",
        requestSnapshot: routePlanning,
        semantics: "constraint-first route comparison; measures are utility/loss quantities, never probabilities",
        preferenceContract: { confirmed: true, terms: [], riskAversion: 0.2 },
        plans: requestedRoutes.map((route, index) => ({
          routeId: route.routeId,
          feasibility: budgetMode ? "budget_exhausted" : "feasible",
          schedule: {
            status: budgetMode ? "budget_exhausted" : "feasible",
            schedulingDirection: "backward",
            search: { algorithm: "bounded_start_time_backtracking", guarantee: budgetMode ? "no_feasibility_claim" : "feasible_witness", expandedStates: budgetMode ? 1 : 4, maxExpandedStates: budgetMode ? 1 : 100_000 },
            scheduledTasks: budgetMode ? [] : [{ taskId: route.workItems[0].id, startPeriod: index + 1, endPeriod: index + 1, durationPeriods: 1 }],
            unscheduledTasks: [], diagnostics: []
          },
          nodes: route.workItems,
          hardConstraintFailures: budgetMode ? ["Schedule feasibility is unresolved; this is not an infeasibility claim."] : [], softConstraintResults: [], robustness: "moderate",
          measures: Object.fromEntries(["net_utility", "regret", "robust_utility"].map((kind) => [kind, {
            kind, value: kind === "regret" ? 5 : 60 - index * 10, unit: "utility_points",
            direction: kind === "regret" ? "minimize" : "maximize", semantics: `${kind}; not a probability`
          }]))
        })),
        comparison: {
          decisionRule: "max_net_utility", recommendedRouteId: budgetMode ? undefined : "route-a", recommendationStatus: budgetMode ? "schedule_budget_exhausted" : "stable",
          feasibleRouteIds: budgetMode ? [] : ["route-a", "route-b"], sensitivityWinners: budgetMode ? [] : ["route-a"], reversalConditions: []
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
    expect(screen.getAllByText(/schedule search · feasible witness/i)).toHaveLength(2);
    expect(screen.getByRole("button", { name: /approve route plan/i })).toBeInTheDocument();
    expect(calls[0]).toMatchObject({ approve: false, routePlanning: { preferences: { confirmed: true } } });

    fireEvent.click(screen.getByRole("button", { name: /approve route plan/i }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(calls[1]).toMatchObject({
      approve: true,
      previewHash: "preview-hash-abcdef1234567890",
      routePlanning: calls[0].routePlanning
    });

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

    cleanup();
    budgetMode = true;
    render(<RoutePlanner world={world} refresh={refresh} />);
    fireEvent.click(screen.getByLabelText(/I reviewed these planning assumptions/i));
    fireEvent.click(screen.getByRole("button", { name: /preview route plan/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not prove feasibility or infeasibility/i);
    expect(screen.queryByRole("button", { name: /approve route plan/i })).not.toBeInTheDocument();
  });

  it("supports evidence intake, typed update review, exact replanning, and bounded file preview", async () => {
    const world = {
      case: { id: "case-evidence", userGoal: "Learn from pilot evidence", status: "active", horizon: { label: "Quarter" }, domainTags: ["business_launch"] },
      routes: [{ id: "route-a", interventionPolicy: "Fixed-scope workshop" }],
      evidence: [{ id: "accepted-1", observation: "A signed pilot invoice", reviewStatus: "no_change" }],
      currentReality: { knownFacts: [], unknowns: [] },
      planVersions: [{ id: "version-base" }]
    } as unknown as PlanningWorld;
    const rule = {
      contractVersion: "1.0" as const,
      id: "rule-demand-v1",
      description: "Append reviewed demand signal.",
      assumptions: ["Calls refer to separate prospects."],
      operation: "append_unique" as const,
      target: { entityType: "route" as const, entityId: "route-a", field: "leadingIndicators" as const },
      value: "Two prospects requested the workshop"
    };
    const baseProposal = {
      caseId: world.case.id,
      sourceType: "manual_observation",
      observedAt: "2026-07-17T12:00:00.000Z",
      provenance: ["reviewed prospect notes"],
      affectedVariables: ["offer demand"],
      affectedRoutes: ["route-a"],
      reliability: "medium",
      freshness: "fresh",
      dependencyLinks: [],
      duplicateEvidenceLinks: []
    };
    const proposals = [
      {
        ...baseProposal,
        id: "proposal-pending",
        status: "review_needed",
        observation: "Two prospects requested a workshop",
        sourceRecordId: "calls-1",
        proposedUpdateRule: rule
      },
      {
        ...baseProposal,
        id: "proposal-change",
        status: "change_proposed",
        observation: "Delivery rehearsals stayed bounded",
        sourceRecordId: "rehearsal-1",
        proposedUpdateRule: rule,
        review: { rationale: "Traceable and bounded", decision: "propose_change", reviewedAt: "2026-07-17T13:00:00.000Z" },
        impactPreview: {
          contractVersion: "1.0",
          proposalId: "proposal-change",
          updateRuleId: rule.id,
          baseVersionId: "version-base",
          changes: [{
            entityType: "route", entityId: "route-a", field: "leadingIndicators",
            before: ["One buyer interview"], after: ["One buyer interview", rule.value], appendedValue: rule.value,
            semanticKind: "descriptive_plan_field", explanation: "Append descriptive signal only."
          }],
          changesPlanState: true,
          changesForecastState: false,
          changesProbabilityState: false,
          dependenceDisclosed: false,
          previewHash: "preview-hash-1234567890"
        }
      },
      {
        ...baseProposal,
        id: "proposal-applied",
        status: "applied",
        observation: "A prior update was approved",
        sourceRecordId: "prior-1",
        review: { rationale: "Approved earlier", decision: "propose_change", reviewedAt: "2026-07-16T13:00:00.000Z" },
        application: { committedVersionId: "version-applied", appliedAt: "2026-07-16T14:00:00.000Z", evidenceRecordId: "evidence-applied" }
      }
    ] as EvidenceProposal[];
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
      calls.push({ url, body });
      if (url === "/api/evidence/ingest" && body.approve !== true) {
        return new Response(JSON.stringify({ ingestionPreview: {
          contractVersion: "1.0", format: "text", fileName: "notes.txt", byteLength: 22,
          contentSha256: "content-hash", recordCount: 1,
          records: [{ sourceRecordId: "notes:1", observation: "One new field note", reliability: "unknown", affectedRoutes: [] }],
          warnings: ["Record 1 has unknown reliability."], previewHash: "ingestion-preview-hash"
        }}), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const refresh = vi.fn(async () => undefined);
    render(<EvidenceView world={world} proposals={proposals} refresh={refresh} />);

    expect(screen.getByText("Two prospects requested a workshop")).toBeInTheDocument();
    expect(screen.getByText("Forecast unchanged")).toBeInTheDocument();
    expect(screen.getByText(/Reviewed evidence history/)).toBeInTheDocument();

    const sourceIdInput = screen.getByLabelText("Unique source record ID") as HTMLInputElement;
    expect(sourceIdInput).toHaveAttribute("pattern", String.raw`[A-Za-z0-9][A-Za-z0-9_.:\-]*`);
    fireEvent.change(sourceIdInput, { target: { value: "invalid source id" } });
    expect(sourceIdInput.checkValidity()).toBe(false);

    fireEvent.change(screen.getByLabelText("What did you observe?"), { target: { value: "A third prospect requested the workshop" } });
    fireEvent.change(screen.getByLabelText("Unique source record ID"), { target: { value: "calls-3" } });
    fireEvent.click(screen.getByLabelText(/Declare a bounded descriptive update rule/i));
    fireEvent.change(screen.getByLabelText("Rule assumptions (one per line)"), { target: { value: "The prospect is distinct" } });
    fireEvent.click(screen.getByRole("button", { name: "Record proposal" }));
    await waitFor(() => expect(calls.some((call) => call.url === "/api/evidence")).toBe(true));
    expect(calls.find((call) => call.url === "/api/evidence")?.body).toMatchObject({
      evidence: { proposedUpdateRule: { contractVersion: "1.0", target: { entityType: "current_reality", field: "knownFacts" } } }
    });

    fireEvent.change(screen.getByLabelText("Review rationale"), { target: { value: "Traceable and bounded" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview update" }));
    await waitFor(() => expect(calls.some((call) => call.url.endsWith("/proposal-pending/review"))).toBe(true));
    expect(calls.find((call) => call.url.endsWith("/proposal-pending/review"))?.body).toMatchObject({ decision: "propose_change" });

    fireEvent.click(screen.getByRole("button", { name: "Approve this exact replan" }));
    await waitFor(() => expect(calls.some((call) => call.url === "/api/replan")).toBe(true));
    expect(calls.find((call) => call.url === "/api/replan")?.body).toMatchObject({
      evidenceProposalId: "proposal-change",
      approve: true,
      previewHash: "preview-hash-1234567890"
    });

    fireEvent.click(screen.getByRole("tab", { name: "Text / CSV / JSON" }));
    const file = new File(["One new field note"], "notes.txt", { type: "text/plain" });
    Object.defineProperty(file, "text", { value: vi.fn(async () => "One new field note") });
    fireEvent.change(screen.getByLabelText("Local evidence file"), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByLabelText("Source record ID prefix")).toHaveValue("notes"));
    fireEvent.click(screen.getByRole("button", { name: "Preview import" }));
    expect(await screen.findByText("notes:1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Import 1 proposal" }));
    await waitFor(() => expect(calls.filter((call) => call.url === "/api/evidence/ingest")).toHaveLength(2));
    const ingestionCalls = calls.filter((call) => call.url === "/api/evidence/ingest");
    expect(ingestionCalls[1].body).toMatchObject({ approve: true, previewHash: "ingestion-preview-hash" });
    expect((ingestionCalls[1].body.ingestion as Record<string, unknown>).defaults).toEqual(
      (ingestionCalls[0].body.ingestion as Record<string, unknown>).defaults
    );
  });
});
