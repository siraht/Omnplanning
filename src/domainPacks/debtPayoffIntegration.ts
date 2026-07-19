import { z } from "zod";
import { CURRENT_SCHEMA_VERSION, type ActorSource, type PlanningWorld } from "../domain/schema.js";
import { hashJson } from "../domain/validation.js";
import {
  debtPayoffInputSchema,
  planDebtPayoff,
  type DebtPayoffAction,
  type DebtPayoffPlan,
  type DebtPayoffProjection,
  type DebtStrategy
} from "./debtPayoff.js";

const prefix = "domain:debt-payoff:";
const nonEmpty = z.string().trim().min(1);

/** Exact human approval request for compiling one feasible debt-pack strategy into a case. */
export const debtPayoffApprovalRequestSchema = z.object({
  contractVersion: z.literal("1.0").default("1.0"),
  request: debtPayoffInputSchema,
  selectedStrategy: z.enum(["avalanche", "snowball", "buffer_then_avalanche"]),
  rationale: nonEmpty.max(4_000)
});

export type DebtPayoffApprovalRequest = z.infer<typeof debtPayoffApprovalRequestSchema>;

type EntityChanges = {
  entityType: "task" | "route" | "decision" | "dependency" | "monitoring";
  addedIds: string[];
  updatedIds: string[];
  removedIds: string[];
  unchangedIds: string[];
};

/** Version-bound receipt shown before a debt-payoff plan can alter case execution state. */
export type DebtPayoffIntegrationPreview = {
  contractVersion: "1.0";
  committed: false;
  caseId: string;
  baseVersionId: string;
  baseSnapshotHash: string;
  inputHash: string;
  modelHash: string;
  previewHash: string;
  selectedStrategy: DebtStrategy;
  selectedProjection: {
    payoffMonths: number;
    payoffDate: string;
    totalInterest: number;
    totalPaid: number;
    peakBalance: number;
  };
  semantics: "exact debt-pack application preview; cash-flow projection is deterministic and outcome probability remains unquantified";
  effects: {
    executableTasks: number;
    blockedTasks: number;
    monitoringChecks: number;
    caseSafetyProfileChanged: boolean;
    revalidationTaskIds: string[];
    changes: EntityChanges[];
  };
  warnings: string[];
  approvalBoundary: string;
};

type IntegrationOptions = { now?: Date };

function taskId(actionId: string): string {
  return `${prefix}task:${actionId}`;
}

function taskPayloadRef(modelHash: string, action: DebtPayoffAction): string {
  return `${prefix}source-task:${hashJson({ modelHash, action }).slice(0, 24)}`;
}

function routeId(strategy: DebtStrategy): string {
  return `${prefix}route:${strategy}`;
}

function routeNodeId(strategy: DebtStrategy): string {
  return `${prefix}route-node:${strategy}`;
}

const decisionId = `${prefix}decision:strategy`;

function selectedProjection(plan: DebtPayoffPlan, strategy: DebtStrategy): DebtPayoffProjection {
  const projection = plan.projections.find((candidate) => candidate.strategy === strategy);
  if (!projection) throw new Error(`${strategy} is not available under the declared buffer inputs`);
  if (!projection.feasible || !projection.payoffMonths || !projection.payoffDate) {
    throw new Error(`${strategy} cannot be approved because its projection status is ${projection.status}`);
  }
  return projection;
}

function dependencyPairs(actions: DebtPayoffAction[]): Array<[DebtPayoffAction, DebtPayoffAction]> {
  const byId = new Map(actions.map((action) => [action.id, action]));
  return actions.flatMap((action) => action.dependencies.map((dependencyId) => [byId.get(dependencyId)!, action] as [DebtPayoffAction, DebtPayoffAction]));
}

function monitoringDefinitions(plan: DebtPayoffPlan) {
  return plan.tripwires.map((condition) => ({
    id: `${prefix}monitor:${hashJson(condition).slice(0, 20)}`,
    condition,
    label: "Debt-plan revalidation trigger"
  }));
}

function approvalGates(action: DebtPayoffAction) {
  if (!action.escalation) return [];
  return [{
    id: `approval:${action.id}`,
    kind: "approval" as const,
    owner: "appropriately qualified professional",
    criterion: action.escalation,
    requiredEvidence: ["Written professional review outcome or documented qualified determination that no review is required"],
    status: "pending" as const
  }];
}

function safetyProfile(world: PlanningWorld, plan: DebtPayoffPlan): NonNullable<PlanningWorld["domainSafetyProfile"]> {
  const current = world.domainSafetyProfile;
  const unique = (values: string[]) => [...new Set(values)];
  const debtBoundary = "Debt-pack outputs are deterministic decision support and do not replace qualified financial, legal, tax, credit-counseling, or insolvency advice.";
  return {
    sensitiveDomainFlags: [...new Set<NonNullable<PlanningWorld["domainSafetyProfile"]>["sensitiveDomainFlags"][number]>([
      ...(current?.sensitiveDomainFlags ?? []),
      "financial"
    ])],
    harmConstraints: unique([
      ...(current?.harmConstraints ?? []),
      "Do not approve a debt route that misses contractual minimums or consumes essential obligations or the protected liquid buffer.",
      "Do not represent a deterministic payoff schedule as a forecast of income, behavior, creditor action, future rates, or legal outcome."
    ]),
    escalationTriggers: unique([...(current?.escalationTriggers ?? []), ...plan.professionalReviewGates]),
    nonProfessionalBoundaryText: current?.nonProfessionalBoundaryText
      ? current.nonProfessionalBoundaryText.includes(debtBoundary) ? current.nonProfessionalBoundaryText : `${current.nonProfessionalBoundaryText} ${debtBoundary}`
      : debtBoundary,
    blockedRecommendationClasses: unique([
      ...(current?.blockedRecommendationClasses ?? []),
      "Irreversible settlement, refinance, secured-debt, tax, insolvency, or legal action without appropriate qualified review"
    ])
  };
}

function classifyChanges(
  entityType: EntityChanges["entityType"],
  currentIds: Set<string>,
  proposedIds: Set<string>,
  unchangedIds: Set<string>
): EntityChanges {
  return {
    entityType,
    addedIds: [...proposedIds].filter((id) => !currentIds.has(id)).sort(),
    updatedIds: [...proposedIds].filter((id) => currentIds.has(id) && !unchangedIds.has(id)).sort(),
    removedIds: [...currentIds].filter((id) => !proposedIds.has(id)).sort(),
    unchangedIds: [...unchangedIds].filter((id) => currentIds.has(id) && proposedIds.has(id)).sort()
  };
}

function integrationEffects(world: PlanningWorld, approval: DebtPayoffApprovalRequest, plan: DebtPayoffPlan, modelHash: string) {
  const taskIds = new Set(plan.actions.map((action) => taskId(action.id)));
  const routeIds = new Set([routeId(approval.selectedStrategy)]);
  const decisionIds = new Set([decisionId]);
  const edgeIds = new Set([
    ...dependencyPairs(plan.actions).map(([dependency, dependent]) => `${prefix}edge:${dependency.id}:enables:${dependent.id}`),
    ...plan.actions.map((action) => `${prefix}edge:${action.id}:supports:${approval.selectedStrategy}`),
    `${prefix}edge:decision:selects:${approval.selectedStrategy}`
  ]);
  const outcomeNode = world.graph.nodes.find((node) => node.payloadRef === world.outcome.id && node.type === "outcome");
  if (outcomeNode) edgeIds.add(`${prefix}edge:${approval.selectedStrategy}:targets:outcome`);
  const monitorIds = new Set(monitoringDefinitions(plan).map((definition) => definition.id));
  const currentTaskIds = new Set(world.tasks.filter((task) => task.id.startsWith(`${prefix}task:`)).map((task) => task.id));
  const currentRouteIds = new Set(world.routes.filter((route) => route.id.startsWith(`${prefix}route:`)).map((route) => route.id));
  const currentDecisionIds = new Set(world.decisions.filter((decision) => decision.id.startsWith(`${prefix}decision:`)).map((decision) => decision.id));
  const currentEdgeIds = new Set(world.graph.edges.filter((edge) => edge.id.startsWith(`${prefix}edge:`)).map((edge) => edge.id));
  const currentMonitorIds = new Set(world.monitoring.checks.filter((check) => check.id.startsWith(`${prefix}monitor:`)).map((check) => check.id));
  const unchangedTaskIds = new Set(plan.actions.filter((action) => world.tasks.find((task) => task.id === taskId(action.id))?.payloadRef === taskPayloadRef(modelHash, action)).map((action) => taskId(action.id)));
  const priorRun = [...world.computationRuns].reverse().find((run) => run.id.startsWith(`${prefix}run:`));
  const priorModelHash = priorRun?.outputs.modelHash;
  const stableModel = priorModelHash === modelHash;
  const stableDecision = stableModel && priorRun?.outputs.approvalRationale === approval.rationale;
  const revalidationTaskIds = [...currentTaskIds]
    .filter((id) => !unchangedTaskIds.has(id))
    .filter((id) => ["in_progress", "completed"].includes(world.tasks.find((task) => task.id === id)?.execution?.status ?? "queued"))
    .sort();
  const proposedSafety = safetyProfile(world, plan);
  return {
    executableTasks: plan.actions.length,
    blockedTasks: plan.actions.filter((action) => approvalGates(action).length > 0).length,
    monitoringChecks: monitorIds.size,
    caseSafetyProfileChanged: hashJson(world.domainSafetyProfile ?? null) !== hashJson(proposedSafety),
    revalidationTaskIds,
    changes: [
      classifyChanges("task", currentTaskIds, taskIds, unchangedTaskIds),
      classifyChanges("route", currentRouteIds, routeIds, stableModel ? routeIds : new Set()),
      classifyChanges("decision", currentDecisionIds, decisionIds, stableDecision ? decisionIds : new Set()),
      classifyChanges("dependency", currentEdgeIds, edgeIds, stableModel ? edgeIds : new Set()),
      classifyChanges("monitoring", currentMonitorIds, monitorIds, stableModel ? monitorIds : new Set())
    ]
  };
}

/** Build an exact, version-bound preview of applying one feasible debt payoff strategy to a case. */
export function previewDebtPayoffIntegration(world: PlanningWorld, value: unknown): DebtPayoffIntegrationPreview {
  const approval = debtPayoffApprovalRequestSchema.parse(value);
  const baseVersionId = world.planVersions.at(-1)?.id;
  if (!baseVersionId) throw new Error("debt payoff integration requires a versioned planning case");
  const plan = planDebtPayoff(approval.request);
  const projection = selectedProjection(plan, approval.selectedStrategy);
  const modelHash = hashJson({ inputHash: plan.inputHash, selectedStrategy: approval.selectedStrategy });
  const baseSnapshotHash = hashJson(world);
  const effects = integrationEffects(world, approval, plan, modelHash);
  const previewHash = hashJson({
    baseVersionId,
    baseSnapshotHash,
    inputHash: plan.inputHash,
    modelHash,
    selectedStrategy: approval.selectedStrategy,
    rationale: approval.rationale,
    selectedProjection: projection,
    effects
  });
  return {
    contractVersion: "1.0",
    committed: false,
    caseId: world.case.id,
    baseVersionId,
    baseSnapshotHash,
    inputHash: plan.inputHash,
    modelHash,
    previewHash,
    selectedStrategy: approval.selectedStrategy,
    selectedProjection: {
      payoffMonths: projection.payoffMonths!,
      payoffDate: projection.payoffDate!,
      totalInterest: projection.totalInterest,
      totalPaid: projection.totalPaid,
      peakBalance: projection.peakBalance
    },
    semantics: "exact debt-pack application preview; cash-flow projection is deterministic and outcome probability remains unquantified",
    effects,
    warnings: [
      ...plan.diagnostics,
      "Approval records the chosen payment-order scenario, executable evidence contracts, and monitoring checks; it does not approve creditor actions or establish an outcome probability.",
      ...(effects.revalidationTaskIds.length ? ["Changed debt inputs or strategy require prior in-progress or completed debt-pack work to be revalidated."] : [])
    ],
    approvalBoundary: "Only the exact preview hash can be approved against the unchanged case version and debt inputs."
  };
}

function compiledRoute(
  world: PlanningWorld,
  approval: DebtPayoffApprovalRequest,
  plan: DebtPayoffPlan,
  projection: DebtPayoffProjection,
  preview: DebtPayoffIntegrationPreview,
  actorSource: ActorSource,
  timestamp: string
): PlanningWorld["routes"][number] {
  const id = routeId(approval.selectedStrategy);
  const bestInterest = Math.min(...plan.projections.filter((item) => item.feasible).map((item) => item.totalInterest));
  const assumptions = [
    ...approval.request.assumptions,
    "The cash-flow projection accrues APR/12 monthly and rounds to cents.",
    "Outcome probability is unquantified; modeled payoff timing is conditional on every declared cash-flow assumption."
  ];
  return {
    id,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdAt: timestamp,
    actorSource,
    provenance: [`debt-payoff-input:${plan.inputHash}`, `approved-preview:${preview.previewHash}`],
    outcomeContractId: world.outcome.id,
    pathNarrative: `${approval.selectedStrategy.replaceAll("_", " ")} ordering applies the declared ${approval.request.currency} ${approval.request.monthlyDebtBudget.toFixed(2)} monthly budget and reaches modeled payoff in ${projection.payoffMonths} months under frozen assumptions.`,
    interventionPolicy: `Debt payoff · ${approval.selectedStrategy.replaceAll("_", " ")} · input ${plan.inputHash.slice(0, 12)}`,
    outcomeProbabilityAssessment: {
      id: `${id}:assessment`,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdAt: timestamp,
      actorSource,
      provenance: [`debt-payoff-input:${plan.inputHash}`],
      eventDefinition: world.outcome.resolutionRule,
      targetEstimand: "decision_policy",
      horizon: world.case.horizon,
      policyContext: `${approval.selectedStrategy} debt payment ordering under the exact declared balances, budget, and buffer rule`,
      modelClass: "unquantified outcome with deterministic contractual-cashflow projection",
      assumptionSet: assumptions,
      evidenceBasis: approval.request.accounts.flatMap((account) => account.provenance),
      valueMode: "unquantified",
      qualitativeStatus: "not_quantified",
      priorSourceType: "none",
      calibrationScope: { status: "not_applicable" },
      uncertaintyStatus: "unknown",
      semantics: "route_outcome_under_policy"
    },
    portfolioAllocationWeights: {},
    utility: {
      utilityFunctionId: `${prefix}modeled-interest-cost`,
      scale: `${approval.request.currency} deterministic modeled interest; lower is better`,
      direction: "maximize",
      transform: "negative modeled interest; no broader preference utility is inferred",
      expectedUtility: -projection.totalInterest,
      terms: [{ id: "modeled-interest", label: "Modeled interest", weight: 1, unit: approval.request.currency, defaulted: false }]
    },
    downsideExposure: projection.peakBalance,
    regret: Number((projection.totalInterest - bestInterest).toFixed(2)),
    robustness: "not_established",
    valueOfInformation: 0,
    leadingIndicators: ["contractual minimums remain current", "ending balances follow the reconciled ledger", "protected liquid buffer remains available"],
    decisionTriggers: plan.tripwires
  };
}

/** Apply an exact approved debt-pack preview as route, decision, tasks, gates, monitors, and provenance. */
export function applyDebtPayoffIntegration(
  world: PlanningWorld,
  value: unknown,
  approvedPreviewHash: string,
  actorSource: ActorSource,
  options: IntegrationOptions = {}
): PlanningWorld {
  const approval = debtPayoffApprovalRequestSchema.parse(value);
  const preview = previewDebtPayoffIntegration(world, approval);
  if (!approvedPreviewHash || preview.previewHash !== approvedPreviewHash) {
    throw new Error("debt payoff integration preview is stale or does not match the approved inputs");
  }
  const plan = planDebtPayoff(approval.request);
  const projection = selectedProjection(plan, approval.selectedStrategy);
  const timestamp = (options.now ?? new Date()).toISOString();
  const priorTasks = new Map(world.tasks.filter((task) => task.id.startsWith(`${prefix}task:`)).map((task) => [task.id, task]));
  const revalidationIds = new Set(preview.effects.revalidationTaskIds);
  const compiledTasks: PlanningWorld["tasks"] = plan.actions.map((action) => {
    const id = taskId(action.id);
    const payloadRef = taskPayloadRef(preview.modelHash, action);
    const prior = priorTasks.get(id);
    const proposedGates = approvalGates(action);
    const activationGates = proposedGates.map((gate) => prior?.payloadRef === payloadRef
      ? prior.activationGates?.find((candidate) => candidate.id === gate.id && candidate.status === "satisfied") ?? gate
      : gate);
    const pendingGate = activationGates.some((gate) => gate.status === "pending");
    const execution = prior?.payloadRef === payloadRef && prior.execution && !revalidationIds.has(id)
      ? prior.execution
      : {
          status: pendingGate ? "blocked" as const : "queued" as const,
          updatedAt: timestamp,
          rationale: revalidationIds.has(id)
            ? "Debt inputs or the approved strategy changed; prior execution evidence requires revalidation."
            : pendingGate
              ? "Compiled from the exact debt-pack approval; qualified review remains pending."
              : "Compiled from the exact approved debt-pack preview.",
          completionEvidenceIds: [],
          completionEvidenceClaims: []
        };
    return {
      id,
      layer: "operational",
      type: "task",
      label: action.label,
      status: "known",
      payloadRef,
      activationGates,
      completionContract: {
        deliverable: `Accepted completion of: ${action.label}`,
        requiredEvidence: action.evidenceRequired,
        projectId: "domain-pack:debt-payoff",
        sourceTaskId: action.id,
        approvedPreviewHash: preview.previewHash
      },
      execution
    };
  });
  const selectedRoute = compiledRoute(world, approval, plan, projection, preview, actorSource, timestamp);
  const compiledDecision: PlanningWorld["decisions"][number] = {
    id: decisionId,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdAt: timestamp,
    actorSource,
    provenance: [`debt-payoff-input:${plan.inputHash}`, `approved-preview:${preview.previewHash}`],
    decisionPoint: "Which declared debt-payment ordering should govern the approved operating plan?",
    options: plan.projections.map((item) => item.strategy.replaceAll("_", " ")),
    chosenOption: approval.selectedStrategy.replaceAll("_", " "),
    rejectedOptions: plan.projections.filter((item) => item.strategy !== approval.selectedStrategy).map((item) => item.strategy.replaceAll("_", " ")),
    rationale: approval.rationale,
    assumptions: approval.request.assumptions,
    utilityTerms: [{ id: "explicit-approval", label: "Explicit human approval", weight: 1, unit: "approval indicator", defaulted: false }],
    tradeoffWeights: { explicitHumanApproval: 1 },
    trigger: `Exact debt-pack preview ${preview.previewHash}`,
    reversibility: "easy",
    approvalState: "approved"
  };
  const compiledRouteNode: PlanningWorld["graph"]["nodes"][number] = {
    id: routeNodeId(approval.selectedStrategy),
    layer: "strategic",
    type: "route",
    label: selectedRoute.interventionPolicy,
    status: "assumed",
    payloadRef: selectedRoute.id
  };
  const compiledDecisionNode: PlanningWorld["graph"]["nodes"][number] = {
    id: decisionId,
    layer: "epistemic",
    type: "decision",
    label: compiledDecision.decisionPoint,
    status: "known",
    payloadRef: decisionId
  };
  const compiledEdges: PlanningWorld["graph"]["edges"] = [
    ...dependencyPairs(plan.actions).map(([dependency, dependent]) => ({
      id: `${prefix}edge:${dependency.id}:enables:${dependent.id}`,
      fromNodeId: taskId(dependency.id),
      toNodeId: taskId(dependent.id),
      type: "enables" as const,
      mechanismAssumptions: ["Dependency declared by the debt-payoff domain pack."]
    })),
    ...plan.actions.map((action) => ({
      id: `${prefix}edge:${action.id}:supports:${approval.selectedStrategy}`,
      fromNodeId: taskId(action.id),
      toNodeId: compiledRouteNode.id,
      type: "supports" as const,
      strength: "strong" as const,
      confidence: "high" as const,
      mechanismAssumptions: ["The action is part of the exact approved debt-payoff operating plan."]
    })),
    {
      id: `${prefix}edge:decision:selects:${approval.selectedStrategy}`,
      fromNodeId: decisionId,
      toNodeId: compiledRouteNode.id,
      type: "selects" as const,
      strength: "strong" as const,
      confidence: "high" as const,
      mechanismAssumptions: ["The route is active because the person explicitly approved this strategy."]
    }
  ];
  const outcomeNode = world.graph.nodes.find((node) => node.payloadRef === world.outcome.id && node.type === "outcome");
  if (outcomeNode) compiledEdges.push({
    id: `${prefix}edge:${approval.selectedStrategy}:targets:outcome`,
    fromNodeId: compiledRouteNode.id,
    toNodeId: outcomeNode.id,
    type: "targets",
    mechanismAssumptions: ["The debt route targets the case outcome only under the exact declared cash-flow assumptions."]
  });
  const compiledChecks: PlanningWorld["monitoring"]["checks"] = monitoringDefinitions(plan).map((definition) => ({
    id: definition.id,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdAt: timestamp,
    actorSource,
    provenance: [`debt-payoff-input:${plan.inputHash}`, `approved-preview:${preview.previewHash}`],
    kind: "tripwire",
    label: definition.label,
    condition: definition.condition,
    status: "watching",
    routeIds: [selectedRoute.id],
    taskIds: compiledTasks.map((task) => task.id),
    evidenceIds: []
  }));
  const priorChecks = world.monitoring.checks.filter((check) => check.id.startsWith(`${prefix}monitor:`));
  const priorConditions = new Set(priorChecks.map((check) => check.condition));
  const runId = `${prefix}run:${preview.modelHash.slice(0, 24)}`;
  const computationRun: PlanningWorld["computationRuns"][number] = {
    id: runId,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdAt: timestamp,
    actorSource,
    provenance: [`debt-payoff-input:${plan.inputHash}`, `approved-preview:${preview.previewHash}`],
    methodUsed: "deterministic_debt_payoff_cashflow",
    inputSchemaVersions: [1],
    inputsHash: plan.inputHash,
    codeModelVersion: "debt-payoff:1.0",
    outputs: {
      request: approval.request,
      plan,
      selectedStrategy: approval.selectedStrategy,
      selectedProjection: projection,
      modelHash: preview.modelHash,
      approvalRationale: approval.rationale,
      approvedPreviewHash: preview.previewHash,
      integrationEffects: preview.effects
    },
    diagnostics: plan.diagnostics,
    uncertaintyStatus: "unknown",
    warnings: [
      "The projection is deterministic and conditional; no outcome probability, income forecast, creditor response, or professional directive is inferred.",
      ...plan.professionalReviewGates
    ],
    disagreementWithOtherMethods: [],
    computationalBudget: {
      maxWallClockSeconds: 30,
      maxIterationsOrSamples: approval.request.horizonMonths * approval.request.accounts.length,
      memoryCeilingMb: 256
    },
    outcomeStatus: "completed"
  };
  const priorDebtPolicies = new Set(world.routes.filter((route) => route.id.startsWith(`${prefix}route:`)).map((route) => route.interventionPolicy));
  const proposedSafety = safetyProfile(world, plan);
  return {
    ...world,
    updatedAt: timestamp,
    case: {
      ...world.case,
      updatedAt: timestamp,
      actorSource,
      domainTags: [...new Set([...world.case.domainTags, "financial"])]
    },
    domainSafetyProfile: proposedSafety,
    graph: {
      nodes: [
        ...world.graph.nodes.filter((node) => !node.id.startsWith(prefix)),
        ...compiledTasks,
        compiledRouteNode,
        compiledDecisionNode
      ],
      edges: [...world.graph.edges.filter((edge) => !edge.id.startsWith(`${prefix}edge:`)), ...compiledEdges]
    },
    routes: [...world.routes.filter((route) => !route.id.startsWith(`${prefix}route:`)), selectedRoute],
    tasks: [...world.tasks.filter((task) => !task.id.startsWith(`${prefix}task:`)), ...compiledTasks],
    decisions: [...world.decisions.filter((decision) => !decision.id.startsWith(`${prefix}decision:`)), compiledDecision],
    monitoring: {
      ...world.monitoring,
      updatedAt: timestamp,
      actorSource,
      provenance: [...world.monitoring.provenance, `approved-debt-payoff:${preview.previewHash}`],
      tripwires: [
        ...world.monitoring.tripwires.filter((condition) => !priorConditions.has(condition)),
        ...plan.tripwires
      ].filter((condition, index, values) => values.indexOf(condition) === index),
      checks: [...world.monitoring.checks.filter((check) => !check.id.startsWith(`${prefix}monitor:`)), ...compiledChecks]
    },
    scenarioSpec: {
      ...world.scenarioSpec,
      updatedAt: timestamp,
      actorSource,
      interventionPolicies: [
        ...world.scenarioSpec.interventionPolicies.filter((policy) => !priorDebtPolicies.has(policy)),
        selectedRoute.interventionPolicy
      ].filter((policy, index, values) => values.indexOf(policy) === index),
      variables: [...new Set([...world.scenarioSpec.variables, "debt balances", "contractual minimum payments", "protected liquid buffer"])]
    },
    computationRuns: [...world.computationRuns.filter((run) => !run.id.startsWith(`${prefix}run:`)), computationRun]
  };
}
