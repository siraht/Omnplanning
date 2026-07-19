import { describe, expect, it } from "vitest";
import {
  analyzeDecomposedProject,
  analyzeProjectCorpus,
  compactProjectCorpusAnalysis,
  decomposedProjectSchema,
  projectCorpusRequestSchema
} from "../src/planning/projectDecomposition.js";

function projectFixture() {
  const atomic = (id: string, parentId: string, dependencies: string[] = [], activeWhen: Array<{ decisionId: string; optionId: string }> = []) => ({
    id,
    parentId,
    label: `Complete ${id}`,
    kind: "atomic" as const,
    workstream: parentId,
    owner: "project owner",
    dependencies,
    dependencyGroups: [],
    activeWhen,
    estimatedHours: 2,
    deliverable: `${id} artifact`,
    completionEvidence: [`accepted ${id} artifact`],
    singleOutcome: true,
    independentlyCompletable: true,
    accessRequirementIds: id === "approve" ? ["client-account"] : [],
    approvalGate: id === "approve" ? { approver: "client", criterion: "route accepted", evidenceRequired: ["signed review receipt"] } : undefined
  });
  return {
    contractVersion: "1.0" as const,
    projectId: "physical-upgrade",
    title: "Complete a bounded physical upgrade",
    outcome: "The upgrade is safe, movable, and accepted.",
    currentState: "The current fixture is hard to move.",
    successCriteria: ["Safe load handling", "One person can reposition it", "Owner accepts the result"],
    nonGoals: ["Redesign the entire room"],
    assumptions: ["Declared scores are elicited decision values."],
    sourceArtifacts: ["user interview 2026-07-18"],
    scenarios: [
      { id: "routine", label: "Routine use", weight: 3 },
      { id: "peak", label: "Peak load", weight: 2 },
      { id: "maintenance", label: "Maintenance move", weight: 1 }
    ],
    decisions: [
      {
        id: "mobility",
        question: "How should the fixture move?",
        options: [
          { id: "continuous-casters", label: "Continuous casters", fixedCost: 400, outcomeByScenario: { routine: 86, peak: 62, maintenance: 92 }, risk: 35, evidenceStrength: 65, reversibility: 55 },
          { id: "lift-end-wheels", label: "Lift-end wheels", fixedCost: 220, outcomeByScenario: { routine: 82, peak: 79, maintenance: 80 }, risk: 18, evidenceStrength: 72, reversibility: 80 }
        ]
      },
      {
        id: "delivery",
        question: "Who should fabricate it?",
        options: [
          { id: "diy", label: "DIY", fixedCost: 100, outcomeByScenario: { routine: 74, peak: 58, maintenance: 78 }, risk: 45, evidenceStrength: 40, reversibility: 70 },
          { id: "fabricator", label: "Qualified fabricator", fixedCost: 600, outcomeByScenario: { routine: 91, peak: 90, maintenance: 88 }, risk: 12, evidenceStrength: 85, reversibility: 50 }
        ]
      }
    ],
    accessRequirements: [{ id: "client-account", label: "Owner approval portal", owner: "client", status: "pending" as const, acquisitionTaskId: "verify-access" }],
    tasks: [
      { id: "discovery", label: "Discovery", kind: "summary" as const, workstream: "discovery", owner: "project owner", dependencies: [], dependencyGroups: [], activeWhen: [], completionEvidence: [], accessRequirementIds: [] },
      { id: "delivery-work", label: "Delivery", kind: "summary" as const, workstream: "delivery", owner: "project owner", dependencies: [], dependencyGroups: [], activeWhen: [], completionEvidence: [], accessRequirementIds: [] },
      atomic("measure", "discovery"),
      atomic("load-check", "discovery", ["measure"]),
      atomic("verify-access", "discovery", ["measure"]),
      atomic("compare", "discovery", ["load-check"]),
      atomic("prototype", "delivery-work", ["compare"]),
      atomic("caster-layout", "delivery-work", ["prototype"], [{ decisionId: "mobility", optionId: "continuous-casters" }]),
      atomic("wheel-layout", "delivery-work", ["prototype"], [{ decisionId: "mobility", optionId: "lift-end-wheels" }]),
      atomic("diy-build", "delivery-work", ["prototype"], [{ decisionId: "delivery", optionId: "diy" }]),
      atomic("fabricator-brief", "delivery-work", ["prototype"], [{ decisionId: "delivery", optionId: "fabricator" }]),
      atomic("install", "delivery-work", ["caster-layout", "diy-build"], [{ decisionId: "mobility", optionId: "continuous-casters" }, { decisionId: "delivery", optionId: "diy" }]),
      atomic("install-pro", "delivery-work", ["wheel-layout", "fabricator-brief"], [{ decisionId: "mobility", optionId: "lift-end-wheels" }, { decisionId: "delivery", optionId: "fabricator" }]),
      atomic("safety-test", "delivery-work", ["prototype"]),
      atomic("move-test", "delivery-work", ["safety-test"]),
      atomic("document", "delivery-work", ["move-test"]),
      atomic("approve", "delivery-work", ["document"])
    ],
    decisionRule: {
      mode: "minimax_regret" as const,
      weights: { outcome: 50, cost: 10, time: 10, risk: 15, evidence: 10, reversibility: 5 },
      costScale: 2_000,
      timeScaleHours: 100,
      maxTotalCost: 1_500,
      maxCriticalPathHours: 60,
      maxRouteRisk: 60
    },
    atomicHourLimit: 8,
    minimumAtomicTasks: 10,
    maxRouteCombinations: 64
  };
}

function scheduledProjectFixture(periods = 20) {
  const fixture = projectFixture() as any;
  fixture.executionModel = {
    periods,
    periodLabel: "week",
    schedulingDirection: "forward",
    resources: [{ id: "project-owner", label: "Project owner capacity", capacityPerPeriod: 1, capacityByPeriod: periods >= 4 ? { "4": 0 } : {} }]
  };
  for (const task of fixture.tasks) if (task.kind === "atomic") {
    task.taskExpense = 25;
    task.schedule = {
      resourceRequirements: { "project-owner": 1 },
      durationPeriods: 1,
      earliestPeriod: 1,
      procurementLeadPeriods: task.id === "prototype" ? 1 : 0
    };
  }
  return fixture;
}

describe("deep project decomposition", () => {
  it("enumerates every decision combination and ranks feasible routes with explicit gates", () => {
    const fixture = projectFixture();
    const result = analyzeDecomposedProject(fixture);
    expect(result.status).toBe("completed");
    expect(result.routeCombinationCount).toBe(4);
    expect(result.routes).toHaveLength(4);
    expect(result.selectedRoute?.atomicTaskCount).toBeGreaterThanOrEqual(10);
    expect(result.selectedRoute?.criticalPathTaskIds.length).toBeGreaterThan(1);
    expect(result.selectedRoute?.gates).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "access", owner: "client", status: "acquisition_planned" }),
      expect.objectContaining({ kind: "approval", owner: "client", status: "pending" })
    ]));
    expect(new Set(result.routes.map((route) => route.routeId)).size).toBe(4);
    expect(result.hierarchyDepth).toBe(2);
    expect(result.sensitivity).toMatchObject({
      selectedRouteId: result.selectedRouteId,
      recommendationStatus: expect.stringMatching(/stable|sensitive/),
      preferenceReversals: [],
      runnerUp: { criterion: "maximum_regret", margin: expect.any(Number) }
    });
    expect(result.sensitivity!.paretoRouteIds).toContain(result.selectedRouteId);
    expect(result.sensitivity!.routeIdsDominatingSelected).toEqual([]);
    expect(result.sensitivity!.diagnostics.join(" ")).toContain("omitted");
  });

  it("publishes exact one-way preference reversals and a Pareto frontier", () => {
    const fixture = projectFixture();
    (fixture.decisionRule as any).mode = "max_expected_utility";
    fixture.decisionRule.weights = {
      outcome: 35,
      cost: 25,
      time: 5,
      risk: 15,
      evidence: 10,
      reversibility: 10
    };
    const result = analyzeDecomposedProject(fixture);
    const reversal = result.sensitivity!.preferenceReversals.find(
      (candidate) => candidate.kind === "decision_weight"
    );

    expect(result.sensitivity).toMatchObject({
      semantics: "one-way declared-input sensitivity; not a probability or robustness proof",
      runnerUp: { criterion: "expected_utility", margin: expect.any(Number) },
      paretoRouteIds: expect.arrayContaining([result.selectedRouteId])
    });
    expect(reversal).toBeDefined();
    expect(reversal!.tieValue).toBeGreaterThanOrEqual(0);
    expect(reversal!.relativeChange).toBeGreaterThan(0);

    const crossed = structuredClone(fixture);
    const current = crossed.decisionRule.weights[reversal!.inputId as keyof typeof crossed.decisionRule.weights] ?? 0;
    crossed.decisionRule.weights[reversal!.inputId as keyof typeof crossed.decisionRule.weights] = reversal!.direction === "increase"
      ? reversal!.tieValue + Math.max(0.01, Math.abs(reversal!.tieValue - current) * 0.01)
      : Math.max(0, reversal!.tieValue - Math.max(0.01, Math.abs(reversal!.tieValue - current) * 0.01));
    expect(analyzeDecomposedProject(crossed).selectedRouteId).toBe(reversal!.alternateRouteId);
  });

  it("fails routes whose leaves are too large or whose conditional dependencies disappear", () => {
    const fixture = projectFixture();
    const measure = fixture.tasks.find((task) => task.id === "measure")!;
    if ("estimatedHours" in measure) measure.estimatedHours = 12;
    const result = analyzeDecomposedProject(fixture);
    expect(result.status).toBe("infeasible");
    expect(result.routes.every((route) => route.infeasibilityReasons.some((reason) => reason.includes("decomposition limit")))).toBe(true);
  });

  it("refuses to silently truncate a possibility tree", () => {
    const fixture = projectFixture();
    fixture.maxRouteCombinations = 3;
    const result = analyzeDecomposedProject(fixture);
    expect(result.status).toBe("budget_exhausted");
    expect(result.routes).toEqual([]);
    expect(result.sensitivity).toBeNull();
    expect(result.diagnostics.join(" ")).toContain("complete tree has 4 routes");
  });

  it("searches oversized route spaces deterministically without claiming exhaustive optimality", () => {
    const fixture = projectFixture() as any;
    for (let index = 0; index < 6; index += 1) {
      fixture.decisions.push({
        id: `scale-${index + 1}`,
        question: `Which scalable option ${index + 1}?`,
        options: [
          { id: "lean", label: "Lean", fixedCost: 5, outcomeByScenario: { routine: 78, peak: 72, maintenance: 80 }, risk: 22, evidenceStrength: 68, reversibility: 82 },
          { id: "deep", label: "Deep", fixedCost: 20, outcomeByScenario: { routine: 90, peak: 88, maintenance: 86 }, risk: 12, evidenceStrength: 86, reversibility: 60 }
        ]
      });
    }
    fixture.maxRouteCombinations = 7;
    fixture.routeSearch = { strategy: "deterministic_beam", beamWidth: 7 };

    const first = analyzeDecomposedProject(fixture);
    const second = analyzeDecomposedProject(fixture);
    expect(second).toEqual(first);
    expect(first.status).toBe("searched");
    expect(first.routeCombinationCount).toBe(256);
    expect(first.routes).toHaveLength(7);
    expect(first.routeSearch).toEqual({
      strategy: "deterministic_beam",
      guarantee: "best_evaluated_candidate_no_global_optimality",
      evaluatedRouteCount: 7,
      coverageFraction: 7 / 256,
      beamWidth: 7
    });
    expect(first.selectedRoute).not.toBeNull();
    expect(first.sensitivity?.semantics).toContain("evaluated routes");
    expect(first.diagnostics.join(" ")).toContain("Narrow the decision space");
  });

  it("safely prunes hard-infeasible branches while preserving the exact global route", () => {
    const fixture = projectFixture() as any;
    for (let index = 0; index < 6; index += 1) {
      fixture.decisions.push({
        id: `gate-${index + 1}`,
        question: `Which governed option ${index + 1}?`,
        options: [
          { id: "allowed", label: "Allowed", feasible: true, blockers: [], fixedCost: 0, outcomeByScenario: { routine: 80, peak: 75, maintenance: 82 }, risk: 15, evidenceStrength: 80, reversibility: 80 },
          { id: "blocked", label: "Blocked", feasible: false, blockers: ["Required authority denied."], fixedCost: 0, outcomeByScenario: { routine: 100, peak: 100, maintenance: 100 }, risk: 0, evidenceStrength: 100, reversibility: 100 }
        ]
      });
    }
    const exhaustive = structuredClone(fixture);
    exhaustive.maxRouteCombinations = 256;
    const baseline = analyzeDecomposedProject(exhaustive);

    fixture.maxRouteCombinations = 4;
    fixture.routeSearch = { strategy: "constraint_pruned", maxExpandedNodes: 1000 };
    const pruned = analyzeDecomposedProject(fixture);

    expect(pruned.status).toBe("completed");
    expect(pruned.selectedRouteId).toBe(baseline.selectedRouteId);
    expect(pruned.routes.map((route) => route.routeId)).toEqual(baseline.routes.filter((route) => route.feasible).map((route) => route.routeId));
    expect(pruned.routeSearch).toMatchObject({
      strategy: "constraint_pruned",
      guarantee: "global_over_declared_routes",
      evaluatedRouteCount: 4,
      coverageFraction: 1,
      prunedRouteCount: 252
    });
    expect(pruned.routeSearch.expandedPartialCount).toBeLessThan(256);
    expect(pruned.routeSearch.pruneReasons?.[0]).toMatchObject({ routeCount: expect.any(Number) });
    expect(pruned.sensitivity?.semantics).toContain("every potentially feasible route");
    expect(pruned.diagnostics.join(" ")).toContain("proven hard-infeasible");
  });

  it("fails closed when either constraint-pruned search budget ends before certification", () => {
    const nodeBounded = projectFixture() as any;
    nodeBounded.routeSearch = { strategy: "constraint_pruned", maxExpandedNodes: 1 };
    const nodeResult = analyzeDecomposedProject(nodeBounded);
    expect(nodeResult).toMatchObject({
      status: "budget_exhausted",
      selectedRouteId: null,
      sensitivity: null,
      routeSearch: {
        strategy: "constraint_pruned",
        guarantee: "best_evaluated_candidate_no_global_optimality",
        limitReason: "partial_node_budget",
        expandedPartialCount: 1
      }
    });

    const routeBounded = projectFixture() as any;
    routeBounded.maxRouteCombinations = 3;
    routeBounded.routeSearch = { strategy: "constraint_pruned", maxExpandedNodes: 100 };
    const routeResult = analyzeDecomposedProject(routeBounded);
    expect(routeResult).toMatchObject({
      status: "budget_exhausted",
      selectedRouteId: null,
      sensitivity: null,
      routeSearch: { limitReason: "route_evaluation_budget", evaluatedRouteCount: 3 }
    });
    expect(routeResult.routes).toHaveLength(3);
    expect(routeResult.diagnostics.join(" ")).toContain("no global feasibility");
  });

  it("rejects incomplete scenario option scores before analysis", () => {
    const fixture = projectFixture();
    delete (fixture.decisions[0].options[0].outcomeByScenario as Record<string, number>).peak;
    expect(() => decomposedProjectSchema.parse(fixture)).toThrow(/scenario scores must match/);
  });

  it("requires infeasible options to name blockers and feasible options to clear them", () => {
    const missingBlocker = projectFixture() as any;
    missingBlocker.decisions[0].options[0].feasible = false;
    missingBlocker.decisions[0].options[0].blockers = [];
    expect(() => decomposedProjectSchema.parse(missingBlocker)).toThrow(/requires at least one concrete blocker/);

    const staleBlocker = projectFixture() as any;
    staleBlocker.decisions[0].options[0].feasible = true;
    staleBlocker.decisions[0].options[0].blockers = ["Old blocker"];
    expect(() => decomposedProjectSchema.parse(staleBlocker)).toThrow(/cannot retain active blockers/);
  });

  it("rejects misplaced or misspelled project-search controls instead of silently ignoring them", () => {
    const misspelledProject = { ...projectFixture(), routeSerach: { strategy: "constraint_pruned", maxExpandedNodes: 10 } };
    expect(() => decomposedProjectSchema.parse(misspelledProject)).toThrow(/Unrecognized key.*routeSerach/);

    const misplacedCorpus = {
      contractVersion: "1.0",
      corpusId: "misplaced-search-control",
      projects: [projectFixture()],
      maxRouteCombinations: 1
    };
    expect(() => projectCorpusRequestSchema.parse(misplacedCorpus)).toThrow(/Unrecognized key.*maxRouteCombinations/);
  });

  it("summarizes a heterogeneous corpus under one stable hash", () => {
    const first = projectFixture();
    const second = structuredClone(first);
    second.projectId = "second-project";
    second.title = "Second project";
    const request = { contractVersion: "1.0", corpusId: "twenty-project-dogfood", projects: [first, second] };
    const left = analyzeProjectCorpus(request);
    const right = analyzeProjectCorpus(request);
    expect(left.requestHash).toBe(right.requestHash);
    expect(left.summary).toMatchObject({ projects: 2, completed: 2, routeCombinations: 8 });
    expect(left.projects.map((project) => project.projectId)).toEqual(["physical-upgrade", "second-project"]);
    const compact = compactProjectCorpusAnalysis(left);
    expect(compact.projects[0].sensitivity?.preferenceReversals).toEqual([]);
    expect(compact.projects[0].sensitivity?.nearFeasibleAlternatives).toEqual([]);
    expect(compact.projects[0].sensitivity?.paretoRouteIds).toEqual([]);
    expect(compact.projects[0].sensitivity?.omittedDetail.hint).toContain("full project detail");
  });

  it("composes each route with hard resource calendars, lead times, task expenses, and dependencies", () => {
    const result = analyzeDecomposedProject(scheduledProjectFixture());
    expect(result.status).toBe("completed");
    expect(result.selectedRoute?.executionSchedule).toMatchObject({
      status: "feasible",
      semantics: "hard-constraint schedule; not a probability or utility score"
    });
    expect(result.selectedRoute!.executionSchedule!.scheduledTasks).toHaveLength(result.selectedRoute!.atomicTaskCount);
    expect(result.selectedRoute!.executionSchedule!.scheduledTasks.every((task) => task.startPeriod !== 4)).toBe(true);
    expect(result.selectedRoute!.taskExpense).toBe(result.selectedRoute!.atomicTaskCount * 25);
    expect(result.selectedRoute!.totalCost).toBe(result.selectedRoute!.optionFixedCost + result.selectedRoute!.taskExpense);
    expect(result.diagnostics.join(" ")).toContain("hard-scheduled");
  });

  it("rejects a route when declared work cannot fit inside shared capacity", () => {
    const result = analyzeDecomposedProject(scheduledProjectFixture(3));
    expect(result.status).toBe("infeasible");
    expect(result.routes.every((route) => route.executionSchedule?.status === "infeasible")).toBe(true);
    expect(result.routes.every((route) => route.infeasibilityReasons.some((reason) => reason.includes("Schedule cannot place")))).toBe(true);
  });

  it("withholds a project recommendation when exact schedule search reaches its budget", () => {
    const fixture = scheduledProjectFixture();
    fixture.executionModel.maxExpandedStates = 1;
    const result = analyzeDecomposedProject(fixture);

    expect(result).toMatchObject({
      status: "budget_exhausted",
      selectedRouteId: null,
      selectedRoute: null,
      sensitivity: null,
      routeSearch: { limitReason: "schedule_search_budget" }
    });
    expect(result.routes.every((route) => route.executionSchedule?.status === "budget_exhausted")).toBe(true);
    expect(result.diagnostics.join(" ")).toContain("no route recommendation");
  });

  it("rejects schedule references to undeclared resource pools", () => {
    const fixture = scheduledProjectFixture();
    fixture.tasks.find((task: any) => task.kind === "atomic").schedule.resourceRequirements = { missing: 1 };
    expect(() => decomposedProjectSchema.parse(fixture)).toThrow(/unknown execution resource missing/);
  });

  it("rejects deadlines that cannot contain declared lead time and duration", () => {
    const fixture = scheduledProjectFixture();
    const task = fixture.tasks.find((candidate: any) => candidate.kind === "atomic");
    Object.assign(task.schedule, { earliestPeriod: 3, procurementLeadPeriods: 2, durationPeriods: 2, deadlinePeriod: 5 });
    expect(() => decomposedProjectSchema.parse(fixture)).toThrow(/deadline cannot contain/);
  });

  it("expands recurring work into lifecycle-aware occurrences and hard-schedules every prospective cycle", () => {
    const fixture = scheduledProjectFixture(130);
    fixture.executionModel.periodsPerYear = 52;
    const recurring = fixture.tasks.find((task: any) => task.id === "measure");
    recurring.executionPattern = "recurring";
    recurring.cadence = {
      occurrencesPerYear: 4,
      startsInYear: 1,
      endsInYear: 2,
      reviewEvidence: ["Quarterly practice evidence"],
      lifecycle: { status: "piloting", asOfYear: 1, rationale: "Run a reversible two-year capacity pilot." },
      seasonalWindows: [
        { label: "Q1", startsInPeriod: 1, endsInPeriod: 13, occurrences: 1 },
        { label: "Q2", startsInPeriod: 14, endsInPeriod: 26, occurrences: 1 },
        { label: "Q3", startsInPeriod: 27, endsInPeriod: 39, occurrences: 1 },
        { label: "Q4", startsInPeriod: 40, endsInPeriod: 52, occurrences: 1 }
      ],
      rollingLimit: { periods: 13, maxOccurrences: 1, maxHours: 2 },
      missedCycles: [{ year: 1, occurrence: 2, disposition: "missed", evidence: ["Quarterly review recorded the miss"] }],
      continuationRule: {
        reviewEveryOccurrences: 4,
        continueWhen: ["The review shows useful progress"],
        pauseWhen: ["Capacity falls below the protected floor"],
        stopWhen: ["Two reviews show no useful effect"]
      }
    };

    const result = analyzeDecomposedProject(fixture);
    expect(result.status).toBe("completed");
    expect(result.selectedRoute?.occurrenceSchedule).toMatchObject({
      status: "feasible",
      totalOccurrences: 8,
      plannedOccurrences: 7,
      missedOccurrences: 1,
      suppressedOccurrences: 0,
      taskSummaries: [{ taskId: "measure", lifecycleStatus: "piloting", planned: 7, missed: 1, continuationRuleDeclared: true }],
      rollingLimitChecks: [{ taskId: "measure", observedPeakOccurrences: 1, satisfied: true }]
    });
    expect(result.selectedRoute!.executionSchedule!.scheduledTasks.some((task) => task.taskId === "measure")).toBe(false);
    expect(result.selectedRoute!.executionSchedule!.scheduledTasks.filter((task) => task.taskId.startsWith("measure@y"))).toHaveLength(7);
    expect(result.selectedRoute!.occurrenceSchedule!.occurrences.find((item) => item.disposition === "missed")?.evidence).toEqual(["Quarterly review recorded the miss"]);
  });

  it("fails a route when scheduled recurrence violates its rolling continuation capacity", () => {
    const fixture = scheduledProjectFixture(130);
    fixture.executionModel.periodsPerYear = 52;
    const recurring = fixture.tasks.find((task: any) => task.id === "measure");
    recurring.executionPattern = "recurring";
    recurring.cadence = {
      occurrencesPerYear: 4,
      startsInYear: 1,
      endsInYear: 2,
      reviewEvidence: ["Quarterly practice evidence"],
      lifecycle: { status: "active", asOfYear: 1, rationale: "The owner explicitly continued the practice." },
      seasonalWindows: [],
      rollingLimit: { periods: 52, maxOccurrences: 3 },
      missedCycles: [],
      continuationRule: { reviewEveryOccurrences: 4, continueWhen: ["Useful"], pauseWhen: ["Capacity constrained"], stopWhen: ["Harmful"] }
    };

    const result = analyzeDecomposedProject(fixture);
    expect(result.status).toBe("infeasible");
    expect(result.routes.every((route) => route.occurrenceSchedule?.status === "infeasible")).toBe(true);
    expect(result.routes.every((route) => route.infeasibilityReasons.some((reason) => reason.includes("rolling limit")))).toBe(true);
  });

  it("models long-horizon life conditions, character practices, supports, tensions, and sustainable effort", () => {
    const fixture = structuredClone(projectFixture()) as any;
    const byId = new Map<string, any>(fixture.tasks.map((task: any) => [task.id, task]));
    const recurring = (taskId: string, occurrencesPerYear: number, traitIds: string[] = [], supportingIds: string[] = []) => {
      Object.assign(byId.get(taskId), {
        executionPattern: "recurring",
        cadence: {
          occurrencesPerYear,
          startsInYear: 1,
          endsInYear: 10,
          reviewEvidence: [`Review ${taskId} usefulness`],
          lifecycle: { status: "active", asOfYear: 1, rationale: "Explicitly chosen for the current direction." },
          seasonalWindows: [],
          missedCycles: [],
          continuationRule: {
            reviewEveryOccurrences: occurrencesPerYear,
            continueWhen: ["Evidence shows the practice still advances its condition"],
            pauseWhen: ["A protected condition needs the capacity"],
            stopWhen: ["Evidence shows persistent harm or no useful effect"]
          }
        },
        identityTraitIds: traitIds,
        supportingConditionIds: supportingIds
      });
    };
    recurring("measure", 12, ["consistent"], ["support-a", "support-d"]);
    recurring("load-check", 4, ["discerning"], ["support-b", "support-e"]);
    recurring("verify-access", 1, ["adaptive"], ["support-c"]);
    Object.assign(byId.get("compare"), { supportingConditionIds: ["support-c"] });
    Object.assign(byId.get("prototype"), { supportingConditionIds: ["support-d"] });
    Object.assign(byId.get("document"), { lifeConditionIds: ["condition-a"] });
    Object.assign(byId.get("approve"), { lifeConditionIds: ["condition-b"] });
    Object.assign(byId.get("move-test"), { lifeConditionIds: ["condition-c"] });
    Object.assign(byId.get("measure"), { affectedPersonIds: ["partner"] });
    fixture.lifeGoalProfile = {
      horizonYears: 10,
      values: ["care", "agency", "stewardship"],
      antiGoals: ["Pursue growth by externalizing an unwanted obligation onto another person"],
      desiredConditions: [
        { id: "condition-a", label: "Stable daily life", domain: "wellbeing", currentEvidence: ["Baseline recorded"], desiredEvidence: ["Stable quarterly review"], targetYear: 2 },
        { id: "condition-b", label: "Trusted relationships", domain: "relationships", currentEvidence: ["Relationship inventory"], desiredEvidence: ["Mutual support receipts"], targetYear: 5 },
        { id: "condition-c", label: "Meaningful contribution", domain: "work", currentEvidence: ["Current contribution log"], desiredEvidence: ["Beneficiary feedback"], targetYear: 8 }
      ],
      protectedConditions: [
        { id: "protect-health", label: "Protect health", failureSignal: "Recovery capacity declines", responseTaskIds: ["document"] },
        { id: "protect-integrity", label: "Protect integrity", failureSignal: "Commitments and actions diverge", responseTaskIds: ["approve"] }
      ],
      identityTraits: [
        { id: "consistent", label: "Consistent", rationale: "Compounding requires repetition", behavioralEvidence: ["Monthly practice completed", "Misses repaired"], contradictionSignals: ["Repeated avoidance"], practiceTaskIds: ["measure"], choiceEvidence: "The owner selected a small repeatable practice after review." },
        { id: "discerning", label: "Discerning", rationale: "Tradeoffs require judgment", behavioralEvidence: ["Quarterly tradeoff reviewed", "A low-value commitment declined"], contradictionSignals: ["Default yes"], practiceTaskIds: ["load-check"], choiceEvidence: "The owner selected a quarterly tradeoff practice." },
        { id: "adaptive", label: "Adaptive", rationale: "Life conditions change", behavioralEvidence: ["Annual plan revised", "Invalid assumptions retired"], contradictionSignals: ["Stale plan defended"], practiceTaskIds: ["verify-access"], choiceEvidence: "The owner selected an annual zero-base review." }
      ],
      supportingConditions: [
        { id: "support-a", label: "Protected reflection time", kind: "environmental", status: "established", indicators: ["Calendar block retained"], acquisitionTaskIds: [], maintenanceTaskIds: ["measure"] },
        { id: "support-b", label: "Honest feedback", kind: "relational", status: "developing", indicators: ["Feedback received"], acquisitionTaskIds: [], maintenanceTaskIds: ["load-check"] },
        { id: "support-c", label: "Annual planning system", kind: "system", status: "absent", indicators: ["Review completed"], acquisitionTaskIds: ["compare"], maintenanceTaskIds: ["verify-access"] },
        { id: "support-d", label: "Usable life environment", kind: "environmental", status: "unknown", indicators: ["Environment audit"], acquisitionTaskIds: ["prototype"], maintenanceTaskIds: ["measure"] },
        { id: "support-e", label: "Decision skill", kind: "skill", status: "established", indicators: ["Tradeoffs recorded"], acquisitionTaskIds: [], maintenanceTaskIds: ["load-check"] }
      ],
      affectedPeople: [{
        id: "partner",
        nameOrRole: "Life partner",
        affectedAreas: ["Shared calendar"],
        consentStatus: "granted",
        consentEvidence: ["Shared-calendar review accepted"],
        obligationTaskIds: ["measure"],
        reviewTrigger: "The practice changes shared time or responsibilities"
      }],
      lifeSeasons: [{
        id: "care-season",
        label: "Higher care load",
        startsInYear: 4,
        endsInYear: 6,
        conditions: ["Care responsibilities temporarily reduce discretionary capacity"],
        resourceCapacityMultipliers: {},
        cadenceOverrides: [{ taskId: "measure", occurrencesPerYear: 4 }],
        transitionTriggers: ["Weekly care demand changes by more than four hours"]
      }],
      persistentTensions: [
        { id: "tension-growth-rest", label: "Growth and rest", between: ["growth", "recovery"], resolutionRule: "Recovery floors dominate optional growth", reviewTaskId: "load-check" },
        { id: "tension-self-others", label: "Self and others", between: ["agency", "care"], resolutionRule: "Seek consent and preserve minimum self-care", reviewTaskId: "verify-access" }
      ],
      reviewSystem: {
        monthlyTaskIds: ["measure"],
        quarterlyTaskIds: ["load-check"],
        annualTaskIds: ["verify-access"],
        replanTriggers: ["A protected condition fails", "A major role changes", "A route assumption is disproven"]
      }
    };
    fixture.decisionRule.weights.sustainability = 15;
    fixture.decisionRule.recurringTimeScaleHours = 100;
    fixture.decisionRule.maxAnnualRecurringHours = 50;

    const result = analyzeDecomposedProject(fixture);
    expect(result.status).toBe("completed");
    expect(result.lifeGoalProfile?.horizonYears).toBe(10);
    expect(result.selectedRoute).toMatchObject({
      peakAnnualRecurringHours: 34,
      peakRecurringYear: 1,
      lifeGoalCoverage: {
        desiredConditions: { covered: 3, total: 3, uncoveredIds: [] },
        identityTraits: { covered: 3, total: 3, uncoveredIds: [] },
        supportingConditions: { covered: 5, total: 5, uncoveredIds: [] }
      }
    });
    expect(result.lifeGoalProfile).toMatchObject({
      antiGoals: [expect.stringContaining("externalizing")],
      affectedPeople: [{ consentStatus: "granted" }],
      lifeSeasons: [{ id: "care-season" }]
    });
    expect(result.selectedRoute!.lifecycleTaskHours).toBeGreaterThan(result.selectedRoute!.totalTaskHours);

    const withoutConsent = structuredClone(fixture);
    withoutConsent.lifeGoalProfile.affectedPeople[0].consentStatus = "withdrawn";
    withoutConsent.lifeGoalProfile.affectedPeople[0].consentEvidence = [];
    const blocked = analyzeDecomposedProject(withoutConsent);
    expect(blocked.status).toBe("infeasible");
    expect(blocked.routes.every((route) => route.infeasibilityReasons.some((reason) => reason.includes("Affected-person consent")))).toBe(true);
    expect(blocked.routes.every((route) => route.gates.some((gate) => gate.kind === "consent" && gate.status === "withdrawn"))).toBe(true);
  });
});
