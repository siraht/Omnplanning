import { randomUUID } from "node:crypto";
import type { PlanningWorld } from "../../src/domain/schema.js";
import {
  applyRoutePlanningResult,
  planRoutes,
  routePlanningRequestSchema,
  type RoutePlanningRequest,
  type RoutePlanningResult
} from "../../src/planning/routePlanner.js";
import { seedWorldFromTemplate } from "../../src/templates/templates.js";

function routeInput(routeId: string, suffix: "a" | "b", scores: [number, number], infeasible = false) {
  const validate = `milestone-${suffix}-validate`;
  const outcome = `milestone-${suffix}-outcome`;
  const discover = `task-${suffix}-discover`;
  const pilot = `task-${suffix}-pilot`;
  const maintain = `task-${suffix}-maintain`;
  const evidenceWork = `task-${suffix}-evidence`;
  const risk = `risk-${suffix}`;
  const evidence = `evidence-${suffix}`;
  const stop = `stop-${suffix}`;
  return {
    routeId,
    milestones: [
      { id: validate, label: `Validate route ${suffix}`, successEvidence: "An accepted discovery artifact satisfies the validation rule" },
      { id: outcome, label: `Resolve route ${suffix} outcome`, duePeriod: 6, successEvidence: "The frozen outcome rule resolves" }
    ],
    workItems: [
      {
        id: discover, kind: "task" as const, label: `Run route ${suffix} discovery`, milestoneId: validate,
        dependencies: [], durationPeriods: 1, resourceRequirements: { focus: infeasible ? 20 : 6 },
        riskIds: [risk], evidenceIds: [evidence], maintenanceIds: [maintain], stopLossIds: [stop]
      },
      {
        id: evidenceWork, kind: "evidence" as const, label: `Collect route ${suffix} decision evidence`, milestoneId: validate,
        dependencies: [discover], durationPeriods: 1, resourceRequirements: { focus: 2 }
      },
      {
        id: pilot, kind: "task" as const, label: `Run route ${suffix} bounded pilot`, milestoneId: outcome,
        dependencies: [discover, evidenceWork], durationPeriods: 1, resourceRequirements: { focus: 8 },
        riskIds: [risk], evidenceIds: [evidence], maintenanceIds: [maintain], stopLossIds: [stop]
      },
      {
        id: maintain, kind: "maintenance" as const, label: `Maintain route ${suffix} result`, milestoneId: outcome,
        dependencies: [pilot], durationPeriods: 1, resourceRequirements: { focus: 4 }
      }
    ],
    risks: [{ id: risk, label: `Route ${suffix} overload`, threatenedWorkItemIds: [discover, pilot], mitigation: "Keep scope bounded" }],
    evidenceNeeds: [{ id: evidence, label: `Route ${suffix} outcome evidence`, supportedWorkItemIds: [discover, pilot], resolutionRule: "Review an accepted artifact against the frozen rubric" }],
    stopLosses: [{ id: stop, label: `Stop route ${suffix}`, trigger: "The capacity constraint is breached twice", affectedWorkItemIds: [discover, pilot] }],
    utilityTermScores: { speed: scores[0], quality: scores[1] },
    stateTermScores: {
      normal: { speed: scores[0], quality: scores[1] },
      stress: { speed: Math.max(0, scores[0] - 10), quality: Math.max(0, scores[1] - 10) }
    },
    downsideExposure: 10,
    reversibilityLoss: 2,
    softConstraintValues: { load: suffix === "a" ? 12 : 8 }
  };
}

export function buildRoutePlanFixture(options: { infeasibleFirst?: boolean } = {}): {
  baseWorld: PlanningWorld;
  world: PlanningWorld;
  request: RoutePlanningRequest;
  result: RoutePlanningResult;
} {
  const seeded = seedWorldFromTemplate("business_launch", "Launch a bounded, evidence-backed pilot");
  const first = {
    ...seeded.routes[0],
    interventionPolicy: "Run a bounded direct pilot",
    routeChoiceWeight: { choiceSetId: `fixture:${seeded.case.id}`, weight: 0.5, rationale: "Declared test choice weight; not probability." }
  };
  const secondId = randomUUID();
  const second = {
    ...seeded.routes[0],
    id: secondId,
    interventionPolicy: "Run a partner-distributed pilot",
    pathNarrative: "Use a partner channel while preserving the same outcome contract.",
    routeChoiceWeight: { choiceSetId: `fixture:${seeded.case.id}`, weight: 0.5, rationale: "Declared test choice weight; not probability." },
    outcomeProbabilityAssessment: {
      ...seeded.routes[0].outcomeProbabilityAssessment,
      id: randomUUID(),
      policyContext: "Run a partner-distributed pilot"
    }
  };
  const routeNode = seeded.graph.nodes.find((node) => node.type === "route")!;
  const outcomeNode = seeded.graph.nodes.find((node) => node.type === "outcome")!;
  const secondNode = { ...routeNode, id: randomUUID(), label: second.interventionPolicy, payloadRef: secondId };
  const baseWorld: PlanningWorld = {
    ...seeded,
    routes: [first, second],
    scenarioSpec: { ...seeded.scenarioSpec, interventionPolicies: [first.interventionPolicy, second.interventionPolicy] },
    graph: {
      nodes: [...seeded.graph.nodes, secondNode],
      edges: [...seeded.graph.edges, { id: randomUUID(), fromNodeId: secondNode.id, toNodeId: outcomeNode.id, type: "targets", mechanismAssumptions: [] }]
    }
  };
  const request = routePlanningRequestSchema.parse({
    periods: 6,
    periodLabel: "week",
    resources: [{ id: "focus", label: "Focus hours", capacityPerPeriod: 10 }],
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
    softConstraints: [{ id: "load", label: "Preferred weekly load", operator: "lte", threshold: 10, unit: "hours", penaltyPerUnit: 2, provenance: ["user-confirmed preference"] }],
    routes: [
      routeInput(first.id, "a", [90, 40], options.infeasibleFirst),
      routeInput(second.id, "b", [40, 90])
    ]
  });
  const result = planRoutes(baseWorld, request);
  const world = applyRoutePlanningResult(baseWorld, result, result.previewHash, {
    actorId: "fixture-user",
    actorType: "user",
    source: "route plan fixture"
  });
  return { baseWorld, world, request, result };
}
