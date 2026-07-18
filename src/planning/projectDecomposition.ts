import { z } from "zod";
import { hashJson } from "../domain/validation.js";

const identifier = z.string().trim().min(1).regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/);
const nonEmpty = z.string().trim().min(1);
const score = z.number().min(0).max(100);

const taskConditionSchema = z.object({
  decisionId: identifier.describe("Decision whose selected option controls whether the task is active."),
  optionId: identifier.describe("Option that must be selected for the task to be active.")
});

const approvalGateSchema = z.object({
  approver: nonEmpty.describe("Person or authority that owns approval."),
  criterion: nonEmpty.describe("Exact condition the approver must accept."),
  evidenceRequired: z.array(nonEmpty).min(1).max(20).describe("Artifacts required before approval can be claimed.")
});

const projectTaskSchema = z.object({
  id: identifier.describe("Stable task identifier."),
  parentId: identifier.optional().describe("Summary task containing this task."),
  label: nonEmpty.describe("Human-readable task label."),
  kind: z.enum(["summary", "atomic"]).describe("Summary tasks organize work; atomic tasks are independently completable leaves."),
  workstream: nonEmpty.describe("Named workstream used to group related tasks."),
  owner: nonEmpty.describe("Person or role responsible for advancing the task."),
  dependencies: z.array(identifier).max(100).default([]).describe("Atomic tasks that must complete first."),
  dependencyGroups: z.array(z.array(identifier).min(2).max(20)).max(20).default([]).describe("Alternative prerequisite groups; exactly one member must be active on a valid route."),
  activeWhen: z.array(taskConditionSchema).max(20).default([]).describe("AND conditions selecting route-specific work."),
  estimatedHours: z.number().positive().max(10_000).optional().describe("Declared focused hours for an atomic task."),
  deliverable: nonEmpty.optional().describe("Single observable output produced by an atomic task."),
  completionEvidence: z.array(nonEmpty).max(20).default([]).describe("Evidence that proves an atomic task is complete."),
  singleOutcome: z.boolean().optional().describe("Human confirmation that an atomic task produces one outcome."),
  independentlyCompletable: z.boolean().optional().describe("Human confirmation that the task can be completed and verified independently."),
  accessRequirementIds: z.array(identifier).max(50).default([]).describe("Access records required before execution."),
  approvalGate: approvalGateSchema.optional().describe("Explicit blocking approval owned outside ordinary task completion.")
}).superRefine((task, context) => {
  if (task.kind === "atomic") {
    if (task.estimatedHours === undefined) context.addIssue({ code: "custom", path: ["estimatedHours"], message: "atomic tasks require estimatedHours" });
    if (!task.deliverable) context.addIssue({ code: "custom", path: ["deliverable"], message: "atomic tasks require one deliverable" });
    if (!task.completionEvidence.length) context.addIssue({ code: "custom", path: ["completionEvidence"], message: "atomic tasks require completion evidence" });
    if (task.singleOutcome !== true) context.addIssue({ code: "custom", path: ["singleOutcome"], message: "atomic tasks require an explicit singleOutcome confirmation" });
    if (task.independentlyCompletable !== true) context.addIssue({ code: "custom", path: ["independentlyCompletable"], message: "atomic tasks require an explicit independentlyCompletable confirmation" });
  } else if (task.estimatedHours !== undefined || task.deliverable || task.completionEvidence.length || task.singleOutcome !== undefined || task.independentlyCompletable !== undefined) {
    context.addIssue({ code: "custom", message: "summary tasks organize child tasks and cannot masquerade as executable leaves" });
  }
});

const accessRequirementSchema = z.object({
  id: identifier,
  label: nonEmpty,
  owner: nonEmpty.describe("Person or role able to grant the access."),
  status: z.enum(["available", "pending", "unavailable"]),
  acquisitionTaskId: identifier.optional().describe("Atomic task that obtains or verifies this access.")
});

const optionSchema = z.object({
  id: identifier,
  label: nonEmpty,
  feasible: z.boolean().default(true),
  blockers: z.array(nonEmpty).max(20).default([]),
  fixedCost: z.number().nonnegative().max(1_000_000_000).default(0),
  outcomeByScenario: z.record(identifier, score).describe("Declared outcome-value score in every named scenario; not a probability."),
  risk: score.describe("Conservative downside-exposure score; route aggregation uses the maximum selected value."),
  evidenceStrength: score.describe("Strength of evidence supporting this option; route aggregation uses the weakest selected value."),
  reversibility: score.describe("Ability to reverse or change course after selecting this option.")
});

const decisionSchema = z.object({
  id: identifier,
  question: nonEmpty,
  options: z.array(optionSchema).min(2).max(10)
});

const scenarioSchema = z.object({
  id: identifier,
  label: nonEmpty,
  weight: z.number().nonnegative().describe("Declared decision weight, not a calibrated probability.")
});

const decisionWeightsSchema = z.object({
  outcome: z.number().nonnegative().default(50),
  cost: z.number().nonnegative().default(10),
  time: z.number().nonnegative().default(10),
  risk: z.number().nonnegative().default(15),
  evidence: z.number().nonnegative().default(10),
  reversibility: z.number().nonnegative().default(5)
}).superRefine((weights, context) => {
  if (Object.values(weights).every((value) => value === 0)) context.addIssue({ code: "custom", message: "at least one decision weight must be positive" });
});

const decisionRuleSchema = z.object({
  mode: z.enum(["max_expected_utility", "minimax_regret", "maximin"]),
  weights: decisionWeightsSchema,
  costScale: z.number().positive().describe("Cost at which the cost contribution reaches zero."),
  timeScaleHours: z.number().positive().describe("Critical-path hours at which the time contribution reaches zero."),
  maxTotalCost: z.number().nonnegative().optional(),
  maxCriticalPathHours: z.number().nonnegative().optional(),
  maxRouteRisk: score.optional()
});

/** Public contract for one deeply decomposed project and its complete bounded route tree. */
export const decomposedProjectSchema = z.object({
  contractVersion: z.literal("1.0").default("1.0"),
  projectId: identifier,
  title: nonEmpty,
  outcome: nonEmpty,
  currentState: nonEmpty,
  successCriteria: z.array(nonEmpty).min(1).max(100),
  nonGoals: z.array(nonEmpty).max(100).default([]),
  assumptions: z.array(nonEmpty).max(100).default([]),
  sourceArtifacts: z.array(nonEmpty).max(100).default([]).describe("User-owned artifacts or elicitation statements that informed the model."),
  scenarios: z.array(scenarioSchema).min(1).max(10),
  decisions: z.array(decisionSchema).min(1).max(8),
  accessRequirements: z.array(accessRequirementSchema).max(100).default([]),
  tasks: z.array(projectTaskSchema).min(10).max(5_000),
  decisionRule: decisionRuleSchema,
  atomicHourLimit: z.number().positive().max(1_000).default(8),
  minimumAtomicTasks: z.number().int().min(10).max(5_000).default(10),
  maxRouteCombinations: z.number().int().min(1).max(100_000).default(4_096)
}).superRefine((project, context) => {
  const unique = (label: string, ids: string[], path: PropertyKey[]) => {
    if (new Set(ids).size !== ids.length) context.addIssue({ code: "custom", path, message: `${label} ids must be unique` });
  };
  unique("scenario", project.scenarios.map((item) => item.id), ["scenarios"]);
  unique("decision", project.decisions.map((item) => item.id), ["decisions"]);
  unique("task", project.tasks.map((item) => item.id), ["tasks"]);
  unique("access requirement", project.accessRequirements.map((item) => item.id), ["accessRequirements"]);
  if (project.scenarios.every((item) => item.weight === 0)) context.addIssue({ code: "custom", path: ["scenarios"], message: "at least one scenario weight must be positive" });

  const taskById = new Map(project.tasks.map((task) => [task.id, task]));
  const decisionById = new Map(project.decisions.map((decision) => [decision.id, decision]));
  const accessIds = new Set(project.accessRequirements.map((item) => item.id));
  for (const [decisionIndex, decision] of project.decisions.entries()) {
    unique(`option in decision ${decision.id}`, decision.options.map((option) => option.id), ["decisions", decisionIndex, "options"]);
    const scenarioIds = new Set(project.scenarios.map((scenario) => scenario.id));
    for (const [optionIndex, option] of decision.options.entries()) {
      const scoreIds = new Set(Object.keys(option.outcomeByScenario));
      const missing = [...scenarioIds].filter((id) => !scoreIds.has(id));
      const extra = [...scoreIds].filter((id) => !scenarioIds.has(id));
      if (missing.length || extra.length) context.addIssue({
        code: "custom",
        path: ["decisions", decisionIndex, "options", optionIndex, "outcomeByScenario"],
        message: `scenario scores must match the declared scenarios; missing: ${missing.join(", ") || "none"}; extra: ${extra.join(", ") || "none"}`
      });
    }
  }
  for (const [taskIndex, task] of project.tasks.entries()) {
    if (task.parentId && !taskById.has(task.parentId)) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "parentId"], message: `unknown parent task ${task.parentId}` });
    for (const dependency of task.dependencies) {
      const target = taskById.get(dependency);
      if (!target) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "dependencies"], message: `unknown dependency ${dependency}` });
      else if (target.kind !== "atomic") context.addIssue({ code: "custom", path: ["tasks", taskIndex, "dependencies"], message: `dependency ${dependency} must be an atomic task` });
    }
    for (const [groupIndex, group] of task.dependencyGroups.entries()) for (const dependency of group) {
      const target = taskById.get(dependency);
      if (!target) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "dependencyGroups", groupIndex], message: `unknown alternative dependency ${dependency}` });
      else if (target.kind !== "atomic") context.addIssue({ code: "custom", path: ["tasks", taskIndex, "dependencyGroups", groupIndex], message: `alternative dependency ${dependency} must be an atomic task` });
    }
    for (const condition of task.activeWhen) {
      const decision = decisionById.get(condition.decisionId);
      if (!decision) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "activeWhen"], message: `unknown decision ${condition.decisionId}` });
      else if (!decision.options.some((option) => option.id === condition.optionId)) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "activeWhen"], message: `unknown option ${condition.optionId} for ${condition.decisionId}` });
    }
    for (const requirement of task.accessRequirementIds) if (!accessIds.has(requirement)) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "accessRequirementIds"], message: `unknown access requirement ${requirement}` });
  }
  for (const [index, task] of project.tasks.entries()) {
    const children = project.tasks.filter((candidate) => candidate.parentId === task.id);
    if (task.kind === "summary" && children.length === 0) context.addIssue({ code: "custom", path: ["tasks", index], message: "summary tasks require at least one child" });
    if (task.kind === "atomic" && children.length > 0) context.addIssue({ code: "custom", path: ["tasks", index], message: "atomic tasks cannot have children" });
    const seen = new Set<string>();
    let parent = task.parentId;
    while (parent) {
      if (parent === task.id || seen.has(parent)) {
        context.addIssue({ code: "custom", path: ["tasks", index, "parentId"], message: `task hierarchy cycle involving ${task.id}` });
        break;
      }
      seen.add(parent);
      parent = taskById.get(parent)?.parentId;
    }
  }
  for (const [index, requirement] of project.accessRequirements.entries()) {
    if (requirement.acquisitionTaskId && taskById.get(requirement.acquisitionTaskId)?.kind !== "atomic") {
      context.addIssue({ code: "custom", path: ["accessRequirements", index, "acquisitionTaskId"], message: "access acquisition must reference an atomic task" });
    }
  }
});

/** Batch contract used to dogfood many heterogeneous projects under one frozen request hash. */
export const projectCorpusRequestSchema = z.object({
  contractVersion: z.literal("1.0").default("1.0"),
  corpusId: identifier,
  projects: z.array(decomposedProjectSchema).min(1).max(100)
}).superRefine((corpus, context) => {
  if (new Set(corpus.projects.map((project) => project.projectId)).size !== corpus.projects.length) {
    context.addIssue({ code: "custom", path: ["projects"], message: "project ids must be unique within a corpus" });
  }
});

export type DecomposedProject = z.infer<typeof decomposedProjectSchema>;
export type ProjectCorpusRequest = z.infer<typeof projectCorpusRequestSchema>;

export type ProjectRouteAnalysis = {
  routeId: string;
  selections: Record<string, string>;
  feasible: boolean;
  infeasibilityReasons: string[];
  activeAtomicTaskIds: string[];
  atomicTaskCount: number;
  totalTaskHours: number;
  criticalPathHours: number;
  criticalPathTaskIds: string[];
  totalCost: number;
  routeRisk: number;
  evidenceStrength: number;
  reversibility: number;
  gates: Array<{ kind: "access" | "approval"; taskId: string; owner: string; criterion: string; status: string }>;
  scenarioUtilities: Record<string, number>;
  expectedUtility: number;
  worstStateUtility: number;
  maximumRegret: number;
};

export type DecomposedProjectAnalysis = {
  projectId: string;
  title: string;
  status: "completed" | "infeasible" | "budget_exhausted";
  semantics: string;
  diagnostics: string[];
  sourceArtifacts: string[];
  hierarchyDepth: number;
  declaredTaskCount: number;
  declaredAtomicTaskCount: number;
  routeCombinationCount: number;
  feasibleRouteCount: number;
  selectedRouteId: string | null;
  selectedRoute: ProjectRouteAnalysis | null;
  routes: ProjectRouteAnalysis[];
  workBreakdown: Array<Record<string, unknown>>;
};

export type ProjectCorpusAnalysis = {
  contractVersion: "1.0";
  corpusId: string;
  requestHash: string;
  committed: false;
  semantics: string;
  summary: {
    projects: number;
    completed: number;
    infeasible: number;
    budgetExhausted: number;
    declaredAtomicTasks: number;
    routeCombinations: number;
    feasibleRoutes: number;
  };
  projects: DecomposedProjectAnalysis[];
};

function round(value: number): number {
  return Number(value.toFixed(4));
}

function cartesianSelections(project: DecomposedProject): Array<Record<string, string>> {
  let selections: Array<Record<string, string>> = [{}];
  for (const decision of project.decisions) {
    selections = selections.flatMap((selection) => decision.options.map((option) => ({ ...selection, [decision.id]: option.id })));
  }
  return selections;
}

function routeId(selections: Record<string, string>): string {
  return Object.entries(selections).sort(([left], [right]) => left.localeCompare(right)).map(([decision, option]) => `${decision}=${option}`).join("|");
}

function activeFor(task: DecomposedProject["tasks"][number], selections: Record<string, string>): boolean {
  return task.activeWhen.every((condition) => selections[condition.decisionId] === condition.optionId);
}

function activeDependencies(task: DecomposedProject["tasks"][number], activeIds: Set<string>): string[] {
  return [...task.dependencies, ...task.dependencyGroups.flatMap((group) => group.filter((id) => activeIds.has(id)))];
}

function criticalPath(tasks: DecomposedProject["tasks"], activeIds: Set<string>): { duration: number; path: string[]; cycle: string[] } {
  const active = tasks.filter((task) => task.kind === "atomic" && activeIds.has(task.id));
  const indegree = new Map(active.map((task) => [task.id, activeDependencies(task, activeIds).length]));
  const dependents = new Map<string, string[]>();
  for (const task of active) for (const dependency of activeDependencies(task, activeIds)) {
    dependents.set(dependency, [...(dependents.get(dependency) ?? []), task.id]);
  }
  const ready = active.filter((task) => indegree.get(task.id) === 0).map((task) => task.id).sort();
  const taskById = new Map(active.map((task) => [task.id, task]));
  const finish = new Map<string, number>();
  const predecessor = new Map<string, string>();
  const order: string[] = [];
  while (ready.length) {
    const id = ready.shift()!;
    order.push(id);
    const task = taskById.get(id)!;
    const candidates = activeDependencies(task, activeIds).map((dependency) => ({ id: dependency, finish: finish.get(dependency) ?? 0 }));
    candidates.sort((left, right) => right.finish - left.finish || left.id.localeCompare(right.id));
    if (candidates[0]) predecessor.set(id, candidates[0].id);
    finish.set(id, (candidates[0]?.finish ?? 0) + (task.estimatedHours ?? 0));
    for (const dependent of (dependents.get(id) ?? []).sort()) {
      const next = (indegree.get(dependent) ?? 0) - 1;
      indegree.set(dependent, next);
      if (next === 0) { ready.push(dependent); ready.sort(); }
    }
  }
  const cycle = active.map((task) => task.id).filter((id) => !order.includes(id));
  if (cycle.length) return { duration: 0, path: [], cycle };
  const endpoint = [...finish.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))[0];
  if (!endpoint) return { duration: 0, path: [], cycle: [] };
  const path: string[] = [];
  let cursor: string | undefined = endpoint[0];
  while (cursor) { path.unshift(cursor); cursor = predecessor.get(cursor); }
  return { duration: endpoint[1], path, cycle: [] };
}

function hierarchyDepth(project: DecomposedProject): number {
  const taskById = new Map(project.tasks.map((task) => [task.id, task]));
  return Math.max(...project.tasks.map((task) => {
    let depth = 1;
    let parent = task.parentId;
    while (parent) { depth += 1; parent = taskById.get(parent)?.parentId; }
    return depth;
  }));
}

function workBreakdown(project: DecomposedProject): Array<Record<string, unknown>> {
  const build = (parentId?: string): Array<Record<string, unknown>> => project.tasks
    .filter((task) => task.parentId === parentId)
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((task) => ({
      id: task.id,
      label: task.label,
      kind: task.kind,
      workstream: task.workstream,
      owner: task.owner,
      activeWhen: task.activeWhen,
      estimatedHours: task.estimatedHours,
      deliverable: task.deliverable,
      completionEvidence: task.completionEvidence,
      dependencies: task.dependencies,
      dependencyGroups: task.dependencyGroups,
      accessRequirementIds: task.accessRequirementIds,
      approvalGate: task.approvalGate,
      children: build(task.id)
    }));
  return build();
}

function analyzeRoute(project: DecomposedProject, selections: Record<string, string>): ProjectRouteAnalysis {
  const active = project.tasks.filter((task) => task.kind === "atomic" && activeFor(task, selections));
  const activeIds = new Set(active.map((task) => task.id));
  const reasons: string[] = [];
  const selectedOptions = project.decisions.map((decision) => decision.options.find((option) => option.id === selections[decision.id])!);
  for (const option of selectedOptions) if (!option.feasible) reasons.push(...option.blockers.map((blocker) => `${option.label}: ${blocker}`));
  for (const task of active) {
    if ((task.estimatedHours ?? 0) > project.atomicHourLimit) reasons.push(`Atomic task ${task.id} exceeds the ${project.atomicHourLimit}-hour decomposition limit.`);
    for (const dependency of task.dependencies) if (!activeIds.has(dependency)) reasons.push(`Active task ${task.id} depends on inactive task ${dependency}.`);
    for (const group of task.dependencyGroups) {
      const activeMembers = group.filter((dependency) => activeIds.has(dependency));
      if (activeMembers.length !== 1) reasons.push(`Task ${task.id} requires exactly one active alternative from [${group.join(", ")}], found ${activeMembers.length}.`);
    }
  }
  if (active.length < project.minimumAtomicTasks) reasons.push(`Route has ${active.length} atomic tasks; at least ${project.minimumAtomicTasks} are required.`);
  const path = criticalPath(project.tasks, activeIds);
  if (path.cycle.length) reasons.push(`Active task dependency cycle: ${path.cycle.join(", ")}.`);
  const totalCost = selectedOptions.reduce((sum, option) => sum + option.fixedCost, 0);
  const routeRisk = Math.max(...selectedOptions.map((option) => option.risk));
  const evidenceStrength = Math.min(...selectedOptions.map((option) => option.evidenceStrength));
  const reversibility = Math.min(...selectedOptions.map((option) => option.reversibility));
  if (project.decisionRule.maxTotalCost !== undefined && totalCost > project.decisionRule.maxTotalCost) reasons.push(`Route cost ${totalCost} exceeds the hard cap ${project.decisionRule.maxTotalCost}.`);
  if (project.decisionRule.maxCriticalPathHours !== undefined && path.duration > project.decisionRule.maxCriticalPathHours) reasons.push(`Critical path ${path.duration}h exceeds the hard cap ${project.decisionRule.maxCriticalPathHours}h.`);
  if (project.decisionRule.maxRouteRisk !== undefined && routeRisk > project.decisionRule.maxRouteRisk) reasons.push(`Route risk ${routeRisk} exceeds the hard cap ${project.decisionRule.maxRouteRisk}.`);

  const accessById = new Map(project.accessRequirements.map((item) => [item.id, item]));
  const gates: ProjectRouteAnalysis["gates"] = [];
  for (const task of active) {
    for (const requirementId of task.accessRequirementIds) {
      const requirement = accessById.get(requirementId)!;
      const acquisitionActive = requirement.acquisitionTaskId ? activeIds.has(requirement.acquisitionTaskId) : false;
      if (requirement.status === "unavailable" && !acquisitionActive) reasons.push(`Task ${task.id} requires unavailable access: ${requirement.label}.`);
      if (requirement.status !== "available") gates.push({ kind: "access", taskId: task.id, owner: requirement.owner, criterion: requirement.label, status: acquisitionActive ? "acquisition_planned" : requirement.status });
    }
    if (task.approvalGate) gates.push({ kind: "approval", taskId: task.id, owner: task.approvalGate.approver, criterion: task.approvalGate.criterion, status: "pending" });
  }

  const rawWeights = project.decisionRule.weights;
  const weightTotal = Object.values(rawWeights).reduce((sum, value) => sum + value, 0);
  const weights = Object.fromEntries(Object.entries(rawWeights).map(([key, value]) => [key, value / weightTotal])) as typeof rawWeights;
  const costScore = Math.max(0, 100 * (1 - totalCost / project.decisionRule.costScale));
  const timeScore = Math.max(0, 100 * (1 - path.duration / project.decisionRule.timeScaleHours));
  const scenarioUtilities = Object.fromEntries(project.scenarios.map((scenario) => {
    const outcome = selectedOptions.reduce((sum, option) => sum + option.outcomeByScenario[scenario.id], 0) / selectedOptions.length;
    const utility = outcome * weights.outcome + costScore * weights.cost + timeScore * weights.time + (100 - routeRisk) * weights.risk + evidenceStrength * weights.evidence + reversibility * weights.reversibility;
    return [scenario.id, round(utility)];
  }));
  const scenarioWeightTotal = project.scenarios.reduce((sum, scenario) => sum + scenario.weight, 0);
  const expectedUtility = project.scenarios.reduce((sum, scenario) => sum + scenarioUtilities[scenario.id] * scenario.weight / scenarioWeightTotal, 0);
  return {
    routeId: routeId(selections),
    selections,
    feasible: reasons.length === 0,
    infeasibilityReasons: [...new Set(reasons)].sort(),
    activeAtomicTaskIds: active.map((task) => task.id).sort(),
    atomicTaskCount: active.length,
    totalTaskHours: round(active.reduce((sum, task) => sum + (task.estimatedHours ?? 0), 0)),
    criticalPathHours: round(path.duration),
    criticalPathTaskIds: path.path,
    totalCost: round(totalCost),
    routeRisk: round(routeRisk),
    evidenceStrength: round(evidenceStrength),
    reversibility: round(reversibility),
    gates: gates.sort((left, right) => left.taskId.localeCompare(right.taskId) || left.kind.localeCompare(right.kind)),
    scenarioUtilities,
    expectedUtility: round(expectedUtility),
    worstStateUtility: round(Math.min(...Object.values(scenarioUtilities))),
    maximumRegret: 0
  };
}

function rankRoutes(project: DecomposedProject, routes: ProjectRouteAnalysis[]): ProjectRouteAnalysis[] {
  const feasible = routes.filter((route) => route.feasible);
  for (const scenario of project.scenarios) {
    const best = Math.max(...feasible.map((route) => route.scenarioUtilities[scenario.id]));
    for (const route of feasible) route.maximumRegret = Math.max(route.maximumRegret, round(best - route.scenarioUtilities[scenario.id]));
  }
  return routes.sort((left, right) => {
    if (left.feasible !== right.feasible) return left.feasible ? -1 : 1;
    if (!left.feasible) return left.routeId.localeCompare(right.routeId);
    if (project.decisionRule.mode === "minimax_regret") return left.maximumRegret - right.maximumRegret || right.expectedUtility - left.expectedUtility || left.routeId.localeCompare(right.routeId);
    if (project.decisionRule.mode === "maximin") return right.worstStateUtility - left.worstStateUtility || right.expectedUtility - left.expectedUtility || left.routeId.localeCompare(right.routeId);
    return right.expectedUtility - left.expectedUtility || left.maximumRegret - right.maximumRegret || left.routeId.localeCompare(right.routeId);
  });
}

/**
 * Analyze every declared route combination for one project.
 *
 * The algorithm is deterministic and exhaustive up to `maxRouteCombinations`.
 * It validates leaf atomicity, conditional dependencies, access and approval
 * gates, task DAGs, critical paths, hard caps, scenario utilities, regret, and
 * the declared decision rule without treating scenario weights as probabilities.
 */
export function analyzeDecomposedProject(input: unknown): DecomposedProjectAnalysis {
  const project = decomposedProjectSchema.parse(input);
  const combinationCount = project.decisions.reduce((count, decision) => count * decision.options.length, 1);
  const base = {
    projectId: project.projectId,
    title: project.title,
    semantics: "exhaustive declared route analysis; task hours, utility, risk, evidence, reversibility, and scenario weights are decision quantities, not probabilities",
    sourceArtifacts: project.sourceArtifacts,
    hierarchyDepth: hierarchyDepth(project),
    declaredTaskCount: project.tasks.length,
    declaredAtomicTaskCount: project.tasks.filter((task) => task.kind === "atomic").length,
    routeCombinationCount: combinationCount,
    workBreakdown: workBreakdown(project)
  };
  if (combinationCount > project.maxRouteCombinations) return {
    ...base,
    status: "budget_exhausted",
    diagnostics: [`The complete tree has ${combinationCount} routes, exceeding the declared ${project.maxRouteCombinations}-route budget. Increase the explicit budget or split independent decisions.`],
    feasibleRouteCount: 0,
    selectedRouteId: null,
    selectedRoute: null,
    routes: []
  };
  const routes = cartesianSelections(project).map((selection) => analyzeRoute(project, selection));
  const feasibleCount = routes.filter((route) => route.feasible).length;
  const ranked = feasibleCount ? rankRoutes(project, routes) : routes.sort((left, right) => left.routeId.localeCompare(right.routeId));
  const selected = ranked.find((route) => route.feasible) ?? null;
  return {
    ...base,
    status: selected ? "completed" : "infeasible",
    diagnostics: selected
      ? [
          `Analyzed all ${combinationCount} declared route combinations; ${feasibleCount} satisfy every hard constraint.`,
          `Selected ${selected.routeId} using ${project.decisionRule.mode}.`,
          `${selected.atomicTaskCount} atomic tasks remain after route conditions; ${selected.gates.length} access or approval gates are explicit.`
        ]
      : [`None of ${combinationCount} declared route combinations satisfy every hard constraint. Inspect each route's infeasibility reasons.`],
    feasibleRouteCount: feasibleCount,
    selectedRouteId: selected?.routeId ?? null,
    selectedRoute: selected,
    routes: ranked
  };
}

/** Analyze a heterogeneous project corpus without mutating any planning case. */
export function analyzeProjectCorpus(input: unknown): ProjectCorpusAnalysis {
  const request = projectCorpusRequestSchema.parse(input);
  const projects = request.projects.map((project) => analyzeDecomposedProject(project));
  return {
    contractVersion: "1.0",
    corpusId: request.corpusId,
    requestHash: hashJson(request),
    committed: false,
    semantics: "bounded exhaustive project-route analysis over explicitly decomposed work; no task, score, fact, approval, or forecast is inferred",
    summary: {
      projects: projects.length,
      completed: projects.filter((project) => project.status === "completed").length,
      infeasible: projects.filter((project) => project.status === "infeasible").length,
      budgetExhausted: projects.filter((project) => project.status === "budget_exhausted").length,
      declaredAtomicTasks: projects.reduce((sum, project) => sum + project.declaredAtomicTaskCount, 0),
      routeCombinations: projects.reduce((sum, project) => sum + project.routeCombinationCount, 0),
      feasibleRoutes: projects.reduce((sum, project) => sum + project.feasibleRouteCount, 0)
    },
    projects
  };
}
