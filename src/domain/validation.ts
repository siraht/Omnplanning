import { createHash } from "node:crypto";
import {
  planGraphSchema,
  planningWorldSchema,
  type PlanningWorld,
  type ProbabilityAssessment,
  type RouteScenario
} from "./schema.js";

type ValidationResult = {
  ok: boolean;
  errors: string[];
  warnings: string[];
};

const strategicTypes = new Set(["outcome", "state", "gap", "scenario", "route"]);
const operationalTypes = new Set(["action", "task", "milestone", "resource", "constraint"]);
const epistemicTypes = new Set(["evidence", "decision", "risk", "metric", "variable"]);

const validLayerTypes: Record<string, Set<string>> = {
  strategic: strategicTypes,
  operational: operationalTypes,
  epistemic: epistemicTypes
};

const allowedEdgeTypes: Record<string, Set<string>> = {
  strategic: new Set(["alternatives_to", "resolves", "targets", "causes"]),
  operational: new Set(["requires", "enables", "blocks", "sequence"]),
  epistemic: new Set(["measures", "updates", "assumes", "informs", "causes"]),
  cross: new Set(["supports", "affects", "selects", "threatens", "causes"])
};

export function hashJson(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function validateProbabilityCompatibility(
  left: ProbabilityAssessment,
  right: ProbabilityAssessment
): ValidationResult {
  const errors: string[] = [];
  if (left.eventDefinition !== right.eventDefinition) errors.push("event definitions differ");
  if (left.targetEstimand !== right.targetEstimand) errors.push("target estimands differ");
  if (left.horizon.label !== right.horizon.label || left.horizon.endsAt !== right.horizon.endsAt) errors.push("horizons differ");
  if (left.policyContext !== right.policyContext) errors.push("policy/intervention contexts differ");
  if (left.modelClass !== right.modelClass) errors.push("model classes differ");
  return { ok: errors.length === 0, errors, warnings: [] };
}

export function validateRouteWeightSets(routes: RouteScenario[]): ValidationResult {
  const errors: string[] = [];
  const choiceSets = new Map<string, number>();
  const budgets = new Map<string, number>();
  for (const route of routes) {
    if (route.outcomeProbabilityAssessment.semantics !== "route_outcome_under_policy") {
      errors.push(`route ${route.id} outcome assessment must use route_outcome_under_policy semantics`);
    }
    if (route.routeChoiceWeight) {
      choiceSets.set(
        route.routeChoiceWeight.choiceSetId,
        (choiceSets.get(route.routeChoiceWeight.choiceSetId) ?? 0) + route.routeChoiceWeight.weight
      );
    }
    for (const allocation of Object.values(route.portfolioAllocationWeights)) {
      budgets.set(allocation.resourceBudgetId, (budgets.get(allocation.resourceBudgetId) ?? 0) + allocation.weight);
    }
  }
  for (const [choiceSetId, total] of choiceSets) {
    if (Math.abs(total - 1) > 0.0001) {
      errors.push(`route-choice weights for ${choiceSetId} sum to ${total}, not 1`);
    }
  }
  for (const [budgetId, total] of budgets) {
    if (total > 1.0001) {
      errors.push(`portfolio allocation weights for ${budgetId} sum to ${total}, above 1`);
    }
  }
  return { ok: errors.length === 0, errors, warnings: [] };
}

export function validatePlanGraph(value: unknown): ValidationResult {
  const parsed = planGraphSchema.safeParse(value);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((issue) => issue.message), warnings: [] };
  }
  const errors: string[] = [];
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();
  for (const node of parsed.data.nodes) {
    if (nodeIds.has(node.id)) errors.push(`graph contains duplicate node id ${node.id}`);
    nodeIds.add(node.id);
  }
  for (const edge of parsed.data.edges) {
    if (edgeIds.has(edge.id)) errors.push(`graph contains duplicate edge id ${edge.id}`);
    edgeIds.add(edge.id);
  }
  const nodes = new Map(parsed.data.nodes.map((node) => [node.id, node]));
  for (const node of parsed.data.nodes) {
    if (!validLayerTypes[node.layer].has(node.type)) {
      errors.push(`node ${node.id} type ${node.type} is invalid for ${node.layer} layer`);
    }
  }
  for (const edge of parsed.data.edges) {
    const from = nodes.get(edge.fromNodeId);
    const to = nodes.get(edge.toNodeId);
    if (!from || !to) {
      errors.push(`edge ${edge.id} references missing nodes`);
      continue;
    }
    const bucket = from.layer === to.layer ? from.layer : "cross";
    if (!allowedEdgeTypes[bucket].has(edge.type)) {
      errors.push(`edge ${edge.id} type ${edge.type} is invalid for ${bucket} edges`);
    }
    if (bucket === "cross" && (!edge.strength || !edge.confidence)) {
      errors.push(`cross-layer edge ${edge.id} requires strength and confidence`);
    }
    if (edge.type === "causes" && (!edge.temporalDirection || !edge.evidenceStatus || !edge.identifiabilityStatus)) {
      errors.push(`causal edge ${edge.id} requires temporal direction, evidence status, and identifiability status`);
    }
  }
  return { ok: errors.length === 0, errors, warnings: [] };
}

export function validatePlanningWorld(value: unknown): ValidationResult {
  const parsed = planningWorldSchema.safeParse(value);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`), warnings: [] };
  }
  const world: PlanningWorld = parsed.data;
  const errors: string[] = [];
  const warnings: string[] = [];
  const requireUniqueIds = (label: string, records: Array<{ id: string }>) => {
    const ids = new Set<string>();
    for (const record of records) {
      if (ids.has(record.id)) errors.push(`${label} contains duplicate id ${record.id}`);
      ids.add(record.id);
    }
  };
  requireUniqueIds("routes", world.routes);
  requireUniqueIds("tasks", world.tasks);
  requireUniqueIds("evidence", world.evidence);
  requireUniqueIds("decisions", world.decisions);
  requireUniqueIds("reinterview queue", world.reinterviewQueue);
  requireUniqueIds("monitoring checks", world.monitoring.checks);
  requireUniqueIds("computation runs", world.computationRuns);
  requireUniqueIds("plan versions", world.planVersions);
  const graph = validatePlanGraph(world.graph);
  errors.push(...graph.errors);
  const weights = validateRouteWeightSets(world.routes);
  errors.push(...weights.errors);
  for (const route of world.routes) {
    if (route.outcomeContractId !== world.outcome.id) {
      errors.push(`route ${route.id} does not map to outcome contract ${world.outcome.id}`);
    }
  }
  const sensitive = world.case.domainTags.some((tag) => ["medical", "legal", "financial", "safety", "mental_health"].includes(tag));
  if (sensitive && !world.domainSafetyProfile) {
    errors.push("sensitive-domain cases require a DomainSafetyProfile");
  }
  for (const evidence of world.evidence) {
    if (evidence.affectedRoutes.length === 0 && evidence.affectedVariables.length === 0) {
      errors.push(`evidence ${evidence.id} must affect at least one route or variable`);
    }
    if (!evidence.updateRuleId && evidence.reviewStatus === "applied") {
      errors.push(`evidence ${evidence.id} cannot be applied without an explicit update rule`);
    }
  }
  const routeIds = new Set(world.routes.map((route) => route.id));
  const taskIds = new Set(world.tasks.map((task) => task.id));
  const evidenceIds = new Set(world.evidence.map((evidence) => evidence.id));
  for (const check of world.monitoring.checks) {
    const unknownRoutes = check.routeIds.filter((id) => !routeIds.has(id));
    const unknownTasks = check.taskIds.filter((id) => !taskIds.has(id));
    const unknownEvidence = check.evidenceIds.filter((id) => !evidenceIds.has(id));
    if (unknownRoutes.length) errors.push(`monitoring check ${check.id} references unknown routes: ${unknownRoutes.join(", ")}`);
    if (unknownTasks.length) errors.push(`monitoring check ${check.id} references unknown tasks: ${unknownTasks.join(", ")}`);
    if (unknownEvidence.length) errors.push(`monitoring check ${check.id} references unknown evidence: ${unknownEvidence.join(", ")}`);
  }
  if (world.evidence.length === 0) warnings.push("plan has no evidence records yet; recommendations must remain provisional");
  return { ok: errors.length === 0, errors, warnings };
}
