import { describe, expect, it } from "vitest";
import {
  analyzeDecomposedProject,
  analyzeProjectCorpus,
  decomposedProjectSchema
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
    expect(result.diagnostics.join(" ")).toContain("complete tree has 4 routes");
  });

  it("rejects incomplete scenario option scores before analysis", () => {
    const fixture = projectFixture();
    delete (fixture.decisions[0].options[0].outcomeByScenario as Record<string, number>).peak;
    expect(() => decomposedProjectSchema.parse(fixture)).toThrow(/scenario scores must match/);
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
  });
});
