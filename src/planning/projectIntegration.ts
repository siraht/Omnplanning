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
  previewHash: string;
  analysis: DecomposedProjectAnalysis;
  effects: {
    executableTasks: number;
    blockedTasks: number;
    decisionRecords: number;
    dependencyEdges: number;
    replacesPriorProjectLayer: boolean;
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

function integrationEffects(world: PlanningWorld, project: DecomposedProject, analysis: DecomposedProjectAnalysis) {
  const selectedRoute = analysis.selectedRoute!;
  const activeIds = new Set(selectedRoute.activeAtomicTaskIds);
  const activeTasks = project.tasks.filter((task) => task.kind === "atomic" && activeIds.has(task.id));
  const blockedTasks = activeTasks.filter((task) => {
    const accessBlocked = task.accessRequirementIds.some((requirementId) => {
      const requirement = project.accessRequirements.find((candidate) => candidate.id === requirementId);
      return requirement?.status !== "available";
    });
    return Boolean(task.approvalGate) || accessBlocked;
  });
  const dependencyEdges = activeTasks.reduce((count, task) => {
    const direct = task.dependencies.filter((dependency) => activeIds.has(dependency)).length;
    const alternatives = task.dependencyGroups.flat().filter((dependency) => activeIds.has(dependency)).length;
    const conditions = task.activeWhen.length;
    return count + direct + alternatives + conditions;
  }, 0);
  return {
    executableTasks: activeTasks.length,
    blockedTasks: blockedTasks.length,
    decisionRecords: project.decisions.length,
    dependencyEdges,
    replacesPriorProjectLayer: world.graph.nodes.some((node) => node.id.startsWith(prefix(project.projectId)))
  };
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
  const effects = integrationEffects(world, project, analysis);
  const previewHash = hashJson({
    baseVersionId,
    baseSnapshotHash,
    requestHash,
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
  const activeIds = new Set(selectedRoute.activeAtomicTaskIds);
  const projectPrefix = prefix(projectId);
  const timestamp = (options.now ?? new Date()).toISOString();
  const priorNodes = new Map(
    world.graph.nodes
      .filter((node) => node.id.startsWith(`${projectPrefix}task:`))
      .map((node) => [node.id, node])
  );
  const activeTasks = project.tasks.filter((task) => task.kind === "atomic" && activeIds.has(task.id));
  const compiledTasks: PlanningWorld["tasks"] = activeTasks.map((task) => {
    const id = taskId(projectId, task.id);
    const payloadRef = `${projectPrefix}source-task:${task.id}:${hashJson(task).slice(0, 16)}`;
    const prior = priorNodes.get(id);
    const accessBlocks = task.accessRequirementIds.filter((requirementId) => {
      const requirement = project.accessRequirements.find((candidate) => candidate.id === requirementId);
      return requirement?.status !== "available";
    });
    const blockers = [
      ...accessBlocks.map((requirementId) => `access ${requirementId} is not granted`),
      ...(task.approvalGate ? [`approval from ${task.approvalGate.approver} is pending`] : [])
    ];
    const execution = prior?.payloadRef === payloadRef && prior.execution
      ? prior.execution
      : {
          status: blockers.length ? "blocked" as const : "queued" as const,
          updatedAt: timestamp,
          rationale: blockers.length
            ? `Compiled from approved project analysis; ${blockers.join("; ")}.`
            : "Compiled from the exact approved project-analysis preview.",
          completionEvidenceIds: []
        };
    return {
      id,
      layer: "operational" as const,
      type: "task" as const,
      label: task.label,
      status: "known" as const,
      payloadRef,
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
  for (const task of activeTasks) {
    const dependencies = [...task.dependencies, ...task.dependencyGroups.flat()]
      .filter((dependency, index, values) => activeIds.has(dependency) && values.indexOf(dependency) === index);
    for (const dependency of dependencies) {
      dependencyEdges.push({
        id: `${projectPrefix}edge:${dependency}:enables:${task.id}`,
        fromNodeId: taskId(projectId, dependency),
        toNodeId: taskId(projectId, task.id),
        type: "enables",
        mechanismAssumptions: ["Dependency copied from the exact approved project decomposition."]
      });
    }
    for (const condition of task.activeWhen) {
      dependencyEdges.push({
        id: `${projectPrefix}edge:${condition.decisionId}:selects:${task.id}`,
        fromNodeId: decisionId(projectId, condition.decisionId),
        toNodeId: taskId(projectId, task.id),
        type: "selects",
        strength: "strong",
        confidence: "high",
        mechanismAssumptions: [`Task is active only when option ${condition.optionId} is selected.`]
      });
    }
  }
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
      analysis,
      selectedRouteId: analysis.selectedRouteId,
      integrationEffects: preview.effects,
      approvedPreviewHash: preview.previewHash
    },
    diagnostics: analysis.diagnostics,
    uncertaintyStatus: "unknown",
    warnings: [
      "Project scores and scenario weights are declared decision quantities, not calibrated probabilities.",
      "Blocked access and approval gates require external evidence before execution may advance."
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
    computationRuns: [
      ...world.computationRuns.filter((run) => run.id !== runId),
      computationRun
    ]
  };
}
