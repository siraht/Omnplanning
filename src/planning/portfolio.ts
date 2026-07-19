import { z } from "zod";
import { hashJson } from "../domain/validation.js";

const identifier = z.string().trim().min(1).regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/);
const nonEmpty = z.string().trim().min(1);
const routeReferenceSchema = z.object({ caseId: identifier, routeId: identifier });

const portfolioResourceSchema = z.object({
  id: identifier,
  label: nonEmpty,
  unit: nonEmpty,
  kind: z.enum(["consumable", "renewable"]),
  capacity: z.number().positive(),
  capacityByPeriod: z.record(z.string(), z.number().nonnegative()).default({}),
  protectedReserve: z.number().nonnegative().default(0).describe("Capacity held outside optional portfolio work as a hard floor.")
});

const portfolioScenarioSchema = z.object({
  id: identifier,
  label: nonEmpty,
  weight: z.number().nonnegative().describe("Declared decision weight; not a calibrated probability.")
});

const routeScheduleSchema = z.object({
  startPeriod: z.number().int().min(1),
  endPeriod: z.number().int().min(1),
  deadlinePeriod: z.number().int().min(1).optional(),
  startsAfter: z.array(routeReferenceSchema).max(50).default([])
}).describe("A fixed declared route window used to verify cross-case precedence and deadlines.");

const portfolioRouteSchema = z.object({
  id: identifier,
  label: nonEmpty,
  feasible: z.boolean().default(true),
  blockers: z.array(nonEmpty).max(50).default([]),
  scenarioUtility: z.record(identifier, z.number()).describe("Declared utility by scenario, not an outcome probability."),
  resourceDemand: z.record(identifier, z.number().nonnegative()).default({}).describe("One-time demand against consumable pools."),
  resourceDemandByPeriod: z.record(identifier, z.record(z.string(), z.number().nonnegative())).default({}).describe("Period demand against renewable pools."),
  dependencies: z.array(routeReferenceSchema).max(50).default([]),
  exclusions: z.array(routeReferenceSchema).max(50).default([]),
  schedule: routeScheduleSchema.optional(),
  reversibility: z.number().min(0).max(100).default(50)
}).superRefine((route, context) => {
  if (!route.feasible && route.blockers.length === 0) context.addIssue({ code: "custom", path: ["blockers"], message: "a known-infeasible route requires at least one blocker" });
});

const portfolioCaseSchema = z.object({
  caseId: identifier,
  label: nonEmpty,
  category: nonEmpty,
  required: z.boolean().default(false),
  priorityWeight: z.number().positive().default(1),
  priorityTier: z.number().int().min(1).max(100).default(1),
  routes: z.array(portfolioRouteSchema).min(1).max(30)
});

const reinforcementSchema = z.object({
  left: routeReferenceSchema,
  right: routeReferenceSchema,
  utilityBonus: z.number(),
  rationale: nonEmpty
});

const supportingConditionSchema = z.object({
  id: identifier,
  label: nonEmpty,
  owner: nonEmpty,
  status: z.enum(["secured", "at_risk", "missing", "unknown", "not_applicable"]),
  requiredForApproval: z.boolean().default(true),
  duePeriod: z.number().int().min(1).optional(),
  caseIds: z.array(identifier).max(30).default([]),
  rationale: nonEmpty
});

const portfolioProgramSchema = z.object({
  accountableOwner: nonEmpty,
  decisionOwners: z.array(nonEmpty).min(1).max(30),
  strategicPriorities: z.array(nonEmpty).min(1).max(50),
  reviewCadencePeriods: z.number().int().min(1),
  nextReviewPeriod: z.number().int().min(1),
  targetPeriod: z.number().int().min(1),
  supportingConditions: z.array(supportingConditionSchema).max(100).default([])
});

const portfolioGoalSchema = z.object({
  id: identifier,
  label: nonEmpty,
  kind: z.enum(["outcome", "milestone", "capability", "condition"]),
  parentId: identifier.optional(),
  caseIds: z.array(identifier).max(30).default([]),
  supportingConditionIds: z.array(identifier).max(100).default([])
});

/** Versioned input for complete bounded selection across several independently replayable cases. */
export const planningPortfolioRequestSchema = z.object({
  contractVersion: z.literal("1.0").default("1.0"),
  portfolioId: identifier,
  name: nonEmpty,
  outcome: nonEmpty,
  periods: z.number().int().min(1).max(520),
  periodLabel: nonEmpty.default("week"),
  resources: z.array(portfolioResourceSchema).min(1).max(100),
  scenarios: z.array(portfolioScenarioSchema).min(1).max(20),
  cases: z.array(portfolioCaseSchema).min(2).max(30),
  program: portfolioProgramSchema.optional(),
  goals: z.array(portfolioGoalSchema).max(200).default([]),
  reinforcements: z.array(reinforcementSchema).max(200).default([]),
  diversityFloors: z.record(nonEmpty, z.number().int().min(1)).default({}),
  decisionRule: z.object({
    mode: z.enum(["max_weighted_utility", "lexicographic_priority", "minimax_regret", "maximin"]),
    minimumSelectedCases: z.number().int().min(0).default(1),
    maximumSelectedCases: z.number().int().min(1).optional()
  }),
  maxCombinations: z.number().int().min(1).max(100_000).default(10_000),
  maxAnalysisCells: z.number().int().min(1).max(10_000_000).default(2_000_000)
}).superRefine((portfolio, context) => {
  const unique = (values: string[], path: PropertyKey[], label: string) => {
    if (new Set(values).size !== values.length) context.addIssue({ code: "custom", path, message: `${label} ids must be unique` });
  };
  unique(portfolio.resources.map((item) => item.id), ["resources"], "resource");
  unique(portfolio.scenarios.map((item) => item.id), ["scenarios"], "scenario");
  unique(portfolio.cases.map((item) => item.caseId), ["cases"], "case");
  if (portfolio.scenarios.every((scenario) => scenario.weight === 0)) context.addIssue({ code: "custom", path: ["scenarios"], message: "at least one scenario weight must be positive" });
  if (portfolio.decisionRule.maximumSelectedCases !== undefined && portfolio.decisionRule.maximumSelectedCases < portfolio.decisionRule.minimumSelectedCases) context.addIssue({ code: "custom", path: ["decisionRule"], message: "maximumSelectedCases must be at least minimumSelectedCases" });
  if (portfolio.decisionRule.minimumSelectedCases > portfolio.cases.length || (portfolio.decisionRule.maximumSelectedCases ?? 0) > portfolio.cases.length) context.addIssue({ code: "custom", path: ["decisionRule"], message: "selected-case limits cannot exceed portfolio membership" });
  const resourceById = new Map(portfolio.resources.map((resource) => [resource.id, resource]));
  const scenarioIds = new Set(portfolio.scenarios.map((scenario) => scenario.id));
  const caseById = new Map(portfolio.cases.map((item) => [item.caseId, item]));
  const routeExists = (reference: z.infer<typeof routeReferenceSchema>) => caseById.get(reference.caseId)?.routes.some((route) => route.id === reference.routeId);
  if (portfolio.program) {
    if (portfolio.program.nextReviewPeriod > portfolio.periods) context.addIssue({ code: "custom", path: ["program", "nextReviewPeriod"], message: "next review period is outside the portfolio horizon" });
    if (portfolio.program.targetPeriod > portfolio.periods) context.addIssue({ code: "custom", path: ["program", "targetPeriod"], message: "target period is outside the portfolio horizon" });
    unique(portfolio.program.supportingConditions.map((item) => item.id), ["program", "supportingConditions"], "supporting condition");
    for (const [conditionIndex, condition] of portfolio.program.supportingConditions.entries()) {
      if (condition.duePeriod !== undefined && condition.duePeriod > portfolio.periods) context.addIssue({ code: "custom", path: ["program", "supportingConditions", conditionIndex, "duePeriod"], message: "supporting-condition due period is outside the portfolio horizon" });
      for (const caseId of condition.caseIds) if (!caseById.has(caseId)) context.addIssue({ code: "custom", path: ["program", "supportingConditions", conditionIndex, "caseIds"], message: `unknown case ${caseId}` });
    }
  }
  unique(portfolio.goals.map((item) => item.id), ["goals"], "goal");
  const goalIds = new Set(portfolio.goals.map((item) => item.id));
  const conditionIds = new Set(portfolio.program?.supportingConditions.map((item) => item.id) ?? []);
  for (const [goalIndex, goal] of portfolio.goals.entries()) {
    if (goal.parentId && !goalIds.has(goal.parentId)) context.addIssue({ code: "custom", path: ["goals", goalIndex, "parentId"], message: `unknown parent goal ${goal.parentId}` });
    if (goal.parentId === goal.id) context.addIssue({ code: "custom", path: ["goals", goalIndex, "parentId"], message: "goal cannot parent itself" });
    for (const caseId of goal.caseIds) if (!caseById.has(caseId)) context.addIssue({ code: "custom", path: ["goals", goalIndex, "caseIds"], message: `unknown case ${caseId}` });
    for (const conditionId of goal.supportingConditionIds) if (!conditionIds.has(conditionId)) context.addIssue({ code: "custom", path: ["goals", goalIndex, "supportingConditionIds"], message: `unknown supporting condition ${conditionId}` });
  }
  for (const goal of portfolio.goals) {
    const visited = new Set<string>([goal.id]);
    let parentId = goal.parentId;
    while (parentId) {
      if (visited.has(parentId)) {
        context.addIssue({ code: "custom", path: ["goals"], message: `goal hierarchy contains a cycle through ${parentId}` });
        break;
      }
      visited.add(parentId);
      parentId = portfolio.goals.find((candidate) => candidate.id === parentId)?.parentId;
    }
  }
  for (const [resourceIndex, resource] of portfolio.resources.entries()) {
    if (resource.protectedReserve >= resource.capacity) context.addIssue({ code: "custom", path: ["resources", resourceIndex, "protectedReserve"], message: "protected reserve must leave positive usable capacity" });
    if (resource.kind === "consumable" && Object.keys(resource.capacityByPeriod).length) context.addIssue({ code: "custom", path: ["resources", resourceIndex, "capacityByPeriod"], message: "only renewable resources may override capacity by period" });
    for (const periodKey of Object.keys(resource.capacityByPeriod)) {
      const period = Number(periodKey);
      if (!Number.isInteger(period) || period < 1 || period > portfolio.periods) context.addIssue({ code: "custom", path: ["resources", resourceIndex, "capacityByPeriod", periodKey], message: "capacity period is outside the portfolio horizon" });
    }
  }
  for (const [caseIndex, member] of portfolio.cases.entries()) {
    unique(member.routes.map((route) => route.id), ["cases", caseIndex, "routes"], `route in ${member.caseId}`);
    for (const [routeIndex, route] of member.routes.entries()) {
      const utilityIds = new Set(Object.keys(route.scenarioUtility));
      if (utilityIds.size !== scenarioIds.size || [...scenarioIds].some((id) => !utilityIds.has(id))) context.addIssue({ code: "custom", path: ["cases", caseIndex, "routes", routeIndex, "scenarioUtility"], message: "route utility must cover every portfolio scenario exactly" });
      for (const resourceId of Object.keys(route.resourceDemand)) {
        if (resourceById.get(resourceId)?.kind !== "consumable") context.addIssue({ code: "custom", path: ["cases", caseIndex, "routes", routeIndex, "resourceDemand"], message: `one-time demand requires a declared consumable resource: ${resourceId}` });
      }
      for (const [resourceId, periods] of Object.entries(route.resourceDemandByPeriod)) {
        if (resourceById.get(resourceId)?.kind !== "renewable") context.addIssue({ code: "custom", path: ["cases", caseIndex, "routes", routeIndex, "resourceDemandByPeriod"], message: `period demand requires a declared renewable resource: ${resourceId}` });
        for (const periodKey of Object.keys(periods)) {
          const period = Number(periodKey);
          if (!Number.isInteger(period) || period < 1 || period > portfolio.periods) context.addIssue({ code: "custom", path: ["cases", caseIndex, "routes", routeIndex, "resourceDemandByPeriod", resourceId, periodKey], message: "demand period is outside the portfolio horizon" });
          if (route.schedule && (period < route.schedule.startPeriod || period > route.schedule.endPeriod)) context.addIssue({ code: "custom", path: ["cases", caseIndex, "routes", routeIndex, "resourceDemandByPeriod", resourceId, periodKey], message: "demand period is outside the declared route schedule" });
        }
      }
      if (route.schedule) {
        if (route.schedule.startPeriod > route.schedule.endPeriod) context.addIssue({ code: "custom", path: ["cases", caseIndex, "routes", routeIndex, "schedule"], message: "route schedule start must not follow its end" });
        if (route.schedule.endPeriod > portfolio.periods) context.addIssue({ code: "custom", path: ["cases", caseIndex, "routes", routeIndex, "schedule", "endPeriod"], message: "route schedule end is outside the portfolio horizon" });
        if (route.schedule.deadlinePeriod !== undefined && route.schedule.deadlinePeriod > portfolio.periods) context.addIssue({ code: "custom", path: ["cases", caseIndex, "routes", routeIndex, "schedule", "deadlinePeriod"], message: "route deadline is outside the portfolio horizon" });
      }
      for (const [field, references] of [["dependencies", route.dependencies], ["exclusions", route.exclusions], ["schedule", route.schedule?.startsAfter ?? []]] as const) for (const reference of references) {
        if (!routeExists(reference)) context.addIssue({ code: "custom", path: ["cases", caseIndex, "routes", routeIndex, field], message: `unknown route reference ${reference.caseId}:${reference.routeId}` });
        if (reference.caseId === member.caseId && reference.routeId === route.id) context.addIssue({ code: "custom", path: ["cases", caseIndex, "routes", routeIndex, field], message: "route cannot reference itself" });
      }
    }
  }
  for (const [category, floor] of Object.entries(portfolio.diversityFloors)) {
    if (portfolio.cases.filter((item) => item.category === category).length < floor) context.addIssue({ code: "custom", path: ["diversityFloors", category], message: "diversity floor exceeds the number of cases in that category" });
  }
  for (const [index, reinforcement] of portfolio.reinforcements.entries()) {
    if (!routeExists(reinforcement.left) || !routeExists(reinforcement.right)) context.addIssue({ code: "custom", path: ["reinforcements", index], message: "reinforcement references an unknown route" });
    if (reinforcement.left.caseId === reinforcement.right.caseId) context.addIssue({ code: "custom", path: ["reinforcements", index], message: "reinforcement must connect different cases" });
  }
  const reinforcementPairs = portfolio.reinforcements.map((reinforcement) => [
    `${reinforcement.left.caseId}:${reinforcement.left.routeId}`,
    `${reinforcement.right.caseId}:${reinforcement.right.routeId}`
  ].sort().join("|"));
  if (new Set(reinforcementPairs).size !== reinforcementPairs.length) context.addIssue({ code: "custom", path: ["reinforcements"], message: "each unordered route pair may have only one reinforcement" });
});

export type PlanningPortfolioRequest = z.infer<typeof planningPortfolioRequestSchema>;

export type PortfolioSelectionAnalysis = {
  selectionId: string;
  selections: Record<string, string | null>;
  selectedCaseCount: number;
  feasible: boolean;
  infeasibilityReasons: string[];
  scenarioUtilities: Record<string, number>;
  expectedUtility: number;
  worstStateUtility: number;
  maximumRegret: number;
  reinforcementUtility: number;
  consumableUse: Record<string, { used: number; usableCapacity: number; utilization: number }>;
  renewableUse: Array<{ resourceId: string; period: number; used: number; usableCapacity: number; utilization: number }>;
  peakResourceUtilization: number;
  minimumResourceSlack: number;
  priorityTierUtility: Record<string, number>;
  paretoEfficient: boolean;
};

export type PlanningPortfolioAnalysis = {
  contractVersion: "1.0";
  portfolioId: string;
  requestHash: string;
  committed: false;
  status: "completed" | "infeasible" | "budget_exhausted";
  semantics: string;
  diagnostics: string[];
  combinationCount: number;
  combinationCountExact: string;
  estimatedAnalysisCells: number;
  feasibleCount: number;
  selected: PortfolioSelectionAnalysis | null;
  selections: PortfolioSelectionAnalysis[];
  paretoSelectionIds: string[];
  opportunityCosts: Array<{ caseId: string; selectedRouteId: string | null; bestAlternativeRouteId: string | null; expectedUtilityDelta: number; feasibilityNote: string }>;
  reversalConditions: string[];
};

function round(value: number): number {
  return Number(value.toFixed(6));
}

function selectionId(selections: Record<string, string | null>): string {
  return Object.entries(selections).sort(([left], [right]) => left.localeCompare(right)).map(([caseId, routeId]) => `${caseId}=${routeId ?? "defer"}`).join("|");
}

function selectionDescription(portfolio: PlanningPortfolioRequest, selections: Record<string, string | null>): string {
  return portfolio.cases.map((member) => {
    const routeId = selections[member.caseId];
    const route = routeId ? member.routes.find((candidate) => candidate.id === routeId) : undefined;
    return `${member.label}: ${route?.label ?? "defer"}`;
  }).join("; ");
}

function enumerate(portfolio: PlanningPortfolioRequest): Array<Record<string, string | null>> {
  let selections: Array<Record<string, string | null>> = [{}];
  for (const member of portfolio.cases) {
    const choices: Array<string | null> = [...member.routes.map((route) => route.id), ...(member.required ? [] : [null])];
    selections = selections.flatMap((selection) => choices.map((routeId) => ({ ...selection, [member.caseId]: routeId })));
  }
  return selections;
}

function analyzeSelection(portfolio: PlanningPortfolioRequest, selections: Record<string, string | null>): PortfolioSelectionAnalysis {
  const selected = portfolio.cases.flatMap((member) => {
    const routeId = selections[member.caseId];
    const route = routeId ? member.routes.find((candidate) => candidate.id === routeId) : undefined;
    return route ? [{ member, route, key: `${member.caseId}:${route.id}` }] : [];
  });
  const selectedKeys = new Set(selected.map((item) => item.key));
  const selectedByKey = new Map(selected.map((item) => [item.key, item]));
  const reasons: string[] = [];
  for (const condition of portfolio.program?.supportingConditions ?? []) {
    if (condition.requiredForApproval && (condition.status === "missing" || condition.status === "unknown")) reasons.push(`Required supporting condition “${condition.label}” is ${condition.status}; owner ${condition.owner} must resolve it before approval.`);
  }
  if (selected.length < portfolio.decisionRule.minimumSelectedCases) reasons.push(`Selected ${selected.length} cases; at least ${portfolio.decisionRule.minimumSelectedCases} are required.`);
  if (portfolio.decisionRule.maximumSelectedCases !== undefined && selected.length > portfolio.decisionRule.maximumSelectedCases) reasons.push(`Selected ${selected.length} cases; at most ${portfolio.decisionRule.maximumSelectedCases} are allowed.`);
  for (const member of portfolio.cases) if (member.required && !selections[member.caseId]) reasons.push(`Required case ${member.caseId} is deferred.`);
  for (const [category, floor] of Object.entries(portfolio.diversityFloors)) {
    const count = selected.filter((item) => item.member.category === category).length;
    if (count < floor) reasons.push(`Category ${category} selects ${count} cases; its floor is ${floor}.`);
  }
  for (const item of selected) {
    if (!item.route.feasible) reasons.push(...item.route.blockers.map((blocker) => `${item.member.label} / ${item.route.label}: ${blocker}`));
    for (const dependency of item.route.dependencies) if (!selectedKeys.has(`${dependency.caseId}:${dependency.routeId}`)) reasons.push(`${item.key} requires ${dependency.caseId}:${dependency.routeId}.`);
    for (const exclusion of item.route.exclusions) if (selectedKeys.has(`${exclusion.caseId}:${exclusion.routeId}`)) reasons.push(`${item.key} excludes ${exclusion.caseId}:${exclusion.routeId}.`);
    if (item.route.schedule) {
      if (item.route.schedule.deadlinePeriod !== undefined && item.route.schedule.endPeriod > item.route.schedule.deadlinePeriod) reasons.push(`${item.member.label} / ${item.route.label} ends in ${portfolio.periodLabel} ${item.route.schedule.endPeriod}, after its deadline in ${portfolio.periodLabel} ${item.route.schedule.deadlinePeriod}.`);
      if (portfolio.program && item.route.schedule.endPeriod > portfolio.program.targetPeriod) reasons.push(`${item.member.label} / ${item.route.label} ends in ${portfolio.periodLabel} ${item.route.schedule.endPeriod}, after the program target in ${portfolio.periodLabel} ${portfolio.program.targetPeriod}.`);
      for (const predecessorReference of item.route.schedule.startsAfter) {
        const predecessor = selectedByKey.get(`${predecessorReference.caseId}:${predecessorReference.routeId}`);
        if (!predecessor) {
          reasons.push(`${item.member.label} / ${item.route.label} starts after ${predecessorReference.caseId}:${predecessorReference.routeId}, which is not selected.`);
        } else if (!predecessor.route.schedule) {
          reasons.push(`${item.member.label} / ${item.route.label} cannot verify precedence because ${predecessor.member.label} / ${predecessor.route.label} has no declared schedule.`);
        } else if (predecessor.route.schedule.endPeriod >= item.route.schedule.startPeriod) {
          reasons.push(`${item.member.label} / ${item.route.label} starts in ${portfolio.periodLabel} ${item.route.schedule.startPeriod}, but must start after ${predecessor.member.label} / ${predecessor.route.label} ends in ${portfolio.periodLabel} ${predecessor.route.schedule.endPeriod}.`);
        }
      }
    }
  }

  const consumableUse: PortfolioSelectionAnalysis["consumableUse"] = {};
  const renewableUse: PortfolioSelectionAnalysis["renewableUse"] = [];
  for (const resource of portfolio.resources) {
    if (resource.kind === "consumable") {
      const used = selected.reduce((sum, item) => sum + (item.route.resourceDemand[resource.id] ?? 0), 0);
      const usableCapacity = resource.capacity - resource.protectedReserve;
      if (used > usableCapacity) reasons.push(`${resource.label} demand ${round(used)} ${resource.unit} exceeds usable capacity ${round(usableCapacity)} after its protected reserve.`);
      consumableUse[resource.id] = { used: round(used), usableCapacity: round(usableCapacity), utilization: round(used / usableCapacity) };
    } else {
      for (let period = 1; period <= portfolio.periods; period += 1) {
        const used = selected.reduce((sum, item) => sum + (item.route.resourceDemandByPeriod[resource.id]?.[String(period)] ?? 0), 0);
        const capacity = resource.capacityByPeriod[String(period)] ?? resource.capacity;
        const usableCapacity = Math.max(0, capacity - resource.protectedReserve);
        if (used > usableCapacity) reasons.push(`${resource.label} demand ${round(used)} ${resource.unit} in ${portfolio.periodLabel} ${period} exceeds usable capacity ${round(usableCapacity)} after its protected reserve.`);
        renewableUse.push({ resourceId: resource.id, period, used: round(used), usableCapacity: round(usableCapacity), utilization: used === 0 ? 0 : round(used / Math.max(usableCapacity, 1e-9)) });
      }
    }
  }
  const reinforcementUtility = portfolio.reinforcements.reduce((sum, reinforcement) => selectedKeys.has(`${reinforcement.left.caseId}:${reinforcement.left.routeId}`) && selectedKeys.has(`${reinforcement.right.caseId}:${reinforcement.right.routeId}`) ? sum + reinforcement.utilityBonus : sum, 0);
  const scenarioUtilities = Object.fromEntries(portfolio.scenarios.map((scenario) => [
    scenario.id,
    round(selected.reduce((sum, item) => sum + item.route.scenarioUtility[scenario.id] * item.member.priorityWeight, 0) + reinforcementUtility)
  ]));
  const scenarioWeight = portfolio.scenarios.reduce((sum, scenario) => sum + scenario.weight, 0);
  const expectedUtility = portfolio.scenarios.reduce((sum, scenario) => sum + scenarioUtilities[scenario.id] * scenario.weight / scenarioWeight, 0);
  const routeExpectedUtility = (item: typeof selected[number]) => portfolio.scenarios.reduce((sum, scenario) => sum + item.route.scenarioUtility[scenario.id] * scenario.weight / scenarioWeight, 0) * item.member.priorityWeight;
  const priorityTierUtility = Object.fromEntries([...new Set(portfolio.cases.map((item) => item.priorityTier))].sort((a, b) => a - b).map((tier) => [String(tier), round(selected.filter((item) => item.member.priorityTier === tier).reduce((sum, item) => sum + routeExpectedUtility(item), 0))]));
  const utilizations = [...Object.values(consumableUse).map((item) => item.utilization), ...renewableUse.map((item) => item.utilization)];
  const slacks = [...Object.values(consumableUse).map((item) => item.usableCapacity - item.used), ...renewableUse.map((item) => item.usableCapacity - item.used)];
  return {
    selectionId: selectionId(selections),
    selections,
    selectedCaseCount: selected.length,
    feasible: reasons.length === 0,
    infeasibilityReasons: [...new Set(reasons)].sort(),
    scenarioUtilities,
    expectedUtility: round(expectedUtility),
    worstStateUtility: round(Math.min(...Object.values(scenarioUtilities))),
    maximumRegret: 0,
    reinforcementUtility: round(reinforcementUtility),
    consumableUse,
    renewableUse,
    peakResourceUtilization: round(Math.max(0, ...utilizations)),
    minimumResourceSlack: round(Math.min(...slacks)),
    priorityTierUtility,
    paretoEfficient: false
  };
}

function lexicographicCompare(left: PortfolioSelectionAnalysis, right: PortfolioSelectionAnalysis): number {
  const tiers = [...new Set([...Object.keys(left.priorityTierUtility), ...Object.keys(right.priorityTierUtility)])].sort((a, b) => Number(a) - Number(b));
  for (const tier of tiers) {
    const difference = (right.priorityTierUtility[tier] ?? 0) - (left.priorityTierUtility[tier] ?? 0);
    if (difference) return difference;
  }
  return right.expectedUtility - left.expectedUtility;
}

function opportunityCosts(portfolio: PlanningPortfolioRequest, selected: PortfolioSelectionAnalysis, rankedFeasible: PortfolioSelectionAnalysis[]) {
  return portfolio.cases.map((member) => {
    const currentRouteId = selected.selections[member.caseId];
    const alternatives = rankedFeasible.filter((selection) => selection.selections[member.caseId] !== currentRouteId);
    const best = alternatives[0];
    return {
      caseId: member.caseId,
      selectedRouteId: currentRouteId,
      bestAlternativeRouteId: best?.selections[member.caseId] ?? null,
      expectedUtilityDelta: best ? round(selected.expectedUtility - best.expectedUtility) : 0,
      feasibilityNote: best ? `Best complete feasible portfolio with a different choice for this case under ${portfolio.decisionRule.mode}; expectedUtilityDelta is descriptive and may be negative under a non-expectation rule.` : "No complete feasible portfolio changes this case choice."
    };
  });
}

/** Enumerate and rank every declared portfolio focus set without mutating any case. */
export function analyzePlanningPortfolio(input: unknown): PlanningPortfolioAnalysis {
  const portfolio = planningPortfolioRequestSchema.parse(input);
  const combinationCountBig = portfolio.cases.reduce((count, member) => count * BigInt(member.routes.length + (member.required ? 0 : 1)), 1n);
  const combinationCount = combinationCountBig > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(combinationCountBig);
  const combinationCountExact = combinationCountBig.toString();
  const cellsPerSelection = portfolio.cases.length + portfolio.scenarios.length + portfolio.resources.reduce((count, resource) => count + (resource.kind === "renewable" ? portfolio.periods : 1), 0);
  const estimatedAnalysisCellsBig = combinationCountBig * BigInt(cellsPerSelection);
  const estimatedAnalysisCells = estimatedAnalysisCellsBig > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(estimatedAnalysisCellsBig);
  const requestHash = hashJson(portfolio);
  const base = {
    contractVersion: "1.0" as const,
    portfolioId: portfolio.portfolioId,
    requestHash,
    committed: false as const,
    semantics: "complete bounded portfolio selection using declared utilities and hard resource constraints; no value is a probability",
    combinationCount,
    combinationCountExact,
    estimatedAnalysisCells
  };
  if (combinationCountBig > BigInt(portfolio.maxCombinations) || estimatedAnalysisCellsBig > BigInt(portfolio.maxAnalysisCells)) return {
    ...base,
    status: "budget_exhausted",
    diagnostics: [`The complete portfolio tree contains ${combinationCountExact} selections and approximately ${estimatedAnalysisCellsBig.toString()} analysis cells; the explicit budgets are ${portfolio.maxCombinations} selections and ${portfolio.maxAnalysisCells} cells.`],
    feasibleCount: 0,
    selected: null,
    selections: [],
    paretoSelectionIds: [],
    opportunityCosts: [],
    reversalConditions: ["Increase the explicit budget, split independent programs, or introduce a separately benchmarked bounded solver."]
  };
  const selections = enumerate(portfolio).map((selection) => analyzeSelection(portfolio, selection));
  const feasible = selections.filter((selection) => selection.feasible);
  if (feasible.length > 0) for (const scenario of portfolio.scenarios) {
    const best = Math.max(...feasible.map((selection) => selection.scenarioUtilities[scenario.id]));
    for (const selection of feasible) selection.maximumRegret = Math.max(selection.maximumRegret, round(best - selection.scenarioUtilities[scenario.id]));
  }
  for (const candidate of feasible) candidate.paretoEfficient = !feasible.some((other) => other.selectionId !== candidate.selectionId && other.expectedUtility >= candidate.expectedUtility && other.peakResourceUtilization <= candidate.peakResourceUtilization && (other.expectedUtility > candidate.expectedUtility || other.peakResourceUtilization < candidate.peakResourceUtilization));
  const ranked = selections.sort((left, right) => {
    if (left.feasible !== right.feasible) return left.feasible ? -1 : 1;
    if (!left.feasible) return left.selectionId.localeCompare(right.selectionId);
    if (portfolio.decisionRule.mode === "lexicographic_priority") return lexicographicCompare(left, right) || left.selectionId.localeCompare(right.selectionId);
    if (portfolio.decisionRule.mode === "minimax_regret") return left.maximumRegret - right.maximumRegret || right.expectedUtility - left.expectedUtility || left.selectionId.localeCompare(right.selectionId);
    if (portfolio.decisionRule.mode === "maximin") return right.worstStateUtility - left.worstStateUtility || right.expectedUtility - left.expectedUtility || left.selectionId.localeCompare(right.selectionId);
    return right.expectedUtility - left.expectedUtility || left.maximumRegret - right.maximumRegret || left.selectionId.localeCompare(right.selectionId);
  });
  const selected = ranked.find((selection) => selection.feasible) ?? null;
  const closestBlocked = ranked.filter((selection) => !selection.feasible).sort((left, right) => left.infeasibilityReasons.length - right.infeasibilityReasons.length || right.expectedUtility - left.expectedUtility)[0];
  return {
    ...base,
    status: selected ? "completed" : "infeasible",
    diagnostics: selected ? [
      `Enumerated all ${combinationCount} declared focus sets; ${feasible.length} satisfy every hard cross-case constraint.`,
      `Selected ${selectionDescription(portfolio, selected.selections)} using ${portfolio.decisionRule.mode}.`,
      `${feasible.filter((selection) => selection.paretoEfficient).length} feasible selections remain Pareto-efficient across declared utility and peak resource utilization.`,
      ...(portfolio.program ? [`Program accountability belongs to ${portfolio.program.accountableOwner}; review every ${portfolio.program.reviewCadencePeriods} ${portfolio.periodLabel}${portfolio.program.reviewCadencePeriods === 1 ? "" : "s"}, next in ${portfolio.periodLabel} ${portfolio.program.nextReviewPeriod}.`] : [])
    ] : [`None of ${combinationCount} declared focus sets satisfy every hard cross-case constraint.`],
    feasibleCount: feasible.length,
    selected,
    selections: ranked,
    paretoSelectionIds: feasible.filter((selection) => selection.paretoEfficient).map((selection) => selection.selectionId).sort(),
    opportunityCosts: selected ? opportunityCosts(portfolio, selected, ranked.filter((selection) => selection.feasible)) : [],
    reversalConditions: selected ? [
      ...Object.entries(selected.consumableUse).map(([resourceId, use]) => `${resourceId} has ${round(use.usableCapacity - use.used)} declared units of remaining consumable slack.`),
      ...portfolio.resources.filter((resource) => resource.kind === "renewable").map((resource) => {
        const peak = selected.renewableUse.filter((item) => item.resourceId === resource.id).sort((left, right) => right.utilization - left.utilization || left.period - right.period)[0];
        return `${resource.id} peaks at ${round((peak?.utilization ?? 0) * 100)}% in ${portfolio.periodLabel} ${peak?.period ?? 1}; a higher demand or protected reserve can reverse feasibility.`;
      }),
      ...(portfolio.program?.supportingConditions.filter((condition) => condition.status === "at_risk").map((condition) => `Supporting condition “${condition.label}” is at risk; ${condition.owner} owns it${condition.duePeriod ? ` by ${portfolio.periodLabel} ${condition.duePeriod}` : ""}.`) ?? []),
      ...(closestBlocked ? [`Closest blocked focus set (${selectionDescription(portfolio, closestBlocked.selections)}): ${closestBlocked.infeasibilityReasons.join(" ")}`] : [])
    ] : closestBlocked?.infeasibilityReasons ?? []
  };
}
