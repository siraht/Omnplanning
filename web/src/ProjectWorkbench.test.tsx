// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProjectWorkbench } from "./ProjectWorkbench";
import type { PlanningWorld } from "./types";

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
    sensitivity: {
      semantics: "one-way declared-input sensitivity; not a probability or robustness proof",
      recommendationStatus: "preference_sensitive",
      runnerUp: { routeId: "content=complete", criterion: "expected_utility", selectedValue: 84, alternateValue: 80, margin: 4 },
      paretoRouteIds: ["content=phased", "content=complete"],
      selectedDominatesRouteIds: [],
      routeIdsDominatingSelected: [],
      preferenceReversals: [{ kind: "decision_weight", inputId: "cost", alternateRouteId: "content=complete", currentValue: 10, tieValue: 14, direction: "increase", relativeChange: 0.4 }],
      hardConstraintMargins: [{ constraint: "total_cost", cap: 1000, selectedValue: 500, slack: 500, slackFraction: 0.5 }],
      nearFeasibleAlternatives: [{ routeId: "content=complete", constraint: "total_cost", cap: 1000, routeValue: 1050, relaxationRequired: 50, relaxationFraction: 0.05 }],
      diagnostics: []
    },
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

    render(<ProjectWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: "Load 20 practical projects" }));
    expect(await screen.findByText("browser-project-corpus")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Analyze declared routes/ }));

    expect(await screen.findByRole("heading", { name: "Build a complete website" })).toBeInTheDocument();
    expect(screen.getByText("Phased delivery")).toBeInTheDocument();
    expect(screen.getByText("Prototype accepted")).toBeInTheDocument();
    expect(screen.getAllByText("Approve the responsive prototype")).toHaveLength(2);
    expect(screen.getByText(/Cost exceeds cap/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "What would change the route?" })).toBeInTheDocument();
    expect(screen.getByText("preference sensitive")).toBeInTheDocument();
    expect(screen.getByText(/increase from 10 to 14/)).toBeInTheDocument();
    expect(screen.getByText(/Relax total cost by 50/)).toBeInTheDocument();
    await waitFor(() => expect(requests).toEqual([
      "/api/projects/examples/twenty-projects",
      "/api/projects/analyze",
      "/api/projects/analyze"
    ]));
  });

  it("previews downstream route and critical-path changes before accepting an edited corpus", async () => {
    const paths: string[] = [];
    const revision = {
      committed: false,
      changed: true,
      baselineHash: "a".repeat(64),
      candidateHash: "b".repeat(64),
      previewHash: "c".repeat(64),
      semantics: "read-only downstream project revision impact; declared quantities are not probabilities",
      projectChanges: { addedIds: [], removedIds: [], commonIds: ["website-build"] },
      approvalBoundary: "This preview changes no project or case. Accept the exact candidate hash explicitly before replacing the analyzed project model.",
      impacts: [{
        projectId: "website-build",
        title: "Build a complete website",
        changeKind: "updated",
        comparisonScope: "all_declared_routes",
        baselineStatus: "completed",
        candidateStatus: "completed",
        selectedRoute: { before: "content=phased", after: "content=complete", changed: true },
        sourceTasks: { addedIds: [], updatedIds: ["task-1"], removedIds: [], unchangedIds: [] },
        sourceDecisions: { addedIds: [], updatedIds: [], removedIds: [], unchangedIds: ["content"] },
        routes: { addedIds: [], updatedIds: ["content=phased", "content=complete"], removedIds: [], unchangedIds: [], feasibilityChangedIds: ["content=complete"] },
        activeTasks: { addedIds: ["task-2"], removedIds: [], unchangedIds: ["task-1"] },
        criticalPath: { beforeTaskIds: ["task-1"], afterTaskIds: ["task-1", "task-2"], addedTaskIds: ["task-2"], removedTaskIds: [], beforeHours: 12, afterHours: 16, hoursDelta: 4 },
        selectedRouteMeasures: [{ measure: "total_task_hours", before: 20, after: 24, delta: 4 }],
        warnings: ["The leading route changed; inspect option, gate, capacity, and preference changes before accepting the candidate."]
      }]
    };
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const path = String(input);
      paths.push(path);
      const body = path.includes("/revisions/preview") ? revision : path.includes("/analyze") ? analysis : corpus;
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }));

    render(<ProjectWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: "Load 20 practical projects" }));
    await screen.findByText("browser-project-corpus");
    fireEvent.click(screen.getByRole("button", { name: /Analyze declared routes/ }));
    await screen.findByRole("heading", { name: "Build a complete website" });
    const candidate = structuredClone(corpus);
    candidate.projects[0].currentState = "The first prototype exists.";
    fireEvent.change(screen.getByLabelText("Project-corpus JSON"), { target: { value: JSON.stringify(candidate, null, 2) } });
    fireEvent.click(screen.getByRole("button", { name: /Analyze declared routes/ }));

    const preview = await screen.findByRole("heading", { name: "Review the downstream change before replacing the analysis" });
    const region = preview.closest("section")!;
    expect(within(region).getByText("Leading route changed")).toBeInTheDocument();
    expect(within(region).getByText("12 → 16h · +4h")).toBeInTheDocument();
    expect(within(region).getByText(/0 add · 1 edit · 0 remove/)).toBeInTheDocument();
    expect(paths.filter((path) => path.includes("/analyze"))).toHaveLength(2);
    fireEvent.click(within(region).getByRole("button", { name: "Accept exact revision and analyze" }));
    await waitFor(() => expect(paths.filter((path) => path.includes("/analyze"))).toHaveLength(4));
    expect(screen.queryByRole("heading", { name: "Review the downstream change before replacing the analysis" })).not.toBeInTheDocument();
    expect(paths.filter((path) => path.includes("/revisions/preview"))).toHaveLength(1);
  });

  it("renders longitudinal conditions, behavioral traits, supports, tensions, and recurring load", async () => {
    const lifeCorpus = structuredClone(corpus) as any;
    lifeCorpus.corpusId = "life-corpus";
    lifeCorpus.projects[0].projectId = "durable-life";
    lifeCorpus.projects[0].title = "Build a durable life direction";
    const profile = {
      horizonYears: 12,
      values: ["care", "agency", "truth"],
      antiGoals: ["Externalize unwanted care work"],
      desiredConditions: [{ id: "condition", label: "Unhurried close relationships", domain: "relationships", currentEvidence: ["Baseline"], desiredEvidence: ["Quarterly relationship evidence"], targetYear: 4 }],
      protectedConditions: [{ id: "protected", label: "Health floor", failureSignal: "Recovery falls below the declared floor", responseTaskIds: ["task-1"] }],
      identityTraits: [{ id: "trait", label: "Repair-oriented", rationale: "Repair sustains trust", behavioralEvidence: ["A repair was attempted", "Feedback was incorporated"], contradictionSignals: ["Avoidance repeats"], practiceTaskIds: ["task-1"], choiceEvidence: "Chosen in a joint annual review" }],
      supportingConditions: [{ id: "support", label: "Protected time", kind: "environmental", status: "developing", indicators: ["Time remains on the calendar"], acquisitionTaskIds: [], maintenanceTaskIds: ["task-1"] }],
      affectedPeople: [{ id: "partner", nameOrRole: "Life partner", affectedAreas: ["Shared calendar"], consentStatus: "granted", consentEvidence: ["Joint review"], obligationTaskIds: ["task-1"], reviewTrigger: "Shared time changes" }],
      lifeSeasons: [{ id: "care-season", label: "Higher care load", startsInYear: 4, endsInYear: 6, conditions: ["Less discretionary time"], resourceCapacityMultipliers: {}, cadenceOverrides: [{ taskId: "task-1", occurrencesPerYear: 4 }], transitionTriggers: ["Care demand changes"] }],
      persistentTensions: [{ id: "tension", label: "Closeness and autonomy", between: ["connection", "agency"], resolutionRule: "Preserve consent while increasing contact", reviewTaskId: "task-1" }],
      reviewSystem: { monthlyTaskIds: ["task-1"], quarterlyTaskIds: ["task-1"], annualTaskIds: ["task-1"], replanTriggers: ["A protected floor fails", "Consent changes", "A route assumption fails"] }
    };
    lifeCorpus.projects[0].lifeGoalProfile = profile;
    const lifeAnalysis = structuredClone(analysis) as any;
    lifeAnalysis.corpusId = lifeCorpus.corpusId;
    lifeAnalysis.projects[0].projectId = "durable-life";
    lifeAnalysis.projects[0].title = "Build a durable life direction";
    lifeAnalysis.projects[0].lifeGoalProfile = profile;
    Object.assign(lifeAnalysis.projects[0].selectedRoute, {
      lifecycleTaskHours: 2400,
      peakAnnualRecurringHours: 180,
      peakRecurringYear: 2,
      lifeGoalCoverage: {
        desiredConditions: { covered: 1, total: 1 }, identityTraits: { covered: 1, total: 1 },
        supportingConditions: { covered: 1, total: 1 }, protectedConditions: { covered: 1, total: 1 },
        persistentTensions: { covered: 1, total: 1 }, reviewCadences: { covered: 3, total: 3 }, affectedPeople: { covered: 1, total: 1 }
      },
      occurrenceSchedule: {
        status: "feasible",
        semantics: "declared occurrence demand against hard capacity; not an adherence forecast",
        totalOccurrences: 4,
        plannedOccurrences: 2,
        completedOccurrences: 1,
        missedOccurrences: 1,
        excusedOccurrences: 0,
        suppressedOccurrences: 8,
        taskSummaries: [{ taskId: "task-1", lifecycleStatus: "piloting", planned: 2, observed: 1, missed: 1, excused: 0, suppressed: 8, continuationRuleDeclared: true }],
        rollingLimitChecks: [{ taskId: "task-1", periods: 13, maxOccurrences: 1, maxHours: 4, observedPeakOccurrences: 1, observedPeakHours: 4, satisfied: true }],
        occurrences: [
          { id: "task-1@y1:o1", taskId: "task-1", year: 1, occurrence: 1, lifecycleStatus: "piloting", earliestPeriod: 1, deadlinePeriod: 13, durationPeriods: 1, estimatedHours: 4, disposition: "completed", evidence: ["Review record"] },
          { id: "task-1@y1:o2", taskId: "task-1", year: 1, occurrence: 2, lifecycleStatus: "piloting", earliestPeriod: 14, deadlinePeriod: 26, durationPeriods: 1, estimatedHours: 4, disposition: "missed", evidence: ["Miss recorded"] }
        ],
        diagnostics: []
      }
    });
    lifeAnalysis.projects[0].routes = Array.from({ length: 20 }, (_, index) => ({
      ...structuredClone(analysis.projects[0].routes[0]),
      routeId: `life-path-${index + 1}`
    }));

    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const body = String(input).includes("/analyze") ? lifeAnalysis : lifeCorpus;
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }));

    render(<ProjectWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: "Load 20 life directions" }));
    expect(await screen.findByText("life-corpus")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Analyze declared routes/ }));

    expect(await screen.findByRole("heading", { name: "Conditions that make the direction livable" })).toBeInTheDocument();
    expect(screen.getByText("Unhurried close relationships")).toBeInTheDocument();
    expect(screen.getByText("Repair-oriented")).toBeInTheDocument();
    expect(screen.getByText("Closeness and autonomy")).toBeInTheDocument();
    expect(screen.getByText("Externalize unwanted care work")).toBeInTheDocument();
    expect(screen.getByText("Life partner")).toBeInTheDocument();
    expect(screen.getByText("Higher care load")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Every repeated commitment has a capacity window" })).toBeInTheDocument();
    expect(screen.getByText("2 planned · 1 completed · 1 missed · 0 excused · 8 suppressed")).toBeInTheDocument();
    expect(screen.getByText("Within rolling limit")).toBeInTheDocument();
    expect(screen.getByText("2400h")).toBeInTheDocument();
    expect(screen.getAllByText("180h").length).toBeGreaterThan(0);
    expect(screen.getByText("15 of 20 matching routes")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show all 20" }));
    expect(screen.getByText("20 of 20 matching routes")).toBeInTheDocument();
  });

  it("renders legacy additive 1.0 life profiles without the newer governance arrays", async () => {
    const legacyCorpus = structuredClone(corpus) as any;
    const profile = {
      horizonYears: 8,
      values: ["care", "agency", "truth"],
      desiredConditions: [{ id: "condition", label: "Stable life", domain: "wellbeing", currentEvidence: ["Baseline"], desiredEvidence: ["Quarterly evidence"], targetYear: 4 }],
      protectedConditions: [{ id: "protected", label: "Health floor", failureSignal: "Recovery declines", responseTaskIds: ["task-1"] }],
      identityTraits: [{ id: "trait", label: "Adaptive", rationale: "Conditions change", behavioralEvidence: ["Plan revised", "Assumption retired"], contradictionSignals: ["Stale plan defended"], practiceTaskIds: ["task-1"] }],
      supportingConditions: [{ id: "support", label: "Review time", kind: "system", status: "established", indicators: ["Review held"], acquisitionTaskIds: [], maintenanceTaskIds: ["task-1"] }],
      persistentTensions: [{ id: "tension", label: "Growth and rest", between: ["growth", "recovery"], resolutionRule: "Recovery floor governs", reviewTaskId: "task-1" }],
      reviewSystem: { monthlyTaskIds: ["task-1"], quarterlyTaskIds: ["task-1"], annualTaskIds: ["task-1"], replanTriggers: ["Health changes", "Role changes", "Evidence changes"] }
    };
    legacyCorpus.projects[0].lifeGoalProfile = profile;
    const legacyAnalysis = structuredClone(analysis) as any;
    legacyAnalysis.projects[0].lifeGoalProfile = profile;
    legacyAnalysis.projects[0].selectedRoute.lifeGoalCoverage = { desiredConditions: { covered: 1, total: 1 } };
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => new Response(JSON.stringify(String(input).includes("/analyze") ? legacyAnalysis : legacyCorpus), { status: 200, headers: { "content-type": "application/json" } })));

    render(<ProjectWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: "Load 20 life directions" }));
    await screen.findByText("browser-project-corpus");
    fireEvent.click(screen.getByRole("button", { name: /Analyze declared routes/ }));
    expect(await screen.findByRole("heading", { name: "Conditions that make the direction livable" })).toBeInTheDocument();
    expect(screen.getByText("Stable life")).toBeInTheDocument();
    expect(screen.queryByText("Anti-goals")).not.toBeInTheDocument();
  });

  it("shows the selected route's hard schedule, cost composition, and peak capacity", async () => {
    const scheduledCorpus = structuredClone(corpus) as any;
    scheduledCorpus.projects[0].executionModel = {
      periods: 6,
      periodLabel: "week",
      schedulingDirection: "forward",
      resources: [{ id: "operator", label: "Operator capacity" }]
    };
    const scheduledAnalysis = structuredClone(analysis) as any;
    Object.assign(scheduledAnalysis.projects[0].selectedRoute, {
      optionFixedCost: 350,
      taskExpense: 150,
      executionSchedule: {
        status: "feasible",
        semantics: "hard-constraint schedule; not a probability or utility score",
        schedulingDirection: "forward",
        scheduledTasks: [{ taskId: "task-1", startPeriod: 2, endPeriod: 3, durationPeriods: 2, resourceRequirements: { operator: 0.6 } }],
        unscheduledTasks: [],
        resourceUtilization: Array.from({ length: 6 }, (_, index) => ({ resourceId: "operator", period: index + 1, used: index === 1 || index === 2 ? 0.6 : 0, capacity: 1, utilization: index === 1 || index === 2 ? 0.6 : 0 })),
        diagnostics: ["All hard constraints fit."]
      }
    });
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const body = String(input).includes("/analyze") ? scheduledAnalysis : scheduledCorpus;
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }));

    render(<ProjectWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: "Load 20 practical projects" }));
    expect(await screen.findByText("browser-project-corpus")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Analyze declared routes/ }));

    expect(await screen.findByRole("heading", { name: "Hard resource schedule" })).toBeInTheDocument();
    expect(screen.getByText("Period 3")).toBeInTheDocument();
    expect(screen.getByText("60% peak")).toBeInTheDocument();
    expect(screen.getByText("Operator capacity")).toBeInTheDocument();
    expect(screen.getByText("$350")).toBeInTheDocument();
    expect(screen.getByText("$150")).toBeInTheDocument();
  });

  it("previews and approves an analyzed route into the active case", async () => {
    const world = {
      case: { id: "case-1", userGoal: "Launch the agency site" }
    } as unknown as PlanningWorld;
    const preview = {
      projectId: "website-build",
      routeId: "content=phased",
      requestHash: "request-hash",
      previewHash: "preview-hash-1234567890",
      baseVersionId: "version-1234567890",
      baseSnapshotHash: "snapshot-hash",
      effects: {
        executableTasks: 10,
        blockedTasks: 1,
        decisionRecords: 1,
        dependencyEdges: 9,
        monitoringChecks: 2,
        replacesPriorProjectLayer: false,
        policyContextChanged: true,
        invalidatedRouteAssessmentIds: ["forecast-1"],
        revalidationTaskIds: ["task-9"],
        changes: [
          { entityType: "task", addedIds: ["task-1"], updatedIds: [], removedIds: [], unchangedIds: [] },
          { entityType: "decision", addedIds: ["decision-1"], updatedIds: [], removedIds: [], unchangedIds: [] },
          { entityType: "dependency", addedIds: ["edge-1"], updatedIds: [], removedIds: [], unchangedIds: [] },
          { entityType: "monitoring", addedIds: ["monitor-1", "monitor-2"], updatedIds: [], removedIds: [], unchangedIds: [] }
        ]
      }
    };
    const requests: Array<{ path: string; body?: Record<string, unknown> }> = [];
    const refreshed = vi.fn(async () => undefined);
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const path = String(input);
      requests.push({ path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      let body: unknown = corpus;
      if (path.includes("/projects/preview")) body = preview;
      else if (path.includes("/projects/approve")) body = { committed: true };
      else if (path.includes("/analyze")) body = analysis;
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }));

    render(<ProjectWorkbench world={world} onCaseUpdated={refreshed} />);
    fireEvent.click(screen.getByRole("button", { name: "Load 20 practical projects" }));
    expect(await screen.findByText("browser-project-corpus")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Analyze declared routes/ }));
    expect(await screen.findByRole("heading", { name: /Compile this route into/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Review case changes" }));
    const approval = await screen.findByRole("region", { name: /Compile this route into/ });
    expect(within(approval).getByText("10", { selector: "dd" })).toBeInTheDocument();
    expect(within(approval).getByRole("heading", { name: "Exact change set" })).toBeInTheDocument();
    expect(within(approval).getByText(/1 existing route forecast will become unquantified/)).toBeInTheDocument();
    expect(within(approval).getByText(/1 in-progress or completed downstream task will return to the queue/)).toBeInTheDocument();
    expect(within(approval).getByText("2 add · 0 update · 0 remove · 0 unchanged")).toBeInTheDocument();
    expect(within(approval).getByText(/Exact preview · preview-hash-123/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Approve and add to case" }));

    expect(await screen.findByRole("status")).toHaveTextContent("now part of this case's execution plan");
    expect(refreshed).toHaveBeenCalledOnce();
    expect(requests.at(-2)).toEqual({
      path: "/api/cases/case-1/projects/preview",
      body: { request: corpus, projectId: "website-build" }
    });
    expect(requests.at(-1)).toEqual({
      path: "/api/cases/case-1/projects/approve",
      body: { request: corpus, projectId: "website-build", previewHash: "preview-hash-1234567890" }
    });
  });

  it("reviews artifact candidates before sending only selected unfinished work into structured authoring", async () => {
    const artifactPreview = {
      committed: false,
      semantics: "deterministic artifact extraction proposal; every candidate requires human review before project authoring",
      artifactId: "artifact-launch.md",
      fileName: "launch.md",
      contentHash: "a".repeat(64),
      proposalHash: "b".repeat(64),
      lineCount: 4,
      taskCandidates: [
        { candidateId: "candidate-1", label: "Obtain hosting access", workstream: "Launch", owner: "Unassigned", defaultHours: 1, sourceLine: 2, sourceExcerpt: "- [ ] Obtain hosting access", completionState: "open", gateHints: ["access"], selectedByDefault: true },
        { candidateId: "candidate-2", label: "Implement tokens", workstream: "Build", owner: "Unassigned", defaultHours: 1, sourceLine: 3, sourceExcerpt: "- Implement tokens", completionState: "unspecified", gateHints: [], selectedByDefault: true },
        { candidateId: "candidate-3", label: "Approve wireframe", workstream: "Design", owner: "Unassigned", defaultHours: 1, sourceLine: 4, sourceExcerpt: "- [x] Approve wireframe", completionState: "completed", gateHints: ["approval"], selectedByDefault: false }
      ],
      outcomeCandidates: [], successCriterionCandidates: [], contextCandidates: [], omittedCandidateCount: 0, ignoredLineCount: 0,
      warnings: ["Human review required."]
    };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(artifactPreview), { status: 200, headers: { "content-type": "application/json" } })));
    const file = new File(["# Launch"], "launch.md", { type: "text/markdown" });
    Object.defineProperty(file, "text", { value: vi.fn(async () => "# Launch\n- [ ] Obtain hosting access") });

    render(<ProjectWorkbench />);
    fireEvent.change(screen.getByLabelText("Extract planning artifact"), { target: { files: [file] } });
    expect(await screen.findByRole("heading", { name: "Review extracted work before authoring" })).toBeInTheDocument();
    expect(screen.getByText("2 selected")).toBeInTheDocument();
    expect(screen.getByText(/possible access gate/)).toBeInTheDocument();
    expect(screen.getByText("Approve wireframe").closest("label")?.querySelector("input")).not.toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: "Send 2 selected tasks to structured author" }));
    expect(await screen.findByRole("heading", { name: "Work breakdown" })).toBeInTheDocument();
    expect(screen.getByDisplayValue("Obtain hosting access")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Implement tokens")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("Approve wireframe")).not.toBeInTheDocument();
  });

  it("labels bounded route search as candidate-only and withholds case approval", async () => {
    const searched = structuredClone(analysis) as any;
    searched.summary.completed = 0;
    searched.summary.searched = 1;
    searched.summary.evaluatedRoutes = 2;
    searched.projects[0].status = "searched";
    searched.projects[0].routeCombinationCount = 256;
    searched.projects[0].routeSearch = {
      strategy: "deterministic_beam", guarantee: "best_evaluated_candidate_no_global_optimality",
      evaluatedRouteCount: 2, coverageFraction: 2 / 256, beamWidth: 2
    };
    searched.projects[0].sensitivity.semantics = "one-way declared-input sensitivity over evaluated routes; not a probability, global frontier, or robustness proof";
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const body = String(input).includes("/analyze") ? searched : corpus;
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const world = { case: { id: "case-1", userGoal: "Launch safely" } } as unknown as PlanningWorld;

    render(<ProjectWorkbench world={world} />);
    fireEvent.click(screen.getByRole("button", { name: "Load 20 practical projects" }));
    await screen.findByText("browser-project-corpus");
    fireEvent.click(screen.getByRole("button", { name: /Analyze declared routes/ }));
    expect(await screen.findByRole("note")).toHaveTextContent("2 of 256 routes were evaluated");
    expect(screen.getByText("Leading evaluated candidate")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /Compile this route into/ })).not.toBeInTheDocument();
  });

  it("explains exact constraint pruning as a global result with omitted hard-infeasible branches", async () => {
    const pruned = structuredClone(analysis) as any;
    pruned.projects[0].routeCombinationCount = 256;
    pruned.projects[0].routeSearch = {
      strategy: "constraint_pruned", guarantee: "global_over_declared_routes",
      evaluatedRouteCount: 4, coverageFraction: 1, expandedPartialCount: 55, prunedRouteCount: 252,
      pruneReasons: [{ reason: "Selected option blocked is declared infeasible.", routeCount: 128 }]
    };
    pruned.projects[0].sensitivity.semantics = "one-way declared-input sensitivity over every potentially feasible route; safely pruned hard-infeasible branches are omitted from near-feasible diagnostics";
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const body = String(input).includes("/analyze") ? pruned : corpus;
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }));

    render(<ProjectWorkbench />);
    fireEvent.click(screen.getByRole("button", { name: "Load 20 practical projects" }));
    await screen.findByText("browser-project-corpus");
    fireEvent.click(screen.getByRole("button", { name: /Analyze declared routes/ }));

    const receipt = await screen.findByText("Global result with safe constraint pruning");
    expect(receipt.closest("aside")).toHaveTextContent("4 complete routes were evaluated and 252 were proven hard-infeasible");
    expect(receipt.closest("aside")).toHaveTextContent("Largest prune");
    expect(screen.getByText("Recommended declared route")).toBeInTheDocument();
  });
});
