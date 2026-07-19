import { z } from "zod";

export const CURRENT_SCHEMA_VERSION = 1;

const isoDate = z.string().datetime({ offset: true });
const nonEmpty = z.string().min(1);

export const actorSourceSchema = z.object({
  actorId: nonEmpty,
  actorType: z.enum(["user", "system", "ai", "import", "engine"]),
  source: nonEmpty
});

export const baseRecordSchema = z.object({
  id: nonEmpty,
  schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
  createdAt: isoDate,
  updatedAt: isoDate.optional(),
  actorSource: actorSourceSchema.optional(),
  provenance: z.array(nonEmpty).default([])
});

export const horizonSchema = z.object({
  label: nonEmpty,
  startsAt: isoDate.optional(),
  endsAt: isoDate.optional()
});

export const domainSafetyProfileSchema = z.object({
  sensitiveDomainFlags: z.array(z.enum(["medical", "legal", "financial", "safety", "employment", "mental_health", "other"])),
  harmConstraints: z.array(nonEmpty),
  escalationTriggers: z.array(nonEmpty),
  nonProfessionalBoundaryText: nonEmpty,
  blockedRecommendationClasses: z.array(nonEmpty)
});

export const outcomeContractSchema = baseRecordSchema.extend({
  targetOutcome: nonEmpty,
  successCriteria: z.array(nonEmpty).min(1),
  nonGoals: z.array(nonEmpty).default([]),
  resolutionRule: nonEmpty,
  maintenanceCondition: nonEmpty.optional(),
  minimumAcceptableResult: nonEmpty
});

export const currentRealitySchema = baseRecordSchema.extend({
  baselineState: nonEmpty,
  resources: z.array(nonEmpty),
  constraints: z.array(nonEmpty),
  stakeholders: z.array(nonEmpty).default([]),
  knownFacts: z.array(nonEmpty).default([]),
  unknowns: z.array(nonEmpty).default([]),
  staleAssumptions: z.array(nonEmpty).default([])
});

export const probabilityAssessmentSchema = baseRecordSchema.extend({
  eventDefinition: nonEmpty,
  targetEstimand: z.enum(["observational", "interventional", "counterfactual", "decision_policy", "scenario_event"]),
  horizon: horizonSchema,
  policyContext: nonEmpty,
  modelClass: nonEmpty,
  assumptionSet: z.array(nonEmpty).min(1),
  evidenceBasis: z.array(nonEmpty),
  valueMode: z.enum(["numeric", "credal_interval", "unquantified"]),
  numericProbability: z.number().min(0).max(1).optional(),
  credalRange: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]).optional(),
  qualitativeStatus: z.enum(["insufficient_history", "ambiguous", "not_quantified", "ordinal_only"]).optional(),
  priorSourceType: z.enum(["data_estimated", "user_elicited", "expert_elicited", "heuristic", "none"]),
  calibrationScope: z.object({
    referenceClass: nonEmpty.optional(),
    comparableHistoryCount: z.number().int().nonnegative().optional(),
    resolvedOutcomeCount: z.number().int().nonnegative().optional(),
    resolutionRule: nonEmpty.optional(),
    status: z.enum(["calibrated", "insufficient_history", "uncalibrated", "not_applicable"])
  }),
  uncertaintyStatus: z.enum(["narrow", "moderate", "wide", "unknown", "conflicting"]),
  semantics: z.enum(["marginal_event", "partition_member", "route_outcome_under_policy", "decision_weight", "resource_share"])
}).superRefine((value, ctx) => {
  if (value.valueMode === "numeric" && value.numericProbability === undefined) {
    ctx.addIssue({ code: "custom", path: ["numericProbability"], message: "numeric value mode requires numericProbability." });
  }
  if (value.valueMode !== "numeric" && value.numericProbability !== undefined) {
    ctx.addIssue({ code: "custom", path: ["numericProbability"], message: "non-numeric assessments cannot carry numericProbability." });
  }
  if (value.valueMode === "credal_interval") {
    if (!value.credalRange) {
      ctx.addIssue({ code: "custom", path: ["credalRange"], message: "credal_interval value mode requires credalRange." });
    } else if (value.credalRange[0] > value.credalRange[1]) {
      ctx.addIssue({ code: "custom", path: ["credalRange"], message: "credalRange lower bound must be <= upper bound." });
    }
  }
  if (value.valueMode !== "credal_interval" && value.credalRange !== undefined) {
    ctx.addIssue({ code: "custom", path: ["credalRange"], message: "non-interval assessments cannot carry credalRange." });
  }
  if (value.valueMode === "unquantified" && !value.qualitativeStatus) {
    ctx.addIssue({ code: "custom", path: ["qualitativeStatus"], message: "unquantified assessments require qualitativeStatus." });
  }
});

export const routeChoiceWeightSchema = z.object({
  choiceSetId: nonEmpty,
  weight: z.number().min(0).max(1),
  rationale: nonEmpty
});

export const portfolioAllocationWeightSchema = z.object({
  resourceBudgetId: nonEmpty,
  weight: z.number().min(0).max(1),
  rationale: nonEmpty
});

export const utilityAssessmentSchema = z.object({
  utilityFunctionId: nonEmpty,
  scale: nonEmpty,
  direction: z.enum(["maximize", "minimize"]),
  transform: nonEmpty,
  expectedUtility: z.number(),
  terms: z.array(z.object({
    id: nonEmpty,
    label: nonEmpty,
    weight: z.number(),
    unit: nonEmpty,
    defaulted: z.boolean()
  }))
});

export const routeScenarioSchema = baseRecordSchema.extend({
  outcomeContractId: nonEmpty,
  pathNarrative: nonEmpty,
  interventionPolicy: nonEmpty,
  outcomeProbabilityAssessment: probabilityAssessmentSchema,
  routeChoiceWeight: routeChoiceWeightSchema.optional(),
  portfolioAllocationWeights: z.record(z.string(), portfolioAllocationWeightSchema).default({}),
  utility: utilityAssessmentSchema,
  downsideExposure: z.number(),
  regret: z.number(),
  robustness: z.enum(["not_established", "weak", "moderate", "strong"]),
  valueOfInformation: z.number().nonnegative(),
  leadingIndicators: z.array(nonEmpty),
  decisionTriggers: z.array(nonEmpty)
});

export const graphLayerSchema = z.enum(["strategic", "operational", "epistemic"]);
export const taskExecutionStatusSchema = z.enum(["queued", "in_progress", "blocked", "completed", "cancelled"]);
export const taskExecutionSchema = z.object({
  status: taskExecutionStatusSchema,
  updatedAt: isoDate,
  rationale: nonEmpty,
  completionEvidenceIds: z.array(nonEmpty).default([]),
  completionEvidenceClaims: z.array(z.object({ requirement: nonEmpty, evidenceId: nonEmpty })).optional()
});
export const taskCompletionContractSchema = z.object({
  deliverable: nonEmpty,
  requiredEvidence: z.array(nonEmpty).min(1).max(20),
  projectId: nonEmpty,
  sourceTaskId: nonEmpty,
  approvedPreviewHash: nonEmpty
});
export const taskActivationGateSchema = z.object({
  id: nonEmpty,
  kind: z.enum(["access", "approval", "consent"]),
  owner: nonEmpty,
  criterion: nonEmpty,
  requiredEvidence: z.array(nonEmpty).min(1).max(20),
  status: z.enum(["pending", "satisfied"]),
  evidenceClaims: z.array(z.object({ requirement: nonEmpty, evidenceId: nonEmpty })).optional(),
  resolvedAt: isoDate.optional(),
  rationale: nonEmpty.optional()
}).superRefine((gate, context) => {
  if (new Set(gate.requiredEvidence).size !== gate.requiredEvidence.length) context.addIssue({ code: "custom", path: ["requiredEvidence"], message: "activation-gate evidence requirements must be unique" });
  if (gate.status === "satisfied") {
    const claims = gate.evidenceClaims ?? [];
    const claimRequirements = claims.map((claim) => claim.requirement);
    if (!gate.resolvedAt || !gate.rationale || new Set(claimRequirements).size !== claimRequirements.length || gate.requiredEvidence.some((requirement) => !claimRequirements.includes(requirement)) || claimRequirements.some((requirement) => !gate.requiredEvidence.includes(requirement))) {
      context.addIssue({ code: "custom", message: "satisfied activation gates require exact evidence coverage, resolution time, and rationale" });
    }
  }
});
export const graphNodeTypeSchema = z.enum([
  "outcome",
  "state",
  "gap",
  "scenario",
  "route",
  "action",
  "task",
  "milestone",
  "resource",
  "constraint",
  "evidence",
  "decision",
  "risk",
  "metric",
  "variable"
]);
export const graphEdgeTypeSchema = z.enum([
  "requires",
  "enables",
  "blocks",
  "sequence",
  "alternatives_to",
  "resolves",
  "targets",
  "measures",
  "updates",
  "assumes",
  "informs",
  "supports",
  "affects",
  "selects",
  "threatens",
  "causes"
]);

export const planGraphNodeSchema = z.object({
  id: nonEmpty,
  layer: graphLayerSchema,
  type: graphNodeTypeSchema,
  label: nonEmpty,
  status: z.enum(["known", "unknown", "assumed", "stale", "review_needed"]),
  payloadRef: nonEmpty.optional(),
  completionContract: taskCompletionContractSchema.optional(),
  activationGates: z.array(taskActivationGateSchema).optional(),
  execution: taskExecutionSchema.optional()
}).superRefine((node, context) => {
  if (node.execution && node.type !== "task") {
    context.addIssue({ code: "custom", path: ["execution"], message: "only task nodes may carry execution state" });
  }
  if (node.completionContract && node.type !== "task") {
    context.addIssue({ code: "custom", path: ["completionContract"], message: "only task nodes may carry a completion contract" });
  }
  if (node.activationGates?.length && node.type !== "task") {
    context.addIssue({ code: "custom", path: ["activationGates"], message: "only task nodes may carry activation gates" });
  }
  if (node.activationGates && new Set(node.activationGates.map((gate) => gate.id)).size !== node.activationGates.length) {
    context.addIssue({ code: "custom", path: ["activationGates"], message: "task activation gate ids must be unique" });
  }
  if (node.execution?.status === "in_progress" && node.activationGates?.some((gate) => gate.status === "pending")) {
    context.addIssue({ code: "custom", path: ["execution", "status"], message: "tasks cannot be in progress while an activation gate is pending" });
  }
  if (node.execution?.status === "completed" && node.execution.completionEvidenceIds.length === 0) {
    context.addIssue({
      code: "custom",
      path: ["execution", "completionEvidenceIds"],
      message: "completed tasks require accepted completion evidence"
    });
  }
  if (node.execution?.status === "completed" && node.completionContract) {
    const claims = node.execution.completionEvidenceClaims ?? [];
    const claimRequirements = claims.map((claim) => claim.requirement);
    const missing = node.completionContract.requiredEvidence.filter((requirement) => !claimRequirements.includes(requirement));
    const extra = claimRequirements.filter((requirement) => !node.completionContract!.requiredEvidence.includes(requirement));
    if (missing.length || extra.length || new Set(claimRequirements).size !== claimRequirements.length) {
      context.addIssue({ code: "custom", path: ["execution", "completionEvidenceClaims"], message: "completed project tasks must map each exact completion requirement to accepted evidence once" });
    }
    const claimedIds = new Set(claims.map((claim) => claim.evidenceId));
    const completionIds = new Set(node.execution.completionEvidenceIds);
    if (claimedIds.size !== completionIds.size || [...claimedIds].some((id) => !completionIds.has(id))) {
      context.addIssue({ code: "custom", path: ["execution", "completionEvidenceIds"], message: "completion evidence ids must exactly match the completion-claim evidence ids" });
    }
  }
});

export const planGraphEdgeSchema = z.object({
  id: nonEmpty,
  fromNodeId: nonEmpty,
  toNodeId: nonEmpty,
  type: graphEdgeTypeSchema,
  strength: z.enum(["weak", "moderate", "strong"]).optional(),
  confidence: z.enum(["low", "medium", "high"]).optional(),
  temporalDirection: z.enum(["forward", "backward", "bidirectional"]).optional(),
  mechanismAssumptions: z.array(nonEmpty).default([]),
  evidenceStatus: z.enum(["none", "weak", "mixed", "strong"]).optional(),
  identifiabilityStatus: z.enum(["identified", "partially_identified", "not_identified", "not_applicable"]).optional(),
  iterativeLoop: z.object({ exitCriteria: nonEmpty }).optional()
});

export const planGraphSchema = z.object({
  nodes: z.array(planGraphNodeSchema),
  edges: z.array(planGraphEdgeSchema)
});

export const evidenceRecordSchema = baseRecordSchema.extend({
  sourceType: z.enum(["manual_observation", "task_event", "metric_entry", "file_upload", "csv_import", "json_import", "note", "decision_journal"]),
  sourceRecordId: nonEmpty.optional(),
  observation: nonEmpty,
  timestamp: isoDate,
  affectedVariables: z.array(nonEmpty),
  affectedRoutes: z.array(nonEmpty),
  descriptiveStrength: z.enum(["weak", "moderate", "strong"]),
  direction: z.enum(["positive", "negative", "mixed", "neutral"]),
  reliability: z.enum(["low", "medium", "high", "unknown"]),
  freshness: z.enum(["fresh", "aging", "stale", "unknown"]),
  extractionConfidence: z.enum(["low", "medium", "high"]).optional(),
  dependencyLinks: z.array(nonEmpty).default([]),
  duplicateEvidenceLinks: z.array(nonEmpty).default([]),
  updateRuleId: nonEmpty.optional(),
  reviewStatus: z.enum(["applied", "review_needed", "no_change", "rejected"])
});

export const decisionRecordSchema = baseRecordSchema.extend({
  decisionPoint: nonEmpty,
  options: z.array(nonEmpty).min(1),
  chosenOption: nonEmpty.optional(),
  rejectedOptions: z.array(nonEmpty).default([]),
  rationale: nonEmpty,
  assumptions: z.array(nonEmpty),
  utilityTerms: utilityAssessmentSchema.shape.terms,
  tradeoffWeights: z.record(z.string(), z.number()),
  trigger: nonEmpty,
  reversibility: z.enum(["easy", "costly", "irreversible"]),
  approvalState: z.enum(["draft", "approved", "rejected"])
}).superRefine((decision, context) => {
  if (decision.chosenOption && !decision.options.includes(decision.chosenOption)) {
    context.addIssue({ code: "custom", path: ["chosenOption"], message: "chosenOption must be one of the options" });
  }
  const invalidRejected = decision.rejectedOptions.filter((option) => !decision.options.includes(option));
  if (invalidRejected.length) {
    context.addIssue({ code: "custom", path: ["rejectedOptions"], message: "rejectedOptions must be declared options" });
  }
  if (decision.approvalState === "approved" && !decision.chosenOption) {
    context.addIssue({ code: "custom", path: ["chosenOption"], message: "approved decisions require a chosenOption" });
  }
});

export const reinterviewPromptSchema = baseRecordSchema.extend({
  question: nonEmpty,
  reason: nonEmpty,
  affectedUncertainty: nonEmpty,
  expectedDecisionImpact: z.enum(["low", "medium", "high"]),
  urgency: z.enum(["low", "medium", "high"]),
  answerSchema: z.record(z.string(), z.unknown()),
  status: z.enum(["pending", "answered", "dismissed"]).default("pending"),
  response: z.object({
    answer: z.union([nonEmpty, z.array(nonEmpty).min(1)]),
    rationale: nonEmpty,
    respondedAt: isoDate,
    previewHash: nonEmpty
  }).optional(),
  dismissal: z.object({ rationale: nonEmpty, dismissedAt: isoDate }).optional()
}).superRefine((prompt, context) => {
  if (prompt.status === "answered" && !prompt.response) {
    context.addIssue({ code: "custom", path: ["response"], message: "answered prompts require a response" });
  }
  if (prompt.status === "dismissed" && !prompt.dismissal) {
    context.addIssue({ code: "custom", path: ["dismissal"], message: "dismissed prompts require a dismissal rationale" });
  }
  if (prompt.status !== "answered" && prompt.response) {
    context.addIssue({ code: "custom", path: ["response"], message: "only answered prompts may carry a response" });
  }
  if (prompt.status !== "dismissed" && prompt.dismissal) {
    context.addIssue({ code: "custom", path: ["dismissal"], message: "only dismissed prompts may carry dismissal metadata" });
  }
});

export const computationRunSchema = baseRecordSchema.extend({
  methodUsed: nonEmpty,
  inputSchemaVersions: z.array(z.number().int().positive()),
  inputsHash: nonEmpty,
  codeModelVersion: nonEmpty,
  randomSeed: z.number().int().optional(),
  outputs: z.record(z.string(), z.unknown()),
  diagnostics: z.array(nonEmpty),
  uncertaintyStatus: z.enum(["narrow", "moderate", "wide", "unknown", "failed_closed"]),
  warnings: z.array(nonEmpty),
  disagreementWithOtherMethods: z.array(nonEmpty).default([]),
  computationalBudget: z.object({
    maxWallClockSeconds: z.number().positive(),
    maxIterationsOrSamples: z.number().int().positive().optional(),
    memoryCeilingMb: z.number().int().positive().optional()
  }),
  outcomeStatus: z.enum(["completed", "timed_out", "crashed", "cancelled", "skipped"]),
  partialResults: z.object({
    incomplete: z.boolean(),
    requiresUserApprovalBeforeCommit: z.boolean(),
    payload: z.record(z.string(), z.unknown())
  }).optional()
});

export const monitoringCheckSchema = baseRecordSchema.extend({
  kind: z.enum(["tripwire", "stop_loss"]),
  label: nonEmpty,
  condition: nonEmpty,
  dueAt: isoDate.optional(),
  status: z.enum(["watching", "overdue", "triggered", "cleared"]),
  statusReason: nonEmpty.optional(),
  lastEvaluatedAt: isoDate.optional(),
  triggeredAt: isoDate.optional(),
  clearedAt: isoDate.optional(),
  routeIds: z.array(nonEmpty).default([]),
  taskIds: z.array(nonEmpty).default([]),
  evidenceIds: z.array(nonEmpty).default([])
});

export const monitoringContractSchema = baseRecordSchema.extend({
  tripwires: z.array(nonEmpty),
  reinterviewCadence: nonEmpty,
  driftMetrics: z.array(nonEmpty),
  stopLosses: z.array(nonEmpty),
  checks: z.array(monitoringCheckSchema).default([]),
  notificationPreferences: z.object({
    onLaunchDigest: z.boolean(),
    osNotifications: z.boolean(),
    highUrgencyOnly: z.boolean()
  })
});

export const scenarioSpecSchema = baseRecordSchema.extend({
  queryType: z.enum(["forecast", "decision", "causal", "counterfactual"]),
  referencePolicy: nonEmpty,
  interventionPolicies: z.array(nonEmpty),
  variables: z.array(nonEmpty),
  scenarioEvents: z.array(z.object({
    id: nonEmpty,
    label: nonEmpty,
    semantics: z.enum(["partitioned", "overlapping", "ranked_qualitative"]),
    probabilityAssessmentId: nonEmpty.optional(),
    resolutionRule: nonEmpty
  })),
  resolutionScoringContract: nonEmpty
});

export const planVersionSchema = baseRecordSchema.extend({
  caseId: nonEmpty,
  parentVersionId: nonEmpty.optional(),
  trigger: z.enum(["initial_compile", "approved_replan", "manual_edit", "import", "restore", "computation"]),
  snapshotHash: nonEmpty,
  ledgerSequence: z.number().int().nonnegative(),
  ledgerHash: nonEmpty,
  changeSummary: nonEmpty,
  tags: z.array(nonEmpty)
});

export const planTemplateSchema = baseRecordSchema.extend({
  name: nonEmpty,
  domainTags: z.array(nonEmpty),
  description: nonEmpty,
  archetype: z.enum(["business_launch", "skill_acquisition", "decision_evaluation"]),
  ontologySkeleton: z.record(z.string(), z.unknown()),
  commonRouteShapes: z.array(nonEmpty),
  riskCategories: z.array(nonEmpty),
  evidenceTypes: z.array(nonEmpty),
  interviewFocusAreas: z.array(nonEmpty),
  customizationPoints: z.array(nonEmpty),
  version: nonEmpty
});

export const planningCaseSchema = baseRecordSchema.extend({
  userGoal: nonEmpty,
  horizon: horizonSchema,
  domainTags: z.array(nonEmpty),
  privacyTags: z.array(nonEmpty),
  status: z.enum(["interviewing", "draft", "active", "archived"])
});

export const planningWorldSchema = baseRecordSchema.extend({
  case: planningCaseSchema,
  domainSafetyProfile: domainSafetyProfileSchema.optional(),
  utilityPreferences: z.record(z.string(), z.unknown()).default({}),
  outcome: outcomeContractSchema,
  currentReality: currentRealitySchema,
  graph: planGraphSchema,
  scenarioSpec: scenarioSpecSchema,
  routes: z.array(routeScenarioSchema).min(1),
  tasks: z.array(planGraphNodeSchema).default([]),
  decisions: z.array(decisionRecordSchema).default([]),
  evidence: z.array(evidenceRecordSchema).default([]),
  reinterviewQueue: z.array(reinterviewPromptSchema).default([]),
  monitoring: monitoringContractSchema,
  planVersions: z.array(planVersionSchema).default([]),
  computationRuns: z.array(computationRunSchema).default([])
});

export type PlanningWorld = z.infer<typeof planningWorldSchema>;
export type PlanningCase = z.infer<typeof planningCaseSchema>;
export type ActorSource = z.infer<typeof actorSourceSchema>;
export type ProbabilityAssessment = z.infer<typeof probabilityAssessmentSchema>;
export type RouteScenario = z.infer<typeof routeScenarioSchema>;
export type EvidenceRecord = z.infer<typeof evidenceRecordSchema>;
export type PlanVersion = z.infer<typeof planVersionSchema>;
export type MonitoringCheck = z.infer<typeof monitoringCheckSchema>;
