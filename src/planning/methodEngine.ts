import { z } from "zod";
import { hashJson } from "../domain/validation.js";

const identifier = z.string().trim().min(1).regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/);
const nonEmpty = z.string().trim().min(1);
const factList = z.array(identifier).default([]);

const numericConditionSchema = z.object({
  variable: identifier,
  operator: z.enum(["gte", "lte", "eq"]),
  value: z.number().finite()
});

const numericEffectSchema = z.object({
  variable: identifier,
  operation: z.enum(["set", "increase", "decrease"]),
  value: z.number().finite()
});

const conditionalEffectSchema = z.object({
  id: identifier,
  whenFacts: factList,
  whenNumeric: z.array(numericConditionSchema).max(50).default([]),
  addEffects: factList,
  deleteEffects: factList,
  numericEffects: z.array(numericEffectSchema).max(50).default([])
}).superRefine((effect, context) => {
  const overlap = effect.addEffects.filter((fact) => effect.deleteEffects.includes(fact));
  if (overlap.length) context.addIssue({ code: "custom", message: `conditional effect cannot add and delete the same facts: ${overlap.join(", ")}` });
  const variables = effect.numericEffects.map((item) => item.variable);
  if (new Set(variables).size !== variables.length) context.addIssue({ code: "custom", path: ["numericEffects"], message: "one conditional branch may update each numeric variable at most once" });
});

const actionSchema = z.object({
  id: identifier.describe("Stable action identifier."),
  label: nonEmpty.describe("Human-readable action."),
  preconditions: factList.describe("Facts required immediately before the action."),
  addEffects: factList.describe("Facts made true by the action."),
  deleteEffects: factList.describe("Facts made false by the action."),
  numericPreconditions: z.array(numericConditionSchema).max(50).default([]).describe("Numeric conditions supported by forward HTN execution."),
  numericEffects: z.array(numericEffectSchema).max(50).default([]).describe("Deterministic numeric changes supported by forward HTN execution."),
  conditionalEffects: z.array(conditionalEffectSchema).max(50).default([]).describe("Effects whose conditions are evaluated against the pre-action HTN state."),
  cost: z.number().nonnegative().default(1).describe("Declared deterministic search cost; not a probability."),
  duration: z.number().nonnegative().optional().describe("Declared sequential duration retained by HTN output; no scheduling guarantee."),
  resourceRequirements: z.record(identifier, z.number().positive()).default({}).describe("Declared resource units retained for accounting; HTN does not prove calendar feasibility.")
}).superRefine((action, context) => {
  const overlap = action.addEffects.filter((fact) => action.deleteEffects.includes(fact));
  if (overlap.length) context.addIssue({ code: "custom", message: `action cannot add and delete the same facts: ${overlap.join(", ")}` });
  const variables = action.numericEffects.map((effect) => effect.variable);
  if (new Set(variables).size !== variables.length) context.addIssue({ code: "custom", path: ["numericEffects"], message: "an action may update each numeric variable at most once outside conditional branches" });
  const conditionalIds = action.conditionalEffects.map((effect) => effect.id);
  if (new Set(conditionalIds).size !== conditionalIds.length) context.addIssue({ code: "custom", path: ["conditionalEffects"], message: "conditional-effect ids must be unique within an action" });
});

const goalRegressionSchema = z.object({
  initialFacts: factList.describe("Facts true in the frozen initial state."),
  goalFacts: z.array(identifier).min(1).describe("Facts that must all hold in a goal state."),
  actions: z.array(actionSchema).min(1).max(1_000),
  algorithm: z.enum(["a_star", "beam"]).default("a_star"),
  beamWidth: z.number().int().min(1).max(1_000).default(20),
  maxExpandedStates: z.number().int().min(1).max(100_000).default(10_000)
}).superRefine((input, context) => {
  const richer = input.actions.filter((action) => action.numericPreconditions.length || action.numericEffects.length || action.conditionalEffects.length);
  if (richer.length) context.addIssue({ code: "custom", path: ["actions"], message: `Boolean goal regression cannot soundly regress numeric or conditional effects; use HTN forward execution for: ${richer.map((action) => action.id).join(", ")}` });
});

const htnTaskSchema = z.object({
  id: identifier,
  label: nonEmpty,
  kind: z.enum(["primitive", "compound"]),
  actionId: identifier.optional()
}).superRefine((task, context) => {
  if (task.kind === "primitive" && !task.actionId) {
    context.addIssue({ code: "custom", path: ["actionId"], message: "primitive HTN tasks require actionId" });
  }
  if (task.kind === "compound" && task.actionId) {
    context.addIssue({ code: "custom", path: ["actionId"], message: "compound HTN tasks cannot carry actionId" });
  }
});

const htnMethodSchema = z.object({
  id: identifier,
  taskId: identifier,
  label: nonEmpty,
  preconditions: factList,
  orderedSubtasks: z.array(identifier).min(1),
  priority: z.number().int().default(0)
});

const htnSchema = z.object({
  initialFacts: factList,
  initialNumericState: z.record(identifier, z.number().finite()).default({}),
  durationUnit: nonEmpty.default("period"),
  numericBounds: z.array(z.object({
    variable: identifier,
    minimum: z.number().finite().optional(),
    maximum: z.number().finite().optional()
  }).superRefine((bound, context) => {
    if (bound.minimum === undefined && bound.maximum === undefined) context.addIssue({ code: "custom", message: "numeric bounds require a minimum, maximum, or both" });
    if (bound.minimum !== undefined && bound.maximum !== undefined && bound.minimum > bound.maximum) context.addIssue({ code: "custom", message: "numeric minimum cannot exceed maximum" });
  })).max(200).default([]),
  rootTasks: z.array(identifier).min(1),
  tasks: z.array(htnTaskSchema).min(1).max(1_000),
  methods: z.array(htnMethodSchema).max(2_000),
  actions: z.array(actionSchema).min(1).max(1_000),
  maxExpandedTasks: z.number().int().min(1).max(100_000).default(10_000)
}).superRefine((input, context) => {
  const variables = new Set(Object.keys(input.initialNumericState));
  const referenced = input.actions.flatMap((action) => [
    ...action.numericPreconditions.map((condition) => condition.variable),
    ...action.numericEffects.map((effect) => effect.variable),
    ...action.conditionalEffects.flatMap((effect) => [...effect.whenNumeric.map((condition) => condition.variable), ...effect.numericEffects.map((numeric) => numeric.variable)])
  ]);
  const unknown = [...new Set(referenced.filter((variable) => !variables.has(variable)))].sort();
  if (unknown.length) context.addIssue({ code: "custom", path: ["initialNumericState"], message: `every numeric variable must have an explicit initial value: ${unknown.join(", ")}` });
  const boundVariables = input.numericBounds.map((bound) => bound.variable);
  if (new Set(boundVariables).size !== boundVariables.length) context.addIssue({ code: "custom", path: ["numericBounds"], message: "numeric bounds must name unique variables" });
  for (const bound of input.numericBounds) {
    if (!variables.has(bound.variable)) context.addIssue({ code: "custom", path: ["numericBounds"], message: `numeric bound refers to unknown variable ${bound.variable}` });
    const initial = input.initialNumericState[bound.variable];
    if (initial !== undefined && ((bound.minimum !== undefined && initial < bound.minimum) || (bound.maximum !== undefined && initial > bound.maximum))) context.addIssue({ code: "custom", path: ["initialNumericState", bound.variable], message: `initial value violates the declared bound for ${bound.variable}` });
  }
});

const andOrNodeSchema = z.object({
  id: identifier,
  label: nonEmpty,
  kind: z.enum(["leaf", "and", "or"]),
  children: z.array(identifier).default([]),
  available: z.boolean().default(true),
  cost: z.number().nonnegative().default(0)
}).superRefine((node, context) => {
  if (node.kind === "leaf" && node.children.length) {
    context.addIssue({ code: "custom", path: ["children"], message: "leaf nodes cannot have children" });
  }
  if (node.kind !== "leaf" && !node.children.length) {
    context.addIssue({ code: "custom", path: ["children"], message: `${node.kind} nodes require children` });
  }
});

const andOrSchema = z.object({
  rootId: identifier,
  nodes: z.array(andOrNodeSchema).min(1).max(2_000)
});

const criticalPathTaskSchema = z.object({
  id: identifier,
  label: nonEmpty,
  dependencies: factList,
  optimisticDuration: z.number().nonnegative(),
  mostLikelyDuration: z.number().nonnegative(),
  pessimisticDuration: z.number().nonnegative()
}).superRefine((task, context) => {
  if (!(task.optimisticDuration <= task.mostLikelyDuration && task.mostLikelyDuration <= task.pessimisticDuration)) {
    context.addIssue({ code: "custom", message: "PERT durations must satisfy optimistic <= mostLikely <= pessimistic" });
  }
});

const criticalPathSchema = z.object({
  tasks: z.array(criticalPathTaskSchema).min(1).max(5_000),
  targetDeadline: z.number().nonnegative().optional(),
  durationUnit: nonEmpty.default("period")
});

const partialOrderStepSchema = z.object({
  id: identifier,
  label: nonEmpty,
  preconditions: factList,
  addEffects: factList,
  deleteEffects: factList
}).superRefine((step, context) => {
  const overlap = step.addEffects.filter((fact) => step.deleteEffects.includes(fact));
  if (overlap.length) context.addIssue({ code: "custom", message: `partial-order step cannot add and delete the same facts: ${overlap.join(", ")}` });
});

const partialOrderSchema = z.object({
  initialFacts: factList,
  steps: z.array(partialOrderStepSchema).min(1).max(2_000),
  orderings: z.array(z.object({ before: identifier, after: identifier })).max(20_000).default([]),
  causalLinks: z.array(z.object({ producer: identifier, consumer: identifier, condition: identifier })).max(20_000).default([]),
  resolutionMode: z.enum(["diagnose", "resolve"]).optional().describe("Diagnose threats without mutation, or search for additional acyclic promotion/demotion orderings."),
  maxResolutionStates: z.number().int().min(1).max(100_000).optional().describe("Bound on distinct partial-order search states when resolutionMode is resolve."),
  maxAddedOrderings: z.number().int().min(1).max(1_000).optional().describe("Bound on direct ordering constraints added during threat resolution.")
}).superRefine((input, context) => {
  const orderingKeys = input.orderings.map((ordering) => `${ordering.before}->${ordering.after}`);
  if (new Set(orderingKeys).size !== orderingKeys.length) context.addIssue({ code: "custom", path: ["orderings"], message: "partial-order constraints must be unique" });
  const linkKeys = input.causalLinks.map((link) => `${link.producer}->${link.consumer}:${link.condition}`);
  if (new Set(linkKeys).size !== linkKeys.length) context.addIssue({ code: "custom", path: ["causalLinks"], message: "partial-order causal links must be unique" });
  if (input.resolutionMode === "resolve" && input.steps.length > 250) {
    context.addIssue({ code: "custom", path: ["steps"], message: "automatic threat resolution supports at most 250 declared steps; use diagnose mode or partition the plan" });
  }
});

const temporalSchema = z.object({
  events: z.array(identifier).min(1).max(2_000),
  anchorEvent: identifier,
  constraints: z.array(z.object({
    fromEvent: identifier,
    toEvent: identifier,
    minimumLag: z.number(),
    maximumLag: z.number()
  }).superRefine((constraint, context) => {
    if (constraint.minimumLag > constraint.maximumLag) {
      context.addIssue({ code: "custom", message: "temporal minimumLag cannot exceed maximumLag" });
    }
  })).max(20_000)
});

const reachabilitySchema = z.object({
  states: z.array(identifier).min(1).max(10_000),
  initialState: identifier,
  goalStates: z.array(identifier).min(1),
  transitions: z.array(z.object({
    id: identifier,
    label: nonEmpty,
    fromState: identifier,
    toState: identifier,
    cost: z.number().nonnegative().default(1)
  })).max(100_000),
  maxExpandedStates: z.number().int().min(1).max(100_000).default(10_000)
});

/** Live validation contract for selecting and composing transparent planning methods. */
export const planningMethodRequestSchema = z.object({
  contractVersion: z.literal("1.0").default("1.0"),
  requestId: identifier,
  methods: z.array(z.enum([
    "goal_regression",
    "htn_decomposition",
    "and_or",
    "critical_path",
    "partial_order",
    "temporal_network",
    "state_reachability"
  ])).min(1),
  goalRegression: goalRegressionSchema.optional(),
  htn: htnSchema.optional(),
  andOr: andOrSchema.optional(),
  criticalPath: criticalPathSchema.optional(),
  partialOrder: partialOrderSchema.optional(),
  temporalNetwork: temporalSchema.optional(),
  stateReachability: reachabilitySchema.optional()
}).superRefine((request, context) => {
  if (new Set(request.methods).size !== request.methods.length) {
    context.addIssue({ code: "custom", path: ["methods"], message: "planning methods must be unique" });
  }
  const payloadByMethod = {
    goal_regression: request.goalRegression,
    htn_decomposition: request.htn,
    and_or: request.andOr,
    critical_path: request.criticalPath,
    partial_order: request.partialOrder,
    temporal_network: request.temporalNetwork,
    state_reachability: request.stateReachability
  };
  for (const method of request.methods) {
    if (!payloadByMethod[method]) {
      context.addIssue({ code: "custom", path: [method], message: `${method} requires its matching input contract` });
    }
  }
});

/** A validated, versioned request for one or more transparent planning methods. */
export type PlanningMethodRequest = z.infer<typeof planningMethodRequestSchema>;

export type MethodStatus = "completed" | "infeasible" | "budget_exhausted";

export type MethodResult = {
  method: PlanningMethodRequest["methods"][number];
  status: MethodStatus;
  guarantee: "exact" | "bounded_approximation" | "diagnostic";
  semantics: string;
  additions: string[];
  diagnostics: string[];
  output: Record<string, unknown>;
};

/** Results remain method-specific; methods compose in a declared pipeline and never vote as interchangeable scores. */
export type PlanningMethodAnalysis = {
  contractVersion: "1.0";
  requestId: string;
  requestHash: string;
  semantics: "planning method outputs; costs, durations, slack, and reachability are not probabilities";
  results: MethodResult[];
  composition: string[];
};

function assertUnique(label: string, ids: string[]) {
  if (new Set(ids).size !== ids.length) throw new Error(`${label} ids must be unique`);
}

function subset(required: Iterable<string>, available: Set<string>) {
  return [...required].every((fact) => available.has(fact));
}

function numericConditionHolds(condition: z.infer<typeof numericConditionSchema>, state: Record<string, number>): boolean {
  const current = state[condition.variable];
  if (current === undefined) return false;
  if (condition.operator === "gte") return current >= condition.value;
  if (condition.operator === "lte") return current <= condition.value;
  return Math.abs(current - condition.value) <= 1e-9;
}

function numericConditionLabel(condition: z.infer<typeof numericConditionSchema>): string {
  const operator = condition.operator === "gte" ? ">=" : condition.operator === "lte" ? "<=" : "=";
  return `${condition.variable} ${operator} ${condition.value}`;
}

function applyNumericEffect(current: number, effect: z.infer<typeof numericEffectSchema>): number {
  if (effect.operation === "set") return effect.value;
  if (effect.operation === "increase") return current + effect.value;
  return current - effect.value;
}

function sortedKey(values: Iterable<string>) {
  return [...new Set(values)].sort().join("|");
}

function regressGoals(input: z.infer<typeof goalRegressionSchema>): MethodResult {
  assertUnique("action", input.actions.map((action) => action.id));
  const initial = new Set(input.initialFacts);
  type SearchNode = { required: string[]; actions: string[]; cost: number; estimate: number };
  const minimumAchieverCost = (fact: string) => {
    const costs = input.actions.filter((action) => action.addEffects.includes(fact)).map((action) => action.cost);
    return costs.length ? Math.min(...costs) : Number.POSITIVE_INFINITY;
  };
  const heuristic = (required: string[]) => {
    const unsatisfied = required.filter((fact) => !initial.has(fact));
    return unsatisfied.length ? Math.max(...unsatisfied.map(minimumAchieverCost)) : 0;
  };
  let frontier: SearchNode[] = [{
    required: [...new Set(input.goalFacts)].sort(),
    actions: [],
    cost: 0,
    estimate: heuristic(input.goalFacts)
  }];
  const best = new Map<string, number>();
  let expanded = 0;
  while (frontier.length && expanded < input.maxExpandedStates) {
    frontier.sort((left, right) => left.cost + left.estimate - (right.cost + right.estimate) || sortedKey(left.required).localeCompare(sortedKey(right.required)));
    const node = frontier.shift()!;
    const key = sortedKey(node.required);
    if ((best.get(key) ?? Number.POSITIVE_INFINITY) <= node.cost) continue;
    best.set(key, node.cost);
    if (subset(node.required, initial)) {
      return {
        method: "goal_regression",
        status: "completed",
        guarantee: input.algorithm === "a_star" ? "exact" : "bounded_approximation",
        semantics: "minimum declared action cost under explicit STRIPS-like facts; not an outcome probability",
        additions: node.actions.map((actionId) => `Required action: ${actionId}`),
        diagnostics: [`Expanded ${expanded} regressed goal states.`, "The admissible heuristic is the largest minimum achiever cost among unsatisfied facts."],
        output: { actionIds: node.actions, totalCost: node.cost, finalRegressedFacts: node.required, expandedStates: expanded }
      };
    }
    expanded += 1;
    const required = new Set(node.required);
    const achievers = input.actions.filter((action) =>
      action.addEffects.some((fact) => required.has(fact)) &&
      !action.deleteEffects.some((fact) => required.has(fact) && !action.addEffects.includes(fact))
    );
    for (const action of achievers) {
      const predecessor = new Set([...node.required.filter((fact) => !action.addEffects.includes(fact)), ...action.preconditions]);
      const nextRequired = [...predecessor].sort();
      const estimate = heuristic(nextRequired);
      if (Number.isFinite(estimate)) {
        frontier.push({ required: nextRequired, actions: [action.id, ...node.actions], cost: node.cost + action.cost, estimate });
      }
    }
    if (input.algorithm === "beam" && frontier.length > input.beamWidth) {
      frontier.sort((left, right) => left.cost + left.estimate - (right.cost + right.estimate));
      frontier = frontier.slice(0, input.beamWidth);
    }
  }
  const impossibleFacts = input.goalFacts.filter((fact) => !initial.has(fact) && !input.actions.some((action) => action.addEffects.includes(fact)));
  return {
    method: "goal_regression",
    status: frontier.length ? "budget_exhausted" : "infeasible",
    guarantee: input.algorithm === "a_star" ? "exact" : "bounded_approximation",
    semantics: "explicit goal regression failure; no generic tasks were invented",
    additions: [],
    diagnostics: impossibleFacts.length
      ? [`No action can establish goal facts: ${impossibleFacts.join(", ")}.`]
      : [`Search stopped after ${expanded} expanded states; raise the declared budget or simplify the action model.`],
    output: { expandedStates: expanded, impossibleFacts }
  };
}

function decomposeHtn(input: z.infer<typeof htnSchema>): MethodResult {
  assertUnique("HTN task", input.tasks.map((task) => task.id));
  assertUnique("HTN method", input.methods.map((method) => method.id));
  assertUnique("HTN action", input.actions.map((action) => action.id));
  const taskById = new Map(input.tasks.map((task) => [task.id, task]));
  const actionById = new Map(input.actions.map((action) => [action.id, action]));
  for (const taskId of input.rootTasks) if (!taskById.has(taskId)) throw new Error(`unknown HTN root task ${taskId}`);
  for (const method of input.methods) {
    const task = taskById.get(method.taskId);
    if (!task) throw new Error(`HTN method ${method.id} refers to unknown task ${method.taskId}`);
    if (task.kind !== "compound") throw new Error(`HTN method ${method.id} must decompose a compound task`);
    for (const subtask of method.orderedSubtasks) if (!taskById.has(subtask)) throw new Error(`HTN method ${method.id} refers to unknown subtask ${subtask}`);
  }
  for (const task of input.tasks) {
    if (task.actionId && !actionById.has(task.actionId)) throw new Error(`HTN task ${task.id} refers to unknown action ${task.actionId}`);
  }
  type HtnState = {
    facts: Set<string>;
    numeric: Record<string, number>;
    selectedMethods: string[];
    primitiveTasks: string[];
    actionIds: string[];
    triggeredConditionalEffects: Array<{ taskId: string; actionId: string; effectId: string }>;
  };
  type HtnFailure = { kind: "budget" | "infeasible"; message: string };
  type HtnExpansion = { state?: HtnState; failure?: HtnFailure };
  let state: HtnState = {
    facts: new Set(input.initialFacts),
    numeric: { ...input.initialNumericState },
    selectedMethods: [],
    primitiveTasks: [],
    actionIds: [],
    triggeredConditionalEffects: []
  };
  const numericBounds = new Map(input.numericBounds.map((bound) => [bound.variable, bound]));
  let expanded = 0;
  let backtrackedBranches = 0;
  const rejectedMethods: Array<{ methodId: string; reason: string }> = [];
  const expand = (taskId: string, current: HtnState, stack: string[]): HtnExpansion => {
    if (expanded >= input.maxExpandedTasks) return { failure: { kind: "budget", message: `HTN expansion exceeded ${input.maxExpandedTasks} attempted tasks.` } };
    if (stack.includes(taskId)) return { failure: { kind: "infeasible", message: `recursive HTN cycle: ${[...stack, taskId].join(" -> ")}` } };
    expanded += 1;
    const task = taskById.get(taskId)!;
    if (task.kind === "primitive") {
      const action = actionById.get(task.actionId!)!;
      const missing = action.preconditions.filter((fact) => !current.facts.has(fact));
      if (missing.length) return { failure: { kind: "infeasible", message: `primitive task ${taskId} has unsupported preconditions: ${missing.join(", ")}` } };
      const failedNumeric = action.numericPreconditions.filter((condition) => !numericConditionHolds(condition, current.numeric));
      if (failedNumeric.length) return { failure: { kind: "infeasible", message: `primitive task ${taskId} has unsupported numeric preconditions: ${failedNumeric.map(numericConditionLabel).join(", ")}` } };
      const triggered = action.conditionalEffects.filter((effect) => subset(effect.whenFacts, current.facts) && effect.whenNumeric.every((condition) => numericConditionHolds(condition, current.numeric)));
      const addEffects = [...action.addEffects, ...triggered.flatMap((effect) => effect.addEffects)];
      const deleteEffects = [...action.deleteEffects, ...triggered.flatMap((effect) => effect.deleteEffects)];
      const factConflicts = [...new Set(addEffects.filter((fact) => deleteEffects.includes(fact)))].sort();
      if (factConflicts.length) return { failure: { kind: "infeasible", message: `primitive task ${taskId} triggers conflicting fact effects: ${factConflicts.join(", ")}` } };
      const numericEffects = [...action.numericEffects, ...triggered.flatMap((effect) => effect.numericEffects)];
      const numericTargets = numericEffects.map((effect) => effect.variable);
      const conflictingNumericTargets = [...new Set(numericTargets.filter((variable, index) => numericTargets.indexOf(variable) !== index))].sort();
      if (conflictingNumericTargets.length) return { failure: { kind: "infeasible", message: `primitive task ${taskId} triggers multiple numeric effects for: ${conflictingNumericTargets.join(", ")}` } };
      const nextFacts = new Set(current.facts);
      for (const fact of deleteEffects) nextFacts.delete(fact);
      for (const fact of addEffects) nextFacts.add(fact);
      const nextNumeric = { ...current.numeric };
      for (const effect of numericEffects) nextNumeric[effect.variable] = applyNumericEffect(nextNumeric[effect.variable], effect);
      const violatedBounds = Object.entries(nextNumeric).flatMap(([variable, value]) => {
        const bound = numericBounds.get(variable);
        if (!bound || (bound.minimum === undefined || value >= bound.minimum) && (bound.maximum === undefined || value <= bound.maximum)) return [];
        return [`${variable}=${value} outside ${bound.minimum ?? "-∞"}..${bound.maximum ?? "+∞"}`];
      });
      if (violatedBounds.length) return { failure: { kind: "infeasible", message: `primitive task ${taskId} violates numeric bounds: ${violatedBounds.join(", ")}` } };
      return { state: {
        ...current,
        facts: nextFacts,
        numeric: nextNumeric,
        primitiveTasks: [...current.primitiveTasks, taskId],
        actionIds: [...current.actionIds, action.id],
        triggeredConditionalEffects: [
          ...current.triggeredConditionalEffects,
          ...triggered.map((effect) => ({ taskId, actionId: action.id, effectId: effect.id }))
        ]
      } };
    }
    const methods = input.methods
      .filter((method) => method.taskId === taskId && subset(method.preconditions, current.facts))
      .sort((left, right) => left.priority - right.priority || left.id.localeCompare(right.id));
    if (!methods.length) return { failure: { kind: "infeasible", message: `compound task ${taskId} has no method whose preconditions hold` } };
    for (const method of methods) {
      let branch: HtnState = {
        ...current,
        facts: new Set(current.facts),
        numeric: { ...current.numeric },
        selectedMethods: [...current.selectedMethods, method.id],
        primitiveTasks: [...current.primitiveTasks],
        actionIds: [...current.actionIds],
        triggeredConditionalEffects: [...current.triggeredConditionalEffects]
      };
      let failure: HtnFailure | undefined;
      for (const subtask of method.orderedSubtasks) {
        const result = expand(subtask, branch, [...stack, taskId]);
        if (result.failure) { failure = result.failure; break; }
        branch = result.state!;
      }
      if (!failure) return { state: branch };
      if (failure.kind === "budget") return { failure };
      backtrackedBranches += 1;
      rejectedMethods.push({ methodId: method.id, reason: failure.message });
    }
    return { failure: { kind: "infeasible", message: `compound task ${taskId} exhausted ${methods.length} applicable method branch(es): ${methods.map((method) => method.id).join(", ")}` } };
  };
  const actionAccounting = (current: HtnState) => {
    const executed = current.actionIds.map((id) => actionById.get(id)!);
    const missingDurationActionIds = executed.filter((action) => action.duration === undefined).map((action) => action.id);
    const durationComplete = missingDurationActionIds.length === 0;
    const resourceUnitPeriods = durationComplete ? executed.reduce<Record<string, number>>((totals, action) => {
      for (const [resourceId, units] of Object.entries(action.resourceRequirements)) totals[resourceId] = (totals[resourceId] ?? 0) + units * action.duration!;
      return totals;
    }, {}) : null;
    return {
      totalDeclaredCost: executed.reduce((sum, action) => sum + action.cost, 0),
      sequentialDuration: durationComplete ? executed.reduce((sum, action) => sum + action.duration!, 0) : null,
      durationUnit: input.durationUnit,
      resourceUnitPeriods,
      missingDurationActionIds
    };
  };
  for (const root of input.rootTasks) {
    const result = expand(root, state, []);
    if (result.failure) {
      return {
        method: "htn_decomposition",
        status: result.failure.kind === "budget" ? "budget_exhausted" : "infeasible",
        guarantee: "diagnostic",
        semantics: "deterministic priority-ordered HTN search with state rollback and explicit method preconditions",
        additions: state.primitiveTasks.map((taskId) => `Expanded primitive task: ${taskId}`),
        diagnostics: [result.failure.message, `Backtracked across ${backtrackedBranches} failed method branch(es).`],
        output: {
          selectedMethodIds: state.selectedMethods,
          primitiveTaskIds: state.primitiveTasks,
          finalFacts: [...state.facts].sort(),
          finalNumericState: state.numeric,
          triggeredConditionalEffects: state.triggeredConditionalEffects,
          actionAccounting: actionAccounting(state),
          expandedTasks: expanded,
          rejectedMethods
        }
      };
    }
    state = result.state!;
  }
  return {
    method: "htn_decomposition",
    status: "completed",
    guarantee: "exact",
    semantics: "first feasible declared decomposition under priority and ID order with Boolean/numeric state, pre-state conditional effects, invariant checks, and branch rollback; priorities and costs are not probabilities",
    additions: state.primitiveTasks.map((taskId) => `Expanded primitive task: ${taskId}`),
    diagnostics: [`Expanded ${expanded} attempted tasks through ${state.selectedMethods.length} selected methods.`, `Backtracked across ${backtrackedBranches} failed method branch(es).`],
    output: {
      selectedMethodIds: state.selectedMethods,
      primitiveTaskIds: state.primitiveTasks,
      finalFacts: [...state.facts].sort(),
      finalNumericState: state.numeric,
      triggeredConditionalEffects: state.triggeredConditionalEffects,
      actionAccounting: actionAccounting(state),
      expandedTasks: expanded,
      rejectedMethods
    }
  };
}

function solveAndOr(input: z.infer<typeof andOrSchema>): MethodResult {
  assertUnique("AND/OR node", input.nodes.map((node) => node.id));
  const nodeById = new Map(input.nodes.map((node) => [node.id, node]));
  if (!nodeById.has(input.rootId)) throw new Error(`unknown AND/OR root ${input.rootId}`);
  for (const node of input.nodes) for (const child of node.children) if (!nodeById.has(child)) throw new Error(`AND/OR node ${node.id} refers to unknown child ${child}`);
  type Solved = { feasible: boolean; cost: number; selected: string[]; choices: Record<string, string>; reasons: string[] };
  const memo = new Map<string, Solved>();
  const solve = (id: string, stack: string[]): Solved => {
    if (stack.includes(id)) return { feasible: false, cost: 0, selected: [], choices: {}, reasons: [`AND/OR cycle: ${[...stack, id].join(" -> ")}`] };
    const cached = memo.get(id);
    if (cached) return cached;
    const node = nodeById.get(id)!;
    if (node.kind === "leaf") {
      const result = node.available
        ? { feasible: true, cost: node.cost, selected: [id], choices: {}, reasons: [] }
        : { feasible: false, cost: 0, selected: [], choices: {}, reasons: [`Leaf ${id} is unavailable.`] };
      memo.set(id, result);
      return result;
    }
    const children = node.children.map((child) => ({ id: child, result: solve(child, [...stack, id]) }));
    let result: Solved;
    if (node.kind === "and") {
      const failures = children.filter((child) => !child.result.feasible);
      result = failures.length
        ? { feasible: false, cost: 0, selected: [], choices: {}, reasons: failures.flatMap((child) => child.result.reasons) }
        : {
            feasible: true,
            cost: node.cost + children.reduce((sum, child) => sum + child.result.cost, 0),
            selected: children.flatMap((child) => child.result.selected),
            choices: Object.assign({}, ...children.map((child) => child.result.choices)),
            reasons: []
          };
    } else {
      const feasible = children.filter((child) => child.result.feasible).sort((left, right) => left.result.cost - right.result.cost || left.id.localeCompare(right.id));
      const chosen = feasible[0];
      result = chosen
        ? { feasible: true, cost: node.cost + chosen.result.cost, selected: chosen.result.selected, choices: { ...chosen.result.choices, [id]: chosen.id }, reasons: [] }
        : { feasible: false, cost: 0, selected: [], choices: {}, reasons: children.flatMap((child) => child.result.reasons) };
    }
    memo.set(id, result);
    return result;
  };
  const solved = solve(input.rootId, []);
  return {
    method: "and_or",
    status: solved.feasible ? "completed" : "infeasible",
    guarantee: "exact",
    semantics: "minimum declared leaf cost subject to AND requirements and OR alternatives; cost is not probability",
    additions: solved.selected.map((id) => `Selected prerequisite leaf: ${id}`),
    diagnostics: solved.feasible ? ["Every AND child is feasible and each OR node chose its lowest-cost feasible child."] : solved.reasons,
    output: { feasible: solved.feasible, minimumCost: solved.feasible ? solved.cost : null, selectedLeafIds: solved.selected, selectedAlternatives: solved.choices }
  };
}

function topologicalOrder(ids: string[], dependencies: Map<string, string[]>) {
  const indegree = new Map(ids.map((id) => [id, dependencies.get(id)?.length ?? 0]));
  const dependents = new Map<string, string[]>();
  for (const id of ids) for (const dependency of dependencies.get(id) ?? []) dependents.set(dependency, [...(dependents.get(dependency) ?? []), id]);
  const ready = ids.filter((id) => indegree.get(id) === 0).sort();
  const order: string[] = [];
  while (ready.length) {
    const id = ready.shift()!;
    order.push(id);
    for (const dependent of (dependents.get(id) ?? []).sort()) {
      const value = (indegree.get(dependent) ?? 0) - 1;
      indegree.set(dependent, value);
      if (value === 0) { ready.push(dependent); ready.sort(); }
    }
  }
  return { order, dependents };
}

function normalCdf(value: number) {
  if (value === 0) return 0.5;
  const sign = value < 0 ? -1 : 1;
  const x = Math.abs(value) / Math.sqrt(2);
  const t = 1 / (1 + 0.3275911 * x);
  const error = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return 0.5 * (1 + sign * error);
}

function cleanFloat(value: number) {
  return Math.abs(value) < 1e-12 ? 0 : value;
}

function analyzeCriticalPath(input: z.infer<typeof criticalPathSchema>): MethodResult {
  assertUnique("critical-path task", input.tasks.map((task) => task.id));
  const taskById = new Map(input.tasks.map((task) => [task.id, task]));
  for (const task of input.tasks) for (const dependency of task.dependencies) if (!taskById.has(dependency)) throw new Error(`critical-path task ${task.id} refers to unknown dependency ${dependency}`);
  const dependencies = new Map(input.tasks.map((task) => [task.id, task.dependencies]));
  const { order, dependents } = topologicalOrder(input.tasks.map((task) => task.id), dependencies);
  if (order.length !== input.tasks.length) {
    const cyclic = input.tasks.map((task) => task.id).filter((id) => !order.includes(id));
    return { method: "critical_path", status: "infeasible", guarantee: "exact", semantics: "PERT/CPM dependency graph", additions: [], diagnostics: [`Dependency cycle prevents critical-path analysis: ${cyclic.join(", ")}.`], output: { cyclicTaskIds: cyclic } };
  }
  const expected = new Map(input.tasks.map((task) => [task.id, (task.optimisticDuration + 4 * task.mostLikelyDuration + task.pessimisticDuration) / 6]));
  const variance = new Map(input.tasks.map((task) => [task.id, ((task.pessimisticDuration - task.optimisticDuration) / 6) ** 2]));
  const earliestStart = new Map<string, number>();
  const earliestFinish = new Map<string, number>();
  const controllingPredecessor = new Map<string, string>();
  for (const id of order) {
    const candidates = (dependencies.get(id) ?? []).map((dependency) => ({ id: dependency, finish: earliestFinish.get(dependency)! })).sort((left, right) => right.finish - left.finish || left.id.localeCompare(right.id));
    earliestStart.set(id, candidates[0]?.finish ?? 0);
    if (candidates[0]) controllingPredecessor.set(id, candidates[0].id);
    earliestFinish.set(id, (earliestStart.get(id) ?? 0) + expected.get(id)!);
  }
  const projectDuration = Math.max(...earliestFinish.values());
  const latestFinish = new Map<string, number>();
  const latestStart = new Map<string, number>();
  for (const id of [...order].reverse()) {
    const children = dependents.get(id) ?? [];
    latestFinish.set(id, children.length ? Math.min(...children.map((child) => latestStart.get(child)!)) : projectDuration);
    latestStart.set(id, latestFinish.get(id)! - expected.get(id)!);
  }
  const terminal = [...order].filter((id) => Math.abs(earliestFinish.get(id)! - projectDuration) < 1e-9).sort()[0];
  const criticalPath: string[] = [];
  for (let id: string | undefined = terminal; id; id = controllingPredecessor.get(id)) criticalPath.unshift(id);
  const pathVariance = criticalPath.reduce((sum, id) => sum + variance.get(id)!, 0);
  const deadlineProbability = input.targetDeadline === undefined
    ? undefined
    : pathVariance === 0
      ? Number(projectDuration <= input.targetDeadline)
      : normalCdf((input.targetDeadline - projectDuration) / Math.sqrt(pathVariance));
  const tasks = order.map((id) => ({
    taskId: id,
    expectedDuration: expected.get(id),
    variance: variance.get(id),
    earliestStart: cleanFloat(earliestStart.get(id)!),
    earliestFinish: cleanFloat(earliestFinish.get(id)!),
    latestStart: cleanFloat(latestStart.get(id)!),
    latestFinish: cleanFloat(latestFinish.get(id)!),
    slack: cleanFloat(latestStart.get(id)! - earliestStart.get(id)!),
    critical: Math.abs(latestStart.get(id)! - earliestStart.get(id)!) < 1e-9
  }));
  return {
    method: "critical_path",
    status: "completed",
    guarantee: deadlineProbability === undefined ? "exact" : "bounded_approximation",
    semantics: "exact CPM over PERT expected durations; deadline probability is an uncalibrated normal approximation",
    additions: criticalPath.map((id) => `Critical-path task: ${id}`),
    diagnostics: deadlineProbability === undefined ? ["Critical path and slack are deterministic functions of declared PERT inputs."] : ["Deadline probability assumes independent task durations and a normal path-duration approximation."],
    output: { durationUnit: input.durationUnit, projectExpectedDuration: projectDuration, criticalPathTaskIds: criticalPath, criticalPathVariance: pathVariance, targetDeadline: input.targetDeadline, deadlineProbability, tasks }
  };
}

function transitiveClosure(ids: string[], orderings: Array<{ before: string; after: string }>) {
  const reachable = new Map(ids.map((id) => [id, new Set<string>()]));
  for (const ordering of orderings) reachable.get(ordering.before)!.add(ordering.after);
  for (const middle of ids) for (const from of ids) if (reachable.get(from)!.has(middle)) for (const to of reachable.get(middle)!) reachable.get(from)!.add(to);
  return reachable;
}

type PartialOrderInput = z.infer<typeof partialOrderSchema>;
type PartialOrderOrdering = { before: string; after: string };
type PartialOrderResolutionOrdering = PartialOrderOrdering & { strategy: "demotion" | "promotion" };
type PartialOrderSupport = {
  producerStepId: string | null;
  consumerStepId: string;
  condition: string;
  supportOrigin: "causal_link" | "initial_fact";
};
type PartialOrderThreat = PartialOrderSupport & { threateningStepId: string };

/** Build explicit and implicit initial-state supports for every declared precondition. */
function partialOrderSupports(input: PartialOrderInput): PartialOrderSupport[] {
  const explicit = input.causalLinks.map((link): PartialOrderSupport => ({
    producerStepId: link.producer,
    consumerStepId: link.consumer,
    condition: link.condition,
    supportOrigin: "causal_link"
  }));
  const explicitlySupported = new Set(explicit.map((support) => `${support.consumerStepId}:${support.condition}`));
  const initial = input.steps.flatMap((step) => step.preconditions
    .filter((condition) => input.initialFacts.includes(condition) && !explicitlySupported.has(`${step.id}:${condition}`))
    .map((condition): PartialOrderSupport => ({
      producerStepId: null,
      consumerStepId: step.id,
      condition,
      supportOrigin: "initial_fact"
    })));
  return [...explicit, ...initial];
}

/** Return every delete effect still able to occur between a support and its consumer. */
function partialOrderThreats(
  input: PartialOrderInput,
  closure: Map<string, Set<string>>,
  supports: PartialOrderSupport[]
): PartialOrderThreat[] {
  return supports.flatMap((support) => input.steps
    .filter((step) => step.id !== support.producerStepId && step.id !== support.consumerStepId && step.deleteEffects.includes(support.condition))
    .filter((step) => support.producerStepId === null
      ? !closure.get(support.consumerStepId)!.has(step.id)
      : !closure.get(step.id)!.has(support.producerStepId) && !closure.get(support.consumerStepId)!.has(step.id))
    .map((step): PartialOrderThreat => ({ ...support, threateningStepId: step.id })))
    .sort((left, right) => [left.condition, left.consumerStepId, left.producerStepId ?? "", left.threateningStepId].join("\0")
      .localeCompare([right.condition, right.consumerStepId, right.producerStepId ?? "", right.threateningStepId].join("\0")));
}

/** Add one acyclic ordering to a transitive closure without recomputing the whole graph. */
function extendPartialOrderClosure(
  ids: string[],
  closure: Map<string, Set<string>>,
  ordering: PartialOrderOrdering
): Map<string, Set<string>> | undefined {
  if (ordering.before === ordering.after || closure.get(ordering.after)!.has(ordering.before)) return undefined;
  const next = new Map(ids.map((id) => [id, new Set(closure.get(id)!)]));
  const predecessors = ids.filter((id) => id === ordering.before || next.get(id)!.has(ordering.before));
  const successors = [ordering.after, ...next.get(ordering.after)!];
  for (const predecessor of predecessors) for (const successor of successors) next.get(predecessor)!.add(successor);
  return next;
}

/** Canonicalize reachability so equivalent search branches are explored only at their shallowest depth. */
function partialOrderClosureKey(ids: string[], closure: Map<string, Set<string>>): string {
  return ids.flatMap((from) => ids.filter((to) => closure.get(from)!.has(to)).map((to) => `${from}->${to}`)).join("|");
}

/** Search deterministically for a safe promotion/demotion set without claiming ordering optimality. */
function resolvePartialOrderThreats(
  input: PartialOrderInput,
  baseClosure: Map<string, Set<string>>,
  supports: PartialOrderSupport[]
): {
  status: "resolved" | "infeasible" | "budget_exhausted";
  addedOrderings: PartialOrderResolutionOrdering[];
  unresolvedThreats: PartialOrderThreat[];
  expandedStates: number;
  stateLimitReached: boolean;
  orderingLimitReached: boolean;
} {
  const ids = input.steps.map((step) => step.id);
  const maxResolutionStates = input.maxResolutionStates ?? 10_000;
  const maxAddedOrderings = input.maxAddedOrderings ?? 250;
  const visitedDepth = new Map<string, number>();
  let expandedStates = 0;
  let stateLimitReached = false;
  let orderingLimitReached = false;

  function search(
    closure: Map<string, Set<string>>,
    addedOrderings: PartialOrderResolutionOrdering[]
  ): PartialOrderResolutionOrdering[] | undefined {
    const key = partialOrderClosureKey(ids, closure);
    const priorDepth = visitedDepth.get(key);
    if (priorDepth !== undefined && priorDepth <= addedOrderings.length) return undefined;
    if (expandedStates >= maxResolutionStates) {
      stateLimitReached = true;
      return undefined;
    }
    visitedDepth.set(key, addedOrderings.length);
    expandedStates += 1;
    const threats = partialOrderThreats(input, closure, supports);
    if (!threats.length) return addedOrderings;
    if (addedOrderings.length >= maxAddedOrderings) {
      orderingLimitReached = true;
      return undefined;
    }
    const threat = threats[0];
    const candidates: PartialOrderResolutionOrdering[] = [
      ...(threat.producerStepId === null ? [] : [{ before: threat.threateningStepId, after: threat.producerStepId, strategy: "demotion" as const }]),
      { before: threat.consumerStepId, after: threat.threateningStepId, strategy: "promotion" as const }
    ].sort((left, right) => `${left.before}->${left.after}`.localeCompare(`${right.before}->${right.after}`));
    for (const candidate of candidates) {
      const nextClosure = extendPartialOrderClosure(ids, closure, candidate);
      if (!nextClosure) continue;
      const resolved = search(nextClosure, [...addedOrderings, candidate]);
      if (resolved) return resolved;
    }
    return undefined;
  }

  const resolved = search(baseClosure, []);
  if (resolved) return { status: "resolved", addedOrderings: resolved, unresolvedThreats: [], expandedStates, stateLimitReached, orderingLimitReached };
  const unresolvedThreats = partialOrderThreats(input, baseClosure, supports);
  return {
    status: stateLimitReached || orderingLimitReached ? "budget_exhausted" : "infeasible",
    addedOrderings: [],
    unresolvedThreats,
    expandedStates,
    stateLimitReached,
    orderingLimitReached
  };
}

function inspectPartialOrder(input: z.infer<typeof partialOrderSchema>): MethodResult {
  assertUnique("partial-order step", input.steps.map((step) => step.id));
  const ids = input.steps.map((step) => step.id);
  const stepById = new Map(input.steps.map((step) => [step.id, step]));
  for (const ordering of input.orderings) if (!stepById.has(ordering.before) || !stepById.has(ordering.after)) throw new Error(`partial-order relation refers to an unknown step: ${ordering.before} -> ${ordering.after}`);
  for (const link of input.causalLinks) if (!stepById.has(link.producer) || !stepById.has(link.consumer)) throw new Error(`causal link refers to an unknown step: ${link.producer} -> ${link.consumer}`);
  const closure = transitiveClosure(ids, input.orderings);
  const cyclic = ids.filter((id) => closure.get(id)!.has(id));
  if (cyclic.length) return { method: "partial_order", status: "infeasible", guarantee: "exact", semantics: "partial-order consistency", additions: [], diagnostics: [`Ordering cycle involves: ${cyclic.join(", ")}.`], output: { cyclicStepIds: cyclic } };
  const invalidLinks: string[] = [];
  for (const link of input.causalLinks) {
    if (!stepById.get(link.producer)!.addEffects.includes(link.condition)) invalidLinks.push(`${link.producer} does not establish ${link.condition}`);
    if (!stepById.get(link.consumer)!.preconditions.includes(link.condition)) invalidLinks.push(`${link.consumer} does not require ${link.condition}`);
    if (!closure.get(link.producer)!.has(link.consumer)) invalidLinks.push(`${link.producer} is not ordered before ${link.consumer}`);
  }
  const supported = new Set(input.causalLinks.map((link) => `${link.consumer}:${link.condition}`));
  const unsupported = input.steps.flatMap((step) => step.preconditions
    .filter((condition) => !input.initialFacts.includes(condition) && !supported.has(`${step.id}:${condition}`))
    .map((condition) => ({ stepId: step.id, condition })));
  const supports = partialOrderSupports(input);
  const originalThreats = partialOrderThreats(input, closure, supports);
  const resolutionMode = input.resolutionMode ?? "diagnose";
  const resolution = resolutionMode === "resolve" && !invalidLinks.length && !unsupported.length && originalThreats.length
    ? resolvePartialOrderThreats(input, closure, supports)
    : undefined;
  const addedOrderings = resolution?.addedOrderings ?? [];
  const unresolvedThreats = resolution?.unresolvedThreats ?? originalThreats;
  const feasible = !invalidLinks.length && !unsupported.length && !unresolvedThreats.length;
  const budgetExhausted = resolution?.status === "budget_exhausted";
  const resolutionFailed = resolution?.status === "infeasible";
  const resolvedOrderings = [...input.orderings, ...addedOrderings.map(({ before, after }) => ({ before, after }))];
  return {
    method: "partial_order",
    status: feasible ? "completed" : budgetExhausted ? "budget_exhausted" : "infeasible",
    guarantee: budgetExhausted ? "diagnostic" : "exact",
    semantics: resolutionMode === "resolve"
      ? "symbolic causal-link support with deterministic acyclic promotion/demotion search; the first valid resolution is not an ordering optimum"
      : "symbolic causal-link and initial-fact support with unordered delete-threat diagnosis",
    additions: [
      ...input.causalLinks.map((link) => `Protected causal link: ${link.producer} --${link.condition}--> ${link.consumer}`),
      ...addedOrderings.map((ordering) => `Resolved threat by ${ordering.strategy}: ${ordering.before} before ${ordering.after}`)
    ],
    diagnostics: feasible ? [
      addedOrderings.length
        ? `Resolved ${originalThreats.length} declared causal threat${originalThreats.length === 1 ? "" : "s"} with ${addedOrderings.length} additional acyclic ordering${addedOrderings.length === 1 ? "" : "s"}.`
        : "All preconditions have valid support and no unresolved threat."
    ] : [
      ...invalidLinks,
      ...unsupported.map((item) => `Unsupported precondition ${item.condition} on ${item.stepId}.`),
      ...unresolvedThreats.map((item) => item.producerStepId === null
        ? `Step ${item.threateningStepId} can delete initially supported ${item.condition} before ${item.consumerStepId}.`
        : `Step ${item.threateningStepId} can delete ${item.condition} between ${item.producerStepId} and ${item.consumerStepId}.`),
      ...(budgetExhausted ? [`Threat-resolution search stopped after ${resolution!.expandedStates} distinct states${resolution!.stateLimitReached ? " at the state budget" : ""}${resolution!.orderingLimitReached ? " at the added-ordering budget" : ""}; no feasibility claim is made.`] : []),
      ...(resolutionFailed ? ["Every acyclic promotion/demotion branch was exhausted without resolving all declared threats."] : [])
    ],
    output: {
      invalidLinks,
      unsupportedPreconditions: unsupported,
      originalThreats,
      threats: unresolvedThreats,
      resolutionMode,
      resolvedOrderings,
      addedOrderings,
      resolutionSearch: {
        attempted: Boolean(resolution),
        expandedStates: resolution?.expandedStates ?? 0,
        maxResolutionStates: input.maxResolutionStates ?? 10_000,
        maxAddedOrderings: input.maxAddedOrderings ?? 250,
        stateLimitReached: resolution?.stateLimitReached ?? false,
        orderingLimitReached: resolution?.orderingLimitReached ?? false
      }
    }
  };
}

function analyzeTemporalNetwork(input: z.infer<typeof temporalSchema>): MethodResult {
  assertUnique("temporal event", input.events);
  const index = new Map(input.events.map((event, position) => [event, position]));
  if (!index.has(input.anchorEvent)) throw new Error(`unknown temporal anchor ${input.anchorEvent}`);
  const size = input.events.length;
  const upper = Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, column) => row === column ? 0 : Number.POSITIVE_INFINITY));
  for (const constraint of input.constraints) {
    const from = index.get(constraint.fromEvent);
    const to = index.get(constraint.toEvent);
    if (from === undefined || to === undefined) throw new Error(`temporal constraint refers to an unknown event: ${constraint.fromEvent} -> ${constraint.toEvent}`);
    upper[from][to] = Math.min(upper[from][to], constraint.maximumLag);
    upper[to][from] = Math.min(upper[to][from], -constraint.minimumLag);
  }
  for (let middle = 0; middle < size; middle += 1) for (let from = 0; from < size; from += 1) for (let to = 0; to < size; to += 1) {
    upper[from][to] = Math.min(upper[from][to], upper[from][middle] + upper[middle][to]);
  }
  const inconsistent = input.events.filter((_, position) => upper[position][position] < -1e-9);
  const anchor = index.get(input.anchorEvent)!;
  const bounds = input.events.map((event, position) => {
    const earliest = Number.isFinite(upper[position][anchor]) ? -upper[position][anchor] : null;
    return {
      event,
      earliest: Object.is(earliest, -0) ? 0 : earliest,
      latest: Number.isFinite(upper[anchor][position]) ? upper[anchor][position] : null
    };
  });
  return {
    method: "temporal_network",
    status: inconsistent.length ? "infeasible" : "completed",
    guarantee: "exact",
    semantics: "simple temporal network difference constraints relative to the declared anchor",
    additions: bounds.map((bound) => `Temporal window for ${bound.event}: ${bound.earliest ?? "unbounded"} to ${bound.latest ?? "unbounded"}`),
    diagnostics: inconsistent.length ? [`Negative temporal cycle makes events inconsistent: ${inconsistent.join(", ")}.`] : ["All-pairs constraint propagation found no negative cycle."],
    output: { anchorEvent: input.anchorEvent, bounds, inconsistentEventIds: inconsistent }
  };
}

function analyzeReachability(input: z.infer<typeof reachabilitySchema>): MethodResult {
  assertUnique("state", input.states);
  assertUnique("transition", input.transitions.map((transition) => transition.id));
  const states = new Set(input.states);
  if (!states.has(input.initialState)) throw new Error(`unknown initial state ${input.initialState}`);
  for (const goal of input.goalStates) if (!states.has(goal)) throw new Error(`unknown goal state ${goal}`);
  for (const transition of input.transitions) if (!states.has(transition.fromState) || !states.has(transition.toState)) throw new Error(`transition ${transition.id} refers to an unknown state`);
  type Node = { state: string; cost: number; transitionIds: string[]; states: string[] };
  const frontier: Node[] = [{ state: input.initialState, cost: 0, transitionIds: [], states: [input.initialState] }];
  const best = new Map<string, number>();
  let expanded = 0;
  while (frontier.length && expanded < input.maxExpandedStates) {
    frontier.sort((left, right) => left.cost - right.cost || left.state.localeCompare(right.state));
    const node = frontier.shift()!;
    if ((best.get(node.state) ?? Number.POSITIVE_INFINITY) <= node.cost) continue;
    best.set(node.state, node.cost);
    if (input.goalStates.includes(node.state)) return {
      method: "state_reachability",
      status: "completed",
      guarantee: "exact",
      semantics: "minimum declared transition cost over an explicit finite state machine",
      additions: node.transitionIds.map((id) => `Required transition: ${id}`),
      diagnostics: [`Expanded ${expanded} states with deterministic uniform-cost search.`],
      output: { goalState: node.state, statePath: node.states, transitionIds: node.transitionIds, totalCost: node.cost, expandedStates: expanded }
    };
    expanded += 1;
    for (const transition of input.transitions.filter((item) => item.fromState === node.state).sort((left, right) => left.id.localeCompare(right.id))) {
      frontier.push({ state: transition.toState, cost: node.cost + transition.cost, transitionIds: [...node.transitionIds, transition.id], states: [...node.states, transition.toState] });
    }
  }
  return {
    method: "state_reachability",
    status: frontier.length ? "budget_exhausted" : "infeasible",
    guarantee: "exact",
    semantics: "finite-state reachability failure; no transition was inferred",
    additions: [],
    diagnostics: frontier.length ? [`State search exhausted its ${input.maxExpandedStates}-state budget.`] : [`No declared transition path reaches any goal state from ${input.initialState}.`],
    output: { reachableStateIds: [...best.keys()].sort(), expandedStates: expanded }
  };
}

/**
 * Run selected deterministic planning foundations over one frozen request.
 *
 * Each method retains its own semantics and guarantee. Composition is an explicit
 * provenance trail; outputs are never averaged or relabeled as probabilities.
 */
export function analyzePlanningMethods(input: unknown): PlanningMethodAnalysis {
  const request = planningMethodRequestSchema.parse(input);
  const results = request.methods.map((method): MethodResult => {
    if (method === "goal_regression") return regressGoals(request.goalRegression!);
    if (method === "htn_decomposition") return decomposeHtn(request.htn!);
    if (method === "and_or") return solveAndOr(request.andOr!);
    if (method === "critical_path") return analyzeCriticalPath(request.criticalPath!);
    if (method === "partial_order") return inspectPartialOrder(request.partialOrder!);
    if (method === "temporal_network") return analyzeTemporalNetwork(request.temporalNetwork!);
    return analyzeReachability(request.stateReachability!);
  });
  const composition = results.map((result) => {
    const effect = result.status === "completed" ? `${result.additions.length} explicit graph additions` : result.status;
    return `${result.method}: ${effect}; ${result.guarantee}`;
  });
  return {
    contractVersion: "1.0",
    requestId: request.requestId,
    requestHash: hashJson(request),
    semantics: "planning method outputs; costs, durations, slack, and reachability are not probabilities",
    results,
    composition
  };
}
