import { z } from "zod";
import { hashJson } from "../domain/validation.js";
import { executionResourceSchema, solveExecutionProblem, type ExecutionProblem, type ExecutionSolution } from "./solver.js";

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

const taskCadenceSchema = z.object({
  occurrencesPerYear: z.number().int().min(1).max(366).describe("Declared annual frequency; not an adherence forecast."),
  startsInYear: z.number().int().min(1).max(20).default(1),
  endsInYear: z.number().int().min(1).max(20).optional(),
  reviewEvidence: z.array(nonEmpty).min(1).max(20).describe("Evidence reviewed to decide whether the recurring practice remains useful."),
  lifecycle: z.object({
    status: z.enum(["proposed", "piloting", "active", "paused", "retired", "superseded"]).default("proposed"),
    asOfYear: z.number().int().min(1).max(20).default(1),
    rationale: nonEmpty,
    supersededByTaskId: identifier.optional()
  }).optional().describe("Declared operating state; status never implies that an occurrence happened."),
  seasonalWindows: z.array(z.object({
    label: nonEmpty,
    startsInPeriod: z.number().int().min(1).max(366),
    endsInPeriod: z.number().int().min(1).max(366),
    occurrences: z.number().int().min(0).max(366)
  })).max(20).default([]).describe("Within-year occurrence windows; totals must equal occurrencesPerYear."),
  rollingLimit: z.object({
    periods: z.number().int().min(1).max(366),
    maxOccurrences: z.number().int().min(1).max(366),
    maxHours: z.number().positive().max(10_000).optional()
  }).optional().describe("Maximum recurrence load inside any rolling period window."),
  missedCycles: z.array(z.object({
    year: z.number().int().min(1).max(20),
    occurrence: z.number().int().min(1).max(366),
    disposition: z.enum(["completed", "missed", "excused"]),
    evidence: z.array(nonEmpty).min(1).max(20)
  })).max(1_000).default([]).describe("Observed cycle evidence; this is history, never a forecast of adherence."),
  continuationRule: z.object({
    reviewEveryOccurrences: z.number().int().min(1).max(366),
    continueWhen: z.array(nonEmpty).min(1).max(20),
    pauseWhen: z.array(nonEmpty).min(1).max(20),
    stopWhen: z.array(nonEmpty).min(1).max(20)
  }).optional().describe("Evidence-based continuation, pause, and stop policy chosen by the responsible person.")
}).superRefine((cadence, context) => {
  if (cadence.endsInYear !== undefined && cadence.endsInYear < cadence.startsInYear) {
    context.addIssue({ code: "custom", path: ["endsInYear"], message: "endsInYear must be at or after startsInYear" });
  }
  if (cadence.lifecycle?.status === "superseded" && !cadence.lifecycle.supersededByTaskId) {
    context.addIssue({ code: "custom", path: ["lifecycle", "supersededByTaskId"], message: "superseded recurring work must name its replacement task" });
  }
  if (cadence.lifecycle?.status !== "superseded" && cadence.lifecycle?.supersededByTaskId) {
    context.addIssue({ code: "custom", path: ["lifecycle", "supersededByTaskId"], message: "only superseded recurring work may name a replacement task" });
  }
  const sortedWindows = [...cadence.seasonalWindows].sort((left, right) => left.startsInPeriod - right.startsInPeriod);
  for (const [index, window] of sortedWindows.entries()) {
    if (window.endsInPeriod < window.startsInPeriod) context.addIssue({ code: "custom", path: ["seasonalWindows"], message: `${window.label} ends before it starts` });
    if (index > 0 && window.startsInPeriod <= sortedWindows[index - 1].endsInPeriod) context.addIssue({ code: "custom", path: ["seasonalWindows"], message: "seasonal cadence windows cannot overlap" });
  }
  if (cadence.seasonalWindows.length && cadence.seasonalWindows.reduce((sum, window) => sum + window.occurrences, 0) !== cadence.occurrencesPerYear) {
    context.addIssue({ code: "custom", path: ["seasonalWindows"], message: "seasonal window occurrences must total occurrencesPerYear" });
  }
  const missedKeys = cadence.missedCycles.map((cycle) => `${cycle.year}:${cycle.occurrence}`);
  if (new Set(missedKeys).size !== missedKeys.length) context.addIssue({ code: "custom", path: ["missedCycles"], message: "missed-cycle evidence must identify unique year and occurrence pairs" });
});

const projectTaskScheduleSchema = z.object({
  resourceRequirements: z.record(identifier, z.number().positive()).describe("Per-period units required from each named project resource."),
  durationPeriods: z.number().int().min(1).max(520).describe("Contiguous periods occupied by this task; declared separately from focused hours."),
  earliestPeriod: z.number().int().min(1).default(1),
  deadlinePeriod: z.number().int().min(1).optional(),
  procurementLeadPeriods: z.number().int().min(0).max(520).default(0).describe("Periods that must elapse before work may start; not active resource use.")
});

const projectTaskSchema = z.object({
  id: identifier.describe("Stable task identifier."),
  parentId: identifier.optional().describe("Summary task containing this task."),
  label: nonEmpty.describe("Human-readable task label."),
  kind: z.enum(["summary", "atomic"]).describe("Summary tasks organize work; atomic tasks are independently completable leaves."),
  workstream: nonEmpty.describe("Named workstream used to group related tasks."),
  owner: nonEmpty.describe("Person or role responsible for advancing the task."),
  executionPattern: z.enum(["one_time", "milestone", "recurring"]).default("one_time").describe("Whether estimatedHours applies once or to each declared recurring occurrence."),
  cadence: taskCadenceSchema.optional(),
  dependencies: z.array(identifier).max(100).default([]).describe("Atomic tasks that must complete first."),
  dependencyGroups: z.array(z.array(identifier).min(2).max(20)).max(20).default([]).describe("Alternative prerequisite groups; exactly one member must be active on a valid route."),
  activeWhen: z.array(taskConditionSchema).max(20).default([]).describe("AND conditions selecting route-specific work."),
  estimatedHours: z.number().positive().max(10_000).optional().describe("Declared focused hours for an atomic task."),
  deliverable: nonEmpty.optional().describe("Single observable output produced by an atomic task."),
  completionEvidence: z.array(nonEmpty).max(20).default([]).describe("Evidence that proves an atomic task is complete."),
  singleOutcome: z.boolean().optional().describe("Human confirmation that an atomic task produces one outcome."),
  independentlyCompletable: z.boolean().optional().describe("Human confirmation that the task can be completed and verified independently."),
  taskExpense: z.number().nonnegative().max(1_000_000_000).default(0).describe("Declared route cost caused by executing this task, separate from option fixed cost."),
  schedule: projectTaskScheduleSchema.optional().describe("Explicit hard-schedule inputs used only when the project declares an execution model."),
  accessRequirementIds: z.array(identifier).max(50).default([]).describe("Access records required before execution."),
  lifeConditionIds: z.array(identifier).max(50).default([]).describe("Long-horizon life conditions this task advances or protects."),
  identityTraitIds: z.array(identifier).max(50).default([]).describe("Declared character traits for which this task can produce behavioral evidence."),
  supportingConditionIds: z.array(identifier).max(50).default([]).describe("Environmental, relational, financial, health, skill, or system conditions this task establishes or maintains."),
  affectedPersonIds: z.array(identifier).max(50).default([]).describe("People or roles whose consent is required before assigning this task or its effects."),
  approvalGate: approvalGateSchema.optional().describe("Explicit blocking approval owned outside ordinary task completion.")
}).superRefine((task, context) => {
  if (task.kind === "atomic") {
    if (task.estimatedHours === undefined) context.addIssue({ code: "custom", path: ["estimatedHours"], message: "atomic tasks require estimatedHours" });
    if (!task.deliverable) context.addIssue({ code: "custom", path: ["deliverable"], message: "atomic tasks require one deliverable" });
    if (!task.completionEvidence.length) context.addIssue({ code: "custom", path: ["completionEvidence"], message: "atomic tasks require completion evidence" });
    if (task.singleOutcome !== true) context.addIssue({ code: "custom", path: ["singleOutcome"], message: "atomic tasks require an explicit singleOutcome confirmation" });
    if (task.independentlyCompletable !== true) context.addIssue({ code: "custom", path: ["independentlyCompletable"], message: "atomic tasks require an explicit independentlyCompletable confirmation" });
    if (task.executionPattern === "recurring" && !task.cadence) context.addIssue({ code: "custom", path: ["cadence"], message: "recurring tasks require a cadence" });
    if (task.executionPattern !== "recurring" && task.cadence) context.addIssue({ code: "custom", path: ["cadence"], message: "only recurring tasks may declare a cadence" });
  } else if (task.estimatedHours !== undefined || task.deliverable || task.completionEvidence.length || task.singleOutcome !== undefined || task.independentlyCompletable !== undefined || task.taskExpense !== 0 || task.schedule) {
    context.addIssue({ code: "custom", message: "summary tasks organize child tasks and cannot masquerade as executable leaves" });
  }
});

const projectExecutionModelSchema = z.object({
  periods: z.number().int().min(1).max(10_400),
  periodLabel: nonEmpty.default("week"),
  periodsPerYear: z.number().int().min(1).max(366).optional().describe("Required when recurring work is occurrence-expanded across years."),
  schedulingDirection: z.enum(["forward", "backward"]).default("forward"),
  maxExpandedStates: z.number().int().min(1).max(1_000_000).default(100_000).describe("Bounded exact start-time search budget; exhaustion withholds route selection."),
  resources: z.array(executionResourceSchema).min(1).max(200)
}).describe("Named hard-capacity calendars used to prove whether each declared route can actually be scheduled.");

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
}).superRefine((option, context) => {
  if (!option.feasible && option.blockers.length === 0) context.addIssue({ code: "custom", path: ["blockers"], message: "an infeasible option requires at least one concrete blocker" });
  if (option.feasible && option.blockers.length > 0) context.addIssue({ code: "custom", path: ["blockers"], message: "a feasible option cannot retain active blockers" });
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
  reversibility: z.number().nonnegative().default(5),
  sustainability: z.number().nonnegative().default(0)
}).superRefine((weights, context) => {
  if (Object.values(weights).every((value) => value === 0)) context.addIssue({ code: "custom", message: "at least one decision weight must be positive" });
});

const decisionRuleSchema = z.object({
  mode: z.enum(["max_expected_utility", "minimax_regret", "maximin"]),
  weights: decisionWeightsSchema,
  costScale: z.number().positive().describe("Cost at which the cost contribution reaches zero."),
  timeScaleHours: z.number().positive().describe("Critical-path hours at which the time contribution reaches zero."),
  recurringTimeScaleHours: z.number().positive().optional().describe("Peak annual recurring hours at which the sustainability contribution reaches zero."),
  maxTotalCost: z.number().nonnegative().optional(),
  maxCriticalPathHours: z.number().nonnegative().optional(),
  maxAnnualRecurringHours: z.number().nonnegative().optional(),
  maxRouteRisk: score.optional()
});

const routeSearchSchema = z.discriminatedUnion("strategy", [
  z.object({ strategy: z.literal("exhaustive") }),
  z.object({
    strategy: z.literal("constraint_pruned"),
    maxExpandedNodes: z.number().int().min(1).max(1_000_000).describe("Maximum partial assignments inspected before exact constraint-pruned search fails closed.")
  }),
  z.object({
    strategy: z.literal("deterministic_beam"),
    beamWidth: z.number().int().min(2).max(5_000).describe("Maximum complete candidates retained after deterministic partial-route ranking.")
  })
]);

const lifeConditionSchema = z.object({
  id: identifier,
  label: nonEmpty,
  domain: nonEmpty,
  currentEvidence: z.array(nonEmpty).min(1).max(20),
  desiredEvidence: z.array(nonEmpty).min(1).max(20),
  targetYear: z.number().int().min(1).max(20)
});

const protectedLifeConditionSchema = z.object({
  id: identifier,
  label: nonEmpty,
  failureSignal: nonEmpty,
  responseTaskIds: z.array(identifier).min(1).max(20)
});

const identityTraitSchema = z.object({
  id: identifier,
  label: nonEmpty,
  rationale: nonEmpty,
  behavioralEvidence: z.array(nonEmpty).min(2).max(20),
  contradictionSignals: z.array(nonEmpty).min(1).max(20),
  practiceTaskIds: z.array(identifier).min(1).max(20),
  choiceEvidence: nonEmpty.optional().describe("How the responsible person explicitly chose this practice or trait direction.")
});

const supportingLifeConditionSchema = z.object({
  id: identifier,
  label: nonEmpty,
  kind: z.enum(["environmental", "relational", "financial", "health", "skill", "system", "external"]),
  status: z.enum(["established", "developing", "absent", "unknown"]),
  indicators: z.array(nonEmpty).min(1).max(20),
  acquisitionTaskIds: z.array(identifier).max(20).default([]),
  maintenanceTaskIds: z.array(identifier).min(1).max(20)
});

const persistentTensionSchema = z.object({
  id: identifier,
  label: nonEmpty,
  between: z.tuple([nonEmpty, nonEmpty]),
  resolutionRule: nonEmpty,
  reviewTaskId: identifier
});

const lifeReviewSystemSchema = z.object({
  monthlyTaskIds: z.array(identifier).min(1).max(20),
  quarterlyTaskIds: z.array(identifier).min(1).max(20),
  annualTaskIds: z.array(identifier).min(1).max(20),
  replanTriggers: z.array(nonEmpty).min(3).max(50)
});

const affectedPersonSchema = z.object({
  id: identifier,
  nameOrRole: nonEmpty,
  affectedAreas: z.array(nonEmpty).min(1).max(20),
  consentStatus: z.enum(["not_required", "not_requested", "requested", "granted", "declined", "withdrawn"]),
  consentEvidence: z.array(nonEmpty).max(20).default([]),
  obligationTaskIds: z.array(identifier).max(50).default([]),
  reviewTrigger: nonEmpty
}).superRefine((person, context) => {
  if (person.consentStatus === "granted" && person.consentEvidence.length === 0) context.addIssue({ code: "custom", path: ["consentEvidence"], message: "granted consent requires evidence" });
});

const lifeSeasonSchema = z.object({
  id: identifier,
  label: nonEmpty,
  startsInYear: z.number().int().min(1).max(20),
  endsInYear: z.number().int().min(1).max(20),
  conditions: z.array(nonEmpty).min(1).max(20),
  resourceCapacityMultipliers: z.record(identifier, z.number().min(0).max(10)).default({}),
  cadenceOverrides: z.array(z.object({ taskId: identifier, occurrencesPerYear: z.number().int().min(0).max(366) })).max(100).default([]),
  transitionTriggers: z.array(nonEmpty).min(1).max(20)
}).superRefine((season, context) => {
  if (season.endsInYear < season.startsInYear) context.addIssue({ code: "custom", path: ["endsInYear"], message: "life season endsInYear must be at or after startsInYear" });
});

/** Longitudinal conditions, identity evidence, supports, tensions, and review controls for a life direction. */
export const lifeGoalProfileSchema = z.object({
  horizonYears: z.number().int().min(1).max(20),
  values: z.array(nonEmpty).min(3).max(20),
  antiGoals: z.array(nonEmpty).max(30).default([]).describe("Outcomes and identity pressures this direction must avoid."),
  desiredConditions: z.array(lifeConditionSchema).min(3).max(30),
  protectedConditions: z.array(protectedLifeConditionSchema).min(2).max(30),
  identityTraits: z.array(identityTraitSchema).min(3).max(20),
  supportingConditions: z.array(supportingLifeConditionSchema).min(5).max(40),
  affectedPeople: z.array(affectedPersonSchema).max(50).default([]),
  lifeSeasons: z.array(lifeSeasonSchema).max(20).default([]),
  persistentTensions: z.array(persistentTensionSchema).min(2).max(20),
  reviewSystem: lifeReviewSystemSchema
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
  executionModel: projectExecutionModelSchema.optional(),
  lifeGoalProfile: lifeGoalProfileSchema.optional().describe("Optional longitudinal ontology for a one-to-twenty-year life direction."),
  scenarios: z.array(scenarioSchema).min(1).max(10),
  decisions: z.array(decisionSchema).min(1).max(8),
  accessRequirements: z.array(accessRequirementSchema).max(100).default([]),
  tasks: z.array(projectTaskSchema).min(10).max(5_000),
  decisionRule: decisionRuleSchema,
  routeSearch: routeSearchSchema.optional().describe("Explicit opt-in bounded search for spaces too large to enumerate; omitted means exhaustive analysis."),
  atomicHourLimit: z.number().positive().max(1_000).default(8),
  minimumAtomicTasks: z.number().int().min(10).max(5_000).default(10),
  maxRouteCombinations: z.number().int().min(1).max(100_000).default(4_096),
  maxOccurrenceExpansions: z.number().int().min(1).max(100_000).default(20_000).describe("Per-route safety budget for explicit recurring occurrences; exceeding it fails closed.")
}).strict().superRefine((project, context) => {
  const unique = (label: string, ids: string[], path: PropertyKey[]) => {
    if (new Set(ids).size !== ids.length) context.addIssue({ code: "custom", path, message: `${label} ids must be unique` });
  };
  unique("scenario", project.scenarios.map((item) => item.id), ["scenarios"]);
  unique("decision", project.decisions.map((item) => item.id), ["decisions"]);
  unique("task", project.tasks.map((item) => item.id), ["tasks"]);
  unique("access requirement", project.accessRequirements.map((item) => item.id), ["accessRequirements"]);
  if (project.executionModel) unique("execution resource", project.executionModel.resources.map((item) => item.id), ["executionModel", "resources"]);
  if (project.scenarios.every((item) => item.weight === 0)) context.addIssue({ code: "custom", path: ["scenarios"], message: "at least one scenario weight must be positive" });

  const taskById = new Map(project.tasks.map((task) => [task.id, task]));
  const decisionById = new Map(project.decisions.map((decision) => [decision.id, decision]));
  const accessIds = new Set(project.accessRequirements.map((item) => item.id));
  const executionResourceIds = new Set(project.executionModel?.resources.map((item) => item.id) ?? []);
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
    if (task.kind === "atomic" && project.executionModel && !task.schedule) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "schedule"], message: "every atomic task requires explicit schedule inputs when an execution model is declared" });
    if (task.executionPattern === "recurring" && project.executionModel && !project.executionModel.periodsPerYear) context.addIssue({ code: "custom", path: ["executionModel", "periodsPerYear"], message: "occurrence-expanded recurring work requires periodsPerYear" });
    if (!project.executionModel && task.schedule) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "schedule"], message: "task schedule inputs require a project execution model" });
    if (task.schedule) {
      if (Object.keys(task.schedule.resourceRequirements).length === 0) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "schedule", "resourceRequirements"], message: "scheduled atomic tasks require at least one named resource" });
      for (const resourceId of Object.keys(task.schedule.resourceRequirements)) if (!executionResourceIds.has(resourceId)) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "schedule", "resourceRequirements"], message: `unknown execution resource ${resourceId}` });
      if (task.schedule.deadlinePeriod !== undefined && task.schedule.deadlinePeriod > (project.executionModel?.periods ?? 0)) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "schedule", "deadlinePeriod"], message: "task deadline exceeds the execution horizon" });
      if (task.schedule.deadlinePeriod !== undefined && task.schedule.deadlinePeriod < task.schedule.earliestPeriod + task.schedule.procurementLeadPeriods + task.schedule.durationPeriods - 1) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "schedule", "deadlinePeriod"], message: "task deadline cannot contain its earliest start, procurement lead, and duration" });
      if (task.schedule.earliestPeriod + task.schedule.procurementLeadPeriods > (project.executionModel?.periods ?? 0)) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "schedule", "procurementLeadPeriods"], message: "task earliest period plus procurement lead exceeds the execution horizon" });
    }
    if (task.cadence && project.executionModel?.periodsPerYear) {
      for (const window of task.cadence.seasonalWindows) if (window.endsInPeriod > project.executionModel.periodsPerYear) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "cadence", "seasonalWindows"], message: `${window.label} exceeds periodsPerYear` });
    }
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
  if (project.executionModel) for (const [resourceIndex, resource] of project.executionModel.resources.entries()) {
    for (const periodKey of Object.keys(resource.capacityByPeriod)) {
      const period = Number(periodKey);
      if (!Number.isInteger(period) || period < 1 || period > project.executionModel.periods) context.addIssue({ code: "custom", path: ["executionModel", "resources", resourceIndex, "capacityByPeriod", periodKey], message: "resource calendar period is outside the execution horizon" });
    }
  }
  const profile = project.lifeGoalProfile;
  if (project.decisionRule.weights.sustainability > 0 && project.decisionRule.recurringTimeScaleHours === undefined) {
    context.addIssue({ code: "custom", path: ["decisionRule", "recurringTimeScaleHours"], message: "a positive sustainability weight requires recurringTimeScaleHours" });
  }
  if (profile) {
    unique("desired life condition", profile.desiredConditions.map((item) => item.id), ["lifeGoalProfile", "desiredConditions"]);
    unique("protected life condition", profile.protectedConditions.map((item) => item.id), ["lifeGoalProfile", "protectedConditions"]);
    unique("identity trait", profile.identityTraits.map((item) => item.id), ["lifeGoalProfile", "identityTraits"]);
    unique("supporting condition", profile.supportingConditions.map((item) => item.id), ["lifeGoalProfile", "supportingConditions"]);
    unique("affected person", profile.affectedPeople.map((item) => item.id), ["lifeGoalProfile", "affectedPeople"]);
    unique("life season", profile.lifeSeasons.map((item) => item.id), ["lifeGoalProfile", "lifeSeasons"]);
    unique("persistent tension", profile.persistentTensions.map((item) => item.id), ["lifeGoalProfile", "persistentTensions"]);
    const desiredIds = new Set(profile.desiredConditions.map((item) => item.id));
    const traitIds = new Set(profile.identityTraits.map((item) => item.id));
    const supportingIds = new Set(profile.supportingConditions.map((item) => item.id));
    const affectedPersonIds = new Set(profile.affectedPeople.map((item) => item.id));
    const atomicTask = (taskId: string) => taskById.get(taskId)?.kind === "atomic" ? taskById.get(taskId) : undefined;
    for (const [taskIndex, task] of project.tasks.entries()) {
      for (const conditionId of task.lifeConditionIds) if (!desiredIds.has(conditionId)) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "lifeConditionIds"], message: `unknown desired life condition ${conditionId}` });
      for (const traitId of task.identityTraitIds) if (!traitIds.has(traitId)) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "identityTraitIds"], message: `unknown identity trait ${traitId}` });
      for (const conditionId of task.supportingConditionIds) if (!supportingIds.has(conditionId)) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "supportingConditionIds"], message: `unknown supporting condition ${conditionId}` });
      for (const personId of task.affectedPersonIds) if (!affectedPersonIds.has(personId)) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "affectedPersonIds"], message: `unknown affected person ${personId}` });
      if (task.cadence?.endsInYear !== undefined && task.cadence.endsInYear > profile.horizonYears) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "cadence", "endsInYear"], message: "recurring cadence cannot extend beyond the life-goal horizon" });
      if (task.cadence && task.cadence.startsInYear > profile.horizonYears) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "cadence", "startsInYear"], message: "recurring cadence cannot start beyond the life-goal horizon" });
      if (task.cadence?.lifecycle && task.cadence.lifecycle.asOfYear > profile.horizonYears) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "cadence", "lifecycle", "asOfYear"], message: "recurring lifecycle state cannot begin beyond the life-goal horizon" });
      if (task.cadence?.lifecycle?.supersededByTaskId) {
        const replacement = taskById.get(task.cadence.lifecycle.supersededByTaskId);
        if (!replacement || replacement.kind !== "atomic" || replacement.executionPattern !== "recurring") context.addIssue({ code: "custom", path: ["tasks", taskIndex, "cadence", "lifecycle", "supersededByTaskId"], message: "a recurring replacement must reference another recurring atomic task" });
      }
      for (const [cycleIndex, cycle] of task.cadence?.missedCycles.entries() ?? []) {
        const endYear = task.cadence?.endsInYear ?? profile.horizonYears;
        if (cycle.year < (task.cadence?.startsInYear ?? 1) || cycle.year > endYear) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "cadence", "missedCycles", cycleIndex, "year"], message: "cycle evidence falls outside the task cadence years" });
        if (cycle.occurrence > (task.cadence?.occurrencesPerYear ?? 0)) context.addIssue({ code: "custom", path: ["tasks", taskIndex, "cadence", "missedCycles", cycleIndex, "occurrence"], message: "cycle evidence occurrence exceeds occurrencesPerYear" });
      }
    }
    for (const [index, condition] of profile.desiredConditions.entries()) {
      if (condition.targetYear > profile.horizonYears) context.addIssue({ code: "custom", path: ["lifeGoalProfile", "desiredConditions", index, "targetYear"], message: "targetYear cannot exceed horizonYears" });
      if (!project.tasks.some((task) => task.kind === "atomic" && task.lifeConditionIds.includes(condition.id))) context.addIssue({ code: "custom", path: ["lifeGoalProfile", "desiredConditions", index], message: `desired condition ${condition.id} requires at least one tagged atomic task` });
    }
    for (const [index, condition] of profile.protectedConditions.entries()) for (const taskId of condition.responseTaskIds) {
      if (!atomicTask(taskId)) context.addIssue({ code: "custom", path: ["lifeGoalProfile", "protectedConditions", index, "responseTaskIds"], message: `protected-condition response ${taskId} must reference an atomic task` });
    }
    for (const [index, trait] of profile.identityTraits.entries()) for (const taskId of trait.practiceTaskIds) {
      const task = atomicTask(taskId);
      if (!task) context.addIssue({ code: "custom", path: ["lifeGoalProfile", "identityTraits", index, "practiceTaskIds"], message: `trait practice ${taskId} must reference an atomic task` });
      else if (task.executionPattern !== "recurring") context.addIssue({ code: "custom", path: ["lifeGoalProfile", "identityTraits", index, "practiceTaskIds"], message: `trait practice ${taskId} must be recurring` });
      else if (!task.identityTraitIds.includes(trait.id)) context.addIssue({ code: "custom", path: ["lifeGoalProfile", "identityTraits", index, "practiceTaskIds"], message: `trait practice ${taskId} must be tagged with ${trait.id}` });
    }
    for (const [index, condition] of profile.supportingConditions.entries()) {
      if (["absent", "unknown"].includes(condition.status) && condition.acquisitionTaskIds.length === 0) context.addIssue({ code: "custom", path: ["lifeGoalProfile", "supportingConditions", index, "acquisitionTaskIds"], message: `${condition.status} supporting conditions require an acquisition task` });
      for (const taskId of [...condition.acquisitionTaskIds, ...condition.maintenanceTaskIds]) {
        const task = atomicTask(taskId);
        if (!task) context.addIssue({ code: "custom", path: ["lifeGoalProfile", "supportingConditions", index], message: `supporting-condition task ${taskId} must reference an atomic task` });
        else if (!task.supportingConditionIds.includes(condition.id)) context.addIssue({ code: "custom", path: ["lifeGoalProfile", "supportingConditions", index], message: `supporting-condition task ${taskId} must be tagged with ${condition.id}` });
      }
    }
    for (const [index, person] of profile.affectedPeople.entries()) {
      for (const taskId of person.obligationTaskIds) {
        const task = atomicTask(taskId);
        if (!task) context.addIssue({ code: "custom", path: ["lifeGoalProfile", "affectedPeople", index, "obligationTaskIds"], message: `affected-person obligation ${taskId} must reference an atomic task` });
        else if (!task.affectedPersonIds.includes(person.id)) context.addIssue({ code: "custom", path: ["lifeGoalProfile", "affectedPeople", index, "obligationTaskIds"], message: `affected-person obligation ${taskId} must be tagged with ${person.id}` });
      }
    }
    const sortedSeasons = [...profile.lifeSeasons].sort((left, right) => left.startsInYear - right.startsInYear);
    for (const [index, season] of sortedSeasons.entries()) {
      if (season.endsInYear > profile.horizonYears) context.addIssue({ code: "custom", path: ["lifeGoalProfile", "lifeSeasons"], message: `${season.label} extends beyond the life-goal horizon` });
      if (index > 0 && season.startsInYear <= sortedSeasons[index - 1].endsInYear) context.addIssue({ code: "custom", path: ["lifeGoalProfile", "lifeSeasons"], message: "life seasons cannot overlap" });
      for (const resourceId of Object.keys(season.resourceCapacityMultipliers)) if (!executionResourceIds.has(resourceId)) context.addIssue({ code: "custom", path: ["lifeGoalProfile", "lifeSeasons"], message: `life season ${season.id} references unknown execution resource ${resourceId}` });
      const overrideTaskIds = season.cadenceOverrides.map((override) => override.taskId);
      if (new Set(overrideTaskIds).size !== overrideTaskIds.length) context.addIssue({ code: "custom", path: ["lifeGoalProfile", "lifeSeasons"], message: `life season ${season.id} repeats a cadence override` });
      for (const override of season.cadenceOverrides) {
        const task = taskById.get(override.taskId);
        if (!task || task.kind !== "atomic" || task.executionPattern !== "recurring") context.addIssue({ code: "custom", path: ["lifeGoalProfile", "lifeSeasons"], message: `life season cadence override ${override.taskId} must reference a recurring atomic task` });
      }
    }
    for (const [index, tension] of profile.persistentTensions.entries()) {
      const task = atomicTask(tension.reviewTaskId);
      if (!task || task.executionPattern !== "recurring") context.addIssue({ code: "custom", path: ["lifeGoalProfile", "persistentTensions", index, "reviewTaskId"], message: "persistent tensions require a recurring review task" });
    }
    const cadenceGroups: Array<[string, string[], number]> = [
      ["monthlyTaskIds", profile.reviewSystem.monthlyTaskIds, 12],
      ["quarterlyTaskIds", profile.reviewSystem.quarterlyTaskIds, 4],
      ["annualTaskIds", profile.reviewSystem.annualTaskIds, 1]
    ];
    for (const [field, taskIds, minimumFrequency] of cadenceGroups) for (const taskId of taskIds) {
      const task = atomicTask(taskId);
      if (!task || task.executionPattern !== "recurring" || (task.cadence?.occurrencesPerYear ?? 0) < minimumFrequency) context.addIssue({ code: "custom", path: ["lifeGoalProfile", "reviewSystem", field], message: `${taskId} must be recurring at least ${minimumFrequency} times per year` });
    }
  }
  if (project.executionModel?.periodsPerYear) {
    const recurring = project.tasks.filter((task) => task.kind === "atomic" && task.executionPattern === "recurring");
    const latestRecurringYear = Math.max(0, ...recurring.map((task) => task.cadence?.endsInYear ?? project.lifeGoalProfile?.horizonYears ?? task.cadence?.startsInYear ?? 1));
    if (latestRecurringYear * project.executionModel.periodsPerYear > project.executionModel.periods) {
      context.addIssue({ code: "custom", path: ["executionModel", "periods"], message: "execution horizon does not contain every declared recurring year" });
    }
  }
  if (project.routeSearch?.strategy === "deterministic_beam" && project.routeSearch.beamWidth > project.maxRouteCombinations) {
    context.addIssue({ code: "custom", path: ["routeSearch", "beamWidth"], message: "beamWidth cannot exceed maxRouteCombinations, the declared route-evaluation budget" });
  }
});

/** Batch contract used to dogfood many heterogeneous projects under one frozen request hash. */
export const projectCorpusRequestSchema = z.object({
  contractVersion: z.literal("1.0").default("1.0"),
  corpusId: identifier,
  projects: z.array(decomposedProjectSchema).min(1).max(100)
}).strict().superRefine((corpus, context) => {
  if (new Set(corpus.projects.map((project) => project.projectId)).size !== corpus.projects.length) {
    context.addIssue({ code: "custom", path: ["projects"], message: "project ids must be unique within a corpus" });
  }
});

export type DecomposedProject = z.infer<typeof decomposedProjectSchema>;
export type ProjectCorpusRequest = z.infer<typeof projectCorpusRequestSchema>;

export type LifeGoalCoverage = {
  desiredConditions: { covered: number; total: number; uncoveredIds: string[] };
  identityTraits: { covered: number; total: number; uncoveredIds: string[] };
  supportingConditions: { covered: number; total: number; uncoveredIds: string[] };
  protectedConditions: { covered: number; total: number; uncoveredIds: string[] };
  persistentTensions: { covered: number; total: number; uncoveredIds: string[] };
  reviewCadences: { covered: number; total: number; uncoveredTaskIds: string[] };
  affectedPeople: { covered: number; total: number; uncoveredIds: string[] };
};

export type ProjectRouteAnalysis = {
  routeId: string;
  selections: Record<string, string>;
  feasible: boolean;
  infeasibilityReasons: string[];
  activeAtomicTaskIds: string[];
  atomicTaskCount: number;
  totalTaskHours: number;
  lifecycleTaskHours: number;
  peakAnnualRecurringHours: number;
  peakRecurringYear: number | null;
  criticalPathHours: number;
  criticalPathTaskIds: string[];
  totalCost: number;
  optionFixedCost: number;
  taskExpense: number;
  routeRisk: number;
  evidenceStrength: number;
  reversibility: number;
  gates: Array<{ kind: "access" | "approval" | "consent"; taskId: string; owner: string; criterion: string; status: string }>;
  scenarioUtilities: Record<string, number>;
  utilityComponents: {
    outcome: number;
    cost: number;
    time: number;
    risk: number;
    evidence: number;
    reversibility: number;
    sustainability: number;
  };
  expectedUtility: number;
  worstStateUtility: number;
  maximumRegret: number;
  executionSchedule?: ExecutionSolution;
  occurrenceSchedule?: RecurringOccurrenceSchedule;
  lifeGoalCoverage?: LifeGoalCoverage;
};

export type ProjectRouteSensitivity = {
  semantics: "one-way declared-input sensitivity; not a probability or robustness proof" | "one-way declared-input sensitivity over every potentially feasible route; safely pruned hard-infeasible branches are omitted from near-feasible diagnostics" | "one-way declared-input sensitivity over evaluated routes; not a probability, global frontier, or robustness proof";
  recommendationStatus: "stable" | "preference_sensitive" | "constraint_sensitive" | "preference_and_constraint_sensitive";
  selectedRouteId: string;
  runnerUp: {
    routeId: string;
    criterion: "expected_utility" | "maximum_regret" | "worst_state_utility";
    selectedValue: number;
    alternateValue: number;
    margin: number;
  } | null;
  paretoRouteIds: string[];
  selectedDominatesRouteIds: string[];
  routeIdsDominatingSelected: string[];
  preferenceReversals: Array<{
    kind: "decision_weight" | "scenario_weight";
    inputId: string;
    alternateRouteId: string;
    currentValue: number;
    tieValue: number;
    direction: "increase" | "decrease";
    relativeChange: number;
  }>;
  hardConstraintMargins: Array<{
    constraint: "total_cost" | "critical_path_hours" | "annual_recurring_hours" | "route_risk";
    cap: number;
    selectedValue: number;
    slack: number;
    slackFraction: number;
  }>;
  nearFeasibleAlternatives: Array<{
    routeId: string;
    constraint: "total_cost" | "critical_path_hours" | "annual_recurring_hours" | "route_risk";
    cap: number;
    routeValue: number;
    relaxationRequired: number;
    relaxationFraction: number;
  }>;
  diagnostics: string[];
};

export type RecurringOccurrence = {
  id: string;
  taskId: string;
  year: number;
  occurrence: number;
  lifecycleStatus: "proposed" | "piloting" | "active" | "paused" | "retired" | "superseded";
  earliestPeriod: number;
  deadlinePeriod: number;
  durationPeriods: number;
  estimatedHours: number;
  disposition: "planned" | "completed" | "missed" | "excused";
  evidence: string[];
};

export type RecurringOccurrenceSchedule = {
  status: "feasible" | "infeasible" | "budget_exhausted";
  semantics: "declared occurrence demand against hard capacity; not an adherence forecast";
  totalOccurrences: number;
  plannedOccurrences: number;
  completedOccurrences: number;
  missedOccurrences: number;
  excusedOccurrences: number;
  suppressedOccurrences: number;
  taskSummaries: Array<{
    taskId: string;
    lifecycleStatus: RecurringOccurrence["lifecycleStatus"];
    planned: number;
    observed: number;
    missed: number;
    excused: number;
    suppressed: number;
    continuationRuleDeclared: boolean;
  }>;
  rollingLimitChecks: Array<{
    taskId: string;
    periods: number;
    maxOccurrences: number;
    maxHours?: number;
    observedPeakOccurrences: number;
    observedPeakHours: number;
    satisfied: boolean;
  }>;
  occurrences: RecurringOccurrence[];
  diagnostics: string[];
};

export type DecomposedProjectAnalysis = {
  projectId: string;
  title: string;
  status: "completed" | "searched" | "infeasible" | "budget_exhausted";
  semantics: string;
  diagnostics: string[];
  sourceArtifacts: string[];
  lifeGoalProfile?: DecomposedProject["lifeGoalProfile"];
  hierarchyDepth: number;
  declaredTaskCount: number;
  declaredAtomicTaskCount: number;
  routeCombinationCount: number;
  routeSearch: {
    strategy: "exhaustive" | "constraint_pruned" | "deterministic_beam";
    guarantee: "global_over_declared_routes" | "best_evaluated_candidate_no_global_optimality";
    evaluatedRouteCount: number;
    coverageFraction: number;
    beamWidth?: number;
    expandedPartialCount?: number;
    prunedRouteCount?: number;
    pruneReasons?: Array<{ reason: string; routeCount: number }>;
    limitReason?: "partial_node_budget" | "route_evaluation_budget" | "schedule_search_budget";
  };
  feasibleRouteCount: number;
  selectedRouteId: string | null;
  selectedRoute: ProjectRouteAnalysis | null;
  sensitivity: ProjectRouteSensitivity | null;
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
    searched: number;
    declaredAtomicTasks: number;
    routeCombinations: number;
    feasibleRoutes: number;
    evaluatedRoutes: number;
    lifeGoals: number;
    declaredIdentityTraits: number;
    declaredSupportingConditions: number;
  };
  projects: DecomposedProjectAnalysis[];
};

export type CompactDecomposedProjectAnalysis = Omit<DecomposedProjectAnalysis, "routes" | "workBreakdown" | "sensitivity"> & {
  sensitivity: (ProjectRouteSensitivity & {
    omittedDetail: {
      preferenceReversals: number;
      nearFeasibleAlternatives: number;
      paretoRouteIds: number;
      selectedDominatesRouteIds: number;
      routeIdsDominatingSelected: number;
      hardConstraintMargins: number;
      hint: string;
    };
  }) | null;
  omittedDetail: {
    routes: number;
    workBreakdownTasks: number;
    hint: string;
  };
};

export type CompactProjectCorpusAnalysis = Omit<ProjectCorpusAnalysis, "projects"> & {
  detail: "compact";
  projects: CompactDecomposedProjectAnalysis[];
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

type PartialTaskActivity = "definite" | "possible" | "impossible";

/** Classify whether a task is already active, can still activate, or can no longer activate under a partial assignment. */
function partialTaskActivity(task: DecomposedProject["tasks"][number], selection: Record<string, string>): PartialTaskActivity {
  if (task.activeWhen.some((condition) => selection[condition.decisionId] !== undefined && selection[condition.decisionId] !== condition.optionId)) return "impossible";
  if (task.activeWhen.every((condition) => selection[condition.decisionId] === condition.optionId)) return "definite";
  return "possible";
}

/** Compute a monotone critical-path lower bound using only tasks and dependencies already forced active. */
function partialCriticalPathLowerBound(tasks: DecomposedProject["tasks"]): { hours: number; cyclic: boolean } {
  if (!tasks.length) return { hours: 0, cyclic: false };
  const ids = new Set(tasks.map((task) => task.id));
  const dependencies = new Map(tasks.map((task) => [task.id, [
    ...task.dependencies.filter((dependency) => ids.has(dependency)),
    ...task.dependencyGroups.flatMap((group) => group.filter((dependency) => ids.has(dependency)))
  ].filter((dependency, index, values) => values.indexOf(dependency) === index)]));
  const indegree = new Map(tasks.map((task) => [task.id, dependencies.get(task.id)!.length]));
  const dependents = new Map<string, string[]>();
  for (const [taskId, taskDependencies] of dependencies) for (const dependency of taskDependencies) {
    dependents.set(dependency, [...(dependents.get(dependency) ?? []), taskId]);
  }
  const ready = tasks.filter((task) => indegree.get(task.id) === 0).map((task) => task.id).sort();
  const finish = new Map<string, number>();
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  let visited = 0;
  while (ready.length) {
    const id = ready.shift()!;
    visited += 1;
    const start = Math.max(0, ...dependencies.get(id)!.map((dependency) => finish.get(dependency) ?? 0));
    finish.set(id, start + (taskById.get(id)!.estimatedHours ?? 0));
    for (const dependent of dependents.get(id) ?? []) {
      indegree.set(dependent, indegree.get(dependent)! - 1);
      if (indegree.get(dependent) === 0) {
        ready.push(dependent);
        ready.sort();
      }
    }
  }
  return { hours: Math.max(0, ...finish.values()), cyclic: visited !== tasks.length };
}

/** Prove only monotone hard failures that no completion of a partial route can repair. */
function partialRouteInfeasibility(project: DecomposedProject, selection: Record<string, string>): string[] {
  const selectedOptions = project.decisions.flatMap((decision) => {
    const selectedId = selection[decision.id];
    return selectedId ? [decision.options.find((option) => option.id === selectedId)!] : [];
  });
  const atomicTasks = project.tasks.filter((task) => task.kind === "atomic");
  const activity = new Map(atomicTasks.map((task) => [task.id, partialTaskActivity(task, selection)]));
  const definite = atomicTasks.filter((task) => activity.get(task.id) === "definite");
  const possible = atomicTasks.filter((task) => activity.get(task.id) !== "impossible");
  const reasons: string[] = [];

  for (const option of selectedOptions.filter((candidate) => !candidate.feasible)) {
    reasons.push(`Selected option ${option.id} is declared infeasible${option.blockers.length ? `: ${option.blockers.join("; ")}` : "."}`);
  }
  for (const task of definite) {
    if ((task.estimatedHours ?? 0) > project.atomicHourLimit) reasons.push(`Forced task ${task.id} exceeds the atomic-hour limit.`);
    for (const dependency of task.dependencies) if (activity.get(dependency) === "impossible") reasons.push(`Forced task ${task.id} depends on impossible task ${dependency}.`);
    for (const group of task.dependencyGroups) {
      const possibleMembers = group.filter((dependency) => activity.get(dependency) !== "impossible");
      const definiteMembers = group.filter((dependency) => activity.get(dependency) === "definite");
      if (!possibleMembers.length) reasons.push(`Forced task ${task.id} has no possible member in alternative dependency [${group.join(", ")}].`);
      if (definiteMembers.length > 1) reasons.push(`Forced task ${task.id} already has multiple active alternatives in [${group.join(", ")}].`);
    }
  }
  if (possible.length < project.minimumAtomicTasks) reasons.push(`At most ${possible.length} atomic tasks can remain active, below the required ${project.minimumAtomicTasks}.`);

  const fixedCostLowerBound = selectedOptions.reduce((sum, option) => sum + option.fixedCost, 0);
  const taskExpenseLowerBound = definite.reduce((sum, task) => sum + task.taskExpense, 0);
  if (project.decisionRule.maxTotalCost !== undefined && fixedCostLowerBound + taskExpenseLowerBound > project.decisionRule.maxTotalCost) {
    reasons.push(`Forced cost lower bound ${round(fixedCostLowerBound + taskExpenseLowerBound)} exceeds the hard cap ${project.decisionRule.maxTotalCost}.`);
  }
  const riskLowerBound = selectedOptions.length ? Math.max(...selectedOptions.map((option) => option.risk)) : 0;
  if (project.decisionRule.maxRouteRisk !== undefined && riskLowerBound > project.decisionRule.maxRouteRisk) {
    reasons.push(`Forced risk lower bound ${riskLowerBound} exceeds the hard cap ${project.decisionRule.maxRouteRisk}.`);
  }
  const criticalPathLowerBound = partialCriticalPathLowerBound(definite);
  if (criticalPathLowerBound.cyclic) reasons.push("Forced active tasks contain a dependency cycle.");
  if (project.decisionRule.maxCriticalPathHours !== undefined && criticalPathLowerBound.hours > project.decisionRule.maxCriticalPathHours) {
    reasons.push(`Forced critical-path lower bound ${round(criticalPathLowerBound.hours)}h exceeds the hard cap ${project.decisionRule.maxCriticalPathHours}h.`);
  }
  const recurringLowerBound = longitudinalEffort(project, definite).peakAnnualRecurringHours;
  if (project.decisionRule.maxAnnualRecurringHours !== undefined && recurringLowerBound > project.decisionRule.maxAnnualRecurringHours) {
    reasons.push(`Forced recurring-effort lower bound ${recurringLowerBound}h/year exceeds the hard cap ${project.decisionRule.maxAnnualRecurringHours}h/year.`);
  }

  const accessById = new Map(project.accessRequirements.map((requirement) => [requirement.id, requirement]));
  for (const task of definite) for (const requirementId of task.accessRequirementIds) {
    const requirement = accessById.get(requirementId)!;
    const acquisitionPossible = requirement.acquisitionTaskId ? activity.get(requirement.acquisitionTaskId) !== "impossible" : false;
    if (requirement.status === "unavailable" && !acquisitionPossible) reasons.push(`Forced task ${task.id} requires unavailable access ${requirement.id} with no possible acquisition task.`);
  }

  const profile = project.lifeGoalProfile;
  if (profile) {
    const possibleIds = new Set(possible.map((task) => task.id));
    for (const condition of profile.desiredConditions) if (!possible.some((task) => task.lifeConditionIds.includes(condition.id))) reasons.push(`No possible task can cover life condition ${condition.id}.`);
    for (const trait of profile.identityTraits) if (!trait.practiceTaskIds.some((taskId) => possibleIds.has(taskId))) reasons.push(`No possible recurring practice can cover identity trait ${trait.id}.`);
    for (const condition of profile.supportingConditions) {
      if (!condition.maintenanceTaskIds.some((taskId) => possibleIds.has(taskId))) reasons.push(`No possible maintenance task can cover supporting condition ${condition.id}.`);
      if (["absent", "unknown"].includes(condition.status) && !condition.acquisitionTaskIds.some((taskId) => possibleIds.has(taskId))) reasons.push(`No possible acquisition task can establish supporting condition ${condition.id}.`);
    }
    for (const condition of profile.protectedConditions) if (!condition.responseTaskIds.some((taskId) => possibleIds.has(taskId))) reasons.push(`No possible response task can protect condition ${condition.id}.`);
    for (const tension of profile.persistentTensions) if (!possibleIds.has(tension.reviewTaskId)) reasons.push(`No possible review task can cover tension ${tension.id}.`);
    for (const taskId of [...profile.reviewSystem.monthlyTaskIds, ...profile.reviewSystem.quarterlyTaskIds, ...profile.reviewSystem.annualTaskIds]) if (!possibleIds.has(taskId)) reasons.push(`Required review task ${taskId} cannot activate.`);
    for (const person of profile.affectedPeople) {
      const obligationForced = person.obligationTaskIds.some((taskId) => activity.get(taskId) === "definite");
      if (obligationForced && !["granted", "not_required"].includes(person.consentStatus)) reasons.push(`Forced obligation for ${person.id} lacks current consent.`);
    }
  }
  return [...new Set(reasons)].sort();
}

type ConstraintPrunedSearch = {
  complete: boolean;
  selections: Array<Record<string, string>>;
  expandedPartialCount: number;
  prunedRouteCount: number;
  pruneReasons: Array<{ reason: string; routeCount: number }>;
  limitReason?: "partial_node_budget" | "route_evaluation_budget";
};

/** Enumerate every potentially feasible leaf while counting safely pruned completions exactly. */
function constraintPrunedSelections(project: DecomposedProject, maxExpandedNodes: number): ConstraintPrunedSearch {
  const selections: Array<Record<string, string>> = [];
  const reasonCounts = new Map<string, number>();
  let expandedPartialCount = 0;
  let prunedRouteCount = 0;
  let limitReason: ConstraintPrunedSearch["limitReason"];
  const remainingRoutes = (decisionIndex: number) => project.decisions.slice(decisionIndex).reduce((count, decision) => count * decision.options.length, 1);

  function visit(decisionIndex: number, selection: Record<string, string>): void {
    if (limitReason) return;
    if (expandedPartialCount >= maxExpandedNodes) {
      limitReason = "partial_node_budget";
      return;
    }
    expandedPartialCount += 1;
    const reasons = partialRouteInfeasibility(project, selection);
    if (reasons.length) {
      const pruned = remainingRoutes(decisionIndex);
      prunedRouteCount += pruned;
      for (const reason of reasons) reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + pruned);
      return;
    }
    if (decisionIndex === project.decisions.length) {
      if (selections.length >= project.maxRouteCombinations) {
        limitReason = "route_evaluation_budget";
        return;
      }
      selections.push(selection);
      return;
    }
    const decision = project.decisions[decisionIndex];
    for (const option of decision.options) visit(decisionIndex + 1, { ...selection, [decision.id]: option.id });
  }

  visit(0, {});
  if (!limitReason && selections.length + prunedRouteCount !== remainingRoutes(0)) {
    throw new Error("constraint-pruned search failed to certify every declared route");
  }
  return {
    complete: !limitReason,
    selections,
    expandedPartialCount,
    prunedRouteCount,
    pruneReasons: [...reasonCounts].map(([reason, routeCount]) => ({ reason, routeCount }))
      .sort((left, right) => right.routeCount - left.routeCount || left.reason.localeCompare(right.reason)),
    ...(limitReason ? { limitReason } : {})
  };
}

/** Scores a partial route only to order the deterministic beam; it is not the final route utility or an admissible bound. */
function partialSelectionScore(project: DecomposedProject, selection: Record<string, string>): { blockers: number; score: number } {
  const selectedOptions = project.decisions.flatMap((decision) => {
    const selectedId = selection[decision.id];
    return selectedId ? [decision.options.find((option) => option.id === selectedId)!] : [];
  });
  if (!selectedOptions.length) return { blockers: 0, score: 0 };
  const scenarioWeightTotal = project.scenarios.reduce((sum, scenario) => sum + scenario.weight, 0);
  const scenarioOutcomes = project.scenarios.map((scenario) => ({
    id: scenario.id,
    value: selectedOptions.reduce((sum, option) => sum + option.outcomeByScenario[scenario.id], 0) / selectedOptions.length,
    weight: scenario.weight
  }));
  const outcome = project.decisionRule.mode === "maximin"
    ? Math.min(...scenarioOutcomes.map((scenario) => scenario.value))
    : scenarioOutcomes.reduce((sum, scenario) => sum + scenario.value * scenario.weight / scenarioWeightTotal, 0);
  const rawWeights = project.decisionRule.weights;
  const weightTotal = Object.values(rawWeights).reduce((sum, value) => sum + value, 0);
  const cost = selectedOptions.reduce((sum, option) => sum + option.fixedCost, 0);
  const costScore = Math.max(0, 100 * (1 - cost / project.decisionRule.costScale));
  const riskScore = 100 - Math.max(...selectedOptions.map((option) => option.risk));
  const evidence = Math.min(...selectedOptions.map((option) => option.evidenceStrength));
  const reversibility = Math.min(...selectedOptions.map((option) => option.reversibility));
  const weighted = (
    outcome * rawWeights.outcome
    + costScore * rawWeights.cost
    + riskScore * rawWeights.risk
    + evidence * rawWeights.evidence
    + reversibility * rawWeights.reversibility
    + 100 * rawWeights.time
    + 100 * rawWeights.sustainability
  ) / weightTotal;
  return { blockers: selectedOptions.filter((option) => !option.feasible).length, score: weighted };
}

/** Retains a reproducible bounded candidate beam without claiming an optimality or coverage guarantee. */
function beamSelections(project: DecomposedProject, beamWidth: number): Array<Record<string, string>> {
  let beam: Array<Record<string, string>> = [{}];
  for (const decision of project.decisions) {
    beam = beam
      .flatMap((selection) => decision.options.map((option) => ({ ...selection, [decision.id]: option.id })))
      .map((selection) => ({ selection, heuristic: partialSelectionScore(project, selection) }))
      .sort((left, right) => left.heuristic.blockers - right.heuristic.blockers
        || right.heuristic.score - left.heuristic.score
        || routeId(left.selection).localeCompare(routeId(right.selection)))
      .slice(0, beamWidth)
      .map(({ selection }) => selection);
  }
  return beam;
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
      ...(task.executionPattern !== "one_time" ? { executionPattern: task.executionPattern } : {}),
      ...(task.cadence ? { cadence: task.cadence } : {}),
      activeWhen: task.activeWhen,
      estimatedHours: task.estimatedHours,
      deliverable: task.deliverable,
      completionEvidence: task.completionEvidence,
      dependencies: task.dependencies,
      dependencyGroups: task.dependencyGroups,
      accessRequirementIds: task.accessRequirementIds,
      taskExpense: task.taskExpense,
      ...(task.schedule ? { schedule: task.schedule } : {}),
      ...(task.lifeConditionIds.length ? { lifeConditionIds: task.lifeConditionIds } : {}),
      ...(task.identityTraitIds.length ? { identityTraitIds: task.identityTraitIds } : {}),
      ...(task.supportingConditionIds.length ? { supportingConditionIds: task.supportingConditionIds } : {}),
      ...(task.affectedPersonIds.length ? { affectedPersonIds: task.affectedPersonIds } : {}),
      approvalGate: task.approvalGate,
      children: build(task.id)
    }));
  return build();
}

function declaredOccurrencesForYear(project: DecomposedProject, task: DecomposedProject["tasks"][number], year: number): number {
  if (!task.cadence || year < task.cadence.startsInYear || year > (task.cadence.endsInYear ?? project.lifeGoalProfile?.horizonYears ?? year)) return 0;
  const season = project.lifeGoalProfile?.lifeSeasons.find((candidate) => year >= candidate.startsInYear && year <= candidate.endsInYear);
  return season?.cadenceOverrides.find((override) => override.taskId === task.id)?.occurrencesPerYear ?? task.cadence.occurrencesPerYear;
}

/** Return the declared occurrence count for one task/year after life-season and lifecycle policies. */
function recurringOccurrencesForYear(project: DecomposedProject, task: DecomposedProject["tasks"][number], year: number): number {
  const declared = declaredOccurrencesForYear(project, task, year);
  const lifecycle = task.cadence?.lifecycle;
  return lifecycle && ["paused", "retired", "superseded"].includes(lifecycle.status) && year >= lifecycle.asOfYear ? 0 : declared;
}

function longitudinalEffort(project: DecomposedProject, active: DecomposedProject["tasks"]): {
  lifecycleTaskHours: number;
  peakAnnualRecurringHours: number;
  peakRecurringYear: number | null;
} {
  const recurring = active.filter((task) => task.executionPattern === "recurring");
  const horizon = project.lifeGoalProfile?.horizonYears ?? Math.max(1, ...recurring.map((task) => task.cadence?.endsInYear ?? task.cadence?.startsInYear ?? 1));
  const annual = Array.from({ length: horizon }, (_, index) => {
    const year = index + 1;
    return recurring
      .reduce((sum, task) => sum + (task.estimatedHours ?? 0) * recurringOccurrencesForYear(project, task, year), 0);
  });
  const peakAnnualRecurringHours = Math.max(0, ...annual);
  const peakRecurringYear = peakAnnualRecurringHours > 0 ? annual.findIndex((hours) => hours === peakAnnualRecurringHours) + 1 : null;
  const oneTimeHours = active.filter((task) => task.executionPattern !== "recurring").reduce((sum, task) => sum + (task.estimatedHours ?? 0), 0);
  return {
    lifecycleTaskHours: round(oneTimeHours + annual.reduce((sum, hours) => sum + hours, 0)),
    peakAnnualRecurringHours: round(peakAnnualRecurringHours),
    peakRecurringYear
  };
}

function lifeGoalCoverage(project: DecomposedProject, activeIds: Set<string>): LifeGoalCoverage | undefined {
  const profile = project.lifeGoalProfile;
  if (!profile) return undefined;
  const activeTasks = project.tasks.filter((task) => task.kind === "atomic" && activeIds.has(task.id));
  const desiredUncovered = profile.desiredConditions.filter((condition) => !activeTasks.some((task) => task.lifeConditionIds.includes(condition.id))).map((item) => item.id);
  const traitUncovered = profile.identityTraits.filter((trait) => !trait.practiceTaskIds.some((taskId) => activeIds.has(taskId))).map((item) => item.id);
  const supportingUncovered = profile.supportingConditions.filter((condition) => {
    const maintenance = condition.maintenanceTaskIds.some((taskId) => activeIds.has(taskId));
    const acquisition = condition.status === "absent" || condition.status === "unknown"
      ? condition.acquisitionTaskIds.some((taskId) => activeIds.has(taskId))
      : true;
    return !maintenance || !acquisition;
  }).map((item) => item.id);
  const protectedUncovered = profile.protectedConditions.filter((condition) => !condition.responseTaskIds.some((taskId) => activeIds.has(taskId))).map((item) => item.id);
  const tensionUncovered = profile.persistentTensions.filter((tension) => !activeIds.has(tension.reviewTaskId)).map((item) => item.id);
  const cadenceIds = [...new Set([
    ...profile.reviewSystem.monthlyTaskIds,
    ...profile.reviewSystem.quarterlyTaskIds,
    ...profile.reviewSystem.annualTaskIds
  ])];
  const cadenceUncovered = cadenceIds.filter((taskId) => !activeIds.has(taskId));
  const relevantPeople = profile.affectedPeople.filter((person) => person.obligationTaskIds.some((taskId) => activeIds.has(taskId)));
  const consentUncovered = relevantPeople.filter((person) => !["granted", "not_required"].includes(person.consentStatus)).map((person) => person.id);
  return {
    desiredConditions: { covered: profile.desiredConditions.length - desiredUncovered.length, total: profile.desiredConditions.length, uncoveredIds: desiredUncovered },
    identityTraits: { covered: profile.identityTraits.length - traitUncovered.length, total: profile.identityTraits.length, uncoveredIds: traitUncovered },
    supportingConditions: { covered: profile.supportingConditions.length - supportingUncovered.length, total: profile.supportingConditions.length, uncoveredIds: supportingUncovered },
    protectedConditions: { covered: profile.protectedConditions.length - protectedUncovered.length, total: profile.protectedConditions.length, uncoveredIds: protectedUncovered },
    persistentTensions: { covered: profile.persistentTensions.length - tensionUncovered.length, total: profile.persistentTensions.length, uncoveredIds: tensionUncovered },
    reviewCadences: { covered: cadenceIds.length - cadenceUncovered.length, total: cadenceIds.length, uncoveredTaskIds: cadenceUncovered },
    affectedPeople: { covered: relevantPeople.length - consentUncovered.length, total: relevantPeople.length, uncoveredIds: consentUncovered }
  };
}

function allocateOccurrenceWindows(
  task: DecomposedProject["tasks"][number],
  occurrences: number,
  periodsPerYear: number
): Array<{ earliest: number; deadline: number }> {
  if (!task.cadence || occurrences === 0) return [];
  const declaredWindows = task.cadence.seasonalWindows.length
    ? task.cadence.seasonalWindows.map((window) => ({ start: window.startsInPeriod, end: window.endsInPeriod, weight: window.occurrences }))
    : [{ start: 1, end: periodsPerYear, weight: task.cadence.occurrencesPerYear }];
  const totalWeight = declaredWindows.reduce((sum, window) => sum + window.weight, 0);
  const allocations = declaredWindows.map((window, index) => {
    const exact = totalWeight ? occurrences * window.weight / totalWeight : occurrences / declaredWindows.length;
    return { ...window, index, count: Math.floor(exact), remainder: exact - Math.floor(exact) };
  });
  let remaining = occurrences - allocations.reduce((sum, window) => sum + window.count, 0);
  for (const window of [...allocations].sort((left, right) => right.remainder - left.remainder || left.index - right.index)) {
    if (remaining === 0) break;
    window.count += 1;
    remaining -= 1;
  }
  return allocations.flatMap((window) => {
    const length = window.end - window.start + 1;
    return Array.from({ length: window.count }, (_, index) => ({
      earliest: window.start + Math.floor(index * length / window.count),
      deadline: Math.max(window.start, window.start + Math.floor((index + 1) * length / window.count) - 1)
    }));
  });
}

type ExpandedOccurrencePlan = {
  summary: RecurringOccurrenceSchedule;
  executionTasks: ExecutionProblem["tasks"];
  resources: ExecutionProblem["resources"];
};

/** Expand recurring task declarations into bounded, inspectable occurrence demands. */
function expandRecurringOccurrences(
  project: DecomposedProject,
  active: DecomposedProject["tasks"],
  activeIds: Set<string>,
  currentRouteId: string
): ExpandedOccurrencePlan | undefined {
  const executionModel = project.executionModel;
  const periodsPerYear = executionModel?.periodsPerYear;
  const recurringTasks = active.filter((task) => task.executionPattern === "recurring");
  if (!recurringTasks.length || !executionModel || !periodsPerYear) return undefined;
  const horizonYears = Math.floor(executionModel.periods / periodsPerYear);
  const occurrences: RecurringOccurrence[] = [];
  const taskSummaries: RecurringOccurrenceSchedule["taskSummaries"] = [];
  let suppressedOccurrences = 0;
  for (const task of recurringTasks) {
    const lifecycleStatus = task.cadence?.lifecycle?.status ?? "proposed";
    const initialLength = occurrences.length;
    let taskSuppressed = 0;
    for (let year = 1; year <= horizonYears; year += 1) {
      const declared = declaredOccurrencesForYear(project, task, year);
      const activeCount = recurringOccurrencesForYear(project, task, year);
      taskSuppressed += declared - activeCount;
      const windows = allocateOccurrenceWindows(task, activeCount, periodsPerYear);
      for (const [index, window] of windows.entries()) {
        const ordinal = index + 1;
        const observation = task.cadence?.missedCycles.find((cycle) => cycle.year === year && cycle.occurrence === ordinal);
        occurrences.push({
          id: `${task.id}@y${year}:o${ordinal}`,
          taskId: task.id,
          year,
          occurrence: ordinal,
          lifecycleStatus,
          earliestPeriod: (year - 1) * periodsPerYear + window.earliest,
          deadlinePeriod: (year - 1) * periodsPerYear + window.deadline,
          durationPeriods: task.schedule!.durationPeriods,
          estimatedHours: task.estimatedHours ?? 0,
          disposition: observation?.disposition ?? "planned",
          evidence: observation?.evidence ?? []
        });
      }
    }
    const taskOccurrences = occurrences.slice(initialLength);
    taskSummaries.push({
      taskId: task.id,
      lifecycleStatus,
      planned: taskOccurrences.filter((item) => item.disposition === "planned").length,
      observed: taskOccurrences.filter((item) => item.disposition === "completed").length,
      missed: taskOccurrences.filter((item) => item.disposition === "missed").length,
      excused: taskOccurrences.filter((item) => item.disposition === "excused").length,
      suppressed: taskSuppressed,
      continuationRuleDeclared: Boolean(task.cadence?.continuationRule)
    });
    suppressedOccurrences += taskSuppressed;
  }
  const baseSummary: RecurringOccurrenceSchedule = {
    status: occurrences.length > project.maxOccurrenceExpansions ? "budget_exhausted" : "feasible",
    semantics: "declared occurrence demand against hard capacity; not an adherence forecast",
    totalOccurrences: occurrences.length,
    plannedOccurrences: occurrences.filter((item) => item.disposition === "planned").length,
    completedOccurrences: occurrences.filter((item) => item.disposition === "completed").length,
    missedOccurrences: occurrences.filter((item) => item.disposition === "missed").length,
    excusedOccurrences: occurrences.filter((item) => item.disposition === "excused").length,
    suppressedOccurrences,
    taskSummaries,
    rollingLimitChecks: [],
    occurrences,
    diagnostics: occurrences.length > project.maxOccurrenceExpansions
      ? [`Occurrence expansion needs ${occurrences.length} records, exceeding the explicit ${project.maxOccurrenceExpansions}-record safety budget.`]
      : ["Every prospective recurring cycle is represented as an explicit capacity demand; observed missed or excused cycles are retained without being rescheduled."]
  };
  if (baseSummary.status === "budget_exhausted") return { summary: baseSummary, executionTasks: [], resources: executionModel.resources };

  const prospectiveByTask = new Map<string, RecurringOccurrence[]>();
  for (const occurrence of occurrences.filter((item) => item.disposition === "planned")) {
    prospectiveByTask.set(occurrence.taskId, [...(prospectiveByTask.get(occurrence.taskId) ?? []), occurrence]);
  }
  const executionTasks: ExecutionProblem["tasks"] = [];
  const dependencyFor = (dependencyId: string, beforePeriod?: number): string | undefined => {
    const recurring = prospectiveByTask.get(dependencyId);
    if (!recurring) return dependencyId;
    const eligible = beforePeriod === undefined ? recurring : recurring.filter((item) => item.deadlinePeriod <= beforePeriod);
    return eligible.at(-1)?.id;
  };
  for (const task of active.filter((candidate) => candidate.executionPattern !== "recurring")) {
    const dependencies = activeDependencies(task, activeIds).map((dependency) => dependencyFor(dependency)).filter((dependency): dependency is string => Boolean(dependency));
    executionTasks.push({
      id: task.id,
      routeId: currentRouteId,
      label: task.label,
      dependencies: [...new Set(dependencies)],
      resourceRequirements: task.schedule!.resourceRequirements,
      durationPeriods: task.schedule!.durationPeriods,
      earliestPeriod: task.schedule!.earliestPeriod + task.schedule!.procurementLeadPeriods,
      deadlinePeriod: task.schedule!.deadlinePeriod
    });
  }
  for (const task of recurringTasks) {
    const prospective = prospectiveByTask.get(task.id) ?? [];
    for (const [index, occurrence] of prospective.entries()) {
      const sourceDependencies = activeDependencies(task, activeIds)
        .map((dependency) => dependencyFor(dependency, occurrence.deadlinePeriod))
        .filter((dependency): dependency is string => Boolean(dependency));
      executionTasks.push({
        id: occurrence.id,
        routeId: currentRouteId,
        label: `${task.label} · year ${occurrence.year}, occurrence ${occurrence.occurrence}`,
        dependencies: [...new Set([...(index > 0 ? [prospective[index - 1].id] : []), ...sourceDependencies])],
        resourceRequirements: task.schedule!.resourceRequirements,
        durationPeriods: occurrence.durationPeriods,
        earliestPeriod: Math.max(occurrence.earliestPeriod, occurrence.earliestPeriod + task.schedule!.procurementLeadPeriods),
        deadlinePeriod: occurrence.deadlinePeriod
      });
    }
  }
  const resources = executionModel.resources.map((resource) => {
    const capacityByPeriod = { ...resource.capacityByPeriod };
    for (const season of project.lifeGoalProfile?.lifeSeasons ?? []) {
      const multiplier = season.resourceCapacityMultipliers[resource.id];
      if (multiplier === undefined) continue;
      for (let year = season.startsInYear; year <= season.endsInYear; year += 1) {
        for (let withinYear = 1; withinYear <= periodsPerYear; withinYear += 1) {
          const period = (year - 1) * periodsPerYear + withinYear;
          const ordinary = resource.capacityByPeriod[String(period)] ?? resource.capacityPerPeriod;
          capacityByPeriod[String(period)] = ordinary * multiplier;
        }
      }
    }
    return { ...resource, capacityByPeriod };
  });
  return { summary: baseSummary, executionTasks, resources };
}

function finalizeOccurrenceSchedule(
  project: DecomposedProject,
  plan: ExpandedOccurrencePlan,
  executionSchedule: ExecutionSolution
): RecurringOccurrenceSchedule {
  const scheduledPeriods = new Map(executionSchedule.scheduledTasks.map((task) => [task.taskId, task.startPeriod]));
  const rollingLimitChecks: RecurringOccurrenceSchedule["rollingLimitChecks"] = [];
  for (const task of project.tasks.filter((candidate) => candidate.executionPattern === "recurring" && candidate.cadence?.rollingLimit)) {
    const limit = task.cadence!.rollingLimit!;
    const events = plan.summary.occurrences
      .filter((occurrence) => occurrence.taskId === task.id && ["planned", "completed"].includes(occurrence.disposition))
      .map((occurrence) => ({ period: scheduledPeriods.get(occurrence.id) ?? occurrence.deadlinePeriod, hours: occurrence.estimatedHours }))
      .sort((left, right) => left.period - right.period);
    let left = 0;
    let hours = 0;
    let observedPeakOccurrences = 0;
    let observedPeakHours = 0;
    for (const [right, event] of events.entries()) {
      hours += event.hours;
      while (events[left] && events[left].period < event.period - limit.periods + 1) {
        hours -= events[left].hours;
        left += 1;
      }
      observedPeakOccurrences = Math.max(observedPeakOccurrences, right - left + 1);
      observedPeakHours = Math.max(observedPeakHours, hours);
    }
    rollingLimitChecks.push({
      taskId: task.id,
      periods: limit.periods,
      maxOccurrences: limit.maxOccurrences,
      maxHours: limit.maxHours,
      observedPeakOccurrences,
      observedPeakHours: round(observedPeakHours),
      satisfied: observedPeakOccurrences <= limit.maxOccurrences && (limit.maxHours === undefined || observedPeakHours <= limit.maxHours)
    });
  }
  const rollingFailures = rollingLimitChecks.filter((check) => !check.satisfied);
  const status = executionSchedule.status === "budget_exhausted"
    ? "budget_exhausted"
    : executionSchedule.status === "infeasible" || rollingFailures.length
      ? "infeasible"
      : "feasible";
  return {
    ...plan.summary,
    status,
    rollingLimitChecks,
    diagnostics: [
      ...plan.summary.diagnostics,
      ...(rollingFailures.length ? rollingFailures.map((check) => `${check.taskId} exceeds its ${check.periods}-period rolling recurrence limit.`) : ["All declared rolling recurrence limits are satisfied."])
    ]
  };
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
  const coverage = lifeGoalCoverage(project, activeIds);
  if (coverage) {
    if (coverage.desiredConditions.uncoveredIds.length) reasons.push(`Life conditions lack active work: ${coverage.desiredConditions.uncoveredIds.join(", ")}.`);
    if (coverage.identityTraits.uncoveredIds.length) reasons.push(`Identity traits lack active recurring practice: ${coverage.identityTraits.uncoveredIds.join(", ")}.`);
    if (coverage.supportingConditions.uncoveredIds.length) reasons.push(`Supporting conditions lack active acquisition or maintenance: ${coverage.supportingConditions.uncoveredIds.join(", ")}.`);
    if (coverage.protectedConditions.uncoveredIds.length) reasons.push(`Protected conditions lack active response work: ${coverage.protectedConditions.uncoveredIds.join(", ")}.`);
    if (coverage.persistentTensions.uncoveredIds.length) reasons.push(`Persistent tensions lack active review: ${coverage.persistentTensions.uncoveredIds.join(", ")}.`);
    if (coverage.reviewCadences.uncoveredTaskIds.length) reasons.push(`Life review cadence tasks are inactive: ${coverage.reviewCadences.uncoveredTaskIds.join(", ")}.`);
    if (coverage.affectedPeople.uncoveredIds.length) reasons.push(`Affected-person consent is unresolved: ${coverage.affectedPeople.uncoveredIds.join(", ")}.`);
  }
  const path = criticalPath(project.tasks, activeIds);
  if (path.cycle.length) reasons.push(`Active task dependency cycle: ${path.cycle.join(", ")}.`);
  const optionFixedCost = selectedOptions.reduce((sum, option) => sum + option.fixedCost, 0);
  const taskExpense = active.reduce((sum, task) => sum + task.taskExpense, 0);
  const totalCost = optionFixedCost + taskExpense;
  const routeRisk = Math.max(...selectedOptions.map((option) => option.risk));
  const evidenceStrength = Math.min(...selectedOptions.map((option) => option.evidenceStrength));
  const reversibility = Math.min(...selectedOptions.map((option) => option.reversibility));
  const effort = longitudinalEffort(project, active);
  if (project.decisionRule.maxTotalCost !== undefined && totalCost > project.decisionRule.maxTotalCost) reasons.push(`Route cost ${totalCost} exceeds the hard cap ${project.decisionRule.maxTotalCost}.`);
  if (project.decisionRule.maxCriticalPathHours !== undefined && path.duration > project.decisionRule.maxCriticalPathHours) reasons.push(`Critical path ${path.duration}h exceeds the hard cap ${project.decisionRule.maxCriticalPathHours}h.`);
  if (project.decisionRule.maxAnnualRecurringHours !== undefined && effort.peakAnnualRecurringHours > project.decisionRule.maxAnnualRecurringHours) reasons.push(`Peak annual recurring effort ${effort.peakAnnualRecurringHours}h exceeds the hard cap ${project.decisionRule.maxAnnualRecurringHours}h.`);
  if (project.decisionRule.maxRouteRisk !== undefined && routeRisk > project.decisionRule.maxRouteRisk) reasons.push(`Route risk ${routeRisk} exceeds the hard cap ${project.decisionRule.maxRouteRisk}.`);

  const currentRouteId = routeId(selections);
  const occurrencePlan = expandRecurringOccurrences(project, active, activeIds, currentRouteId);
  if (occurrencePlan?.summary.status === "budget_exhausted") reasons.push(...occurrencePlan.summary.diagnostics);
  const ordinaryExecutionTasks = project.executionModel ? active.map((task) => ({
    id: task.id,
    routeId: currentRouteId,
    label: task.label,
    dependencies: activeDependencies(task, activeIds).filter((dependency) => activeIds.has(dependency)),
    resourceRequirements: task.schedule!.resourceRequirements,
    durationPeriods: task.schedule!.durationPeriods,
    earliestPeriod: task.schedule!.earliestPeriod + task.schedule!.procurementLeadPeriods,
    deadlinePeriod: task.schedule!.deadlinePeriod
  })) : [];
  const executionTasks = occurrencePlan ? occurrencePlan.executionTasks : ordinaryExecutionTasks;
  const executionSchedule = project.executionModel && executionTasks.length > 0 && occurrencePlan?.summary.status !== "budget_exhausted" ? solveExecutionProblem({
    ...project.executionModel,
    resources: occurrencePlan?.resources ?? project.executionModel.resources,
    tasks: executionTasks
  }, [currentRouteId]) : undefined;
  const occurrenceSchedule = occurrencePlan && executionSchedule
    ? finalizeOccurrenceSchedule(project, occurrencePlan, executionSchedule)
    : occurrencePlan?.summary;
  if (executionSchedule?.status === "infeasible") for (const unscheduled of executionSchedule.unscheduledTasks) {
    reasons.push(`Schedule cannot place ${unscheduled.taskId}: ${unscheduled.reason}.`);
  }
  if (executionSchedule?.status === "budget_exhausted") {
    reasons.push(`Schedule feasibility is unresolved because the ${executionSchedule.search.maxExpandedStates}-state search budget ended; this is not an infeasibility claim.`);
  }
  for (const check of occurrenceSchedule?.rollingLimitChecks.filter((candidate) => !candidate.satisfied) ?? []) {
    reasons.push(`Recurring task ${check.taskId} exceeds its ${check.periods}-period rolling limit (${check.observedPeakOccurrences}/${check.maxOccurrences} occurrences, ${check.observedPeakHours}${check.maxHours === undefined ? "h observed" : `/${check.maxHours}h`}).`);
  }

  const accessById = new Map(project.accessRequirements.map((item) => [item.id, item]));
  const affectedPersonById = new Map(project.lifeGoalProfile?.affectedPeople.map((item) => [item.id, item]) ?? []);
  const gates: ProjectRouteAnalysis["gates"] = [];
  for (const task of active) {
    for (const requirementId of task.accessRequirementIds) {
      const requirement = accessById.get(requirementId)!;
      const acquisitionActive = requirement.acquisitionTaskId ? activeIds.has(requirement.acquisitionTaskId) : false;
      if (requirement.status === "unavailable" && !acquisitionActive) reasons.push(`Task ${task.id} requires unavailable access: ${requirement.label}.`);
      if (requirement.status !== "available") gates.push({ kind: "access", taskId: task.id, owner: requirement.owner, criterion: requirement.label, status: acquisitionActive ? "acquisition_planned" : requirement.status });
    }
    for (const personId of task.affectedPersonIds) {
      const person = affectedPersonById.get(personId);
      if (!person || person.consentStatus === "not_required" || person.consentStatus === "granted") continue;
      gates.push({ kind: "consent", taskId: task.id, owner: person.nameOrRole, criterion: person.reviewTrigger, status: person.consentStatus });
    }
    if (task.approvalGate) gates.push({ kind: "approval", taskId: task.id, owner: task.approvalGate.approver, criterion: task.approvalGate.criterion, status: "pending" });
  }

  const rawWeights = project.decisionRule.weights;
  const weightTotal = Object.values(rawWeights).reduce((sum, value) => sum + value, 0);
  const weights = Object.fromEntries(Object.entries(rawWeights).map(([key, value]) => [key, value / weightTotal])) as typeof rawWeights;
  const costScore = Math.max(0, 100 * (1 - totalCost / project.decisionRule.costScale));
  const timeScore = Math.max(0, 100 * (1 - path.duration / project.decisionRule.timeScaleHours));
  const sustainabilityScale = project.decisionRule.recurringTimeScaleHours ?? Math.max(1, effort.peakAnnualRecurringHours);
  const sustainabilityScore = Math.max(0, 100 * (1 - effort.peakAnnualRecurringHours / sustainabilityScale));
  const scenarioUtilities = Object.fromEntries(project.scenarios.map((scenario) => {
    const outcome = selectedOptions.reduce((sum, option) => sum + option.outcomeByScenario[scenario.id], 0) / selectedOptions.length;
    const utility = outcome * weights.outcome + costScore * weights.cost + timeScore * weights.time + (100 - routeRisk) * weights.risk + evidenceStrength * weights.evidence + reversibility * weights.reversibility + sustainabilityScore * weights.sustainability;
    return [scenario.id, round(utility)];
  }));
  const scenarioWeightTotal = project.scenarios.reduce((sum, scenario) => sum + scenario.weight, 0);
  const expectedUtility = project.scenarios.reduce((sum, scenario) => sum + scenarioUtilities[scenario.id] * scenario.weight / scenarioWeightTotal, 0);
  const expectedOutcome = project.scenarios.reduce((sum, scenario) => {
    const outcome = selectedOptions.reduce((value, option) => value + option.outcomeByScenario[scenario.id], 0) / selectedOptions.length;
    return sum + outcome * scenario.weight / scenarioWeightTotal;
  }, 0);
  return {
    routeId: currentRouteId,
    selections,
    feasible: reasons.length === 0,
    infeasibilityReasons: [...new Set(reasons)].sort(),
    activeAtomicTaskIds: active.map((task) => task.id).sort(),
    atomicTaskCount: active.length,
    totalTaskHours: round(active.reduce((sum, task) => sum + (task.estimatedHours ?? 0), 0)),
    ...effort,
    criticalPathHours: round(path.duration),
    criticalPathTaskIds: path.path,
    totalCost: round(totalCost),
    optionFixedCost: round(optionFixedCost),
    taskExpense: round(taskExpense),
    routeRisk: round(routeRisk),
    evidenceStrength: round(evidenceStrength),
    reversibility: round(reversibility),
    gates: gates.sort((left, right) => left.taskId.localeCompare(right.taskId) || left.kind.localeCompare(right.kind)),
    scenarioUtilities,
    utilityComponents: {
      outcome: round(expectedOutcome),
      cost: round(costScore),
      time: round(timeScore),
      risk: round(100 - routeRisk),
      evidence: round(evidenceStrength),
      reversibility: round(reversibility),
      sustainability: round(sustainabilityScore)
    },
    expectedUtility: round(expectedUtility),
    worstStateUtility: round(Math.min(...Object.values(scenarioUtilities))),
    maximumRegret: 0,
    executionSchedule,
    occurrenceSchedule,
    lifeGoalCoverage: coverage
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

const utilityAxes = ["outcome", "cost", "time", "risk", "evidence", "reversibility", "sustainability"] as const;

function dominates(left: ProjectRouteAnalysis, right: ProjectRouteAnalysis): boolean {
  const weaklyBetter = utilityAxes.every((axis) => left.utilityComponents[axis] >= right.utilityComponents[axis] - 1e-9);
  const strictlyBetter = utilityAxes.some((axis) => left.utilityComponents[axis] > right.utilityComponents[axis] + 1e-9);
  return weaklyBetter && strictlyBetter;
}

function reversalThreshold(
  currentValues: Record<string, number>,
  differences: Record<string, number>,
  inputId: string
): { tieValue: number; direction: "increase" | "decrease"; relativeChange: number } | null {
  const delta = differences[inputId];
  if (Math.abs(delta) <= 1e-9) return null;
  const currentValue = currentValues[inputId];
  const currentDifference = Object.entries(currentValues).reduce(
    (sum, [id, value]) => sum + value * differences[id],
    0
  );
  if (currentDifference < -1e-6) return null;
  const otherContribution = currentDifference - currentValue * delta;
  const tieValue = -otherContribution / delta;
  if (!Number.isFinite(tieValue) || tieValue < 0 || Math.abs(tieValue - currentValue) <= 1e-9) return null;
  const direction = tieValue > currentValue ? "increase" : "decrease";
  if ((direction === "increase" && delta >= 0) || (direction === "decrease" && delta <= 0)) return null;
  return {
    tieValue: round(tieValue),
    direction,
    relativeChange: round(Math.abs(tieValue - currentValue) / Math.max(1, Math.abs(currentValue)))
  };
}

function analyzeRouteSensitivity(
  project: DecomposedProject,
  routes: ProjectRouteAnalysis[],
  selected: ProjectRouteAnalysis,
  scope: "all_declared_routes" | "all_potentially_feasible_routes" | "evaluated_candidates"
): ProjectRouteSensitivity {
  const feasible = routes.filter((route) => route.feasible);
  const runner = feasible.find((route) => route.routeId !== selected.routeId) ?? null;
  const criterion = project.decisionRule.mode === "minimax_regret"
    ? "maximum_regret" as const
    : project.decisionRule.mode === "maximin"
      ? "worst_state_utility" as const
      : "expected_utility" as const;
  const selectedValue = criterion === "maximum_regret"
    ? selected.maximumRegret
    : criterion === "worst_state_utility"
      ? selected.worstStateUtility
      : selected.expectedUtility;
  const alternateValue = runner
    ? criterion === "maximum_regret"
      ? runner.maximumRegret
      : criterion === "worst_state_utility"
        ? runner.worstStateUtility
        : runner.expectedUtility
    : 0;
  const preferenceReversals: ProjectRouteSensitivity["preferenceReversals"] = [];
  if (project.decisionRule.mode === "max_expected_utility") {
    const decisionWeights = project.decisionRule.weights as Record<string, number>;
    const scenarioWeights = Object.fromEntries(project.scenarios.map((scenario) => [scenario.id, scenario.weight]));
    for (const alternate of feasible.filter((route) => route.routeId !== selected.routeId)) {
      const componentDifferences = Object.fromEntries(
        utilityAxes.map((axis) => [axis, selected.utilityComponents[axis] - alternate.utilityComponents[axis]])
      );
      for (const axis of utilityAxes) {
        const threshold = reversalThreshold(decisionWeights, componentDifferences, axis);
        if (threshold) preferenceReversals.push({
          kind: "decision_weight",
          inputId: axis,
          alternateRouteId: alternate.routeId,
          currentValue: decisionWeights[axis],
          ...threshold
        });
      }
      const scenarioDifferences = Object.fromEntries(
        project.scenarios.map((scenario) => [
          scenario.id,
          selected.scenarioUtilities[scenario.id] - alternate.scenarioUtilities[scenario.id]
        ])
      );
      for (const scenario of project.scenarios) {
        const threshold = reversalThreshold(scenarioWeights, scenarioDifferences, scenario.id);
        if (threshold) preferenceReversals.push({
          kind: "scenario_weight",
          inputId: scenario.id,
          alternateRouteId: alternate.routeId,
          currentValue: scenario.weight,
          ...threshold
        });
      }
    }
  }
  preferenceReversals.sort((left, right) => left.relativeChange - right.relativeChange
    || left.kind.localeCompare(right.kind)
    || left.inputId.localeCompare(right.inputId)
    || left.alternateRouteId.localeCompare(right.alternateRouteId));

  const constraintDefinitions = [
    ["total_cost", project.decisionRule.maxTotalCost, (route: ProjectRouteAnalysis) => route.totalCost],
    ["critical_path_hours", project.decisionRule.maxCriticalPathHours, (route: ProjectRouteAnalysis) => route.criticalPathHours],
    ["annual_recurring_hours", project.decisionRule.maxAnnualRecurringHours, (route: ProjectRouteAnalysis) => route.peakAnnualRecurringHours],
    ["route_risk", project.decisionRule.maxRouteRisk, (route: ProjectRouteAnalysis) => route.routeRisk]
  ] as const;
  const hardConstraintMargins = constraintDefinitions.flatMap(([constraint, cap, valueOf]) => cap === undefined ? [] : [{
    constraint,
    cap,
    selectedValue: valueOf(selected),
    slack: round(cap - valueOf(selected)),
    slackFraction: round((cap - valueOf(selected)) / Math.max(1, cap))
  }]);
  const nearFeasibleAlternatives: ProjectRouteSensitivity["nearFeasibleAlternatives"] = [];
  for (const route of routes.filter((candidate) => !candidate.feasible)) {
    const violations = constraintDefinitions.flatMap(([constraint, cap, valueOf]) => {
      if (cap === undefined || valueOf(route) <= cap) return [];
      return [{ constraint, cap, routeValue: valueOf(route) }];
    });
    const nonConstraintReasons = route.infeasibilityReasons.filter((reason) => !reason.includes("exceeds the hard cap"));
    if (violations.length !== 1 || nonConstraintReasons.length > 0) continue;
    const violation = violations[0];
    nearFeasibleAlternatives.push({
      routeId: route.routeId,
      ...violation,
      relaxationRequired: round(violation.routeValue - violation.cap),
      relaxationFraction: round((violation.routeValue - violation.cap) / Math.max(1, violation.cap))
    });
  }
  nearFeasibleAlternatives.sort((left, right) => left.relaxationFraction - right.relaxationFraction
    || left.routeId.localeCompare(right.routeId));
  const preferenceSensitive = preferenceReversals.some((reversal) => reversal.relativeChange <= 0.25);
  const constraintSensitive = hardConstraintMargins.some((margin) => margin.slackFraction <= 0.1)
    || nearFeasibleAlternatives.some((alternative) => alternative.relaxationFraction <= 0.1);
  const recommendationStatus = preferenceSensitive && constraintSensitive
    ? "preference_and_constraint_sensitive" as const
    : preferenceSensitive
      ? "preference_sensitive" as const
      : constraintSensitive
        ? "constraint_sensitive" as const
        : "stable" as const;
  return {
    semantics: scope === "all_declared_routes"
      ? "one-way declared-input sensitivity; not a probability or robustness proof"
      : scope === "all_potentially_feasible_routes"
        ? "one-way declared-input sensitivity over every potentially feasible route; safely pruned hard-infeasible branches are omitted from near-feasible diagnostics"
        : "one-way declared-input sensitivity over evaluated routes; not a probability, global frontier, or robustness proof",
    recommendationStatus,
    selectedRouteId: selected.routeId,
    runnerUp: runner ? {
      routeId: runner.routeId,
      criterion,
      selectedValue,
      alternateValue,
      margin: round(criterion === "maximum_regret" ? alternateValue - selectedValue : selectedValue - alternateValue)
    } : null,
    paretoRouteIds: feasible.filter((route) => !feasible.some((alternate) => alternate.routeId !== route.routeId && dominates(alternate, route))).map((route) => route.routeId).sort(),
    selectedDominatesRouteIds: feasible.filter((route) => route.routeId !== selected.routeId && dominates(selected, route)).map((route) => route.routeId).sort(),
    routeIdsDominatingSelected: feasible.filter((route) => route.routeId !== selected.routeId && dominates(route, selected)).map((route) => route.routeId).sort(),
    preferenceReversals,
    hardConstraintMargins,
    nearFeasibleAlternatives,
    diagnostics: [
      scope === "all_declared_routes"
        ? `Sensitivity enumerates ${feasible.length} feasible routes and changes one declared weight or cap at a time.`
        : scope === "all_potentially_feasible_routes"
          ? `Sensitivity enumerates all ${feasible.length} feasible routes; hard-infeasible branches proven from monotone lower bounds are absent from near-feasible alternative detail.`
          : `Sensitivity compares only ${feasible.length} feasible evaluated candidates; unseen routes can change the runner-up, Pareto set, reversals, and constraint alternatives.`,
      ...(project.decisionRule.mode === "max_expected_utility"
        ? ["Preference reversal thresholds are exact ties under the current component scores with every other declared weight held fixed."]
        : ["One-way weight reversals are omitted because maximin and minimax-regret rankings are piecewise across scenario extrema."]),
      "Pareto comparisons maximize declared outcome, cost, time, safety, evidence, reversibility, and sustainability scores; they do not establish causal or probabilistic superiority."
    ]
  };
}

/**
 * Analyze every declared route combination or safely prune hard-infeasible branches for one project.
 *
 * Exhaustive and completed constraint-pruned results are globally exact over
 * the declared finite tree. Beam and budget-ended searches remain provisional.
 * It validates leaf atomicity, conditional dependencies, access and approval
 * gates, task DAGs, critical paths, hard caps, scenario utilities, regret, and
 * the declared decision rule without treating scenario weights as probabilities.
 */
export function analyzeDecomposedProject(input: unknown): DecomposedProjectAnalysis {
  const project = decomposedProjectSchema.parse(input);
  const combinationCount = project.decisions.reduce((count, decision) => count * decision.options.length, 1);
  const declaredSearch = project.routeSearch ?? { strategy: "exhaustive" as const };
  const beamCoversEveryRoute = declaredSearch.strategy === "deterministic_beam" && combinationCount <= declaredSearch.beamWidth;
  const exhaustive = declaredSearch.strategy === "exhaustive" || beamCoversEveryRoute;
  const constraintSearch = declaredSearch.strategy === "constraint_pruned"
    ? constraintPrunedSelections(project, declaredSearch.maxExpandedNodes)
    : undefined;
  const constraintNodeBudget = declaredSearch.strategy === "constraint_pruned" ? declaredSearch.maxExpandedNodes : 0;
  const beamWidth = declaredSearch.strategy === "deterministic_beam" ? declaredSearch.beamWidth : 0;
  const globalSearch = exhaustive || Boolean(constraintSearch?.complete);
  const base = {
    projectId: project.projectId,
    title: project.title,
    semantics: exhaustive
      ? "exhaustive declared route analysis; task hours, utility, risk, evidence, reversibility, and scenario weights are decision quantities, not probabilities"
      : constraintSearch?.complete
        ? "exact constraint-pruned route analysis; every omitted branch is proven hard-infeasible by monotone declared-input bounds, and scenario weights remain decision quantities rather than probabilities"
        : declaredSearch.strategy === "constraint_pruned"
          ? "budget-ended constraint-pruned search; evaluated routes are diagnostic only and no global recommendation or approval-ready plan exists"
          : "deterministic bounded candidate search; the selected route is best only among evaluated candidates and is not a global optimum, probability, or approval-ready plan",
    sourceArtifacts: project.sourceArtifacts,
    lifeGoalProfile: project.lifeGoalProfile,
    hierarchyDepth: hierarchyDepth(project),
    declaredTaskCount: project.tasks.length,
    declaredAtomicTaskCount: project.tasks.filter((task) => task.kind === "atomic").length,
    routeCombinationCount: combinationCount,
    workBreakdown: workBreakdown(project)
  };
  if (declaredSearch.strategy === "exhaustive" && combinationCount > project.maxRouteCombinations) return {
    ...base,
    status: "budget_exhausted",
    diagnostics: [`The complete tree has ${combinationCount} routes, exceeding the declared ${project.maxRouteCombinations}-route budget. Increase the explicit budget or split independent decisions.`],
    routeSearch: {
      strategy: "exhaustive",
      guarantee: "global_over_declared_routes",
      evaluatedRouteCount: 0,
      coverageFraction: 0
    },
    feasibleRouteCount: 0,
    selectedRouteId: null,
    selectedRoute: null,
    sensitivity: null,
    routes: []
  };
  const selections = exhaustive
    ? cartesianSelections(project)
    : declaredSearch.strategy === "constraint_pruned"
      ? constraintSearch!.selections
      : beamSelections(project, declaredSearch.beamWidth);
  const routes = selections.map((selection) => analyzeRoute(project, selection));
  const feasibleCount = routes.filter((route) => route.feasible).length;
  if (constraintSearch && !constraintSearch.complete) return {
    ...base,
    status: "budget_exhausted",
    diagnostics: [
      `Constraint-pruned search certified ${constraintSearch.prunedRouteCount + routes.length} of ${combinationCount} routes before reaching the ${constraintSearch.limitReason === "partial_node_budget" ? `${constraintNodeBudget}-node partial-search budget` : `${project.maxRouteCombinations}-route evaluation budget`}.`,
      `${constraintSearch.prunedRouteCount} routes were proven hard-infeasible and ${routes.length} complete routes were evaluated; no global feasibility, ranking, sensitivity, or approval claim is made.`,
      "Increase the limiting budget, reduce the declared decisions, or partition independent decisions before approval."
    ],
    routeSearch: {
      strategy: "constraint_pruned",
      guarantee: "best_evaluated_candidate_no_global_optimality",
      evaluatedRouteCount: routes.length,
      coverageFraction: Number(((routes.length + constraintSearch.prunedRouteCount) / combinationCount).toPrecision(8)),
      expandedPartialCount: constraintSearch.expandedPartialCount,
      prunedRouteCount: constraintSearch.prunedRouteCount,
      pruneReasons: constraintSearch.pruneReasons,
      limitReason: constraintSearch.limitReason
    },
    feasibleRouteCount: feasibleCount,
    selectedRouteId: null,
    selectedRoute: null,
    sensitivity: null,
    routes: routes.sort((left, right) => left.routeId.localeCompare(right.routeId))
  };
  const scheduleBudgetRoutes = routes.filter((route) => route.executionSchedule?.status === "budget_exhausted");
  if (scheduleBudgetRoutes.length) return {
    ...base,
    status: "budget_exhausted",
    diagnostics: [
      `${scheduleBudgetRoutes.length} evaluated route${scheduleBudgetRoutes.length === 1 ? " reached" : "s reached"} the bounded exact schedule-search limit, so route feasibility and ranking remain unresolved.`,
      "Increase executionModel.maxExpandedStates, narrow the scheduling windows, or split the project before approval; no route recommendation or sensitivity claim is made."
    ],
    routeSearch: {
      strategy: exhaustive ? "exhaustive" : constraintSearch ? "constraint_pruned" : "deterministic_beam",
      guarantee: "best_evaluated_candidate_no_global_optimality",
      evaluatedRouteCount: routes.length,
      coverageFraction: globalSearch ? 1 : Number((routes.length / combinationCount).toPrecision(8)),
      ...(!exhaustive && declaredSearch.strategy === "deterministic_beam" ? { beamWidth: declaredSearch.beamWidth } : {}),
      ...(constraintSearch ? {
        expandedPartialCount: constraintSearch.expandedPartialCount,
        prunedRouteCount: constraintSearch.prunedRouteCount,
        pruneReasons: constraintSearch.pruneReasons
      } : {}),
      limitReason: "schedule_search_budget"
    },
    feasibleRouteCount: feasibleCount,
    selectedRouteId: null,
    selectedRoute: null,
    sensitivity: null,
    routes: routes.sort((left, right) => left.routeId.localeCompare(right.routeId))
  };
  const ranked = feasibleCount ? rankRoutes(project, routes) : routes.sort((left, right) => left.routeId.localeCompare(right.routeId));
  const selected = ranked.find((route) => route.feasible) ?? null;
  const constraintDiagnostics = constraintSearch ? [
    `Certified all ${combinationCount} declared routes after inspecting ${constraintSearch.expandedPartialCount} partial assignments: ${routes.length} complete routes evaluated and ${constraintSearch.prunedRouteCount} routes proven hard-infeasible.`,
    ...(constraintSearch.pruneReasons.length ? [`Largest safe prune: ${constraintSearch.pruneReasons[0].reason} (${constraintSearch.pruneReasons[0].routeCount} routes).`] : [])
  ] : [];
  return {
    ...base,
    status: globalSearch ? selected ? "completed" : "infeasible" : "searched",
    diagnostics: constraintSearch
      ? selected
        ? [
            ...constraintDiagnostics,
            `Selected ${selected.routeId} using ${project.decisionRule.mode} over every potentially feasible route.`,
            `${selected.atomicTaskCount} atomic tasks remain after route conditions; ${selected.gates.length} access or approval gates are explicit.`,
            ...(selected.executionSchedule ? [`The selected route is hard-scheduled across ${selected.executionSchedule.scheduledTasks.length} tasks and ${project.executionModel!.resources.length} declared resources.`] : []),
            ...(project.lifeGoalProfile ? [`Longitudinal effort is ${selected.lifecycleTaskHours}h across ${project.lifeGoalProfile.horizonYears} years with a peak recurring load of ${selected.peakAnnualRecurringHours}h/year.`] : [])
          ]
        : [...constraintDiagnostics, "Every declared route is proven or evaluated hard-infeasible."]
      : exhaustive && selected
      ? [
          `Analyzed all ${combinationCount} declared route combinations; ${feasibleCount} satisfy every hard constraint.`,
          `Selected ${selected.routeId} using ${project.decisionRule.mode}.`,
          `${selected.atomicTaskCount} atomic tasks remain after route conditions; ${selected.gates.length} access or approval gates are explicit.`,
          ...(selected.executionSchedule ? [`The selected route is hard-scheduled across ${selected.executionSchedule.scheduledTasks.length} tasks and ${project.executionModel!.resources.length} declared resources.`] : []),
          ...(project.lifeGoalProfile ? [`Longitudinal effort is ${selected.lifecycleTaskHours}h across ${project.lifeGoalProfile.horizonYears} years with a peak recurring load of ${selected.peakAnnualRecurringHours}h/year.`] : [])
        ]
      : exhaustive
        ? [`None of ${combinationCount} declared route combinations satisfy every hard constraint. Inspect each route's infeasibility reasons.`]
        : [
            `Evaluated ${routes.length} of ${combinationCount} declared routes with a deterministic beam width of ${beamWidth}; ${feasibleCount} evaluated candidates satisfy every hard constraint.`,
            selected ? `The provisional candidate ${selected.routeId} ranks first among evaluated routes using ${project.decisionRule.mode}.` : "No evaluated candidate is feasible; unevaluated routes may still be feasible.",
            "Narrow the decision space or raise the explicit exhaustive budget before compiling a route into a live case."
          ],
    routeSearch: {
      strategy: exhaustive ? "exhaustive" : constraintSearch ? "constraint_pruned" : "deterministic_beam",
      guarantee: globalSearch ? "global_over_declared_routes" : "best_evaluated_candidate_no_global_optimality",
      evaluatedRouteCount: routes.length,
      coverageFraction: globalSearch ? 1 : Number((routes.length / combinationCount).toPrecision(8)),
      ...(!exhaustive && declaredSearch.strategy === "deterministic_beam" ? { beamWidth: declaredSearch.beamWidth } : {}),
      ...(constraintSearch ? {
        expandedPartialCount: constraintSearch.expandedPartialCount,
        prunedRouteCount: constraintSearch.prunedRouteCount,
        pruneReasons: constraintSearch.pruneReasons
      } : {})
    },
    feasibleRouteCount: feasibleCount,
    selectedRouteId: selected?.routeId ?? null,
    selectedRoute: selected,
    sensitivity: selected ? analyzeRouteSensitivity(project, ranked, selected, exhaustive ? "all_declared_routes" : constraintSearch ? "all_potentially_feasible_routes" : "evaluated_candidates") : null,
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
    semantics: "declared project-route analysis with per-project exhaustive or explicitly bounded search guarantees; no task, score, fact, approval, or forecast is inferred",
    summary: {
      projects: projects.length,
      completed: projects.filter((project) => project.status === "completed").length,
      searched: projects.filter((project) => project.status === "searched").length,
      infeasible: projects.filter((project) => project.status === "infeasible").length,
      budgetExhausted: projects.filter((project) => project.status === "budget_exhausted").length,
      declaredAtomicTasks: projects.reduce((sum, project) => sum + project.declaredAtomicTaskCount, 0),
      routeCombinations: projects.reduce((sum, project) => sum + project.routeCombinationCount, 0),
      feasibleRoutes: projects.reduce((sum, project) => sum + project.feasibleRouteCount, 0),
      evaluatedRoutes: projects.reduce((sum, project) => sum + project.routeSearch.evaluatedRouteCount, 0),
      lifeGoals: projects.filter((project) => project.lifeGoalProfile).length,
      declaredIdentityTraits: projects.reduce((sum, project) => sum + (project.lifeGoalProfile?.identityTraits.length ?? 0), 0),
      declaredSupportingConditions: projects.reduce((sum, project) => sum + (project.lifeGoalProfile?.supportingConditions.length ?? 0), 0)
    },
    projects
  };
}

/**
 * Project a full analysis into a bounded receipt for terminals, agents, and
 * overview screens while retaining the selected route and all diagnostics.
 * The exhaustive analyzer always runs first, so compact output never changes
 * route ranking or disguises a partial search as complete.
 */
export function compactProjectCorpusAnalysis(analysis: ProjectCorpusAnalysis): CompactProjectCorpusAnalysis {
  return {
    ...analysis,
    detail: "compact",
    projects: analysis.projects.map(({ routes, workBreakdown, sensitivity, ...project }) => ({
      ...project,
      sensitivity: sensitivity ? {
        ...sensitivity,
        paretoRouteIds: [],
        selectedDominatesRouteIds: [],
        routeIdsDominatingSelected: [],
        preferenceReversals: [],
        nearFeasibleAlternatives: [],
        hardConstraintMargins: [],
        diagnostics: [],
        omittedDetail: {
          preferenceReversals: sensitivity.preferenceReversals.length,
          nearFeasibleAlternatives: sensitivity.nearFeasibleAlternatives.length,
          paretoRouteIds: sensitivity.paretoRouteIds.length,
          selectedDominatesRouteIds: sensitivity.selectedDominatesRouteIds.length,
          routeIdsDominatingSelected: sensitivity.routeIdsDominatingSelected.length,
          hardConstraintMargins: sensitivity.hardConstraintMargins.length,
          hint: "Request full project detail for every exact preference reversal and one-cap near miss."
        }
      } : null,
      omittedDetail: {
        routes: routes.length,
        workBreakdownTasks: project.declaredTaskCount,
        hint: "Repeat without compact detail to emit every route and the complete work breakdown."
      }
    }))
  };
}
