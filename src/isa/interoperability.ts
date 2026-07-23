import { z } from "zod";

const nonEmpty = z.string().trim().min(1);
const isoDateTime = z.string().datetime({ offset: true });
const identifier = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/);
const sha256Hash = z.string().regex(/^[a-z][a-z0-9-]*:([a-f0-9]{64})$/);
const uuidIdentifier = (prefix: string) => z.string().regex(new RegExp(`^${prefix}_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`));

export const purposeAnalysisKindSchema = z.enum([
  "forecast",
  "decision",
  "experiment",
  "evaluation",
  "causal_analysis",
  "model_analysis"
]);

const authorityPostureSchema = z.object({
  status: z.enum(["approved", "provisional", "insufficient", "disputed", "revoked"]),
  authorityIds: z.array(identifier),
  humanAttested: z.boolean(),
  machineValidated: z.boolean()
}).strict();

const criterionPurposeLinkSchema = z.object({
  criterionId: uuidIdentifier("isc"),
  criterionRevisionId: uuidIdentifier("iscr"),
  statement: nonEmpty.max(2_000),
  scope: nonEmpty.max(2_000),
  horizon: z.object({
    startsAt: isoDateTime.optional(),
    endsAt: isoDateTime,
    timezone: nonEmpty,
    temporalMode: z.enum(["point", "deadline", "interval", "recurring", "continuous_guard", "persistent"])
  }).strict(),
  relationship: z.enum(["informs_decision", "protects_criterion", "evaluates_criterion", "clarifies_fog"]),
  authority: authorityPostureSchema
}).strict();

const measurementSliceSchema = z.object({
  measurementDefinitionId: uuidIdentifier("imd"),
  revisionId: uuidIdentifier("imdr"),
  label: nonEmpty,
  quantity: nonEmpty,
  unit: nonEmpty,
  population: nonEmpty,
  window: nonEmpty,
  calculationId: identifier,
  knownLimitations: z.array(nonEmpty)
}).strict();

const decisionPurposeSchema = z.object({
  decisionId: identifier,
  question: nonEmpty.max(2_000),
  actionIds: z.array(identifier).min(2).max(100),
  resultWouldChangeDecision: nonEmpty.max(2_000),
  decisionRuleProfile: z.enum([
    "expected_utility/1",
    "maximin/1",
    "minimax_regret/1",
    "satisficing/1",
    "robust_expected_utility/1",
    "value_of_information/1"
  ])
}).strict();

export const analysisPurposeSliceSchema = z.object({
  contractVersion: z.literal("1.0"),
  schemaName: z.literal("omnplanning.analysis-purpose-slice"),
  sliceId: uuidIdentifier("aps"),
  createdAt: isoDateTime,
  expiresAt: isoDateTime,
  recipient: z.object({
    runtimeId: z.literal("omndiction"),
    capabilityId: identifier,
    trustBoundary: z.enum(["local_account", "authenticated_remote"])
  }).strict(),
  source: z.object({
    artifactId: uuidIdentifier("isa"),
    artifactVersion: z.number().int().positive(),
    artifactRevisionId: uuidIdentifier("isar"),
    semanticRootHash: sha256Hash
  }).strict(),
  purpose: z.object({
    analysisKind: purposeAnalysisKindSchema,
    criterionLinks: z.array(criterionPurposeLinkSchema).min(1).max(100),
    fogIds: z.array(uuidIdentifier("ifg")).max(100),
    decision: decisionPurposeSchema.optional(),
    measurements: z.array(measurementSliceSchema).max(100)
  }).strict(),
  informationCutoff: isoDateTime,
  requestedContract: z.object({
    capabilityId: identifier,
    contractVersion: nonEmpty,
    querySemantics: z.enum([
      "descriptive",
      "passive_forecast",
      "action_conditioned_scenario",
      "causal_effect",
      "decision_analysis",
      "model_evaluation"
    ])
  }).strict(),
  prohibitedUses: z.array(nonEmpty).min(1).max(100),
  authority: z.object({
    reviewedBy: identifier,
    reviewedAt: isoDateTime,
    disclosureApproved: z.literal(true),
    actionAuthority: z.enum(["not_requested", "approved", "provisional", "insufficient", "disputed"])
  }).strict(),
  disclosureManifest: z.object({
    fieldsDisclosed: z.array(nonEmpty).min(1).max(500),
    fieldsRedacted: z.array(nonEmpty).max(500),
    fieldsOmitted: z.array(nonEmpty).max(500),
    sensitivity: z.enum(["public", "internal", "confidential", "restricted"]),
    containsPersonalData: z.boolean(),
    reviewState: z.literal("human_approved")
  }).strict(),
  reconciliationToken: nonEmpty.max(512),
  extensions: z.record(z.string(), z.unknown()).default({})
}).strict().superRefine((slice, context) => {
  const createdAt = Date.parse(slice.createdAt);
  const expiresAt = Date.parse(slice.expiresAt);
  const cutoff = Date.parse(slice.informationCutoff);
  const reviewedAt = Date.parse(slice.authority.reviewedAt);
  if (expiresAt <= createdAt) {
    context.addIssue({ code: "custom", path: ["expiresAt"], message: "expiresAt must be after createdAt" });
  }
  if (cutoff > createdAt) {
    context.addIssue({ code: "custom", path: ["informationCutoff"], message: "informationCutoff cannot be after createdAt" });
  }
  if (reviewedAt > createdAt) {
    context.addIssue({ code: "custom", path: ["authority", "reviewedAt"], message: "reviewedAt cannot be after createdAt" });
  }
  if (["decision", "causal_analysis"].includes(slice.purpose.analysisKind) && !slice.purpose.decision) {
    context.addIssue({ code: "custom", path: ["purpose", "decision"], message: "decision and causal analyses require an explicit decision purpose" });
  }
  if (slice.recipient.capabilityId !== slice.requestedContract.capabilityId) {
    context.addIssue({ code: "custom", path: ["recipient", "capabilityId"], message: "recipient capability must match requested contract capability" });
  }
});

export type AnalysisPurposeSlice = z.infer<typeof analysisPurposeSliceSchema>;

const executionBudgetSchema = z.object({
  wallClockMs: z.number().int().nonnegative(),
  iterations: z.number().int().nonnegative().optional(),
  samples: z.number().int().nonnegative().optional(),
  memoryBytes: z.number().int().nonnegative().optional()
}).strict();

export const analysisReceiptSchema = z.object({
  contractVersion: z.literal("1.0"),
  schemaName: z.literal("omndiction.analysis-receipt"),
  receiptId: uuidIdentifier("ar"),
  analysisId: identifier,
  purpose: z.object({
    sliceId: uuidIdentifier("aps"),
    sliceHash: z.string().regex(/^aps-v1:[a-f0-9]{64}$/),
    sourceArtifactId: uuidIdentifier("isa"),
    sourceArtifactVersion: z.number().int().positive(),
    sourceSemanticRootHash: sha256Hash
  }).strict(),
  runtime: z.object({
    runtimeId: z.literal("omndiction"),
    runtimeVersion: nonEmpty,
    executableHash: sha256Hash,
    capabilityManifestHash: sha256Hash,
    environmentHash: sha256Hash,
    authenticatedIdentity: z.boolean(),
    trustBoundary: z.enum(["local_account", "authenticated_remote"])
  }).strict(),
  analysisKind: purposeAnalysisKindSchema,
  status: z.enum(["completed", "partial", "refused", "cancelled", "failed", "insufficient"]),
  startedAt: isoDateTime,
  finishedAt: isoDateTime,
  informationCutoff: isoDateTime,
  request: z.object({
    contractName: identifier,
    contractVersion: nonEmpty,
    requestHash: sha256Hash,
    machineValidatedPurposeClaims: z.array(nonEmpty),
    humanAttestedPurposeClaims: z.array(nonEmpty),
    prohibitedUseChecks: z.array(z.object({ use: nonEmpty, status: z.enum(["passed", "refused", "not_applicable"]) }).strict()).min(1),
    disclosedFields: z.array(nonEmpty).min(1),
    redactedFields: z.array(nonEmpty),
    omittedFields: z.array(nonEmpty)
  }).strict(),
  method: z.object({
    capabilityId: identifier,
    capabilityVersion: nonEmpty,
    querySemantics: z.enum([
      "descriptive",
      "passive_forecast",
      "action_conditioned_scenario",
      "causal_effect",
      "decision_analysis",
      "model_evaluation"
    ]),
    modelIds: z.array(identifier),
    protocolProfiles: z.array(nonEmpty),
    assumptionIds: z.array(identifier),
    uncertaintyRepresentation: nonEmpty,
    executionDeterminism: z.enum(["bitwise", "seeded_environment_bound", "statistical", "deterministic"]),
    causalIdentification: z.object({ profile: nonEmpty, estimand: nonEmpty, assumptions: z.array(nonEmpty), status: z.enum(["identified", "partially_identified", "not_identified"]) }).strict().optional(),
    decisionRule: nonEmpty.optional()
  }).strict(),
  completeness: z.object({
    status: z.enum(["complete", "partial", "budget_ended"]),
    guarantee: z.enum(["complete_for_recorded_inputs", "partial", "unknown"]),
    budget: executionBudgetSchema,
    examined: z.number().int().nonnegative(),
    unexamined: z.number().int().nonnegative().optional(),
    anytimeCertificate: nonEmpty.optional()
  }).strict(),
  outputs: z.object({
    resultHash: sha256Hash,
    ledgerReferences: z.array(identifier),
    resultRole: z.enum(["analytical_context", "candidate_evidence", "model_quality_evidence", "resolution_record", "score_record"]),
    actionability: z.enum(["actionable", "informational", "insufficient"]),
    summary: nonEmpty.max(4_000),
    decisionChangeInterpretation: nonEmpty.max(4_000).optional()
  }).strict(),
  forecastLifecycle: z.object({
    resolutionRuleId: identifier.optional(),
    scoringPlanId: identifier.optional(),
    resolvedOutcomeId: identifier.optional(),
    scoreRecordId: identifier.optional(),
    criterionEvaluationCreated: z.literal(false)
  }).strict(),
  validation: z.object({
    warnings: z.array(nonEmpty),
    structurallyRelevant: z.boolean(),
    humanRelevanceAttested: z.boolean()
  }).strict(),
  extensions: z.record(z.string(), z.unknown()).default({})
}).strict().superRefine((receipt, context) => {
  if (Date.parse(receipt.finishedAt) < Date.parse(receipt.startedAt)) {
    context.addIssue({ code: "custom", path: ["finishedAt"], message: "finishedAt cannot precede startedAt" });
  }
  if (receipt.status === "completed" && receipt.completeness.status !== "complete") {
    context.addIssue({ code: "custom", path: ["completeness", "status"], message: "completed analyses require complete status" });
  }
  if (receipt.completeness.status !== "complete" && receipt.outputs.actionability === "actionable" && !receipt.completeness.anytimeCertificate) {
    context.addIssue({ code: "custom", path: ["outputs", "actionability"], message: "incomplete output requires an anytime certificate to be actionable" });
  }
  if (receipt.method.querySemantics === "causal_effect" && !receipt.method.causalIdentification) {
    context.addIssue({ code: "custom", path: ["method", "causalIdentification"], message: "causal output requires identification provenance" });
  }
  if (receipt.outputs.resultRole !== "resolution_record" && receipt.forecastLifecycle.resolvedOutcomeId) {
    context.addIssue({ code: "custom", path: ["forecastLifecycle", "resolvedOutcomeId"], message: "only a resolution record may identify a resolved outcome" });
  }
});

export type AnalysisReceipt = z.infer<typeof analysisReceiptSchema>;
