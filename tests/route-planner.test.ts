import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { PlanningWorld } from "../src/domain/schema.js";
import { hashJson, validatePlanningWorld } from "../src/domain/validation.js";
import {
  applyRoutePlanningResult,
  planRoutes,
  routePlanningRequestSchema,
  type RoutePlanningRequest
} from "../src/planning/routePlanner.js";
import { transitionTask } from "../src/execution/tasks.js";
import { seedWorldFromTemplate, type TemplateId } from "../src/templates/templates.js";

function twoRouteWorld(template: TemplateId): PlanningWorld {
  const world = seedWorldFromTemplate(template, `Golden ${template.replaceAll("_", " ")} outcome`);
  const first = world.routes[0];
  const firstRoute = {
    ...first,
    interventionPolicy: `${first.interventionPolicy} · route A`,
    routeChoiceWeight: { choiceSetId: `golden:${world.case.id}`, weight: 0.5, rationale: "Test choice weight; not probability." }
  };
  const secondId = randomUUID();
  const second = {
    ...first,
    id: secondId,
    interventionPolicy: `${first.interventionPolicy} · route B`,
    pathNarrative: `${first.pathNarrative} Alternative sequence.`,
    routeChoiceWeight: { choiceSetId: `golden:${world.case.id}`, weight: 0.5, rationale: "Test choice weight; not probability." },
    outcomeProbabilityAssessment: {
      ...first.outcomeProbabilityAssessment,
      id: randomUUID(),
      policyContext: `${first.interventionPolicy} · route B`
    }
  };
  const firstNode = world.graph.nodes.find((node) => node.type === "route")!;
  const secondNode = { ...firstNode, id: randomUUID(), label: "Golden route B", payloadRef: secondId };
  const outcomeNode = world.graph.nodes.find((node) => node.type === "outcome")!;
  return {
    ...world,
    routes: [firstRoute, second],
    scenarioSpec: {
      ...world.scenarioSpec,
      interventionPolicies: [firstRoute.interventionPolicy, second.interventionPolicy]
    },
    graph: {
      nodes: [...world.graph.nodes, secondNode],
      edges: [
        ...world.graph.edges,
        {
          id: randomUUID(),
          fromNodeId: secondNode.id,
          toNodeId: outcomeNode.id,
          type: "targets",
          mechanismAssumptions: []
        }
      ]
    }
  };
}

function routeInput(routeId: string, suffix: "a" | "b", scores: [number, number], infeasible = false) {
  const milestoneValidate = `milestone-${suffix}-validate`;
  const milestoneOutcome = `milestone-${suffix}-outcome`;
  const discover = `task-${suffix}-discover`;
  const pilot = `task-${suffix}-pilot`;
  const maintain = `task-${suffix}-maintain`;
  const risk = `risk-${suffix}`;
  const evidence = `evidence-${suffix}`;
  const stopLoss = `stop-${suffix}`;
  return {
    routeId,
    milestones: [
      { id: milestoneValidate, label: `Validate route ${suffix}`, successEvidence: "Accepted validation evidence" },
      { id: milestoneOutcome, label: `Resolve route ${suffix} outcome`, duePeriod: 6, successEvidence: "Frozen outcome rule resolves" }
    ],
    workItems: [
      {
        id: discover,
        kind: "task" as const,
        label: `Run route ${suffix} discovery`,
        milestoneId: milestoneValidate,
        dependencies: [],
        durationPeriods: 1,
        resourceRequirements: { "focus-hours": infeasible ? 11 : 6 },
        riskIds: [risk], evidenceIds: [evidence], maintenanceIds: [maintain], stopLossIds: [stopLoss]
      },
      {
        id: pilot,
        kind: "task" as const,
        label: `Run route ${suffix} bounded pilot`,
        milestoneId: milestoneOutcome,
        dependencies: [discover],
        durationPeriods: 1,
        resourceRequirements: { "focus-hours": 8 },
        riskIds: [risk], evidenceIds: [evidence], maintenanceIds: [maintain], stopLossIds: [stopLoss]
      },
      {
        id: maintain,
        kind: "maintenance" as const,
        label: `Maintain route ${suffix} result`,
        milestoneId: milestoneOutcome,
        dependencies: [pilot],
        durationPeriods: 1,
        resourceRequirements: { "focus-hours": 4 }
      }
    ],
    risks: [{ id: risk, label: `Route ${suffix} overload`, threatenedWorkItemIds: [discover, pilot], mitigation: "Keep scope bounded" }],
    evidenceNeeds: [{ id: evidence, label: `Route ${suffix} outcome evidence`, supportedWorkItemIds: [discover, pilot], resolutionRule: "Review accepted artifact" }],
    stopLosses: [{ id: stopLoss, label: `Stop route ${suffix}`, trigger: "Constraint is breached twice", affectedWorkItemIds: [discover, pilot] }],
    utilityTermScores: { speed: scores[0], quality: scores[1] },
    stateTermScores: {
      normal: { speed: scores[0], quality: scores[1] },
      stress: { speed: Math.max(0, scores[0] - 10), quality: Math.max(0, scores[1] - 10) }
    },
    downsideExposure: 10,
    reversibilityLoss: 2,
    softConstraintValues: { weekly_load: suffix === "a" ? 12 : 8 }
  };
}

function request(world: PlanningWorld, infeasibleFirst = false): RoutePlanningRequest {
  return routePlanningRequestSchema.parse({
    periods: 6,
    periodLabel: "week",
    resources: [{ id: "focus-hours", label: "Focus hours", capacityPerPeriod: 10, capacityByPeriod: { "3": 8 } }],
    preferences: {
      confirmed: true,
      decisionRule: "max_net_utility",
      terms: [
        { id: "speed", label: "Speed", weight: 0.7, weightRange: [0.2, 0.8], unit: "utility points", defaulted: false },
        { id: "quality", label: "Quality", weight: 0.3, weightRange: [0.2, 0.8], unit: "utility points", defaulted: false }
      ],
      riskAversion: 0.2,
      robustnessThresholds: { moderate: 45, strong: 70 }
    },
    states: [{ id: "normal", label: "Normal" }, { id: "stress", label: "Stress" }],
    softConstraints: [{
      id: "weekly_load",
      label: "Preferred weekly load",
      operator: "lte",
      threshold: 10,
      unit: "hours",
      penaltyPerUnit: 2,
      provenance: ["user-confirmed preference"]
    }],
    routes: [
      routeInput(world.routes[0].id, "a", [90, 40], infeasibleFirst),
      routeInput(world.routes[1].id, "b", [40, 90])
    ]
  });
}

describe("backwards route planning and decision comparison", () => {
  it.each<TemplateId>(["business_launch", "skill_acquisition", "decision_evaluation"])(
    "builds a traceable feasible golden plan for %s",
    (template) => {
      const world = twoRouteWorld(template);
      const result = planRoutes(world, request(world));
      expect(hashJson(result.requestSnapshot)).toBe(result.requestHash);
      const { previewHash, ...preview } = result;
      expect(hashJson(preview)).toBe(previewHash);
      expect(result.baseVersionId).toBe(world.planVersions.at(-1)?.id);
      expect(result.baseSnapshotHash).toBe(world.planVersions.at(-1)?.snapshotHash);
      expect(result.plans.every((plan) => plan.feasibility === "feasible")).toBe(true);
      expect(result.plans[0].schedule.schedulingDirection).toBe("backward");
      expect(result.plans[0].nodes.map((node) => node.kind)).toEqual(expect.arrayContaining([
        "task", "maintenance", "risk", "evidence", "stop_loss", "milestone"
      ]));
      expect(result.plans[0].nodes.filter((node) => node.kind === "task").every((node) =>
        node.traceability.riskIds.length && node.traceability.evidenceIds.length &&
        node.traceability.maintenanceIds.length && node.traceability.stopLossIds.length
      )).toBe(true);
      expect(result.plans[0].measures.net_utility.semantics).toContain("not a probability");
    }
  );

  it("excludes hard-infeasible routes before utility ranking", () => {
    const world = twoRouteWorld("business_launch");
    const result = planRoutes(world, request(world, true));
    expect(result.plans[0].feasibility).toBe("infeasible");
    expect(result.plans[0].hardConstraintFailures[0]).toContain("resource capacities");
    expect(result.comparison.recommendedRouteId).toBe(world.routes[1].id);
    expect(result.comparison.feasibleRouteIds).toEqual([world.routes[1].id]);
  });

  it("withholds route ranking and approval when schedule search reaches its budget", () => {
    const world = twoRouteWorld("business_launch");
    const bounded = request(world);
    bounded.maxScheduleSearchStates = 1;
    const result = planRoutes(world, bounded);

    expect(result.comparison).toMatchObject({
      recommendationStatus: "schedule_budget_exhausted",
      recommendedRouteId: undefined,
      sensitivityWinners: []
    });
    expect(result.plans.every((plan) => plan.feasibility === "budget_exhausted")).toBe(true);
    expect(() => applyRoutePlanningResult(world, result, result.previewHash, {
      actorId: "test-user",
      actorType: "user",
      source: "route planner test"
    })).toThrow(/cannot be approved while schedule feasibility is unresolved/);
  });

  it("reports preference reversals without changing outcome probabilities", () => {
    const world = twoRouteWorld("decision_evaluation");
    const before = Object.fromEntries(world.routes.map((route) => [route.id, hashJson(route.outcomeProbabilityAssessment)]));
    const result = planRoutes(world, request(world));
    expect(result.comparison.recommendedRouteId).toBe(world.routes[0].id);
    expect(result.comparison.recommendationStatus).toBe("preference_sensitive");
    expect(result.comparison.sensitivityWinners).toEqual(expect.arrayContaining(world.routes.map((route) => route.id)));
    expect(result.comparison.preservedProbabilityAssessmentHashes).toEqual(before);
  });

  it("applies an approved plan as valid traceable tasks and a computation record", () => {
    const world = twoRouteWorld("skill_acquisition");
    const result = planRoutes(world, request(world));
    const applied = applyRoutePlanningResult(world, result, result.previewHash, {
      actorId: "test-user",
      actorType: "user",
      source: "route planner test"
    });
    expect(validatePlanningWorld(applied)).toMatchObject({ ok: true });
    expect(applied.case).toMatchObject({
      status: "active",
      actorSource: { actorId: "test-user", actorType: "user", source: "route planner test" }
    });
    expect(applied.tasks).toHaveLength(6);
    expect(applied.computationRuns.at(-1)?.methodUsed).toBe("omnplanning:backwards_route_planner");
    expect(applied.computationRuns.at(-1)?.outputs.routePlanning).toMatchObject({
      requestSnapshot: { periods: 6, preferences: { decisionRule: "max_net_utility" } }
    });
    expect(applied.routes.every((route) => route.utility.terms.every((term) => !term.defaulted))).toBe(true);
    expect(applied.monitoring.checks.every((check) =>
      check.taskIds.every((taskId) => applied.tasks.some((task) => task.id === taskId))
    )).toBe(true);
    expect(applied.monitoring.checks.filter((check) => check.taskIds.length > 0).every((check) =>
      check.taskIds.length === 3 && check.taskIds.every((taskId) => taskId.includes("-a-"))
    )).toBe(true);
    for (const route of applied.routes) {
      expect(hashJson(route.outcomeProbabilityAssessment)).toBe(result.comparison.preservedProbabilityAssessmentHashes[route.id]);
    }
  });

  it("preserves execution state when an approved route plan retains the same task ids", () => {
    const world = twoRouteWorld("business_launch");
    const result = planRoutes(world, request(world));
    const actor = { actorId: "test-user", actorType: "user" as const, source: "route planner test" };
    const first = applyRoutePlanningResult(world, result, result.previewHash, actor);
    const taskId = first.tasks[0].id;
    const progressed = transitionTask(first, taskId, {
      status: "in_progress",
      rationale: "The reversible test started with the approved scope."
    });
    const refreshedResult = planRoutes(progressed, request(progressed));
    const reapplied = applyRoutePlanningResult(progressed, refreshedResult, refreshedResult.previewHash, actor);
    expect(reapplied.tasks.find((task) => task.id === taskId)?.execution).toMatchObject({
      status: "in_progress",
      rationale: "The reversible test started with the approved scope."
    });
  });

  it("rejects mismatched and stale route-planning approvals", () => {
    const world = twoRouteWorld("business_launch");
    const result = planRoutes(world, request(world));
    const actor = { actorId: "test-user", actorType: "user" as const, source: "route planner test" };
    expect(() => applyRoutePlanningResult(world, result, "wrong-preview", actor)).toThrow(/preview hash is stale/);

    const currentVersion = world.planVersions.at(-1)!;
    const staleWorld = {
      ...world,
      planVersions: [
        ...world.planVersions.slice(0, -1),
        { ...currentVersion, id: randomUUID(), snapshotHash: hashJson({ changed: true }) }
      ]
    };
    expect(() => applyRoutePlanningResult(staleWorld, result, result.previewHash, actor)).toThrow(/current plan version/);
  });

  it("rejects graph node ids reused across routes or existing non-plan nodes", () => {
    const world = twoRouteWorld("business_launch");
    const duplicate = structuredClone(request(world));
    duplicate.routes[1].workItems[0].id = duplicate.routes[0].workItems[0].id;
    expect(() => routePlanningRequestSchema.parse(duplicate)).toThrow(/unique across every route and kind/);

    const collision = structuredClone(request(world));
    const existingNodeId = world.graph.nodes.find((node) => node.type === "outcome")!.id;
    const priorRiskId = collision.routes[0].risks[0].id;
    collision.routes[0].risks[0].id = existingNodeId;
    for (const item of collision.routes[0].workItems) {
      item.riskIds = item.riskIds.map((id) => id === priorRiskId ? existingNodeId : id);
    }
    expect(() => planRoutes(world, collision)).toThrow(/collides with an existing non-plan graph node/);
  });

  it("rejects task proposals without risk, evidence, maintenance, and stop-loss traceability", () => {
    const world = twoRouteWorld("business_launch");
    const payload = request(world) as unknown as Record<string, unknown>;
    const routes = payload.routes as Array<Record<string, unknown>>;
    const workItems = routes[0].workItems as Array<Record<string, unknown>>;
    workItems[0].riskIds = [];
    expect(() => routePlanningRequestSchema.parse(payload)).toThrow("riskIds");
  });
});
