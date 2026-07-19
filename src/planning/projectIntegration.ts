import { CURRENT_SCHEMA_VERSION, type ActorSource, type PlanningWorld } from "../domain/schema.js";
import { hashJson } from "../domain/validation.js";
import {
  analyzeDecomposedProject,
  projectCorpusRequestSchema,
  type DecomposedProject,
  type DecomposedProjectAnalysis,
  type ProjectCorpusRequest
} from "./projectDecomposition.js";

const methodUsed = "bounded_exhaustive_project_route_analysis";

export type ProjectIntegrationPreview = {
  committed: false;
  caseId: string;
  projectId: string;
  baseVersionId: string;
  baseSnapshotHash: string;
  requestHash: string;
  projectSourceHash: string;
  previewHash: string;
  analysis: DecomposedProjectAnalysis;
  effects: {
    executableTasks: number;
    blockedTasks: number;
    decisionRecords: number;
    dependencyEdges: number;
    monitoringChecks: number;
    replacesPriorProjectLayer: boolean;
    policyContextChanged: boolean;
    invalidatedRouteAssessmentIds: string[];
    revalidationTaskIds: string[];
    changes: Array<{
      entityType: "task" | "decision" | "dependency" | "monitoring";
      addedIds: string[];
      updatedIds: string[];
      removedIds: string[];
      unchangedIds: string[];
    }>;
  };
};

type IntegrationOptions = {
  now?: Date;
};

function prefix(projectId: string): string {
  return `project:${projectId}:`;
}

function taskId(projectId: string, sourceTaskId: string): string {
  return `${prefix(projectId)}task:${sourceTaskId}`;
}

function unitPayloadRef(projectId: string, unit: IntegrationUnit): string {
  return `${prefix(projectId)}source-task:${unit.sourceId}:${hashJson({ task: unit.task, occurrence: unit.occurrence }).slice(0, 16)}`;
}

function decisionId(projectId: string, sourceDecisionId: string): string {
  return `${prefix(projectId)}decision:${sourceDecisionId}`;
}

function selectedProject(request: ProjectCorpusRequest, projectId: string): DecomposedProject {
  const project = request.projects.find((candidate) => candidate.projectId === projectId);
  if (!project) throw new Error(`project is not present in the corpus: ${projectId}`);
  return project;
}

function projectAnalysis(project: DecomposedProject): DecomposedProjectAnalysis {
  const analysis = analyzeDecomposedProject(project);
  if (analysis.status !== "completed" || !analysis.selectedRoute) {
    throw new Error(`project ${project.projectId} cannot be approved from ${analysis.status} analysis`);
  }
  return analysis;
}

type IntegrationUnit = {
  sourceId: string;
  unitId: string;
  label: string;
  task: DecomposedProject["tasks"][number];
  occurrence?: NonNullable<NonNullable<DecomposedProjectAnalysis["selectedRoute"]>["occurrenceSchedule"]>["occurrences"][number];
};

function integrationUnits(project: DecomposedProject, analysis: DecomposedProjectAnalysis): IntegrationUnit[] {
  const activeIds = new Set(analysis.selectedRoute!.activeAtomicTaskIds);
  const activeTasks = project.tasks.filter((task) => task.kind === "atomic" && activeIds.has(task.id));
  const occurrences = analysis.selectedRoute!.occurrenceSchedule?.occurrences.filter((occurrence) => occurrence.disposition === "planned") ?? [];
  return activeTasks.flatMap((task) => {
    const taskOccurrences = occurrences.filter((occurrence) => occurrence.taskId === task.id);
    if (task.executionPattern !== "recurring" || !analysis.selectedRoute!.occurrenceSchedule) return [{ sourceId: task.id, unitId: task.id, label: task.label, task }];
    return taskOccurrences.map((occurrence) => ({
      sourceId: task.id,
      unitId: occurrence.id,
      label: `${task.label} · year ${occurrence.year}, occurrence ${occurrence.occurrence}`,
      task,
      occurrence
    }));
  });
}

function integrationDependencyPairs(project: DecomposedProject, analysis: DecomposedProjectAnalysis, units: IntegrationUnit[]): Array<[IntegrationUnit, IntegrationUnit]> {
  const activeIds = new Set(analysis.selectedRoute!.activeAtomicTaskIds);
  const unitsBySource = new Map<string, IntegrationUnit[]>();
  for (const unit of units) unitsBySource.set(unit.sourceId, [...(unitsBySource.get(unit.sourceId) ?? []), unit]);
  for (const sourceUnits of unitsBySource.values()) sourceUnits.sort((left, right) => (left.occurrence?.deadlinePeriod ?? Number.MAX_SAFE_INTEGER) - (right.occurrence?.deadlinePeriod ?? Number.MAX_SAFE_INTEGER) || left.unitId.localeCompare(right.unitId));
  const sourceDependencies = (task: DecomposedProject["tasks"][number]) => [
    ...task.dependencies,
    ...task.dependencyGroups.flat().filter((dependency) => activeIds.has(dependency))
  ].filter((dependency, index, values) => values.indexOf(dependency) === index);
  const pairs: Array<[IntegrationUnit, IntegrationUnit]> = [];
  for (const unit of units) {
    const sameSource = unitsBySource.get(unit.sourceId) ?? [];
    const sameIndex = sameSource.findIndex((candidate) => candidate.unitId === unit.unitId);
    if (unit.occurrence && sameIndex > 0) pairs.push([sameSource[sameIndex - 1], unit]);
    for (const dependency of sourceDependencies(unit.task)) {
      const candidates = unitsBySource.get(dependency) ?? [];
      const eligible = unit.occurrence ? candidates.filter((candidate) => !candidate.occurrence || candidate.occurrence.deadlinePeriod <= unit.occurrence!.deadlinePeriod) : candidates;
      const selected = eligible.at(-1);
      if (selected) pairs.push([selected, unit]);
    }
  }
  const unique = new Map(pairs.map(([from, to]) => [`${from.unitId}\0${to.unitId}`, [from, to] as [IntegrationUnit, IntegrationUnit]]));
  return [...unique.values()];
}

type ProjectMonitoringDefinition = {
  kind: "tripwire" | "stop_loss";
  label: string;
  condition: string;
  unitIds: string[];
};

function projectMonitoringDefinitions(project: DecomposedProject, units: IntegrationUnit[]): ProjectMonitoringDefinition[] {
  const profile = project.lifeGoalProfile;
  if (!profile) return [];
  const unitIds = (sourceIds: string[]) => units.filter((unit) => sourceIds.includes(unit.sourceId)).map((unit) => unit.unitId);
  const definitions: ProjectMonitoringDefinition[] = [];
  for (const condition of profile.protectedConditions) definitions.push({ kind: "stop_loss", label: `Protected floor · ${condition.label}`, condition: condition.failureSignal, unitIds: unitIds(condition.responseTaskIds) });
  for (const trigger of profile.reviewSystem.replanTriggers) definitions.push({ kind: "tripwire", label: "Life-direction replan trigger", condition: trigger, unitIds: units.map((unit) => unit.unitId) });
  for (const person of profile.affectedPeople) definitions.push({ kind: "tripwire", label: `Consent review · ${person.nameOrRole}`, condition: person.reviewTrigger, unitIds: unitIds(person.obligationTaskIds) });
  for (const season of profile.lifeSeasons) for (const trigger of season.transitionTriggers) definitions.push({ kind: "tripwire", label: `Season transition · ${season.label}`, condition: trigger, unitIds: units.map((unit) => unit.unitId) });
  for (const task of project.tasks.filter((candidate) => candidate.executionPattern === "recurring" && candidate.cadence?.continuationRule)) {
    for (const condition of task.cadence!.continuationRule!.pauseWhen) definitions.push({ kind: "tripwire", label: `Pause review · ${task.label}`, condition, unitIds: unitIds([task.id]) });
    for (const condition of task.cadence!.continuationRule!.stopWhen) definitions.push({ kind: "stop_loss", label: `Stop review · ${task.label}`, condition, unitIds: unitIds([task.id]) });
  }
  const unique = new Map(definitions.map((definition) => [`${definition.kind}\0${definition.condition}`, definition]));
  return [...unique.values()].sort((left, right) => left.kind.localeCompare(right.kind) || left.condition.localeCompare(right.condition));
}

function classifyChanges(
  entityType: "task" | "decision" | "dependency" | "monitoring",
  currentIds: Set<string>,
  proposedIds: Set<string>,
  unchangedIds: Set<string>
) {
  return {
    entityType,
    addedIds: [...proposedIds].filter((id) => !currentIds.has(id)).sort(),
    updatedIds: [...proposedIds].filter((id) => currentIds.has(id) && !unchangedIds.has(id)).sort(),
    removedIds: [...currentIds].filter((id) => !proposedIds.has(id)).sort(),
    unchangedIds: [...unchangedIds].filter((id) => currentIds.has(id) && proposedIds.has(id)).sort()
  };
}

function integrationEffects(
  world: PlanningWorld,
  project: DecomposedProject,
  analysis: DecomposedProjectAnalysis,
  projectSourceHash: string
) {
  const units = integrationUnits(project, analysis);
  const dependencyPairs = integrationDependencyPairs(project, analysis, units);
  const blockedTasks = units.filter((unit) => {
    const accessBlocked = unit.task.accessRequirementIds.some((requirementId) => {
      const requirement = project.accessRequirements.find((candidate) => candidate.id === requirementId);
      return requirement?.status !== "available";
    });
    const consentBlocked = unit.task.affectedPersonIds.some((personId) => !["granted", "not_required"].includes(project.lifeGoalProfile?.affectedPeople.find((person) => person.id === personId)?.consentStatus ?? "not_requested"));
    return Boolean(unit.task.approvalGate) || accessBlocked || consentBlocked;
  });
  const projectPrefix = prefix(project.projectId);
  const dependencyIds = new Set([
    ...integrationDependencyPairs(project, analysis, units).map(([dependency, dependent]) => `${projectPrefix}edge:${dependency.unitId}:enables:${dependent.unitId}`),
    ...units.flatMap((unit) => unit.task.activeWhen.map((condition) => `${projectPrefix}edge:${condition.decisionId}:selects:${unit.unitId}`))
  ]);
  const monitoringDefinitions = projectMonitoringDefinitions(project, units);
  const monitoringIds = new Set(monitoringDefinitions.map((definition) => `${projectPrefix}monitor:${hashJson({ kind: definition.kind, condition: definition.condition }).slice(0, 20)}`));
  const taskIds = new Set(units.map((unit) => taskId(project.projectId, unit.unitId)));
  const decisionIds = new Set(project.decisions.map((decision) => decisionId(project.projectId, decision.id)));
  const currentTaskIds = new Set(world.tasks.filter((task) => task.id.startsWith(`${projectPrefix}task:`)).map((task) => task.id));
  const currentDecisionIds = new Set(world.decisions.filter((decision) => decision.id.startsWith(`${projectPrefix}decision:`)).map((decision) => decision.id));
  const currentDependencyIds = new Set(world.graph.edges.filter((edge) => edge.id.startsWith(`${projectPrefix}edge:`)).map((edge) => edge.id));
  const currentMonitoringIds = new Set(world.monitoring.checks.filter((check) => check.id.startsWith(`${projectPrefix}monitor:`)).map((check) => check.id));
  const unchangedTaskIds = new Set(units.filter((unit) => {
    const existing = world.tasks.find((task) => task.id === taskId(project.projectId, unit.unitId));
    return existing?.payloadRef === unitPayloadRef(project.projectId, unit);
  }).map((unit) => taskId(project.projectId, unit.unitId)));
  const changedUnitIds = new Set(units.filter((unit) => {
    const existing = world.tasks.find((task) => task.id === taskId(project.projectId, unit.unitId));
    return Boolean(existing && existing.payloadRef !== unitPayloadRef(project.projectId, unit));
  }).map((unit) => unit.unitId));
  const dependents = new Map<string, string[]>();
  for (const [dependency, dependent] of dependencyPairs) dependents.set(dependency.unitId, [...(dependents.get(dependency.unitId) ?? []), dependent.unitId]);
  const impactedUnitIds = new Set(changedUnitIds);
  const queue = [...changedUnitIds];
  while (queue.length) {
    const current = queue.shift()!;
    for (const dependent of dependents.get(current) ?? []) if (!impactedUnitIds.has(dependent)) {
      impactedUnitIds.add(dependent);
      queue.push(dependent);
    }
  }
  const revalidationTaskIds = [...impactedUnitIds]
    .map((unitId) => taskId(project.projectId, unitId))
    .filter((id) => ["in_progress", "completed"].includes(world.tasks.find((task) => task.id === id)?.execution?.status ?? "queued"))
    .sort();
  for (const id of revalidationTaskIds) unchangedTaskIds.delete(id);
  const priorRun = [...world.computationRuns].reverse().find((run) => run.id.startsWith(`${projectPrefix}run:`));
  const priorProjectSourceHash = priorRun?.outputs.projectSourceHash;
  const policyContextChanged = priorProjectSourceHash !== projectSourceHash;
  const stableRequest = priorProjectSourceHash === projectSourceHash;
  const changes = [
    classifyChanges("task", currentTaskIds, taskIds, unchangedTaskIds),
    classifyChanges("decision", currentDecisionIds, decisionIds, stableRequest ? decisionIds : new Set()),
    classifyChanges("dependency", currentDependencyIds, dependencyIds, stableRequest ? dependencyIds : new Set()),
    classifyChanges("monitoring", currentMonitoringIds, monitoringIds, stableRequest ? monitoringIds : new Set())
  ];
  return {
    executableTasks: units.length,
    blockedTasks: blockedTasks.length,
    decisionRecords: project.decisions.length,
    dependencyEdges: dependencyIds.size,
    monitoringChecks: monitoringDefinitions.length,
    replacesPriorProjectLayer: world.graph.nodes.some((node) => node.id.startsWith(prefix(project.projectId))),
    policyContextChanged,
    invalidatedRouteAssessmentIds: policyContextChanged
      ? world.routes.map((route) => route.outcomeProbabilityAssessment.id)
      : [],
    revalidationTaskIds,
    changes
  };
}

function invalidateProjectChangedForecasts(
  world: PlanningWorld,
  preview: ProjectIntegrationPreview,
  timestamp: string,
  actorSource: ActorSource
): PlanningWorld["routes"] {
  if (!preview.effects.policyContextChanged) return world.routes;
  const invalidationReason = `Project execution policy changed; prior assessment invalidated from preview ${preview.previewHash}.`;
  return world.routes.map((route) => ({
    ...route,
    updatedAt: timestamp,
    actorSource,
    outcomeProbabilityAssessment: {
      ...route.outcomeProbabilityAssessment,
      updatedAt: timestamp,
      actorSource,
      provenance: [...route.outcomeProbabilityAssessment.provenance, invalidationReason],
      modelClass: "unquantified after project execution policy change",
      assumptionSet: [
        "The approved project route changes the execution policy; a new policy-conditioned forecast is required."
      ],
      evidenceBasis: [],
      valueMode: "unquantified" as const,
      numericProbability: undefined,
      credalRange: undefined,
      qualitativeStatus: "insufficient_history" as const,
      priorSourceType: "none" as const,
      calibrationScope: { status: "insufficient_history" as const },
      uncertaintyStatus: "unknown" as const
    }
  }));
}

/** Build an exact, version-bound preview of compiling one analyzed project into a planning case. */
export function previewProjectIntegration(
  world: PlanningWorld,
  input: unknown,
  projectId: string
): ProjectIntegrationPreview {
  const request = projectCorpusRequestSchema.parse(input);
  const project = selectedProject(request, projectId);
  const analysis = projectAnalysis(project);
  const baseVersionId = world.planVersions.at(-1)?.id;
  if (!baseVersionId) throw new Error("project integration requires a versioned planning case");
  const baseSnapshotHash = hashJson(world);
  const requestHash = hashJson(request);
  const projectSourceHash = hashJson(project);
  const effects = integrationEffects(world, project, analysis, projectSourceHash);
  const previewHash = hashJson({
    baseVersionId,
    baseSnapshotHash,
    requestHash,
    projectSourceHash,
    projectId,
    selectedRouteId: analysis.selectedRouteId,
    effects
  });
  return {
    committed: false,
    caseId: world.case.id,
    projectId,
    baseVersionId,
    baseSnapshotHash,
    requestHash,
    projectSourceHash,
    previewHash,
    analysis,
    effects
  };
}

/** Apply an exact approved preview as executable tasks, decisions, graph structure, and frozen computation. */
export function applyProjectIntegration(
  world: PlanningWorld,
  input: unknown,
  projectId: string,
  approvedPreviewHash: string,
  actorSource: ActorSource,
  options: IntegrationOptions = {}
): PlanningWorld {
  const request = projectCorpusRequestSchema.parse(input);
  const preview = previewProjectIntegration(world, request, projectId);
  if (!approvedPreviewHash || preview.previewHash !== approvedPreviewHash) {
    throw new Error("project integration preview is stale or does not match the approved analysis");
  }
  const project = selectedProject(request, projectId);
  const analysis = preview.analysis;
  const selectedRoute = analysis.selectedRoute!;
  const projectPrefix = prefix(projectId);
  const timestamp = (options.now ?? new Date()).toISOString();
  const priorNodes = new Map(
    world.graph.nodes
      .filter((node) => node.id.startsWith(`${projectPrefix}task:`))
      .map((node) => [node.id, node])
  );
  const units = integrationUnits(project, analysis);
  const revalidationTaskIds = new Set(preview.effects.revalidationTaskIds);
  const compiledTasks: PlanningWorld["tasks"] = units.map((unit) => {
    const task = unit.task;
    const id = taskId(projectId, unit.unitId);
    const payloadRef = unitPayloadRef(projectId, unit);
    const prior = priorNodes.get(id);
    const accessBlocks = task.accessRequirementIds.filter((requirementId) => {
      const requirement = project.accessRequirements.find((candidate) => candidate.id === requirementId);
      return requirement?.status !== "available";
    });
    const consentBlocks = task.affectedPersonIds.filter((personId) => !["granted", "not_required"].includes(project.lifeGoalProfile?.affectedPeople.find((person) => person.id === personId)?.consentStatus ?? "not_requested"));
    const proposedActivationGates: NonNullable<PlanningWorld["tasks"][number]["activationGates"]> = [
      ...accessBlocks.map((requirementId) => {
        const requirement = project.accessRequirements.find((candidate) => candidate.id === requirementId)!;
        return {
          id: `access:${requirementId}`,
          kind: "access" as const,
          owner: requirement.owner,
          criterion: requirement.label,
          requiredEvidence: [`Evidence that ${requirement.owner} granted ${requirement.label}`],
          status: "pending" as const
        };
      }),
      ...consentBlocks.map((personId) => {
        const person = project.lifeGoalProfile!.affectedPeople.find((candidate) => candidate.id === personId)!;
        return {
          id: `consent:${personId}`,
          kind: "consent" as const,
          owner: person.nameOrRole,
          criterion: person.reviewTrigger,
          requiredEvidence: [`Evidence of current consent from ${person.nameOrRole} for ${person.affectedAreas.join(", ")}`],
          status: "pending" as const
        };
      }),
      ...(task.approvalGate ? [{
        id: `approval:${unit.sourceId}`,
        kind: "approval" as const,
        owner: task.approvalGate.approver,
        criterion: task.approvalGate.criterion,
        requiredEvidence: task.approvalGate.evidenceRequired,
        status: "pending" as const
      }] : [])
    ];
    const activationGates = proposedActivationGates.map((gate) => prior?.payloadRef === payloadRef
      ? prior.activationGates?.find((candidate) => candidate.id === gate.id && candidate.status === "satisfied") ?? gate
      : gate);
    const activeBlockers = activationGates
      .filter((gate) => gate.status === "pending")
      .map((gate) => gate.kind === "access"
        ? `access ${gate.id.slice("access:".length)} is not granted`
        : gate.kind === "consent"
          ? `consent ${gate.id.slice("consent:".length)} is unresolved`
          : `approval from ${gate.owner} is pending`);
    const execution = prior?.payloadRef === payloadRef && prior.execution && !revalidationTaskIds.has(id)
      ? prior.execution
      : {
          status: activeBlockers.length ? "blocked" as const : "queued" as const,
          updatedAt: timestamp,
          rationale: revalidationTaskIds.has(id)
            ? activeBlockers.length
              ? `Upstream project work changed and prior execution evidence requires revalidation; ${activeBlockers.join("; ")}.`
              : "Upstream project work changed; prior execution evidence requires revalidation before this task can close again."
            : activeBlockers.length
            ? `Compiled from approved project analysis; ${activeBlockers.join("; ")}.`
            : "Compiled from the exact approved project-analysis preview.",
          completionEvidenceIds: [],
          completionEvidenceClaims: []
        };
    return {
      id,
      layer: "operational" as const,
      type: "task" as const,
      label: unit.label,
      status: "known" as const,
      payloadRef,
      activationGates,
      completionContract: {
        deliverable: task.deliverable!,
        requiredEvidence: task.completionEvidence,
        projectId,
        sourceTaskId: unit.sourceId,
        approvedPreviewHash: preview.previewHash
      },
      execution
    };
  });
  const compiledDecisions: PlanningWorld["decisions"] = project.decisions.map((decision) => {
    const selectedOptionId = selectedRoute.selections[decision.id];
    const selectedOption = decision.options.find((option) => option.id === selectedOptionId)!;
    const options = decision.options.map((option) => option.label);
    return {
      id: decisionId(projectId, decision.id),
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdAt: timestamp,
      actorSource,
      provenance: [`project-analysis:${projectId}`, `request-hash:${preview.requestHash}`],
      decisionPoint: decision.question,
      options,
      chosenOption: selectedOption.label,
      rejectedOptions: options.filter((option) => option !== selectedOption.label),
      rationale: `Approved ${analysis.selectedRouteId} under the declared ${project.decisionRule.mode} rule.`,
      assumptions: project.assumptions,
      utilityTerms: Object.entries(project.decisionRule.weights).map(([id, weight]) => ({
        id,
        label: id.replaceAll("_", " "),
        weight,
        unit: "declared decision weight",
        defaulted: false
      })),
      tradeoffWeights: project.decisionRule.weights,
      trigger: `Exact project-analysis preview ${preview.previewHash}`,
      reversibility: selectedOption.reversibility >= 70 ? "easy" as const : selectedOption.reversibility >= 35 ? "costly" as const : "irreversible" as const,
      approvalState: "approved" as const
    };
  });
  const decisionNodes: PlanningWorld["graph"]["nodes"] = compiledDecisions.map((decision) => ({
    id: decision.id,
    layer: "epistemic" as const,
    type: "decision" as const,
    label: decision.decisionPoint,
    status: "known" as const,
    payloadRef: decision.id
  }));
  const dependencyEdges: PlanningWorld["graph"]["edges"] = [];
  for (const [dependency, dependent] of integrationDependencyPairs(project, analysis, units)) dependencyEdges.push({
    id: `${projectPrefix}edge:${dependency.unitId}:enables:${dependent.unitId}`,
    fromNodeId: taskId(projectId, dependency.unitId),
    toNodeId: taskId(projectId, dependent.unitId),
    type: "enables",
    mechanismAssumptions: [dependency.sourceId === dependent.sourceId ? "Occurrence order copied from the exact recurring schedule." : "Dependency copied from the exact approved project decomposition."]
  });
  for (const unit of units) {
    for (const condition of unit.task.activeWhen) {
      dependencyEdges.push({
        id: `${projectPrefix}edge:${condition.decisionId}:selects:${unit.unitId}`,
        fromNodeId: decisionId(projectId, condition.decisionId),
        toNodeId: taskId(projectId, unit.unitId),
        type: "selects",
        strength: "strong",
        confidence: "high",
        mechanismAssumptions: [`Task is active only when option ${condition.optionId} is selected.`]
      });
    }
  }
  const monitoringDefinitions = projectMonitoringDefinitions(project, units);
  const priorProjectChecks = world.monitoring.checks.filter((check) => check.id.startsWith(`${projectPrefix}monitor:`));
  const priorTripwires = new Set(priorProjectChecks.filter((check) => check.kind === "tripwire").map((check) => check.condition));
  const priorStopLosses = new Set(priorProjectChecks.filter((check) => check.kind === "stop_loss").map((check) => check.condition));
  const compiledMonitoringChecks: PlanningWorld["monitoring"]["checks"] = monitoringDefinitions.map((definition) => ({
    id: `${projectPrefix}monitor:${hashJson({ kind: definition.kind, condition: definition.condition }).slice(0, 20)}`,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdAt: timestamp,
    actorSource,
    provenance: [`project-analysis:${projectId}`, `approved-preview:${preview.previewHash}`],
    kind: definition.kind,
    label: definition.label,
    condition: definition.condition,
    status: "watching",
    routeIds: [],
    taskIds: definition.unitIds.map((unitId) => taskId(projectId, unitId)),
    evidenceIds: []
  }));
  const runId = `${projectPrefix}run:${preview.requestHash.slice(0, 24)}`;
  const computationRun: PlanningWorld["computationRuns"][number] = {
    id: runId,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdAt: timestamp,
    actorSource,
    provenance: [
      `project-corpus:${request.corpusId}`,
      `project:${projectId}`,
      `approved-preview:${preview.previewHash}`
    ],
    methodUsed,
    inputSchemaVersions: [1],
    inputsHash: preview.requestHash,
    codeModelVersion: "project-decomposition:1.0",
    outputs: {
      project,
      projectSourceHash: preview.projectSourceHash,
      analysis,
      selectedRouteId: analysis.selectedRouteId,
      integrationEffects: preview.effects,
      approvedPreviewHash: preview.previewHash,
      invalidatedRouteAssessmentIds: preview.effects.invalidatedRouteAssessmentIds
    },
    diagnostics: analysis.diagnostics,
    uncertaintyStatus: "unknown",
    warnings: [
      "Project scores and scenario weights are declared decision quantities, not calibrated probabilities.",
      "Blocked access, consent, and approval gates require external evidence before execution may advance.",
      "Recurring occurrence records are declared capacity demands; completion and adherence require observed evidence.",
      ...(preview.effects.policyContextChanged
        ? ["Existing route forecasts were invalidated because the approved project changes the execution policy."]
        : [])
    ],
    disagreementWithOtherMethods: [],
    computationalBudget: {
      maxWallClockSeconds: 30,
      maxIterationsOrSamples: project.maxRouteCombinations,
      memoryCeilingMb: 512
    },
    outcomeStatus: "completed"
  };
  return {
    ...world,
    updatedAt: timestamp,
    graph: {
      nodes: [
        ...world.graph.nodes.filter((node) => !node.id.startsWith(projectPrefix)),
        ...compiledTasks,
        ...decisionNodes
      ],
      edges: [
        ...world.graph.edges.filter((edge) => !edge.id.startsWith(projectPrefix)),
        ...dependencyEdges
      ]
    },
    tasks: [...world.tasks.filter((task) => !task.id.startsWith(`${projectPrefix}task:`)), ...compiledTasks],
    decisions: [
      ...world.decisions.filter((decision) => !decision.id.startsWith(`${projectPrefix}decision:`)),
      ...compiledDecisions
    ],
    monitoring: {
      ...world.monitoring,
      updatedAt: timestamp,
      actorSource,
      provenance: [...world.monitoring.provenance, `approved project monitoring:${projectId}`],
      tripwires: [
        ...world.monitoring.tripwires.filter((condition) => !priorTripwires.has(condition)),
        ...monitoringDefinitions.filter((definition) => definition.kind === "tripwire").map((definition) => definition.condition)
      ].filter((condition, index, values) => values.indexOf(condition) === index),
      stopLosses: [
        ...world.monitoring.stopLosses.filter((condition) => !priorStopLosses.has(condition)),
        ...monitoringDefinitions.filter((definition) => definition.kind === "stop_loss").map((definition) => definition.condition)
      ].filter((condition, index, values) => values.indexOf(condition) === index),
      checks: [
        ...world.monitoring.checks.filter((check) => !check.id.startsWith(`${projectPrefix}monitor:`)),
        ...compiledMonitoringChecks
      ]
    },
    routes: invalidateProjectChangedForecasts(world, preview, timestamp, actorSource),
    computationRuns: [
      ...world.computationRuns.filter((run) => run.id !== runId),
      computationRun
    ]
  };
}
