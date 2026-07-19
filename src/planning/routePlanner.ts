import { randomUUID } from "node:crypto";
import { z } from "zod";
import { CURRENT_SCHEMA_VERSION, type PlanningWorld } from "../domain/schema.js";
import { hashJson, validatePlanningWorld } from "../domain/validation.js";
import { executionProblemSchema, solveExecutionPlan, type ExecutionSolution } from "./solver.js";

const nonEmpty = z.string().trim().min(1);
const identifier = z.string().trim().min(1).regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/);
const sameMembers = (left: string[], right: string[]) =>
  left.length === right.length && left.every((item) => right.includes(item));

const preferenceTermSchema = z.object({
  id: identifier,
  label: nonEmpty,
  weight: z.number().nonnegative(),
  weightRange: z.tuple([z.number().nonnegative(), z.number().nonnegative()]),
  unit: nonEmpty,
  defaulted: z.boolean()
}).superRefine((term, context) => {
  if (term.weightRange[0] > term.weightRange[1]) {
    context.addIssue({ code: "custom", path: ["weightRange"], message: "weight range must be ordered" });
  }
  if (term.weight < term.weightRange[0] || term.weight > term.weightRange[1]) {
    context.addIssue({ code: "custom", path: ["weight"], message: "weight must fall inside its declared range" });
  }
});

const milestoneSchema = z.object({
  id: identifier,
  label: nonEmpty,
  duePeriod: z.number().int().min(1).optional(),
  successEvidence: nonEmpty
});

const workItemSchema = z.object({
  id: identifier,
  kind: z.enum(["task", "maintenance", "evidence"]),
  label: nonEmpty,
  milestoneId: identifier,
  dependencies: z.array(identifier).default([]),
  durationPeriods: z.number().int().min(1).max(520).default(1),
  resourceRequirements: z.record(identifier, z.number().positive()).default({}),
  earliestPeriod: z.number().int().min(1).default(1),
  deadlinePeriod: z.number().int().min(1).optional(),
  riskIds: z.array(identifier).default([]),
  evidenceIds: z.array(identifier).default([]),
  maintenanceIds: z.array(identifier).default([]),
  stopLossIds: z.array(identifier).default([])
}).superRefine((item, context) => {
  if (item.kind === "task") {
    for (const [field, values] of [
      ["riskIds", item.riskIds],
      ["evidenceIds", item.evidenceIds],
      ["maintenanceIds", item.maintenanceIds],
      ["stopLossIds", item.stopLossIds]
    ] as const) {
      if (values.length === 0) {
        context.addIssue({ code: "custom", path: [field], message: `route tasks require at least one ${field}` });
      }
    }
  }
});

const riskSchema = z.object({
  id: identifier,
  label: nonEmpty,
  threatenedWorkItemIds: z.array(identifier).min(1),
  mitigation: nonEmpty
});

const evidenceNeedSchema = z.object({
  id: identifier,
  label: nonEmpty,
  supportedWorkItemIds: z.array(identifier).min(1),
  resolutionRule: nonEmpty
});

const stopLossSchema = z.object({
  id: identifier,
  label: nonEmpty,
  trigger: nonEmpty,
  affectedWorkItemIds: z.array(identifier).min(1)
});

const softConstraintSchema = z.object({
  id: identifier,
  label: nonEmpty,
  operator: z.enum(["lte", "gte"]),
  threshold: z.number(),
  unit: nonEmpty,
  penaltyPerUnit: z.number().nonnegative(),
  provenance: z.array(nonEmpty).min(1)
});

const routePlanInputSchema = z.object({
  routeId: nonEmpty,
  milestones: z.array(milestoneSchema).min(1).max(50),
  workItems: z.array(workItemSchema).min(1).max(500),
  risks: z.array(riskSchema).min(1).max(100),
  evidenceNeeds: z.array(evidenceNeedSchema).min(1).max(100),
  stopLosses: z.array(stopLossSchema).min(1).max(100),
  utilityTermScores: z.record(identifier, z.number().min(0).max(100)),
  stateTermScores: z.record(identifier, z.record(identifier, z.number().min(0).max(100))),
  downsideExposure: z.number().nonnegative(),
  reversibilityLoss: z.number().nonnegative(),
  softConstraintValues: z.record(identifier, z.number())
});

export const routePlanningRequestSchema = z.object({
  periods: z.number().int().min(1).max(520),
  periodLabel: nonEmpty,
  maxScheduleSearchStates: z.number().int().min(1).max(1_000_000).default(100_000),
  resources: executionProblemSchema.shape.resources,
  preferences: z.object({
    confirmed: z.literal(true),
    decisionRule: z.enum(["max_net_utility", "minimax_regret", "maximin"]),
    terms: z.array(preferenceTermSchema).min(1).max(6),
    riskAversion: z.number().nonnegative(),
    robustnessThresholds: z.object({
      moderate: z.number().min(0).max(100),
      strong: z.number().min(0).max(100)
    })
  }),
  states: z.array(z.object({ id: identifier, label: nonEmpty })).min(1).max(20),
  softConstraints: z.array(softConstraintSchema).max(50).default([]),
  routes: z.array(routePlanInputSchema).min(2).max(20)
}).superRefine((request, context) => {
  const termIds = request.preferences.terms.map((term) => term.id);
  const stateIds = request.states.map((state) => state.id);
  const resourceIds = request.resources.map((resource) => resource.id);
  for (const [label, ids] of [
    ["preference term", termIds],
    ["state", stateIds],
    ["resource", resourceIds],
    ["route", request.routes.map((route) => route.routeId)]
  ] as const) {
    if (ids.length !== new Set(ids).size) {
      context.addIssue({ code: "custom", message: `${label} ids must be unique` });
    }
  }
  if (request.preferences.terms.reduce((sum, term) => sum + term.weight, 0) <= 0) {
    context.addIssue({ code: "custom", path: ["preferences", "terms"], message: "at least one preference weight must be positive" });
  }
  if (request.preferences.robustnessThresholds.strong < request.preferences.robustnessThresholds.moderate) {
    context.addIssue({
      code: "custom",
      path: ["preferences", "robustnessThresholds"],
      message: "strong robustness threshold must be at least moderate"
    });
  }
  const softIds = request.softConstraints.map((constraint) => constraint.id);
  if (softIds.length !== new Set(softIds).size) {
    context.addIssue({ code: "custom", path: ["softConstraints"], message: "soft constraint ids must be unique" });
  }
  const plannedNodeOwners = new Map<string, string>();
  for (const [routeIndex, route] of request.routes.entries()) {
    const milestoneIds = route.milestones.map((milestone) => milestone.id);
    const itemIds = route.workItems.map((item) => item.id);
    const riskIds = route.risks.map((risk) => risk.id);
    const evidenceIds = route.evidenceNeeds.map((evidence) => evidence.id);
    const stopLossIds = route.stopLosses.map((stopLoss) => stopLoss.id);
    const maintenanceIds = route.workItems.filter((item) => item.kind === "maintenance").map((item) => item.id);
    for (const [label, ids] of [
      ["milestone", milestoneIds],
      ["work item", itemIds],
      ["risk", riskIds],
      ["evidence", evidenceIds],
      ["stop loss", stopLossIds]
    ] as const) {
      if (ids.length !== new Set(ids).size) {
        context.addIssue({ code: "custom", path: ["routes", routeIndex], message: `${label} ids must be unique within a route` });
      }
      for (const id of new Set(ids)) {
        const owner = plannedNodeOwners.get(id);
        if (owner) {
          context.addIssue({
            code: "custom",
            path: ["routes", routeIndex],
            message: `planned node id ${id} is already used by ${owner}; graph node ids must be unique across every route and kind`
          });
        } else {
          plannedNodeOwners.set(id, `route ${routeIndex + 1} ${label}`);
        }
      }
    }
    if (route.milestones.some((milestone) => milestone.duePeriod && milestone.duePeriod > request.periods)) {
      context.addIssue({ code: "custom", path: ["routes", routeIndex, "milestones"], message: "milestone due period exceeds horizon" });
    }
    for (const [itemIndex, item] of route.workItems.entries()) {
      const path = ["routes", routeIndex, "workItems", itemIndex];
      if (!milestoneIds.includes(item.milestoneId)) context.addIssue({ code: "custom", path, message: "work item milestone is unknown" });
      if (item.dependencies.some((id) => !itemIds.includes(id))) context.addIssue({ code: "custom", path, message: "work item dependency is unknown" });
      if (Object.keys(item.resourceRequirements).some((id) => !resourceIds.includes(id))) context.addIssue({ code: "custom", path, message: "work item resource is unknown" });
      if (item.riskIds.some((id) => !riskIds.includes(id))) context.addIssue({ code: "custom", path, message: "work item risk trace is unknown" });
      if (item.evidenceIds.some((id) => !evidenceIds.includes(id))) context.addIssue({ code: "custom", path, message: "work item evidence trace is unknown" });
      if (item.maintenanceIds.some((id) => !maintenanceIds.includes(id))) context.addIssue({ code: "custom", path, message: "work item maintenance trace is unknown" });
      if (item.stopLossIds.some((id) => !stopLossIds.includes(id))) context.addIssue({ code: "custom", path, message: "work item stop-loss trace is unknown" });
    }
    for (const risk of route.risks) {
      if (risk.threatenedWorkItemIds.some((id) => !itemIds.includes(id))) {
        context.addIssue({ code: "custom", path: ["routes", routeIndex, "risks"], message: "risk threatens an unknown work item" });
      }
    }
    for (const evidence of route.evidenceNeeds) {
      if (evidence.supportedWorkItemIds.some((id) => !itemIds.includes(id))) {
        context.addIssue({ code: "custom", path: ["routes", routeIndex, "evidenceNeeds"], message: "evidence supports an unknown work item" });
      }
    }
    for (const stopLoss of route.stopLosses) {
      if (stopLoss.affectedWorkItemIds.some((id) => !itemIds.includes(id))) {
        context.addIssue({ code: "custom", path: ["routes", routeIndex, "stopLosses"], message: "stop loss affects an unknown work item" });
      }
    }
    if (!sameMembers(Object.keys(route.utilityTermScores), termIds)) {
      context.addIssue({ code: "custom", path: ["routes", routeIndex, "utilityTermScores"], message: "route utility scores must match preference terms" });
    }
    if (!sameMembers(Object.keys(route.stateTermScores), stateIds)) {
      context.addIssue({ code: "custom", path: ["routes", routeIndex, "stateTermScores"], message: "route state scores must match declared states" });
    }
    for (const scores of Object.values(route.stateTermScores)) {
      if (!sameMembers(Object.keys(scores), termIds)) {
        context.addIssue({ code: "custom", path: ["routes", routeIndex, "stateTermScores"], message: "state term scores must match preference terms" });
      }
    }
    if (!sameMembers(Object.keys(route.softConstraintValues), softIds)) {
      context.addIssue({ code: "custom", path: ["routes", routeIndex, "softConstraintValues"], message: "soft constraint values must match declarations" });
    }
  }
});

export type RoutePlanningRequest = z.infer<typeof routePlanningRequestSchema>;

export type SemanticMeasure = {
  kind: "multiattribute_utility" | "soft_constraint_penalty" | "downside_loss" | "regret" | "robust_utility" | "net_utility";
  value: number;
  unit: "utility_points";
  direction: "maximize" | "minimize";
  semantics: string;
  provenance: string[];
};

export type PlannedNode = {
  id: string;
  routeId: string;
  kind: "task" | "maintenance" | "evidence" | "milestone" | "risk" | "stop_loss";
  label: string;
  duePeriod?: number;
  dependencies: string[];
  traceability: {
    outcomeContractId: string;
    milestoneId?: string;
    riskIds: string[];
    evidenceIds: string[];
    maintenanceIds: string[];
    stopLossIds: string[];
  };
};

export type RoutePlanAnalysis = {
  routeId: string;
  feasibility: "feasible" | "infeasible" | "budget_exhausted";
  schedule: ExecutionSolution;
  nodes: PlannedNode[];
  hardConstraintFailures: string[];
  softConstraintResults: Array<{
    constraintId: string;
    value: number;
    threshold: number;
    unit: string;
    violation: number;
    penalty: number;
  }>;
  measures: Record<SemanticMeasure["kind"], SemanticMeasure>;
  stateUtilities: Record<string, number>;
  robustness: "not_established" | "weak" | "moderate" | "strong";
};

export type RoutePlanningResult = {
  contractVersion: "1.0";
  baseVersionId: string;
  baseSnapshotHash: string;
  requestHash: string;
  requestSnapshot: RoutePlanningRequest;
  previewHash: string;
  semantics: "constraint-first route comparison; measures are utility/loss quantities, never probabilities";
  preferenceContract: {
    confirmed: true;
    terms: Array<{
      id: string;
      label: string;
      normalizedWeight: number;
      weightRange: [number, number];
      unit: string;
      defaulted: boolean;
    }>;
    riskAversion: number;
  };
  plans: RoutePlanAnalysis[];
  comparison: {
    decisionRule: RoutePlanningRequest["preferences"]["decisionRule"];
    recommendedRouteId?: string;
    recommendationStatus: "stable" | "preference_sensitive" | "no_feasible_route" | "schedule_budget_exhausted";
    feasibleRouteIds: string[];
    sensitivityWinners: string[];
    reversalConditions: Array<{ weights: Record<string, number>; winner: string }>;
    preservedProbabilityAssessmentHashes: Record<string, string>;
  };
  diagnostics: string[];
};

function normalizedWeights(terms: RoutePlanningRequest["preferences"]["terms"], overrides?: Record<string, number>) {
  const weights = Object.fromEntries(terms.map((term) => [term.id, overrides?.[term.id] ?? term.weight]));
  const total = Object.values(weights).reduce((sum, value) => sum + value, 0);
  if (total <= 0) throw new Error("preference weights must retain positive mass");
  return Object.fromEntries(Object.entries(weights).map(([id, value]) => [id, value / total]));
}

function weightedScore(scores: Record<string, number>, weights: Record<string, number>) {
  return Object.entries(weights).reduce((sum, [termId, weight]) => sum + weight * scores[termId], 0);
}

function measure(kind: SemanticMeasure["kind"], value: number, provenance: string[]): SemanticMeasure {
  const minimize = new Set<SemanticMeasure["kind"]>(["soft_constraint_penalty", "downside_loss", "regret"]);
  return {
    kind,
    value,
    unit: "utility_points",
    direction: minimize.has(kind) ? "minimize" : "maximize",
    semantics: `${kind.replaceAll("_", " ")}; this is not a probability or calibration claim`,
    provenance
  };
}

function milestoneDuePeriods(route: RoutePlanningRequest["routes"][number], periods: number) {
  const spacing = Math.max(1, Math.floor((periods - 1) / Math.max(1, route.milestones.length)));
  return new Map(
    route.milestones.map((milestone, index) => [
      milestone.id,
      milestone.duePeriod ?? Math.max(1, periods - (route.milestones.length - index - 1) * spacing)
    ])
  );
}

function softConstraintPenalty(
  request: RoutePlanningRequest,
  route: RoutePlanningRequest["routes"][number]
) {
  return request.softConstraints.map((constraint) => {
    const value = route.softConstraintValues[constraint.id];
    const violation = constraint.operator === "lte"
      ? Math.max(0, value - constraint.threshold)
      : Math.max(0, constraint.threshold - value);
    return {
      constraintId: constraint.id,
      value,
      threshold: constraint.threshold,
      unit: constraint.unit,
      violation,
      penalty: violation * constraint.penaltyPerUnit
    };
  });
}

function planNodes(world: PlanningWorld, route: RoutePlanningRequest["routes"][number], due: Map<string, number>): PlannedNode[] {
  return [
    ...route.milestones.map((milestone) => ({
      id: milestone.id,
      routeId: route.routeId,
      kind: "milestone" as const,
      label: milestone.label,
      duePeriod: due.get(milestone.id),
      dependencies: [],
      traceability: {
        outcomeContractId: world.outcome.id,
        riskIds: [],
        evidenceIds: [],
        maintenanceIds: [],
        stopLossIds: []
      }
    })),
    ...route.workItems.map((item) => ({
      id: item.id,
      routeId: route.routeId,
      kind: item.kind,
      label: item.label,
      duePeriod: item.deadlinePeriod ?? due.get(item.milestoneId),
      dependencies: item.dependencies,
      traceability: {
        outcomeContractId: world.outcome.id,
        milestoneId: item.milestoneId,
        riskIds: item.riskIds,
        evidenceIds: item.evidenceIds,
        maintenanceIds: item.maintenanceIds,
        stopLossIds: item.stopLossIds
      }
    })),
    ...route.risks.map((risk) => ({
      id: risk.id,
      routeId: route.routeId,
      kind: "risk" as const,
      label: `${risk.label} · mitigation: ${risk.mitigation}`,
      dependencies: [],
      traceability: {
        outcomeContractId: world.outcome.id,
        riskIds: [risk.id],
        evidenceIds: [],
        maintenanceIds: [],
        stopLossIds: []
      }
    })),
    ...route.evidenceNeeds.map((evidence) => ({
      id: evidence.id,
      routeId: route.routeId,
      kind: "evidence" as const,
      label: `${evidence.label} · resolves: ${evidence.resolutionRule}`,
      dependencies: [],
      traceability: {
        outcomeContractId: world.outcome.id,
        riskIds: [],
        evidenceIds: [evidence.id],
        maintenanceIds: [],
        stopLossIds: []
      }
    })),
    ...route.stopLosses.map((stopLoss) => ({
      id: stopLoss.id,
      routeId: route.routeId,
      kind: "stop_loss" as const,
      label: `${stopLoss.label} · trigger: ${stopLoss.trigger}`,
      dependencies: [],
      traceability: {
        outcomeContractId: world.outcome.id,
        riskIds: [],
        evidenceIds: [],
        maintenanceIds: [],
        stopLossIds: [stopLoss.id]
      }
    }))
  ];
}

function routeWinner(
  plans: RoutePlanAnalysis[],
  rule: RoutePlanningRequest["preferences"]["decisionRule"]
) {
  if (plans.some((plan) => plan.feasibility === "budget_exhausted")) return undefined;
  const feasible = plans.filter((plan) => plan.feasibility === "feasible");
  if (!feasible.length) return undefined;
  if (rule === "minimax_regret") {
    return [...feasible].sort((left, right) => left.measures.regret.value - right.measures.regret.value || left.routeId.localeCompare(right.routeId))[0].routeId;
  }
  const measureKind = rule === "maximin" ? "robust_utility" : "net_utility";
  return [...feasible].sort((left, right) => right.measures[measureKind].value - left.measures[measureKind].value || left.routeId.localeCompare(right.routeId))[0].routeId;
}

function analyzeWithWeights(
  world: PlanningWorld,
  request: RoutePlanningRequest,
  weights: Record<string, number>
): RoutePlanAnalysis[] {
  const preliminary = request.routes.map((route) => {
    const due = milestoneDuePeriods(route, request.periods);
    const schedule = solveExecutionPlan(world, {
      periods: request.periods,
      periodLabel: request.periodLabel,
      schedulingDirection: "backward",
      maxExpandedStates: request.maxScheduleSearchStates,
      resources: request.resources,
      tasks: route.workItems.map((item) => ({
        id: item.id,
        routeId: route.routeId,
        label: item.label,
        dependencies: item.dependencies,
        resourceRequirements: item.resourceRequirements,
        durationPeriods: item.durationPeriods,
        earliestPeriod: item.earliestPeriod,
        deadlinePeriod: item.deadlinePeriod ?? due.get(item.milestoneId)
      }))
    });
    const soft = softConstraintPenalty(request, route);
    const multiattribute = weightedScore(route.utilityTermScores, weights);
    const penalty = soft.reduce((sum, item) => sum + item.penalty, 0);
    const net = multiattribute - penalty - request.preferences.riskAversion * route.downsideExposure - route.reversibilityLoss;
    const stateUtilities = Object.fromEntries(
      request.states.map((state) => [state.id, weightedScore(route.stateTermScores[state.id], weights)])
    );
    return { route, schedule, soft, multiattribute, penalty, net, stateUtilities, due };
  });
  const feasible = preliminary.filter((item) => item.schedule.status === "feasible");
  const stateBest = Object.fromEntries(
    request.states.map((state) => [
      state.id,
      feasible.length ? Math.max(...feasible.map((item) => item.stateUtilities[state.id])) : 0
    ])
  );
  return preliminary.map(({ route, schedule, soft, multiattribute, penalty, net, stateUtilities, due }) => {
    const regret = schedule.status === "feasible"
      ? Math.max(...request.states.map((state) => stateBest[state.id] - stateUtilities[state.id]))
      : 100;
    const robust = Math.min(...Object.values(stateUtilities));
    const thresholds = request.preferences.robustnessThresholds;
    const robustness = schedule.status !== "feasible"
      ? "not_established" as const
      : robust >= thresholds.strong
        ? "strong" as const
        : robust >= thresholds.moderate
          ? "moderate" as const
          : "weak" as const;
    const provenance = [
      `route-planning-request:${hashJson(request)}`,
      `route:${route.routeId}`,
      "user-confirmed utility terms and weights"
    ];
    return {
      routeId: route.routeId,
      feasibility: schedule.status,
      schedule,
      nodes: planNodes(world, route, due),
      hardConstraintFailures: schedule.unscheduledTasks.map((item) => `${item.taskId}: ${item.reason}`),
      softConstraintResults: soft,
      measures: {
        multiattribute_utility: measure("multiattribute_utility", multiattribute, provenance),
        soft_constraint_penalty: measure("soft_constraint_penalty", penalty, provenance),
        downside_loss: measure("downside_loss", route.downsideExposure, provenance),
        regret: measure("regret", regret, provenance),
        robust_utility: measure("robust_utility", robust, provenance),
        net_utility: measure("net_utility", net, provenance)
      },
      stateUtilities,
      robustness
    };
  });
}

function sensitivitySettings(terms: RoutePlanningRequest["preferences"]["terms"]) {
  const settings: Record<string, number>[] = [];
  const combinations = 2 ** terms.length;
  for (let mask = 0; mask < combinations; mask += 1) {
    const raw = Object.fromEntries(
      terms.map((term, index) => [term.id, term.weightRange[(mask >> index) & 1]])
    );
    if (Object.values(raw).some((value) => value > 0)) settings.push(normalizedWeights(terms, raw));
  }
  return settings;
}

export function planRoutes(world: PlanningWorld, input: unknown): RoutePlanningResult {
  const request = routePlanningRequestSchema.parse(input);
  const baseVersion = world.planVersions.at(-1);
  if (!baseVersion) throw new Error("route planning requires a versioned planning world");
  const worldRouteIds = new Set(world.routes.map((route) => route.id));
  for (const route of request.routes) {
    if (!worldRouteIds.has(route.routeId)) throw new Error(`route planning input refers to unknown route ${route.routeId}`);
  }
  const plannedNodeIds = new Set(request.routes.flatMap((route) => [
    ...route.milestones.map((item) => item.id),
    ...route.workItems.map((item) => item.id),
    ...route.risks.map((item) => item.id),
    ...route.evidenceNeeds.map((item) => item.id),
    ...route.stopLosses.map((item) => item.id)
  ]));
  const collision = world.graph.nodes.find(
    (node) => plannedNodeIds.has(node.id) && !node.payloadRef?.startsWith("route-plan:")
  );
  if (collision) throw new Error(`planned node id ${collision.id} collides with an existing non-plan graph node`);
  const weights = normalizedWeights(request.preferences.terms);
  const plans = analyzeWithWeights(world, request, weights);
  const scheduleBudgetExhausted = plans.some((plan) => plan.feasibility === "budget_exhausted");
  const recommendedRouteId = routeWinner(plans, request.preferences.decisionRule);
  const reversals = scheduleBudgetExhausted ? [] : sensitivitySettings(request.preferences.terms)
    .map((setting) => ({
      weights: setting,
      winner: routeWinner(analyzeWithWeights(world, request, setting), request.preferences.decisionRule)
    }))
    .filter((item): item is { weights: Record<string, number>; winner: string } => Boolean(item.winner));
  const sensitivityWinners = [...new Set(reversals.map((item) => item.winner))].sort();
  const preview = {
    contractVersion: "1.0" as const,
    baseVersionId: baseVersion.id,
    baseSnapshotHash: baseVersion.snapshotHash,
    requestHash: hashJson(request),
    requestSnapshot: request,
    semantics: "constraint-first route comparison; measures are utility/loss quantities, never probabilities",
    preferenceContract: {
      confirmed: true,
      terms: request.preferences.terms.map((term) => ({
        id: term.id,
        label: term.label,
        normalizedWeight: weights[term.id],
        weightRange: term.weightRange,
        unit: term.unit,
        defaulted: term.defaulted
      })),
      riskAversion: request.preferences.riskAversion
    },
    plans,
    comparison: {
      decisionRule: request.preferences.decisionRule,
      recommendedRouteId,
      recommendationStatus: scheduleBudgetExhausted
        ? "schedule_budget_exhausted"
        : !recommendedRouteId
        ? "no_feasible_route"
        : sensitivityWinners.length > 1
          ? "preference_sensitive"
          : "stable",
      feasibleRouteIds: plans.filter((plan) => plan.feasibility === "feasible").map((plan) => plan.routeId),
      sensitivityWinners,
      reversalConditions: reversals.filter((item) => item.winner !== recommendedRouteId),
      preservedProbabilityAssessmentHashes: Object.fromEntries(
        world.routes.map((route) => [route.id, hashJson(route.outcomeProbabilityAssessment)])
      )
    },
    diagnostics: [
      "Hard schedule constraints exclude routes before the declared decision rule runs.",
      "Soft penalties, utility, downside, regret, and robustness retain separate semantic measures.",
      "Preference sensitivity never changes or normalizes route outcome forecasts.",
      ...(scheduleBudgetExhausted ? ["At least one route reached the schedule-search budget, so no route recommendation or approval claim is available."] : [])
    ]
  } satisfies Omit<RoutePlanningResult, "previewHash">;
  return { ...preview, previewHash: hashJson(preview) };
}

function graphNodeType(kind: PlannedNode["kind"]) {
  if (kind === "milestone") return { layer: "operational" as const, type: "milestone" as const };
  if (kind === "risk") return { layer: "epistemic" as const, type: "risk" as const };
  if (kind === "evidence") return { layer: "epistemic" as const, type: "evidence" as const };
  if (kind === "stop_loss") return { layer: "operational" as const, type: "constraint" as const };
  return { layer: "operational" as const, type: "task" as const };
}

export function applyRoutePlanningResult(
  world: PlanningWorld,
  result: RoutePlanningResult,
  previewHash: string,
  actorSource: NonNullable<PlanningWorld["actorSource"]>
): PlanningWorld {
  if (result.plans.some((plan) => plan.feasibility === "budget_exhausted")) {
    throw new Error("route planning cannot be approved while schedule feasibility is unresolved; increase the search budget or simplify the schedule");
  }
  const { previewHash: storedPreviewHash, ...preview } = result;
  if (previewHash !== storedPreviewHash || hashJson(preview) !== storedPreviewHash) {
    throw new Error("route planning preview hash is stale or does not match the approved analysis");
  }
  const currentVersion = world.planVersions.at(-1);
  if (
    !currentVersion ||
    currentVersion.id !== result.baseVersionId ||
    currentVersion.snapshotHash !== result.baseSnapshotHash
  ) {
    throw new Error("route planning preview is stale; create a new preview against the current plan version");
  }
  if (hashJson(result.requestSnapshot) !== result.requestHash) {
    throw new Error("route planning request snapshot does not match its frozen request hash");
  }
  const now = new Date().toISOString();
  const generatedIds = new Set(result.plans.flatMap((plan) => plan.nodes.map((node) => node.id)));
  if (world.graph.nodes.some((node) => generatedIds.has(node.id) && !node.payloadRef?.startsWith("route-plan:"))) {
    throw new Error("route plan node ids collide with existing non-plan graph nodes");
  }
  const removedIds = new Set(
    world.graph.nodes
      .filter((node) => world.tasks.some((task) => task.id === node.id) || node.payloadRef?.startsWith("route-plan:"))
      .map((node) => node.id)
  );
  const retainedNodes = world.graph.nodes.filter((node) => !removedIds.has(node.id));
  const retainedEdges = world.graph.edges.filter(
    (edge) => !removedIds.has(edge.fromNodeId) && !removedIds.has(edge.toNodeId)
  );
  const generatedNodes: PlanningWorld["graph"]["nodes"] = [];
  const generatedEdges: PlanningWorld["graph"]["edges"] = [];
  const tasks: PlanningWorld["tasks"] = [];
  for (const plan of result.plans) {
    const routeNode = world.graph.nodes.find((node) => node.type === "route" && node.payloadRef === plan.routeId);
    if (!routeNode) throw new Error(`route ${plan.routeId} has no strategic graph node`);
    for (const node of plan.nodes) {
      const graphType = graphNodeType(node.kind);
      const priorTask = graphType.type === "task" ? world.tasks.find((task) => task.id === node.id) : undefined;
      const preservedTerminal = priorTask?.execution?.status === "completed" || priorTask?.execution?.status === "cancelled";
      const graphNode = {
        id: node.id,
        ...graphType,
        label: node.label,
        status: "assumed" as const,
        payloadRef: `route-plan:${result.requestHash}:${node.id}`,
        ...(graphType.type === "task"
          ? {
              execution: {
                ...(priorTask?.execution ?? {
                  status: "queued" as const,
                  updatedAt: now,
                  rationale: `Approved backwards route plan for ${plan.routeId}.`,
                  completionEvidenceIds: []
                }),
                ...(plan.feasibility === "infeasible" && !preservedTerminal
                  ? {
                      status: "blocked" as const,
                      updatedAt: now,
                      rationale: `Hard constraints prevent this route from being scheduled: ${plan.hardConstraintFailures.join("; ")}`
                    }
                  : {})
              }
            }
          : {})
      };
      generatedNodes.push(graphNode);
      if (graphType.type === "task") tasks.push(graphNode);
      if (node.kind === "milestone") {
        generatedEdges.push({
          id: randomUUID(),
          fromNodeId: node.id,
          toNodeId: routeNode.id,
          type: "supports",
          strength: "strong",
          confidence: "medium",
          mechanismAssumptions: []
        });
      }
      if ((node.kind === "task" || node.kind === "maintenance" || node.kind === "evidence") && node.traceability.milestoneId) {
        generatedEdges.push({
          id: randomUUID(),
          fromNodeId: node.id,
          toNodeId: node.traceability.milestoneId,
          type: graphType.layer === "operational" ? "enables" : "supports",
          ...(graphType.layer === "epistemic" ? { strength: "moderate" as const, confidence: "medium" as const } : {}),
          mechanismAssumptions: []
        });
      }
      for (const dependency of node.dependencies) {
        const dependencyNode = plan.nodes.find((candidate) => candidate.id === dependency);
        const dependencyGraphType = dependencyNode ? graphNodeType(dependencyNode.kind) : undefined;
        const crossLayer = dependencyGraphType && dependencyGraphType.layer !== graphType.layer;
        generatedEdges.push({
          id: randomUUID(),
          fromNodeId: dependency,
          toNodeId: node.id,
          type: crossLayer ? "supports" : "sequence",
          ...(crossLayer ? { strength: "strong" as const, confidence: "medium" as const } : {}),
          mechanismAssumptions: []
        });
      }
      if (graphType.type === "task") {
        for (const riskId of node.traceability.riskIds) {
          generatedEdges.push({ id: randomUUID(), fromNodeId: riskId, toNodeId: node.id, type: "threatens", strength: "moderate", confidence: "medium", mechanismAssumptions: [] });
        }
        for (const evidenceId of node.traceability.evidenceIds) {
          generatedEdges.push({ id: randomUUID(), fromNodeId: evidenceId, toNodeId: node.id, type: "supports", strength: "moderate", confidence: "medium", mechanismAssumptions: [] });
        }
      }
    }
    for (const node of plan.nodes.filter((item) => item.kind === "stop_loss")) {
      generatedEdges.push({ id: randomUUID(), fromNodeId: node.id, toNodeId: routeNode.id, type: "threatens", strength: "strong", confidence: "high", mechanismAssumptions: [] });
    }
  }
  const updatedRoutes = world.routes.map((route) => {
    const plan = result.plans.find((candidate) => candidate.routeId === route.id);
    if (!plan) return route;
    return {
      ...route,
      updatedAt: now,
      actorSource,
      utility: {
        utilityFunctionId: `confirmed-route-plan:${result.requestHash}`,
        scale: "normalized 0-100 utility points",
        direction: "maximize" as const,
        transform: "weighted additive utility minus separately displayed soft penalties, downside, and reversibility loss",
        expectedUtility: plan.measures.net_utility.value,
        terms: result.preferenceContract.terms.map((term) => ({
          id: term.id,
          label: term.label,
          weight: term.normalizedWeight,
          unit: term.unit,
          defaulted: term.defaulted
        }))
      },
      downsideExposure: plan.measures.downside_loss.value,
      regret: plan.measures.regret.value,
      robustness: plan.robustness
    };
  });
  const routeNodeIds = new Map(
    world.graph.nodes
      .filter((node) => node.type === "route" && node.payloadRef)
      .map((node) => [node.id, node.payloadRef!])
  );
  const oldTaskRoutes = new Map<string, Set<string>>();
  for (const edge of world.graph.edges) {
    const routeId = routeNodeIds.get(edge.toNodeId);
    if (!routeId || !world.tasks.some((task) => task.id === edge.fromNodeId)) continue;
    const routes = oldTaskRoutes.get(edge.fromNodeId) ?? new Set<string>();
    routes.add(routeId);
    oldTaskRoutes.set(edge.fromNodeId, routes);
  }
  const plannedTaskIdsByRoute = new Map(
    result.plans.map((plan) => [
      plan.routeId,
      plan.nodes.filter((node) => graphNodeType(node.kind).type === "task").map((node) => node.id)
    ])
  );
  const checks = world.monitoring.checks.map((check) => {
    if (check.taskIds.length === 0) return check;
    const scopedRoutes = new Set(check.routeIds);
    if (scopedRoutes.size === 0) {
      for (const taskId of check.taskIds) {
        for (const routeId of oldTaskRoutes.get(taskId) ?? []) scopedRoutes.add(routeId);
      }
    }
    if (scopedRoutes.size === 0) {
      throw new Error(`monitoring check ${check.id} has task links that cannot be reconciled to a route`);
    }
    const taskIds = [...scopedRoutes].flatMap((routeId) => plannedTaskIdsByRoute.get(routeId) ?? []);
    return {
      ...check,
      updatedAt: now,
      actorSource,
      provenance: [...new Set([...check.provenance, `route-plan-task-reconciliation:${result.requestHash}`])],
      taskIds: [...new Set(taskIds)]
    };
  });
  const computationRun = {
    id: randomUUID(),
    schemaVersion: CURRENT_SCHEMA_VERSION as 1,
    createdAt: now,
    actorSource,
    provenance: [`route-planning-request:${result.requestHash}`, `world-version:${world.planVersions.at(-1)?.id ?? "unversioned"}`],
    methodUsed: "omnplanning:backwards_route_planner",
    inputSchemaVersions: [CURRENT_SCHEMA_VERSION],
    inputsHash: result.requestHash,
    codeModelVersion: "1.0.0",
    outputs: { routePlanning: result },
    diagnostics: result.diagnostics,
    uncertaintyStatus: "unknown" as const,
    warnings: ["All route measures are deterministic declared-preference analyses, not outcome probabilities."],
    disagreementWithOtherMethods: [],
    computationalBudget: { maxWallClockSeconds: 5, maxIterationsOrSamples: 64, memoryCeilingMb: 128 },
    outcomeStatus: "completed" as const
  };
  const proposed: PlanningWorld = {
    ...world,
    updatedAt: now,
    actorSource,
    case: {
      ...world.case,
      status: "active",
      updatedAt: now,
      actorSource
    },
    routes: updatedRoutes,
    tasks,
    monitoring: { ...world.monitoring, updatedAt: now, actorSource, checks },
    graph: { nodes: [...retainedNodes, ...generatedNodes], edges: [...retainedEdges, ...generatedEdges] },
    computationRuns: [...world.computationRuns, computationRun]
  };
  const validation = validatePlanningWorld(proposed);
  if (!validation.ok) throw new Error(`approved route plan is invalid: ${validation.errors.join("; ")}`);
  const preserved = result.comparison.preservedProbabilityAssessmentHashes;
  for (const route of proposed.routes) {
    if (preserved[route.id] && preserved[route.id] !== hashJson(route.outcomeProbabilityAssessment)) {
      throw new Error(`route plan changed outcome probability semantics for ${route.id}`);
    }
  }
  return proposed;
}
