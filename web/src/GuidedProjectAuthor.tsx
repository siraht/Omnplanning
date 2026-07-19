import { useEffect, useMemo, useState } from "react";
import type { PlanningWorld } from "./types";

type ScenarioDraft = { id: string; label: string; weight: number };
type OptionDraft = {
  id: string;
  label: string;
  feasible: boolean;
  blockers: string;
  fixedCost: number;
  risk: number;
  evidenceStrength: number;
  reversibility: number;
  outcomes: Record<string, number>;
};
type DecisionDraft = { id: string; question: string; options: OptionDraft[] };
type AccessDraft = { id: string; label: string; owner: string; status: "available" | "pending" | "unavailable"; acquisitionTaskId: string };
type ResourceDraft = { id: string; label: string; capacityPerPeriod: number; capacityByPeriod: string };
type LifecycleStatus = "proposed" | "piloting" | "active" | "paused" | "retired" | "superseded";
type TaskDraft = {
  id: string;
  kind: "summary" | "atomic";
  parentId: string;
  label: string;
  workstream: string;
  owner: string;
  estimatedHours: number;
  taskExpense: number;
  deliverable: string;
  completionEvidence: string;
  dependencies: string;
  dependencyGroups: string;
  executionPattern: "one_time" | "milestone" | "recurring";
  occurrencesPerYear: number;
  startsInYear: number;
  endsInYear: string;
  lifecycleStatus: LifecycleStatus;
  lifecycleRationale: string;
  supersededByTaskId: string;
  recurrenceReviewEvidence: string;
  seasonalWindows: string;
  missedCycles: string;
  rollingPeriods: string;
  rollingMaxOccurrences: string;
  rollingMaxHours: string;
  reviewEveryOccurrences: number;
  continueWhen: string;
  pauseWhen: string;
  stopWhen: string;
  activeDecisionId: string;
  activeOptionId: string;
  accessRequirementIds: string[];
  lifeConditionIds: string;
  identityTraitIds: string;
  supportingConditionIds: string;
  affectedPersonIds: string;
  approvalRequired: boolean;
  approvalApprover: string;
  approvalCriterion: string;
  approvalEvidence: string;
  resourceRequirements: Record<string, number>;
  durationPeriods: number;
  earliestPeriod: number;
  deadlinePeriod: string;
  procurementLeadPeriods: number;
};

export type AuthoredProjectCorpus = {
  contractVersion: "1.0";
  corpusId: string;
  projects: Array<Record<string, unknown>>;
};

export type ArtifactTaskIntake = {
  proposalHash: string;
  sourceLabel: string;
  tasks: Array<{
    candidateId?: string;
    label: string;
    workstream: string;
    owner: string;
    defaultHours: number;
    dependencyCandidateIds?: string[];
  }>;
};

type ProjectDraft = {
  corpusId: string;
  projectId: string;
  title: string;
  outcome: string;
  currentState: string;
  successCriteria: string;
  nonGoals: string;
  assumptions: string;
  sourceArtifacts: string;
  lifeGoalEnabled: boolean;
  horizonYears: number;
  values: string;
  antiGoals: string;
  desiredConditions: string;
  protectedConditions: string;
  identityTraits: string;
  supportingConditions: string;
  affectedPeople: string;
  lifeSeasons: string;
  persistentTensions: string;
  monthlyReviewTaskIds: string;
  quarterlyReviewTaskIds: string;
  annualReviewTaskIds: string;
  replanTriggers: string;
  scenarios: ScenarioDraft[];
  decisions: DecisionDraft[];
  access: AccessDraft[];
  scheduleEnabled: boolean;
  periods: number;
  periodLabel: string;
  periodsPerYear: number;
  schedulingDirection: "forward" | "backward";
  resources: ResourceDraft[];
  tasks: TaskDraft[];
  decisionMode: "max_expected_utility" | "minimax_regret" | "maximin";
  weights: { outcome: number; cost: number; time: number; risk: number; evidence: number; reversibility: number; sustainability: number };
  costScale: string;
  timeScaleHours: string;
  recurringTimeScaleHours: string;
  maxTotalCost: string;
  maxCriticalPathHours: string;
  maxAnnualRecurringHours: string;
  maxRouteRisk: string;
  routeSearchStrategy: "exhaustive" | "constraint_pruned" | "deterministic_beam";
  maxRouteCombinations: number;
  beamWidth: number;
  constraintMaxNodes: number;
};

function list(value: string): string[] {
  return value.split(/\r?\n|,/).map((item) => item.trim()).filter(Boolean);
}

function alternativeGroups(value: string): string[][] {
  return value.split(/\r?\n/).map((line) => list(line)).filter((group) => group.length > 0);
}

function seasonalWindows(value: string): { values: Array<{ label: string; startsInPeriod: number; endsInPeriod: number; occurrences: number }>; issues: string[] } {
  const issues: string[] = [];
  const values = value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line, index) => {
    const [label = "", starts = "", ends = "", occurrences = "", ...extra] = line.split("|").map((item) => item.trim());
    const parsed = { label, startsInPeriod: Number(starts), endsInPeriod: Number(ends), occurrences: Number(occurrences) };
    if (extra.length || !label || !Number.isInteger(parsed.startsInPeriod) || !Number.isInteger(parsed.endsInPeriod) || parsed.startsInPeriod < 1 || parsed.endsInPeriod < parsed.startsInPeriod || !Number.isInteger(parsed.occurrences) || parsed.occurrences < 0) issues.push(`Seasonal window row ${index + 1} must use label | start period | end period | occurrences.`);
    return parsed;
  });
  return { values, issues };
}

function missedCycles(value: string): { values: Array<{ year: number; occurrence: number; disposition: "completed" | "missed" | "excused"; evidence: string[] }>; issues: string[] } {
  const issues: string[] = [];
  const values = value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line, index) => {
    const [year = "", occurrence = "", disposition = "", evidence = "", ...extra] = line.split("|").map((item) => item.trim());
    if (extra.length || !Number.isInteger(Number(year)) || Number(year) < 1 || !Number.isInteger(Number(occurrence)) || Number(occurrence) < 1 || !["completed", "missed", "excused"].includes(disposition) || !list(evidence).length) issues.push(`Cycle evidence row ${index + 1} must use year | occurrence | completed, missed, or excused | evidence.`);
    return { year: Number(year), occurrence: Number(occurrence), disposition: disposition as "completed" | "missed" | "excused", evidence: list(evidence) };
  });
  return { values, issues };
}

function structuredRows(value: string, fieldCount: number, label: string): { rows: string[][]; issues: string[] } {
  const rows = value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => line.split("|").map((item) => item.trim()));
  const issues = rows.flatMap((row, index) => row.length === fieldCount ? [] : [`${label} row ${index + 1} needs exactly ${fieldCount} pipe-separated fields.`]);
  return { rows, issues };
}

function keyValueRecord(value: string, label: string): { value: Record<string, number>; issues: string[] } {
  const output: Record<string, number> = {};
  const issues: string[] = [];
  for (const item of list(value)) {
    const [key = "", raw = "", ...extra] = item.split("=").map((part) => part.trim());
    if (extra.length || !identifier(key) || !Number.isFinite(Number(raw)) || Number(raw) < 0) issues.push(`${label} entry “${item}” must use id=non-negative-number.`);
    else output[key] = Number(raw);
  }
  return { value: output, issues };
}

type ParsedLifeProfile = {
  horizonYears: number;
  values: string[];
  antiGoals: string[];
  desiredConditions: Array<{ id: string; label: string; domain: string; targetYear: number; currentEvidence: string[]; desiredEvidence: string[] }>;
  protectedConditions: Array<{ id: string; label: string; failureSignal: string; responseTaskIds: string[] }>;
  identityTraits: Array<{ id: string; label: string; rationale: string; practiceTaskIds: string[]; choiceEvidence: string; behavioralEvidence: string[]; contradictionSignals: string[] }>;
  supportingConditions: Array<{ id: string; label: string; kind: string; status: string; acquisitionTaskIds: string[]; maintenanceTaskIds: string[]; indicators: string[] }>;
  affectedPeople: Array<{ id: string; nameOrRole: string; consentStatus: string; affectedAreas: string[]; obligationTaskIds: string[]; consentEvidence: string[]; reviewTrigger: string }>;
  lifeSeasons: Array<{ id: string; label: string; startsInYear: number; endsInYear: number; conditions: string[]; resourceCapacityMultipliers: Record<string, number>; cadenceOverrides: Array<{ taskId: string; occurrencesPerYear: number }>; transitionTriggers: string[] }>;
  persistentTensions: Array<{ id: string; label: string; between: [string, string]; resolutionRule: string; reviewTaskId: string }>;
  reviewSystem: { monthlyTaskIds: string[]; quarterlyTaskIds: string[]; annualTaskIds: string[]; replanTriggers: string[] };
};

function parseLifeProfile(draft: ProjectDraft): { value: ParsedLifeProfile; issues: string[] } {
  const desired = structuredRows(draft.desiredConditions, 6, "Desired condition");
  const protectedRows = structuredRows(draft.protectedConditions, 4, "Protected condition");
  const traits = structuredRows(draft.identityTraits, 7, "Chosen practice");
  const supports = structuredRows(draft.supportingConditions, 7, "Supporting condition");
  const people = structuredRows(draft.affectedPeople, 7, "Affected person");
  const seasons = structuredRows(draft.lifeSeasons, 8, "Life season");
  const tensions = structuredRows(draft.persistentTensions, 6, "Persistent tension");
  const issues = [...desired.issues, ...protectedRows.issues, ...traits.issues, ...supports.issues, ...people.issues, ...seasons.issues, ...tensions.issues];
  const desiredConditions = desired.rows.map(([id = "", label = "", domain = "", target = "", current = "", wanted = ""]) => ({ id, label, domain, targetYear: Number(target), currentEvidence: list(current), desiredEvidence: list(wanted) }));
  const protectedConditions = protectedRows.rows.map(([id = "", label = "", failureSignal = "", responses = ""]) => ({ id, label, failureSignal, responseTaskIds: list(responses) }));
  const identityTraits = traits.rows.map(([id = "", label = "", rationale = "", practices = "", choiceEvidence = "", evidence = "", contradictions = ""]) => ({ id, label, rationale, practiceTaskIds: list(practices), choiceEvidence, behavioralEvidence: list(evidence), contradictionSignals: list(contradictions) }));
  const supportingConditions = supports.rows.map(([id = "", label = "", kind = "", status = "", acquisition = "", maintenance = "", indicators = ""]) => ({ id, label, kind, status, acquisitionTaskIds: list(acquisition), maintenanceTaskIds: list(maintenance), indicators: list(indicators) }));
  const affectedPeople = people.rows.map(([id = "", nameOrRole = "", consentStatus = "", areas = "", obligations = "", evidence = "", reviewTrigger = ""]) => ({ id, nameOrRole, consentStatus, affectedAreas: list(areas), obligationTaskIds: list(obligations), consentEvidence: list(evidence), reviewTrigger }));
  const lifeSeasons = seasons.rows.map(([id = "", label = "", starts = "", ends = "", conditions = "", capacities = "", overrides = "", triggers = ""]) => {
    const resourceCapacityMultipliers = keyValueRecord(capacities, `Life season ${id} capacity`);
    const cadence = keyValueRecord(overrides, `Life season ${id} cadence`);
    issues.push(...resourceCapacityMultipliers.issues, ...cadence.issues);
    return { id, label, startsInYear: Number(starts), endsInYear: Number(ends), conditions: list(conditions), resourceCapacityMultipliers: resourceCapacityMultipliers.value, cadenceOverrides: Object.entries(cadence.value).map(([taskId, occurrencesPerYear]) => ({ taskId, occurrencesPerYear })), transitionTriggers: list(triggers) };
  });
  const persistentTensions = tensions.rows.map(([id = "", label = "", left = "", right = "", resolutionRule = "", reviewTaskId = ""]) => ({ id, label, between: [left, right] as [string, string], resolutionRule, reviewTaskId }));
  return {
    value: {
      horizonYears: draft.horizonYears,
      values: list(draft.values),
      antiGoals: list(draft.antiGoals),
      desiredConditions,
      protectedConditions,
      identityTraits,
      supportingConditions,
      affectedPeople,
      lifeSeasons,
      persistentTensions,
      reviewSystem: {
        monthlyTaskIds: list(draft.monthlyReviewTaskIds),
        quarterlyTaskIds: list(draft.quarterlyReviewTaskIds),
        annualTaskIds: list(draft.annualReviewTaskIds),
        replanTriggers: list(draft.replanTriggers)
      }
    },
    issues
  };
}

function capacityCalendar(value: string): { values: Record<string, number>; issues: string[] } {
  const values: Record<string, number> = {};
  const issues: string[] = [];
  for (const entry of list(value)) {
    const [periodText, capacityText, ...extra] = entry.split(":").map((item) => item.trim());
    const period = Number(periodText);
    const capacity = Number(capacityText);
    if (extra.length || !Number.isInteger(period) || period < 1 || !Number.isFinite(capacity) || capacity < 0) {
      issues.push(`Invalid capacity override “${entry}”; use period:capacity.`);
    } else values[String(period)] = capacity;
  }
  return { values, issues };
}

function identifier(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/.test(value);
}

function emptyTask(index: number): TaskDraft {
  return {
    id: `task-${String(index + 1).padStart(2, "0")}`,
    kind: "atomic",
    parentId: "",
    label: "",
    workstream: "",
    owner: "",
    estimatedHours: 1,
    taskExpense: 0,
    deliverable: "",
    completionEvidence: "",
    dependencies: "",
    dependencyGroups: "",
    executionPattern: "one_time",
    occurrencesPerYear: 1,
    startsInYear: 1,
    endsInYear: "",
    lifecycleStatus: "proposed",
    lifecycleRationale: "Not yet approved for ongoing operation.",
    supersededByTaskId: "",
    recurrenceReviewEvidence: "",
    seasonalWindows: "",
    missedCycles: "",
    rollingPeriods: "",
    rollingMaxOccurrences: "",
    rollingMaxHours: "",
    reviewEveryOccurrences: 1,
    continueWhen: "",
    pauseWhen: "",
    stopWhen: "",
    activeDecisionId: "",
    activeOptionId: "",
    accessRequirementIds: [],
    lifeConditionIds: "",
    identityTraitIds: "",
    supportingConditionIds: "",
    affectedPersonIds: "",
    approvalRequired: false,
    approvalApprover: "",
    approvalCriterion: "",
    approvalEvidence: "",
    resourceRequirements: {},
    durationPeriods: 1,
    earliestPeriod: 1,
    deadlinePeriod: "",
    procurementLeadPeriods: 0
  };
}

function emptyOption(id: string, scenarioIds: string[]): OptionDraft {
  return {
    id,
    label: "",
    feasible: true,
    blockers: "",
    fixedCost: 0,
    risk: 50,
    evidenceStrength: 50,
    reversibility: 50,
    outcomes: Object.fromEntries(scenarioIds.map((scenarioId) => [scenarioId, 50]))
  };
}

function parseTaskRows(value: string): { tasks: TaskDraft[]; issues: string[] } {
  const rows = value.split(/\r?\n/).map((row) => row.trim()).filter(Boolean);
  const issues: string[] = [];
  const tasks = rows.map((row, index) => {
    const fields = row.split("|").map((field) => field.trim());
    if (fields.length < 6) issues.push(`Row ${index + 1} needs label, workstream, owner, hours, deliverable, and evidence.`);
    const hours = Number(fields[3]);
    if (!Number.isFinite(hours) || hours <= 0) issues.push(`Row ${index + 1} needs positive numeric hours.`);
    return {
      ...emptyTask(index),
      label: fields[0] ?? "",
      workstream: fields[1] ?? "",
      owner: fields[2] ?? "",
      estimatedHours: Number.isFinite(hours) && hours > 0 ? hours : 1,
      deliverable: fields[4] ?? "",
      completionEvidence: fields[5] ?? "",
      dependencies: fields.slice(6).join(", ")
    };
  });
  if (rows.length > 0 && rows.length < 10) issues.push("Paste at least ten rows so the project reaches the minimum atomic decomposition.");
  return { tasks, issues };
}

function initialDraft(world?: PlanningWorld): ProjectDraft {
  const caseId = world?.case.id ?? "project";
  return {
    corpusId: `${caseId}:authored-project`,
    projectId: `${caseId}:project-1`,
    title: world?.case.userGoal ?? "",
    outcome: world?.outcome?.targetOutcome ?? "",
    currentState: world?.currentReality?.baselineState ?? "",
    successCriteria: world?.outcome?.successCriteria?.join("\n") ?? "",
    nonGoals: "",
    assumptions: world?.currentReality?.unknowns?.join("\n") ?? "",
    sourceArtifacts: "",
    lifeGoalEnabled: false,
    horizonYears: 10,
    values: "",
    antiGoals: "",
    desiredConditions: "",
    protectedConditions: "",
    identityTraits: "",
    supportingConditions: "",
    affectedPeople: "",
    lifeSeasons: "",
    persistentTensions: "",
    monthlyReviewTaskIds: "",
    quarterlyReviewTaskIds: "",
    annualReviewTaskIds: "",
    replanTriggers: "",
    scenarios: [{ id: "base", label: "Expected operating conditions", weight: 1 }],
    decisions: [{
      id: "approach",
      question: "",
      options: [emptyOption("option-a", ["base"]), emptyOption("option-b", ["base"])]
    }],
    access: [],
    scheduleEnabled: false,
    periods: 12,
    periodLabel: "week",
    periodsPerYear: 52,
    schedulingDirection: "forward",
    resources: [{ id: "operator", label: "Primary operator capacity", capacityPerPeriod: 1, capacityByPeriod: "" }],
    tasks: Array.from({ length: 10 }, (_, index) => emptyTask(index)),
    decisionMode: "max_expected_utility",
    weights: { outcome: 50, cost: 10, time: 10, risk: 15, evidence: 10, reversibility: 5, sustainability: 0 },
    costScale: "",
    timeScaleHours: "",
    recurringTimeScaleHours: "",
    maxTotalCost: "",
    maxCriticalPathHours: "",
    maxAnnualRecurringHours: "",
    maxRouteRisk: "",
    routeSearchStrategy: "exhaustive",
    maxRouteCombinations: 4_096,
    beamWidth: 250,
    constraintMaxNodes: 25_000
  };
}

function readiness(draft: ProjectDraft): string[] {
  const issues: string[] = [];
  if (!identifier(draft.corpusId)) issues.push("Corpus ID must use letters, numbers, dots, colons, underscores, or hyphens.");
  if (!identifier(draft.projectId)) issues.push("Project ID must use letters, numbers, dots, colons, underscores, or hyphens.");
  if (!draft.title.trim()) issues.push("Name the project.");
  if (!draft.outcome.trim()) issues.push("Describe the observable outcome.");
  if (!draft.currentState.trim()) issues.push("Describe the current state.");
  if (!list(draft.successCriteria).length) issues.push("Add at least one success criterion.");
  if (!draft.scenarios.length || draft.scenarios.every((scenario) => scenario.weight <= 0)) issues.push("Add at least one scenario with positive decision weight.");
  if (new Set(draft.scenarios.map((scenario) => scenario.id)).size !== draft.scenarios.length || draft.scenarios.some((scenario) => !identifier(scenario.id) || !scenario.label.trim() || !Number.isFinite(scenario.weight) || scenario.weight < 0)) issues.push("Give every scenario a unique valid ID, label, and non-negative weight.");
  if (!draft.decisions.length) issues.push("Add at least one decision.");
  if (new Set(draft.decisions.map((decision) => decision.id)).size !== draft.decisions.length || draft.decisions.some((decision) => !identifier(decision.id) || !decision.question.trim())) issues.push("Give every decision a unique valid ID and a concrete question.");
  for (const decision of draft.decisions) {
    if (decision.options.length < 2) issues.push(`Decision ${decision.id || "without an ID"} needs at least two options.`);
    if (new Set(decision.options.map((option) => option.id)).size !== decision.options.length || decision.options.some((option) => !identifier(option.id) || !option.label.trim())) issues.push(`Give every option in ${decision.id || "the decision"} a unique valid ID and label.`);
    if (decision.options.some((option) => !Number.isFinite(option.fixedCost) || option.fixedCost < 0)) issues.push(`Keep every fixed cost in ${decision.id || "the decision"} at or above zero.`);
    if (decision.options.some((option) => [option.risk, option.evidenceStrength, option.reversibility, ...Object.values(option.outcomes)].some((value) => !Number.isFinite(value) || value < 0 || value > 100))) issues.push(`Keep all option scores in ${decision.id || "the decision"} between 0 and 100.`);
    if (decision.options.some((option) => !option.feasible && !list(option.blockers).length)) issues.push(`Explain why each known-infeasible option in ${decision.id || "the decision"} is blocked.`);
  }
  if (new Set(draft.access.map((item) => item.id)).size !== draft.access.length || draft.access.some((item) => !identifier(item.id) || !item.label.trim() || !item.owner.trim())) issues.push("Give every access requirement a unique valid ID, label, and owner.");
  const resourceIds = new Set(draft.resources.map((item) => item.id));
  if (draft.scheduleEnabled) {
    if (!draft.resources.length) issues.push("Add at least one named capacity pool for hard scheduling.");
    if (resourceIds.size !== draft.resources.length || draft.resources.some((item) => !identifier(item.id) || !item.label.trim() || !Number.isFinite(item.capacityPerPeriod) || item.capacityPerPeriod <= 0)) issues.push("Give every capacity pool a unique valid ID, label, and positive per-period capacity.");
    for (const resource of draft.resources) {
      const calendar = capacityCalendar(resource.capacityByPeriod);
      if (calendar.issues.length || Object.keys(calendar.values).some((period) => Number(period) > draft.periods)) issues.push(`Fix the capacity calendar for ${resource.id || "the unnamed resource"}; every period must be inside the project horizon.`);
    }
    if (!Number.isInteger(draft.periods) || draft.periods < 1 || draft.periods > 10_400 || !draft.periodLabel.trim()) issues.push("Use a one-to-10,400-period schedule horizon with a named period unit.");
  }
  const taskIds = new Set(draft.tasks.map((task) => task.id));
  if (taskIds.size !== draft.tasks.length || draft.tasks.some((task) => !identifier(task.id))) issues.push("Give every task a unique valid ID.");
  if (draft.tasks.filter((task) => task.kind === "atomic").length < 10) issues.push("Decompose the project into at least ten atomic tasks.");
  if (draft.tasks.some((task) => !task.label.trim() || !task.workstream.trim() || !task.owner.trim())) issues.push("Every task needs a label, workstream, and owner.");
  if (draft.tasks.some((task) => task.kind === "atomic" && (task.estimatedHours <= 0 || !task.deliverable.trim() || !list(task.completionEvidence).length))) issues.push("Every atomic task needs positive hours, one deliverable, and completion evidence.");
  if (draft.tasks.some((task) => !Number.isFinite(task.taskExpense) || task.taskExpense < 0)) issues.push("Every task expense must be a non-negative number.");
  if (draft.scheduleEnabled && draft.tasks.some((task) => task.kind === "atomic" && (
    !Number.isInteger(task.durationPeriods) || task.durationPeriods < 1 ||
    !Number.isInteger(task.earliestPeriod) || task.earliestPeriod < 1 ||
    !Number.isInteger(task.procurementLeadPeriods) || task.procurementLeadPeriods < 0 ||
    task.earliestPeriod + task.procurementLeadPeriods > draft.periods ||
    (task.deadlinePeriod.trim() && (!Number.isInteger(Number(task.deadlinePeriod)) || Number(task.deadlinePeriod) < task.earliestPeriod + task.procurementLeadPeriods + task.durationPeriods - 1 || Number(task.deadlinePeriod) > draft.periods)) ||
    Object.entries(task.resourceRequirements).filter(([, amount]) => amount > 0).length === 0 ||
    Object.entries(task.resourceRequirements).some(([id, amount]) => !resourceIds.has(id) || !Number.isFinite(amount) || amount < 0)
  ))) issues.push("Every scheduled atomic task needs a named positive resource requirement and valid duration, lead, earliest, and optional deadline periods.");
  const taskById = new Map(draft.tasks.map((task) => [task.id, task]));
  const decisionById = new Map(draft.decisions.map((decision) => [decision.id, decision]));
  const accessIds = new Set(draft.access.map((item) => item.id));
  if (draft.tasks.some((task) => task.parentId && !taskIds.has(task.parentId))) issues.push("Every parent task reference must point to a declared task.");
  if (draft.tasks.some((task) => task.parentId && taskById.get(task.parentId)?.kind !== "summary")) issues.push("A parent reference must point to a summary task.");
  if (draft.tasks.some((task) => task.kind === "summary" && !draft.tasks.some((candidate) => candidate.parentId === task.id))) issues.push("Every summary task needs at least one child.");
  if (draft.tasks.some((task) => list(task.dependencies).some((dependency) => taskById.get(dependency)?.kind !== "atomic"))) issues.push("Every dependency must point to a declared atomic task.");
  if (draft.tasks.some((task) => alternativeGroups(task.dependencyGroups).some((group) => group.length < 2 || group.some((dependency) => taskById.get(dependency)?.kind !== "atomic")))) issues.push("Every alternative prerequisite group needs at least two declared atomic task IDs.");
  if (draft.tasks.some((task) => task.accessRequirementIds.some((id) => !accessIds.has(id)))) issues.push("Every task access reference must point to a declared requirement.");
  if (draft.access.some((item) => item.acquisitionTaskId && taskById.get(item.acquisitionTaskId)?.kind !== "atomic")) issues.push("Every access-acquisition reference must point to an atomic task.");
  for (const task of draft.tasks) {
    const ancestors = new Set<string>();
    let parentId = task.parentId;
    while (parentId) {
      if (parentId === task.id || ancestors.has(parentId)) {
        issues.push("Task parents must not contain a hierarchy cycle.");
        break;
      }
      ancestors.add(parentId);
      parentId = taskById.get(parentId)?.parentId ?? "";
    }
  }
  if (draft.tasks.some((task) => Boolean(task.activeDecisionId) !== Boolean(task.activeOptionId))) issues.push("Every route condition needs both a decision and an option.");
  if (draft.tasks.some((task) => task.activeDecisionId && !decisionById.get(task.activeDecisionId)?.options.some((option) => option.id === task.activeOptionId))) issues.push("Every route condition must reference a declared decision option.");
  if (draft.tasks.some((task) => task.approvalRequired && (!task.approvalApprover.trim() || !task.approvalCriterion.trim() || !list(task.approvalEvidence).length))) issues.push("Every enabled approval gate needs an approver, criterion, and required evidence.");
  const recurringTasks = draft.tasks.filter((task) => task.kind === "atomic" && task.executionPattern === "recurring");
  if (recurringTasks.length && !draft.scheduleEnabled) issues.push("Enable the hard resource schedule so recurring work can be expanded into real capacity windows.");
  if (recurringTasks.length && (!Number.isInteger(draft.periodsPerYear) || draft.periodsPerYear < 1 || draft.periodsPerYear > 366)) issues.push("Recurring schedules need one to 366 named periods per year.");
  for (const task of recurringTasks) {
    const windows = seasonalWindows(task.seasonalWindows);
    const cycles = missedCycles(task.missedCycles);
    if (!Number.isInteger(task.occurrencesPerYear) || task.occurrencesPerYear < 1 || task.occurrencesPerYear > 366 || !Number.isInteger(task.startsInYear) || task.startsInYear < 1 || (task.endsInYear.trim() && (!Number.isInteger(Number(task.endsInYear)) || Number(task.endsInYear) < task.startsInYear))) issues.push(`Recurring task ${task.id} needs valid annual frequency and start/end years.`);
    if (!task.lifecycleRationale.trim() || (task.lifecycleStatus === "superseded" && !task.supersededByTaskId) || (task.lifecycleStatus !== "superseded" && task.supersededByTaskId)) issues.push(`Recurring task ${task.id} needs a coherent lifecycle state and rationale.`);
    if (task.supersededByTaskId && taskById.get(task.supersededByTaskId)?.executionPattern !== "recurring") issues.push(`Recurring task ${task.id} must name another recurring task as its replacement.`);
    if (!list(task.recurrenceReviewEvidence).length || !list(task.continueWhen).length || !list(task.pauseWhen).length || !list(task.stopWhen).length || !Number.isInteger(task.reviewEveryOccurrences) || task.reviewEveryOccurrences < 1) issues.push(`Recurring task ${task.id} needs review evidence and explicit continue, pause, and stop rules.`);
    if (windows.issues.length || (windows.values.length > 0 && windows.values.reduce((sum, window) => sum + window.occurrences, 0) !== task.occurrencesPerYear) || windows.values.some((window) => window.endsInPeriod > draft.periodsPerYear)) issues.push(`Fix the seasonal occurrence windows for recurring task ${task.id}.`);
    if (cycles.issues.length || cycles.values.some((cycle) => cycle.occurrence > task.occurrencesPerYear || cycle.year < task.startsInYear || (task.endsInYear.trim() && cycle.year > Number(task.endsInYear)))) issues.push(`Fix the observed cycle evidence for recurring task ${task.id}.`);
    const rollingValues = [task.rollingPeriods, task.rollingMaxOccurrences, task.rollingMaxHours];
    if (rollingValues.some((value) => value.trim()) && (!task.rollingPeriods.trim() || !task.rollingMaxOccurrences.trim() || !Number.isInteger(Number(task.rollingPeriods)) || Number(task.rollingPeriods) < 1 || !Number.isInteger(Number(task.rollingMaxOccurrences)) || Number(task.rollingMaxOccurrences) < 1 || (task.rollingMaxHours.trim() && (!Number.isFinite(Number(task.rollingMaxHours)) || Number(task.rollingMaxHours) <= 0)))) issues.push(`Recurring task ${task.id} has an incomplete rolling capacity limit.`);
    const endYear = task.endsInYear.trim() ? Number(task.endsInYear) : draft.lifeGoalEnabled ? draft.horizonYears : task.startsInYear;
    if (draft.scheduleEnabled && endYear * draft.periodsPerYear > draft.periods) issues.push(`The schedule horizon does not contain every occurrence year for recurring task ${task.id}.`);
  }
  const taskLifeLinks = draft.tasks.flatMap((task) => [...list(task.lifeConditionIds), ...list(task.identityTraitIds), ...list(task.supportingConditionIds), ...list(task.affectedPersonIds)]);
  if (!draft.lifeGoalEnabled && taskLifeLinks.length) issues.push("Enable the long-horizon life architecture or remove its task links.");
  if (draft.lifeGoalEnabled) {
    const parsed = parseLifeProfile(draft);
    const profile = parsed.value;
    issues.push(...parsed.issues);
    if (!Number.isInteger(profile.horizonYears) || profile.horizonYears < 1 || profile.horizonYears > 20) issues.push("The life-goal horizon must be one to twenty years.");
    if (profile.values.length < 3) issues.push("Choose at least three values for the life direction.");
    if (profile.antiGoals.length < 1) issues.push("Name at least one anti-goal that this direction must avoid.");
    if (profile.desiredConditions.length < 3 || profile.protectedConditions.length < 2 || profile.identityTraits.length < 3 || profile.supportingConditions.length < 5 || profile.persistentTensions.length < 2) issues.push("A life architecture needs at least three desired conditions, two protected floors, three chosen practices, five supports, and two persistent tensions.");
    const collections = [profile.desiredConditions, profile.protectedConditions, profile.identityTraits, profile.supportingConditions, profile.affectedPeople, profile.lifeSeasons, profile.persistentTensions];
    if (collections.some((items) => items.some((item) => !identifier(item.id)) || new Set(items.map((item) => item.id)).size !== items.length)) issues.push("Every life-architecture record needs a unique valid ID within its section.");
    if (profile.desiredConditions.some((condition) => !condition.label || !condition.domain || !Number.isInteger(condition.targetYear) || condition.targetYear < 1 || condition.targetYear > profile.horizonYears || !condition.currentEvidence.length || !condition.desiredEvidence.length)) issues.push("Every desired condition needs a label, domain, target year, current evidence, and desired evidence.");
    if (profile.protectedConditions.some((condition) => !condition.label || !condition.failureSignal || !condition.responseTaskIds.length || condition.responseTaskIds.some((id) => taskById.get(id)?.kind !== "atomic"))) issues.push("Every protected floor needs a failure signal and one or more atomic response tasks.");
    if (profile.identityTraits.some((trait) => !trait.label || !trait.rationale || !trait.choiceEvidence || trait.behavioralEvidence.length < 2 || !trait.contradictionSignals.length || !trait.practiceTaskIds.length || trait.practiceTaskIds.some((id) => taskById.get(id)?.executionPattern !== "recurring"))) issues.push("Every chosen character practice needs explicit choice evidence, two behavioral signals, contradiction signals, and recurring practice tasks.");
    const supportKinds = ["environmental", "relational", "financial", "health", "skill", "system", "external"];
    const supportStates = ["established", "developing", "absent", "unknown"];
    if (profile.supportingConditions.some((support) => !support.label || !supportKinds.includes(support.kind) || !supportStates.includes(support.status) || !support.indicators.length || !support.maintenanceTaskIds.length || [...support.acquisitionTaskIds, ...support.maintenanceTaskIds].some((id) => taskById.get(id)?.kind !== "atomic") || (["absent", "unknown"].includes(support.status) && !support.acquisitionTaskIds.length))) issues.push("Every support needs a valid kind/status, indicators, maintenance work, and acquisition work when absent or unknown.");
    const consentStates = ["not_required", "not_requested", "requested", "granted", "declined", "withdrawn"];
    if (profile.affectedPeople.some((person) => !person.nameOrRole || !consentStates.includes(person.consentStatus) || !person.affectedAreas.length || !person.reviewTrigger || (person.consentStatus === "granted" && !person.consentEvidence.length) || person.obligationTaskIds.some((id) => taskById.get(id)?.kind !== "atomic"))) issues.push("Affected-person records need a valid consent state, affected area, review trigger, evidence for granted consent, and atomic obligations.");
    if (profile.lifeSeasons.some((season) => !season.label || !Number.isInteger(season.startsInYear) || !Number.isInteger(season.endsInYear) || season.startsInYear < 1 || season.endsInYear < season.startsInYear || season.endsInYear > profile.horizonYears || !season.conditions.length || !season.transitionTriggers.length || Object.keys(season.resourceCapacityMultipliers).some((id) => !resourceIds.has(id)) || season.cadenceOverrides.some((override) => taskById.get(override.taskId)?.executionPattern !== "recurring"))) issues.push("Every life season needs valid years, conditions, transition triggers, and declared resource/task overrides.");
    if (profile.persistentTensions.some((tension) => !tension.label || tension.between.some((side) => !side) || !tension.resolutionRule || taskById.get(tension.reviewTaskId)?.executionPattern !== "recurring")) issues.push("Every persistent tension needs two sides, a resolution rule, and a recurring review task.");
    const desiredIds = new Set(profile.desiredConditions.map((item) => item.id));
    const traitIds = new Set(profile.identityTraits.map((item) => item.id));
    const supportIds = new Set(profile.supportingConditions.map((item) => item.id));
    const personIds = new Set(profile.affectedPeople.map((item) => item.id));
    if (draft.tasks.some((task) => list(task.lifeConditionIds).some((id) => !desiredIds.has(id)) || list(task.identityTraitIds).some((id) => !traitIds.has(id)) || list(task.supportingConditionIds).some((id) => !supportIds.has(id)) || list(task.affectedPersonIds).some((id) => !personIds.has(id)))) issues.push("Every task life-architecture link must reference a declared condition, practice, support, or affected person.");
    const reviewGroups = [[profile.reviewSystem.monthlyTaskIds, 12], [profile.reviewSystem.quarterlyTaskIds, 4], [profile.reviewSystem.annualTaskIds, 1]] as const;
    if (reviewGroups.some(([ids, minimum]) => !ids.length || ids.some((id) => taskById.get(id)?.executionPattern !== "recurring" || (taskById.get(id)?.occurrencesPerYear ?? 0) < minimum)) || profile.reviewSystem.replanTriggers.length < 3) issues.push("Life review tasks must be recurring at monthly, quarterly, and annual minimum frequencies, with at least three replan triggers.");
  }
  if (Object.values(draft.weights).some((weight) => !Number.isFinite(weight) || weight < 0) || Object.values(draft.weights).every((weight) => weight === 0)) issues.push("Decision weights must be non-negative and at least one must be positive.");
  if ([draft.costScale, draft.timeScaleHours, draft.recurringTimeScaleHours].some((value) => value.trim() && (!Number.isFinite(Number(value)) || Number(value) <= 0))) issues.push("Decision scales must be positive numbers or remain blank for an explicit generated baseline.");
  if (draft.weights.sustainability > 0 && !draft.recurringTimeScaleHours.trim()) issues.push("A positive sustainability weight needs a peak recurring-hours scale.");
  if ([draft.maxTotalCost, draft.maxCriticalPathHours, draft.maxAnnualRecurringHours, draft.maxRouteRisk].some((value) => value.trim() && (!Number.isFinite(Number(value)) || Number(value) < 0))) issues.push("Every hard limit must be a non-negative number or remain blank.");
  if (draft.maxRouteRisk.trim() && Number(draft.maxRouteRisk) > 100) issues.push("Maximum route risk cannot exceed 100.");
  if (!Number.isInteger(draft.maxRouteCombinations) || draft.maxRouteCombinations < 1 || draft.maxRouteCombinations > 100_000) issues.push("Route evaluation budget must be an integer from 1 to 100,000.");
  if (draft.routeSearchStrategy === "constraint_pruned" && (!Number.isInteger(draft.constraintMaxNodes) || draft.constraintMaxNodes < 1 || draft.constraintMaxNodes > 1_000_000)) issues.push("Constraint-pruned search needs an integer node budget from 1 to 1,000,000.");
  if (draft.routeSearchStrategy === "deterministic_beam" && (!Number.isInteger(draft.beamWidth) || draft.beamWidth < 2 || draft.beamWidth > 5_000 || draft.beamWidth > draft.maxRouteCombinations)) issues.push("Bounded beam width must be an integer from 2 to 5,000 and cannot exceed the route evaluation budget.");
  return [...new Set(issues)];
}

function compile(draft: ProjectDraft): AuthoredProjectCorpus {
  const limits: Record<string, number> = {};
  if (draft.maxTotalCost.trim()) limits.maxTotalCost = Number(draft.maxTotalCost);
  if (draft.maxCriticalPathHours.trim()) limits.maxCriticalPathHours = Number(draft.maxCriticalPathHours);
  if (draft.maxAnnualRecurringHours.trim()) limits.maxAnnualRecurringHours = Number(draft.maxAnnualRecurringHours);
  if (draft.maxRouteRisk.trim()) limits.maxRouteRisk = Number(draft.maxRouteRisk);
  const hasRecurringWork = draft.tasks.some((task) => task.kind === "atomic" && task.executionPattern === "recurring");
  const lifeGoalProfile = draft.lifeGoalEnabled ? parseLifeProfile(draft).value : undefined;
  return {
    contractVersion: "1.0",
    corpusId: draft.corpusId,
    projects: [{
      contractVersion: "1.0",
      projectId: draft.projectId,
      title: draft.title.trim(),
      outcome: draft.outcome.trim(),
      currentState: draft.currentState.trim(),
      successCriteria: list(draft.successCriteria),
      nonGoals: list(draft.nonGoals),
      assumptions: list(draft.assumptions),
      sourceArtifacts: list(draft.sourceArtifacts),
      ...(draft.scheduleEnabled ? { executionModel: {
        periods: draft.periods,
        periodLabel: draft.periodLabel.trim(),
        ...(hasRecurringWork ? { periodsPerYear: draft.periodsPerYear } : {}),
        schedulingDirection: draft.schedulingDirection,
        resources: draft.resources.map((resource) => ({
          id: resource.id,
          label: resource.label.trim(),
          capacityPerPeriod: resource.capacityPerPeriod,
          capacityByPeriod: capacityCalendar(resource.capacityByPeriod).values
        }))
      } } : {}),
      ...(lifeGoalProfile ? { lifeGoalProfile } : {}),
      scenarios: draft.scenarios.map((scenario) => ({ ...scenario, label: scenario.label.trim() })),
      decisions: draft.decisions.map((decision) => ({
        id: decision.id,
        question: decision.question.trim(),
        options: decision.options.map((option) => ({
          id: option.id,
          label: option.label.trim(),
          feasible: option.feasible,
          blockers: list(option.blockers),
          fixedCost: option.fixedCost,
          outcomeByScenario: Object.fromEntries(draft.scenarios.map((scenario) => [scenario.id, option.outcomes[scenario.id] ?? 50])),
          risk: option.risk,
          evidenceStrength: option.evidenceStrength,
          reversibility: option.reversibility
        }))
      })),
      accessRequirements: draft.access.map((item) => ({
        id: item.id,
        label: item.label.trim(),
        owner: item.owner.trim(),
        status: item.status,
        ...(item.acquisitionTaskId ? { acquisitionTaskId: item.acquisitionTaskId } : {})
      })),
      tasks: draft.tasks.map((task) => ({
        id: task.id,
        ...(task.parentId ? { parentId: task.parentId } : {}),
        label: task.label.trim(),
        kind: task.kind,
        workstream: task.workstream.trim(),
        owner: task.owner.trim(),
        executionPattern: task.kind === "atomic" ? task.executionPattern : "one_time",
        taskExpense: task.kind === "atomic" ? task.taskExpense : 0,
        dependencies: list(task.dependencies),
        dependencyGroups: alternativeGroups(task.dependencyGroups),
        activeWhen: task.activeDecisionId ? [{ decisionId: task.activeDecisionId, optionId: task.activeOptionId }] : [],
        accessRequirementIds: task.accessRequirementIds,
        lifeConditionIds: list(task.lifeConditionIds),
        identityTraitIds: list(task.identityTraitIds),
        supportingConditionIds: list(task.supportingConditionIds),
        affectedPersonIds: list(task.affectedPersonIds),
        completionEvidence: task.kind === "atomic" ? list(task.completionEvidence) : [],
        ...(task.kind === "atomic" ? {
          estimatedHours: task.estimatedHours,
          deliverable: task.deliverable.trim(),
          singleOutcome: true,
          independentlyCompletable: true,
          ...(task.executionPattern === "recurring" ? { cadence: {
            occurrencesPerYear: task.occurrencesPerYear,
            startsInYear: task.startsInYear,
            ...(task.endsInYear.trim() ? { endsInYear: Number(task.endsInYear) } : {}),
            reviewEvidence: list(task.recurrenceReviewEvidence),
            lifecycle: {
              status: task.lifecycleStatus,
              asOfYear: task.startsInYear,
              rationale: task.lifecycleRationale.trim(),
              ...(task.supersededByTaskId ? { supersededByTaskId: task.supersededByTaskId } : {})
            },
            seasonalWindows: seasonalWindows(task.seasonalWindows).values,
            ...(task.rollingPeriods.trim() ? { rollingLimit: {
              periods: Number(task.rollingPeriods),
              maxOccurrences: Number(task.rollingMaxOccurrences),
              ...(task.rollingMaxHours.trim() ? { maxHours: Number(task.rollingMaxHours) } : {})
            } } : {}),
            missedCycles: missedCycles(task.missedCycles).values,
            continuationRule: {
              reviewEveryOccurrences: task.reviewEveryOccurrences,
              continueWhen: list(task.continueWhen),
              pauseWhen: list(task.pauseWhen),
              stopWhen: list(task.stopWhen)
            }
          } } : {}),
          ...(draft.scheduleEnabled ? { schedule: {
            resourceRequirements: Object.fromEntries(Object.entries(task.resourceRequirements).filter(([, amount]) => amount > 0)),
            durationPeriods: task.durationPeriods,
            earliestPeriod: task.earliestPeriod,
            ...(task.deadlinePeriod.trim() ? { deadlinePeriod: Number(task.deadlinePeriod) } : {}),
            procurementLeadPeriods: task.procurementLeadPeriods
          } } : {})
        } : {}),
        ...(task.approvalRequired ? { approvalGate: { approver: task.approvalApprover.trim(), criterion: task.approvalCriterion.trim(), evidenceRequired: list(task.approvalEvidence) } } : {})
      })),
      decisionRule: {
        mode: draft.decisionMode,
        weights: draft.weights,
        costScale: draft.costScale.trim() ? Number(draft.costScale) : Math.max(1, (draft.decisions.flatMap((decision) => decision.options).reduce((sum, option) => sum + option.fixedCost, 0) + draft.tasks.reduce((sum, task) => sum + task.taskExpense, 0)) * 2 || 1_000),
        timeScaleHours: draft.timeScaleHours.trim() ? Number(draft.timeScaleHours) : Math.max(1, draft.tasks.reduce((sum, task) => sum + (task.kind === "atomic" ? task.estimatedHours : 0), 0)),
        ...(draft.recurringTimeScaleHours.trim() ? { recurringTimeScaleHours: Number(draft.recurringTimeScaleHours) } : {}),
        ...limits
      },
      ...(draft.routeSearchStrategy === "deterministic_beam"
        ? { routeSearch: { strategy: "deterministic_beam", beamWidth: draft.beamWidth } }
        : draft.routeSearchStrategy === "constraint_pruned"
          ? { routeSearch: { strategy: "constraint_pruned", maxExpandedNodes: draft.constraintMaxNodes } }
          : {}),
      atomicHourLimit: Math.max(8, ...draft.tasks.filter((task) => task.kind === "atomic").map((task) => task.estimatedHours)),
      minimumAtomicTasks: 10,
      maxRouteCombinations: draft.maxRouteCombinations,
      maxOccurrenceExpansions: 20_000
    }]
  };
}

function Lines({ id, label, value, onChange, hint }: { id: string; label: string; value: string; onChange: (value: string) => void; hint?: string }) {
  return <label htmlFor={id}>{label}<textarea id={id} rows={3} value={value} onChange={(event) => onChange(event.target.value)} />{hint && <small>{hint}</small>}</label>;
}

/** Structured project authoring for users who should not need to hand-write the project JSON contract. */
export function GuidedProjectAuthor({ world, onAnalyze, artifactTaskIntake }: { world?: PlanningWorld; onAnalyze: (corpus: AuthoredProjectCorpus) => Promise<void>; artifactTaskIntake?: ArtifactTaskIntake }) {
  const [draft, setDraft] = useState(() => initialDraft(world));
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<"outcome" | "routes" | "work" | "life" | "limits">("outcome");
  const [busy, setBusy] = useState(false);
  const [taskRows, setTaskRows] = useState("");
  const issues = useMemo(() => readiness(draft), [draft]);
  const parsedTaskRows = useMemo(() => parseTaskRows(taskRows), [taskRows]);
  const update = <K extends keyof ProjectDraft>(key: K, value: ProjectDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const updateDecision = (index: number, next: DecisionDraft) => update("decisions", draft.decisions.map((item, itemIndex) => itemIndex === index ? next : item));
  const updateTask = (index: number, next: TaskDraft) => update("tasks", draft.tasks.map((item, itemIndex) => itemIndex === index ? next : item));

  useEffect(() => {
    if (!artifactTaskIntake) return;
    const taskIds = artifactTaskIntake.tasks.map((candidate, index) => candidate.candidateId ?? `task-${String(index + 1).padStart(2, "0")}`);
    const selectedIds = new Set(taskIds);
    setDraft((current) => ({
      ...current,
      sourceArtifacts: [...list(current.sourceArtifacts), `${artifactTaskIntake.sourceLabel} · proposal ${artifactTaskIntake.proposalHash}`].join("\n"),
      tasks: artifactTaskIntake.tasks.map((candidate, index) => ({
        ...emptyTask(index),
        id: taskIds[index],
        label: candidate.label,
        workstream: candidate.workstream || "Unsectioned work",
        owner: candidate.owner,
        estimatedHours: candidate.defaultHours,
        dependencies: (candidate.dependencyCandidateIds ?? []).filter((id) => selectedIds.has(id)).join(", "),
        resourceRequirements: current.scheduleEnabled ? { [current.resources[0]?.id ?? "operator"]: 1 } : {}
      }))
    }));
    setOpen(true);
    setSection("work");
  }, [artifactTaskIntake]);

  function toggleSchedule(enabled: boolean) {
    const resourceId = draft.resources[0]?.id ?? "operator";
    setDraft((current) => ({
      ...current,
      scheduleEnabled: enabled,
      resources: current.resources.length ? current.resources : [{ id: resourceId, label: "Primary operator capacity", capacityPerPeriod: 1, capacityByPeriod: "" }],
      tasks: enabled ? current.tasks.map((task) => task.kind === "atomic" && Object.keys(task.resourceRequirements).length === 0
        ? { ...task, resourceRequirements: { [resourceId]: 1 } }
        : task) : current.tasks
    }));
  }

  function updateResource(index: number, next: ResourceDraft) {
    const priorId = draft.resources[index].id;
    setDraft((current) => ({
      ...current,
      resources: current.resources.map((item, itemIndex) => itemIndex === index ? next : item),
      tasks: priorId === next.id ? current.tasks : current.tasks.map((task) => {
        if (!(priorId in task.resourceRequirements)) return task;
        const requirements = { ...task.resourceRequirements, [next.id]: task.resourceRequirements[priorId] };
        delete requirements[priorId];
        return { ...task, resourceRequirements: requirements };
      })
    }));
  }

  function updateScenario(index: number, next: ScenarioDraft) {
    const previousId = draft.scenarios[index].id;
    setDraft((current) => ({
      ...current,
      scenarios: current.scenarios.map((item, itemIndex) => itemIndex === index ? next : item),
      decisions: previousId === next.id ? current.decisions : current.decisions.map((decision) => ({
        ...decision,
        options: decision.options.map((option) => {
          const outcomes = { ...option.outcomes, [next.id]: option.outcomes[previousId] ?? 50 };
          delete outcomes[previousId];
          return { ...option, outcomes };
        })
      }))
    }));
  }

  function addScenario() {
    const id = `scenario-${draft.scenarios.length + 1}`;
    setDraft((current) => ({
      ...current,
      scenarios: [...current.scenarios, { id, label: "", weight: 1 }],
      decisions: current.decisions.map((decision) => ({ ...decision, options: decision.options.map((option) => ({ ...option, outcomes: { ...option.outcomes, [id]: 50 } })) }))
    }));
  }

  function removeScenario(index: number) {
    if (draft.scenarios.length === 1) return;
    const id = draft.scenarios[index].id;
    setDraft((current) => ({
      ...current,
      scenarios: current.scenarios.filter((_, itemIndex) => itemIndex !== index),
      decisions: current.decisions.map((decision) => ({ ...decision, options: decision.options.map((option) => {
        const outcomes = { ...option.outcomes };
        delete outcomes[id];
        return { ...option, outcomes };
      }) }))
    }));
  }

  async function analyze() {
    if (issues.length) return;
    setBusy(true);
    try {
      await onAnalyze(compile(draft));
    } finally {
      setBusy(false);
    }
  }

  if (!open) return (
    <section className="guided-project guided-project--closed" aria-labelledby="guided-project-title">
      <div><p className="eyebrow">Primary authoring path</p><h2 id="guided-project-title">Build a project without writing JSON</h2><p>Define the outcome, alternatives, authority gates, and independently completable work in structured fields. The resulting contract remains fully inspectable before approval.</p></div>
      <button className="button button--primary" onClick={() => setOpen(true)}>Start structured authoring</button>
    </section>
  );

  return (
    <section className="guided-project" aria-labelledby="guided-project-title">
      <header><div><p className="eyebrow">Guided project model</p><h2 id="guided-project-title">Author the decision and execution tree</h2><p>{issues.length ? `${issues.length} readiness check${issues.length === 1 ? "" : "s"} remain.` : "The project is structurally ready for route analysis."}</p></div><button className="text-button" onClick={() => setOpen(false)}>Collapse authoring</button></header>
      <nav className="guided-project__steps" aria-label="Project authoring sections">
        {([['outcome', '1 · Outcome'], ['routes', '2 · Routes'], ['work', '3 · Work'], ['life', '4 · Life architecture'], ['limits', '5 · Review']] as const).map(([id, label]) => <button key={id} aria-current={section === id ? "step" : undefined} onClick={() => setSection(id)}>{label}</button>)}
      </nav>

      {section === "outcome" && <div className="guided-project__panel guided-project__outcome">
        <label htmlFor="guided-corpus-id">Corpus ID<input id="guided-corpus-id" value={draft.corpusId} onChange={(event) => update("corpusId", event.target.value)} /></label>
        <label htmlFor="guided-project-id">Project ID<input id="guided-project-id" value={draft.projectId} onChange={(event) => update("projectId", event.target.value)} /></label>
        <label htmlFor="guided-title">Project name<input id="guided-title" value={draft.title} onChange={(event) => update("title", event.target.value)} /></label>
        <label htmlFor="guided-outcome">Observable outcome<textarea id="guided-outcome" rows={3} value={draft.outcome} onChange={(event) => update("outcome", event.target.value)} /></label>
        <label htmlFor="guided-current-state">Current state<textarea id="guided-current-state" rows={3} value={draft.currentState} onChange={(event) => update("currentState", event.target.value)} /></label>
        <Lines id="guided-success" label="Success criteria" value={draft.successCriteria} onChange={(value) => update("successCriteria", value)} hint="One observable criterion per line." />
        <Lines id="guided-non-goals" label="Explicit non-goals" value={draft.nonGoals} onChange={(value) => update("nonGoals", value)} hint="One boundary per line." />
        <Lines id="guided-assumptions" label="Assumptions and unknowns" value={draft.assumptions} onChange={(value) => update("assumptions", value)} hint="These remain declared inputs, not facts." />
        <Lines id="guided-sources" label="Source artifacts or elicitation statements" value={draft.sourceArtifacts} onChange={(value) => update("sourceArtifacts", value)} hint="Use human-readable references; the browser never reads server paths." />
        <label className="check-row guided-life-toggle"><input type="checkbox" checked={draft.lifeGoalEnabled} onChange={(event) => update("lifeGoalEnabled", event.target.checked)} />Model this as a one-to-twenty-year life direction</label>
      </div>}

      {section === "routes" && <div className="guided-project__panel">
        <div className="guided-project__section-heading"><div><h3>Operating scenarios</h3><p>Weights express decision emphasis, never forecast probabilities.</p></div><button className="button button--quiet" onClick={addScenario}>Add scenario</button></div>
        <div className="guided-scenarios">{draft.scenarios.map((scenario, index) => <article key={`${scenario.id}-${index}`}>
          <label>Scenario ID<input value={scenario.id} onChange={(event) => updateScenario(index, { ...scenario, id: event.target.value })} /></label>
          <label>Label<input value={scenario.label} onChange={(event) => updateScenario(index, { ...scenario, label: event.target.value })} /></label>
          <label>Decision weight<input type="number" min="0" step="0.1" value={scenario.weight} onChange={(event) => updateScenario(index, { ...scenario, weight: Number(event.target.value) })} /></label>
          <button className="text-button" disabled={draft.scenarios.length === 1} onClick={() => removeScenario(index)}>Remove</button>
        </article>)}</div>

        <div className="guided-project__section-heading"><div><h3>Decisions and alternatives</h3><p>Each complete route selects one option from every decision.</p></div><button className="button button--quiet" onClick={() => update("decisions", [...draft.decisions, { id: `decision-${draft.decisions.length + 1}`, question: "", options: [emptyOption("option-a", draft.scenarios.map((item) => item.id)), emptyOption("option-b", draft.scenarios.map((item) => item.id))] }])}>Add decision</button></div>
        <div className="guided-decisions">{draft.decisions.map((decision, decisionIndex) => <article key={`${decision.id}-${decisionIndex}`}>
          <header><label>Decision ID<input value={decision.id} onChange={(event) => updateDecision(decisionIndex, { ...decision, id: event.target.value })} /></label><label>Decision question<input value={decision.question} onChange={(event) => updateDecision(decisionIndex, { ...decision, question: event.target.value })} /></label><button className="text-button" disabled={draft.decisions.length === 1} onClick={() => update("decisions", draft.decisions.filter((_, index) => index !== decisionIndex))}>Remove decision</button></header>
          <div className="guided-options">{decision.options.map((option, optionIndex) => <section key={`${option.id}-${optionIndex}`}>
            <div className="guided-options__identity"><label>Option ID<input value={option.id} onChange={(event) => updateDecision(decisionIndex, { ...decision, options: decision.options.map((item, index) => index === optionIndex ? { ...item, id: event.target.value } : item) })} /></label><label>Option label<input value={option.label} onChange={(event) => updateDecision(decisionIndex, { ...decision, options: decision.options.map((item, index) => index === optionIndex ? { ...item, label: event.target.value } : item) })} /></label></div>
            <div className="guided-options__scores">
              <label>Fixed cost<input type="number" min="0" value={option.fixedCost} onChange={(event) => updateDecision(decisionIndex, { ...decision, options: decision.options.map((item, index) => index === optionIndex ? { ...item, fixedCost: Number(event.target.value) } : item) })} /></label>
              <label>Risk / 100<input type="number" min="0" max="100" value={option.risk} onChange={(event) => updateDecision(decisionIndex, { ...decision, options: decision.options.map((item, index) => index === optionIndex ? { ...item, risk: Number(event.target.value) } : item) })} /></label>
              <label>Evidence / 100<input type="number" min="0" max="100" value={option.evidenceStrength} onChange={(event) => updateDecision(decisionIndex, { ...decision, options: decision.options.map((item, index) => index === optionIndex ? { ...item, evidenceStrength: Number(event.target.value) } : item) })} /></label>
              <label>Reversibility / 100<input type="number" min="0" max="100" value={option.reversibility} onChange={(event) => updateDecision(decisionIndex, { ...decision, options: decision.options.map((item, index) => index === optionIndex ? { ...item, reversibility: Number(event.target.value) } : item) })} /></label>
              {draft.scenarios.map((scenario) => <label key={scenario.id}>{scenario.label || scenario.id} outcome / 100<input type="number" min="0" max="100" value={option.outcomes[scenario.id] ?? 50} onChange={(event) => updateDecision(decisionIndex, { ...decision, options: decision.options.map((item, index) => index === optionIndex ? { ...item, outcomes: { ...item.outcomes, [scenario.id]: Number(event.target.value) } } : item) })} /></label>)}
            </div>
            <label className="check-row"><input type="checkbox" checked={!option.feasible} onChange={(event) => updateDecision(decisionIndex, { ...decision, options: decision.options.map((item, index) => index === optionIndex ? { ...item, feasible: !event.target.checked } : item) })} />Known infeasible</label>
            {!option.feasible && <Lines id={`guided-option-blockers-${decisionIndex}-${optionIndex}`} label="Known blockers" value={option.blockers} onChange={(value) => updateDecision(decisionIndex, { ...decision, options: decision.options.map((item, index) => index === optionIndex ? { ...item, blockers: value } : item) })} />}
            <button className="text-button" disabled={decision.options.length === 2} onClick={() => updateDecision(decisionIndex, { ...decision, options: decision.options.filter((_, index) => index !== optionIndex) })}>Remove option</button>
          </section>)}</div>
          <button className="button button--quiet" onClick={() => updateDecision(decisionIndex, { ...decision, options: [...decision.options, emptyOption(`option-${decision.options.length + 1}`, draft.scenarios.map((item) => item.id))] })}>Add option</button>
        </article>)}</div>
      </div>}

      {section === "work" && <div className="guided-project__panel">
        <section className="guided-resource-model">
          <div><h3>Hard resource schedule</h3><p>Prove that active work fits named people, equipment, or facility capacity. Period weights and resource units are constraints, not probabilities.</p></div>
          <label className="check-row"><input type="checkbox" checked={draft.scheduleEnabled} onChange={(event) => toggleSchedule(event.target.checked)} />Schedule every route against shared capacity</label>
          {draft.scheduleEnabled && <>
            <div className="guided-resource-model__horizon">
              <label>Planning periods<input type="number" min="1" max="10400" value={draft.periods} onChange={(event) => update("periods", Number(event.target.value))} /></label>
              <label>Period unit<input value={draft.periodLabel} onChange={(event) => update("periodLabel", event.target.value)} /></label>
              {draft.tasks.some((task) => task.executionPattern === "recurring") && <label>Periods per year<input type="number" min="1" max="366" value={draft.periodsPerYear} onChange={(event) => update("periodsPerYear", Number(event.target.value))} /></label>}
              <label>Scheduling direction<select value={draft.schedulingDirection} onChange={(event) => update("schedulingDirection", event.target.value as ProjectDraft["schedulingDirection"])}><option value="forward">Forward from earliest work</option><option value="backward">Backward from deadlines</option></select></label>
              <button className="button button--quiet" onClick={() => update("resources", [...draft.resources, { id: `resource-${draft.resources.length + 1}`, label: "", capacityPerPeriod: 1, capacityByPeriod: "" }])}>Add resource pool</button>
            </div>
            <div className="guided-resources">{draft.resources.map((resource, index) => <article key={`${resource.id}-${index}`}>
              <label>Resource ID<input value={resource.id} onChange={(event) => updateResource(index, { ...resource, id: event.target.value })} /></label>
              <label>Resource label<input value={resource.label} onChange={(event) => updateResource(index, { ...resource, label: event.target.value })} /></label>
              <label>Capacity each period<input type="number" min="0.01" step="0.01" value={resource.capacityPerPeriod} onChange={(event) => updateResource(index, { ...resource, capacityPerPeriod: Number(event.target.value) })} /></label>
              <label>Calendar overrides<input value={resource.capacityByPeriod} onChange={(event) => updateResource(index, { ...resource, capacityByPeriod: event.target.value })} placeholder="4:0, 5:0, 8:2" /><small>Use period:capacity; zero marks unavailable time.</small></label>
              <button className="text-button" disabled={draft.resources.length === 1} onClick={() => {
                const removedId = resource.id;
                update("resources", draft.resources.filter((_, resourceIndex) => resourceIndex !== index));
                update("tasks", draft.tasks.map((task) => ({ ...task, resourceRequirements: Object.fromEntries(Object.entries(task.resourceRequirements).filter(([id]) => id !== removedId)) })));
              }}>Remove resource</button>
            </article>)}</div>
          </>}
        </section>

        <div className="guided-project__section-heading"><div><h3>Access and authority</h3><p>Unavailable access and pending approval remain blockers, never ordinary checklist items.</p></div><button className="button button--quiet" onClick={() => update("access", [...draft.access, { id: `access-${draft.access.length + 1}`, label: "", owner: "", status: "pending", acquisitionTaskId: "" }])}>Add access requirement</button></div>
        <div className="guided-access">{draft.access.map((item, index) => <article key={`${item.id}-${index}`}>
          <label>Access ID<input value={item.id} onChange={(event) => update("access", draft.access.map((entry, entryIndex) => entryIndex === index ? { ...entry, id: event.target.value } : entry))} /></label>
          <label>Access needed<input value={item.label} onChange={(event) => update("access", draft.access.map((entry, entryIndex) => entryIndex === index ? { ...entry, label: event.target.value } : entry))} /></label>
          <label>Authority owner<input value={item.owner} onChange={(event) => update("access", draft.access.map((entry, entryIndex) => entryIndex === index ? { ...entry, owner: event.target.value } : entry))} /></label>
          <label>Status<select value={item.status} onChange={(event) => update("access", draft.access.map((entry, entryIndex) => entryIndex === index ? { ...entry, status: event.target.value as AccessDraft["status"] } : entry))}><option value="available">Available</option><option value="pending">Pending</option><option value="unavailable">Unavailable</option></select></label>
          <label>Acquisition task<select value={item.acquisitionTaskId} onChange={(event) => update("access", draft.access.map((entry, entryIndex) => entryIndex === index ? { ...entry, acquisitionTaskId: event.target.value } : entry))}><option value="">None declared</option>{draft.tasks.filter((task) => task.kind === "atomic").map((task) => <option key={task.id} value={task.id}>{task.id} · {task.label || "Unnamed task"}</option>)}</select></label>
          <button className="text-button" onClick={() => update("access", draft.access.filter((_, entryIndex) => entryIndex !== index))}>Remove</button>
        </article>)}</div>

        <div className="guided-project__section-heading"><div><h3>Work breakdown</h3><p>Atomic leaves require one output, bounded effort, and observable completion evidence.</p></div><button className="button button--quiet" onClick={() => {
          const task = emptyTask(draft.tasks.length);
          if (draft.scheduleEnabled) task.resourceRequirements = { [draft.resources[0]?.id ?? "operator"]: 1 };
          update("tasks", [...draft.tasks, task]);
        }}>Add task</button></div>
        <section className="guided-task-import" aria-labelledby="guided-task-import-title">
          <div><h4 id="guided-task-import-title">Fast task intake</h4><p>Paste one task per line using: label | workstream | owner | hours | deliverable | completion evidence | optional dependency IDs. Imported rows become the same editable cards below.</p></div>
          <label htmlFor="guided-task-rows">Task rows<textarea id="guided-task-rows" rows={5} value={taskRows} onChange={(event) => setTaskRows(event.target.value)} /></label>
          <div>
            <span>{parsedTaskRows.tasks.length} parsed row{parsedTaskRows.tasks.length === 1 ? "" : "s"}</span>
            {parsedTaskRows.issues.length > 0 && <ul>{parsedTaskRows.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>}
            <button className="button button--quiet" disabled={!parsedTaskRows.tasks.length || Boolean(parsedTaskRows.issues.length)} onClick={() => update("tasks", parsedTaskRows.tasks.map((task) => draft.scheduleEnabled ? { ...task, resourceRequirements: { [draft.resources[0]?.id ?? "operator"]: 1 } } : task))}>Use these task rows</button>
          </div>
        </section>
        <div className="guided-tasks">{draft.tasks.map((task, index) => <article key={`${task.id}-${index}`}>
          <header><span>{String(index + 1).padStart(2, "0")}</span><label>Task ID<input value={task.id} onChange={(event) => updateTask(index, { ...task, id: event.target.value })} /></label><label>Kind<select value={task.kind} onChange={(event) => updateTask(index, { ...task, kind: event.target.value as TaskDraft["kind"] })}><option value="atomic">Atomic</option><option value="summary">Summary</option></select></label><button className="text-button" onClick={() => update("tasks", draft.tasks.filter((_, taskIndex) => taskIndex !== index))}>Remove</button></header>
          <div className="guided-tasks__grid">
            <label>Task label<input value={task.label} onChange={(event) => updateTask(index, { ...task, label: event.target.value })} /></label>
            <label>Workstream<input value={task.workstream} onChange={(event) => updateTask(index, { ...task, workstream: event.target.value })} /></label>
            <label>Owner<input value={task.owner} onChange={(event) => updateTask(index, { ...task, owner: event.target.value })} /></label>
            <label>Parent summary<select value={task.parentId} onChange={(event) => updateTask(index, { ...task, parentId: event.target.value })}><option value="">Top level</option>{draft.tasks.filter((candidate, candidateIndex) => candidate.kind === "summary" && candidateIndex !== index).map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.id} · {candidate.label || "Unnamed summary"}</option>)}</select></label>
            {task.kind === "atomic" && <><label>Execution pattern<select value={task.executionPattern} onChange={(event) => updateTask(index, { ...task, executionPattern: event.target.value as TaskDraft["executionPattern"] })}><option value="one_time">One time</option><option value="milestone">Milestone</option><option value="recurring">Recurring practice</option></select></label><label>Focused hours<input type="number" min="0.1" step="0.1" value={task.estimatedHours} onChange={(event) => updateTask(index, { ...task, estimatedHours: Number(event.target.value) })} /></label><label>Task expense<input type="number" min="0" step="0.01" value={task.taskExpense} onChange={(event) => updateTask(index, { ...task, taskExpense: Number(event.target.value) })} /></label><label>One deliverable<input value={task.deliverable} onChange={(event) => updateTask(index, { ...task, deliverable: event.target.value })} /></label><Lines id={`guided-evidence-${index}`} label="Completion evidence" value={task.completionEvidence} onChange={(value) => updateTask(index, { ...task, completionEvidence: value })} hint="One proof item per line." /><label>Dependency task IDs<input aria-label="Dependency task IDs" value={task.dependencies} onChange={(event) => updateTask(index, { ...task, dependencies: event.target.value })} placeholder="task-01, task-02" /><small>Every listed task must complete.</small></label><Lines id={`guided-alternative-dependencies-${index}`} label="Alternative prerequisite groups" value={task.dependencyGroups} onChange={(value) => updateTask(index, { ...task, dependencyGroups: value })} hint="One group per line with two or more comma-separated atomic IDs. Exactly one must be active." /></>}
            <label>Active for decision<select value={task.activeDecisionId} onChange={(event) => updateTask(index, { ...task, activeDecisionId: event.target.value, activeOptionId: "" })}><option value="">Every route</option>{draft.decisions.map((decision) => <option key={decision.id} value={decision.id}>{decision.question || decision.id}</option>)}</select></label>
            {task.activeDecisionId && <label>Active for option<select value={task.activeOptionId} onChange={(event) => updateTask(index, { ...task, activeOptionId: event.target.value })}><option value="">Choose an option</option>{draft.decisions.find((decision) => decision.id === task.activeDecisionId)?.options.map((option) => <option key={option.id} value={option.id}>{option.label || option.id}</option>)}</select></label>}
            {draft.lifeGoalEnabled && <><label>Desired-condition IDs<input value={task.lifeConditionIds} onChange={(event) => updateTask(index, { ...task, lifeConditionIds: event.target.value })} /></label><label>Chosen-practice IDs<input value={task.identityTraitIds} onChange={(event) => updateTask(index, { ...task, identityTraitIds: event.target.value })} /></label><label>Supporting-condition IDs<input value={task.supportingConditionIds} onChange={(event) => updateTask(index, { ...task, supportingConditionIds: event.target.value })} /></label><label>Affected-person IDs<input value={task.affectedPersonIds} onChange={(event) => updateTask(index, { ...task, affectedPersonIds: event.target.value })} /></label></>}
          </div>
          {task.kind === "atomic" && task.executionPattern === "recurring" && <fieldset className="guided-recurring-task"><legend>Recurring lifecycle and continuation</legend><div>
            <label>Occurrences per year<input type="number" min="1" max="366" value={task.occurrencesPerYear} onChange={(event) => updateTask(index, { ...task, occurrencesPerYear: Number(event.target.value) })} /></label>
            <label>Starts in year<input type="number" min="1" max="20" value={task.startsInYear} onChange={(event) => updateTask(index, { ...task, startsInYear: Number(event.target.value) })} /></label>
            <label>Ends in year<input type="number" min="1" max="20" value={task.endsInYear} onChange={(event) => updateTask(index, { ...task, endsInYear: event.target.value })} /></label>
            <label>Lifecycle state<select value={task.lifecycleStatus} onChange={(event) => updateTask(index, { ...task, lifecycleStatus: event.target.value as LifecycleStatus, supersededByTaskId: event.target.value === "superseded" ? task.supersededByTaskId : "" })}>{(["proposed", "piloting", "active", "paused", "retired", "superseded"] as const).map((status) => <option key={status} value={status}>{status}</option>)}</select></label>
            <label>Lifecycle rationale<input value={task.lifecycleRationale} onChange={(event) => updateTask(index, { ...task, lifecycleRationale: event.target.value })} /></label>
            {task.lifecycleStatus === "superseded" && <label>Replacement recurring task<select value={task.supersededByTaskId} onChange={(event) => updateTask(index, { ...task, supersededByTaskId: event.target.value })}><option value="">Choose replacement</option>{draft.tasks.filter((candidate, candidateIndex) => candidateIndex !== index && candidate.kind === "atomic" && candidate.executionPattern === "recurring").map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.label || candidate.id}</option>)}</select></label>}
            <Lines id={`guided-recurrence-review-${index}`} label="Evidence reviewed for continuation" value={task.recurrenceReviewEvidence} onChange={(value) => updateTask(index, { ...task, recurrenceReviewEvidence: value })} />
            <label>Review every occurrences<input type="number" min="1" max="366" value={task.reviewEveryOccurrences} onChange={(event) => updateTask(index, { ...task, reviewEveryOccurrences: Number(event.target.value) })} /></label>
            <Lines id={`guided-continue-${index}`} label="Continue when" value={task.continueWhen} onChange={(value) => updateTask(index, { ...task, continueWhen: value })} />
            <Lines id={`guided-pause-${index}`} label="Pause when" value={task.pauseWhen} onChange={(value) => updateTask(index, { ...task, pauseWhen: value })} />
            <Lines id={`guided-stop-${index}`} label="Stop when" value={task.stopWhen} onChange={(value) => updateTask(index, { ...task, stopWhen: value })} />
          </div><div>
            <Lines id={`guided-seasonal-windows-${index}`} label="Seasonal occurrence windows" value={task.seasonalWindows} onChange={(value) => updateTask(index, { ...task, seasonalWindows: value })} hint="Optional: label | start period | end period | occurrences. Rows must total the annual frequency." />
            <Lines id={`guided-missed-cycles-${index}`} label="Observed cycle evidence" value={task.missedCycles} onChange={(value) => updateTask(index, { ...task, missedCycles: value })} hint="Optional: year | occurrence | completed, missed, or excused | evidence." />
            <label>Rolling window periods<input type="number" min="1" max="366" value={task.rollingPeriods} onChange={(event) => updateTask(index, { ...task, rollingPeriods: event.target.value })} /></label>
            <label>Maximum occurrences in window<input type="number" min="1" max="366" value={task.rollingMaxOccurrences} onChange={(event) => updateTask(index, { ...task, rollingMaxOccurrences: event.target.value })} /></label>
            <label>Maximum focused hours in window<input type="number" min="0.1" step="0.1" value={task.rollingMaxHours} onChange={(event) => updateTask(index, { ...task, rollingMaxHours: event.target.value })} /></label>
          </div></fieldset>}
          {task.kind === "atomic" && draft.scheduleEnabled && <fieldset className="guided-task-schedule"><legend>Hard schedule inputs</legend><div>
            <label>Duration periods<input type="number" min="1" max="520" value={task.durationPeriods} onChange={(event) => updateTask(index, { ...task, durationPeriods: Number(event.target.value) })} /></label>
            <label>Earliest period<input type="number" min="1" max={draft.periods} value={task.earliestPeriod} onChange={(event) => updateTask(index, { ...task, earliestPeriod: Number(event.target.value) })} /></label>
            <label>Deadline period<input type="number" min="1" max={draft.periods} value={task.deadlinePeriod} onChange={(event) => updateTask(index, { ...task, deadlinePeriod: event.target.value })} /></label>
            <label>Procurement lead periods<input type="number" min="0" max="520" value={task.procurementLeadPeriods} onChange={(event) => updateTask(index, { ...task, procurementLeadPeriods: Number(event.target.value) })} /></label>
          </div><div>{draft.resources.map((resource) => <label key={resource.id}>{resource.label || resource.id} units / period<input type="number" min="0" step="0.01" value={task.resourceRequirements[resource.id] ?? 0} onChange={(event) => updateTask(index, { ...task, resourceRequirements: { ...task.resourceRequirements, [resource.id]: Number(event.target.value) } })} /></label>)}</div></fieldset>}
          {draft.access.length > 0 && <fieldset><legend>Required access</legend>{draft.access.map((item) => <label className="check-row" key={item.id}><input type="checkbox" checked={task.accessRequirementIds.includes(item.id)} onChange={(event) => updateTask(index, { ...task, accessRequirementIds: event.target.checked ? [...task.accessRequirementIds, item.id] : task.accessRequirementIds.filter((id) => id !== item.id) })} />{item.label || item.id}</label>)}</fieldset>}
          {task.kind === "atomic" && <><label className="check-row"><input type="checkbox" checked={task.approvalRequired} onChange={(event) => updateTask(index, { ...task, approvalRequired: event.target.checked })} />Requires external approval</label>{task.approvalRequired && <div className="guided-tasks__approval"><label>Approver<input value={task.approvalApprover} onChange={(event) => updateTask(index, { ...task, approvalApprover: event.target.value })} /></label><label>Approval criterion<input value={task.approvalCriterion} onChange={(event) => updateTask(index, { ...task, approvalCriterion: event.target.value })} /></label><Lines id={`guided-approval-evidence-${index}`} label="Evidence required for approval" value={task.approvalEvidence} onChange={(value) => updateTask(index, { ...task, approvalEvidence: value })} /></div>}</>}
        </article>)}</div>
      </div>}

      {section === "life" && <div className="guided-project__panel guided-life-authoring">
        <div className="guided-project__section-heading"><div><h3>Long-horizon life architecture</h3><p>These are explicit conditions, chosen practices, consent records, and review policies. The system never infers a personality or assigns another person an obligation.</p></div><label className="check-row"><input type="checkbox" checked={draft.lifeGoalEnabled} onChange={(event) => update("lifeGoalEnabled", event.target.checked)} />Enable life architecture</label></div>
        {draft.lifeGoalEnabled ? <>
          <div className="guided-life-authoring__foundation">
            <label>Horizon years<input type="number" min="1" max="20" value={draft.horizonYears} onChange={(event) => update("horizonYears", Number(event.target.value))} /></label>
            <Lines id="guided-life-values" label="Chosen values" value={draft.values} onChange={(value) => update("values", value)} hint="At least three, one per line." />
            <Lines id="guided-life-anti-goals" label="Anti-goals" value={draft.antiGoals} onChange={(value) => update("antiGoals", value)} hint="Conditions, pressures, or identities this direction must avoid." />
          </div>
          <div className="guided-life-authoring__tables">
            <Lines id="guided-desired-conditions" label="Desired conditions" value={draft.desiredConditions} onChange={(value) => update("desiredConditions", value)} hint="At least 3. id | label | domain | target year | current evidence | desired evidence" />
            <Lines id="guided-protected-conditions" label="Protected floors" value={draft.protectedConditions} onChange={(value) => update("protectedConditions", value)} hint="At least 2. id | label | failure signal | response task IDs" />
            <Lines id="guided-identity-traits" label="Explicitly chosen practices and traits" value={draft.identityTraits} onChange={(value) => update("identityTraits", value)} hint="At least 3. id | label | rationale | recurring task IDs | choice evidence | two behavioral signals | contradiction signals" />
            <Lines id="guided-supporting-conditions" label="Supporting conditions" value={draft.supportingConditions} onChange={(value) => update("supportingConditions", value)} hint="At least 5. id | label | kind | status | acquisition task IDs | maintenance task IDs | indicators" />
            <Lines id="guided-affected-people" label="Affected people and consent" value={draft.affectedPeople} onChange={(value) => update("affectedPeople", value)} hint="Optional. id | name or role | consent state | affected areas | obligation task IDs | consent evidence | review trigger" />
            <Lines id="guided-life-seasons" label="Changing life seasons" value={draft.lifeSeasons} onChange={(value) => update("lifeSeasons", value)} hint="Optional. id | label | start year | end year | conditions | resource=multiplier | recurring-task=annual-count | transition triggers" />
            <Lines id="guided-persistent-tensions" label="Persistent tensions" value={draft.persistentTensions} onChange={(value) => update("persistentTensions", value)} hint="At least 2. id | label | first side | second side | resolution rule | recurring review task ID" />
          </div>
          <fieldset className="guided-life-authoring__review"><legend>Review and replan system</legend>
            <label>Monthly review task IDs<input value={draft.monthlyReviewTaskIds} onChange={(event) => update("monthlyReviewTaskIds", event.target.value)} /></label>
            <label>Quarterly review task IDs<input value={draft.quarterlyReviewTaskIds} onChange={(event) => update("quarterlyReviewTaskIds", event.target.value)} /></label>
            <label>Annual review task IDs<input value={draft.annualReviewTaskIds} onChange={(event) => update("annualReviewTaskIds", event.target.value)} /></label>
            <Lines id="guided-replan-triggers" label="Replan triggers" value={draft.replanTriggers} onChange={(value) => update("replanTriggers", value)} hint="At least three observable changes that invalidate the current direction." />
          </fieldset>
        </> : <p className="empty-state">Enable life architecture when the outcome spans changing conditions, identity practices, relationships, or recurring commitments over one to twenty years.</p>}
      </div>}

      {section === "limits" && <div className="guided-project__panel guided-project__review">
        <div><h3>Decision rule and hard limits</h3><p>Hard limits remove routes before utility ranking. Leave a limit blank when it is genuinely unknown.</p></div>
        <div className="guided-project__limits">
          <label>Decision rule<select value={draft.decisionMode} onChange={(event) => update("decisionMode", event.target.value as ProjectDraft["decisionMode"])}><option value="max_expected_utility">Maximum declared utility</option><option value="minimax_regret">Minimize maximum regret</option><option value="maximin">Maximize worst scenario</option></select></label>
          <label>Route search<select value={draft.routeSearchStrategy} onChange={(event) => update("routeSearchStrategy", event.target.value as ProjectDraft["routeSearchStrategy"])}><option value="exhaustive">Exhaustive or fail closed</option><option value="constraint_pruned">Exact constraint-pruned</option><option value="deterministic_beam">Bounded candidate beam</option></select><small>Constraint pruning skips only branches proven hard-infeasible; the beam finds candidates without a global guarantee.</small></label>
          <label>Route evaluation budget<input type="number" min="1" max="100000" value={draft.maxRouteCombinations} onChange={(event) => update("maxRouteCombinations", Number(event.target.value))} /></label>
          {draft.routeSearchStrategy === "constraint_pruned" && <label>Partial-search node budget<input type="number" min="1" max="1000000" value={draft.constraintMaxNodes} onChange={(event) => update("constraintMaxNodes", Number(event.target.value))} /><small>If this or the route evaluation budget ends first, analysis fails closed without a recommendation.</small></label>}
          {draft.routeSearchStrategy === "deterministic_beam" && <label>Candidate beam width<input type="number" min="2" max="5000" value={draft.beamWidth} onChange={(event) => update("beamWidth", Number(event.target.value))} /><small>Partial routes use a disclosed heuristic; final ranking recomputes the complete route model.</small></label>}
          {(Object.keys(draft.weights) as Array<keyof ProjectDraft["weights"]>).map((weight) => <label key={weight}>{weight} weight<input type="number" min="0" step="1" value={draft.weights[weight]} onChange={(event) => update("weights", { ...draft.weights, [weight]: Number(event.target.value) })} /></label>)}
          <label>Cost score reaches zero at<input type="number" min="0.01" step="0.01" value={draft.costScale} onChange={(event) => update("costScale", event.target.value)} /><small>Blank uses twice the currently declared route costs.</small></label>
          <label>Time score reaches zero at hours<input type="number" min="0.1" step="0.1" value={draft.timeScaleHours} onChange={(event) => update("timeScaleHours", event.target.value)} /><small>Blank uses the current atomic task total.</small></label>
          <label>Sustainability score reaches zero at annual hours<input type="number" min="0.1" step="0.1" value={draft.recurringTimeScaleHours} onChange={(event) => update("recurringTimeScaleHours", event.target.value)} /></label>
          <label>Maximum total cost<input type="number" min="0" value={draft.maxTotalCost} onChange={(event) => update("maxTotalCost", event.target.value)} /></label>
          <label>Maximum critical-path hours<input type="number" min="0" value={draft.maxCriticalPathHours} onChange={(event) => update("maxCriticalPathHours", event.target.value)} /></label>
          <label>Maximum annual recurring hours<input type="number" min="0" value={draft.maxAnnualRecurringHours} onChange={(event) => update("maxAnnualRecurringHours", event.target.value)} /></label>
          <label>Maximum route risk / 100<input type="number" min="0" max="100" value={draft.maxRouteRisk} onChange={(event) => update("maxRouteRisk", event.target.value)} /></label>
        </div>
        <section className={`guided-readiness${issues.length ? " guided-readiness--blocked" : ""}`} aria-live="polite">
          <div><p className="eyebrow">Analysis readiness</p><h3>{issues.length ? `${issues.length} checks need attention` : "Ready to enumerate routes"}</h3></div>
          {issues.length > 0 && <ul>{issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>}
          <button className="button button--primary" disabled={Boolean(issues.length) || busy} onClick={() => void analyze()}>{busy ? "Building route atlas…" : "Build and analyze project"}<span aria-hidden="true">→</span></button>
        </section>
      </div>}
    </section>
  );
}
