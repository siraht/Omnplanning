import { z } from "zod";
import { actorSourceSchema } from "../domain/schema.js";
import { applicabilityExpressionSchema, ISA_APPLICABILITY_LANGUAGE } from "./rules.js";

export const ISA_SCHEMA_VERSION = 1 as const;

const nonEmpty = z.string().trim().min(1);
const isoDateTime = z.string().datetime({ offset: true });
const hash = (prefix: string) => z.string().regex(new RegExp(`^${prefix}:[a-f0-9]{64}$`));
const machineId = (prefix: string) => z.string().regex(
  new RegExp(`^${prefix}_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)
);
const revisionId = (prefix: string) => machineId(`${prefix}r`);

export const sensitivitySchema = z.enum(["public", "internal", "confidential", "restricted"]);
export const governanceProfileSchema = z.enum(["essential", "standard", "governed"]);
export const scopeTypeSchema = z.enum(["task", "case", "project", "program", "portfolio", "life_direction", "system"]);

/** Frozen provenance wrapper shared by every normalized immutable entity revision. */
function revisionEnvelope<T extends z.ZodTypeAny>(
  entityType: string,
  entityPrefix: string,
  contentSchema: T
) {
  return z.object({
    entityType: z.literal(entityType),
    entityId: machineId(entityPrefix),
    revisionId: revisionId(entityPrefix),
    schemaVersion: z.literal(ISA_SCHEMA_VERSION),
    createdAt: isoDateTime,
    actorSource: actorSourceSchema,
    provenance: z.array(nonEmpty).default([]),
    content: contentSchema,
    componentHash: hash("isa-component-v1")
  }).strict();
}

export const authorityReferenceSchema = z.object({
  authorityId: nonEmpty,
  role: z.enum(["principal", "stakeholder", "professional", "regulator", "system_owner", "reviewer"]),
  scope: nonEmpty,
  adjudicationMode: z.enum(["self_attestation", "explicit_approval", "independent_review", "external_record"])
}).strict();

export const principalStatementRevisionSchema = revisionEnvelope("principal_statement", "ips", z.object({
  verbatimText: nonEmpty,
  speakerOrSource: nonEmpty,
  authorityScope: nonEmpty,
  capturedAt: isoDateTime,
  consent: z.enum(["explicit", "implicit_for_self", "withheld", "unknown"]),
  sensitivity: sensitivitySchema,
  clarificationOfIds: z.array(machineId("ips")).default([]),
  supersedesIds: z.array(machineId("ips")).default([])
}).strict());

export const intentFacetRevisionSchema = revisionEnvelope("intent_facet", "ifc", z.object({
  label: nonEmpty,
  surface: z.enum(["problem", "vision", "goal", "boundary", "stakeholder_obligation", "principle", "constraint"]),
  sourceStatementIds: z.array(machineId("ips")),
  sourceSpans: z.array(z.object({ statementId: machineId("ips"), start: z.number().int().nonnegative(), end: z.number().int().positive() }).strict()),
  derivationType: z.enum(["direct_restatement", "interpretation", "safety_derivation", "stakeholder_obligation", "technical_necessity"]),
  rationale: nonEmpty,
  materiality: z.enum(["load_bearing", "important", "contextual"]),
  reviewState: z.enum(["proposed", "reviewed", "rejected"])
}).strict());

export const problemRevisionSchema = revisionEnvelope("problem", "ipb", z.object({
  statement: nonEmpty,
  whyItMatters: nonEmpty,
  sourceStatementIds: z.array(machineId("ips")).min(1)
}).strict());

export const visionRevisionSchema = revisionEnvelope("vision", "ivs", z.object({
  experientialDescription: nonEmpty,
  boundaries: z.array(nonEmpty),
  sourceStatementIds: z.array(machineId("ips")).min(1)
}).strict());

export const goalRevisionSchema = revisionEnvelope("goal", "igl", z.object({
  statement: nonEmpty,
  scope: nonEmpty,
  horizon: nonEmpty,
  sourceStatementIds: z.array(machineId("ips")).min(1)
}).strict());

export const stakeholderRevisionSchema = revisionEnvelope("stakeholder", "ist", z.object({
  identityOrRole: nonEmpty,
  affectedAreas: z.array(nonEmpty).min(1),
  decisionAuthority: z.array(nonEmpty),
  consentRequirement: z.enum(["none", "notice", "explicit_consent", "formal_approval"]),
  recognizedAuthorityScope: nonEmpty,
  approvalEvidenceContract: nonEmpty.optional(),
  approvalExpiryOrRevocationRule: nonEmpty.optional(),
  tensionIds: z.array(machineId("itn")).default([]),
  reviewTrigger: nonEmpty,
  sensitivity: sensitivitySchema
}).strict());

export const stakeholderTensionRevisionSchema = revisionEnvelope("stakeholder_tension", "itn", z.object({
  affectedCriterionIds: z.array(machineId("isc")).min(1),
  stakeholderAuthority: z.array(z.object({ stakeholderId: machineId("ist"), protectedRights: z.array(nonEmpty), authorityScope: nonEmpty }).strict()).min(2),
  negotiationOrEscalation: nonEmpty,
  permittedDecisionRule: nonEmpty.optional(),
  reviewTrigger: nonEmpty
}).strict());

export const principleRevisionSchema = revisionEnvelope("principle", "ipr", z.object({
  statement: nonEmpty,
  rationale: nonEmpty,
  applicabilityScope: nonEmpty,
  affectedDomains: z.array(nonEmpty),
  substrateIndependent: z.boolean()
}).strict());

export const applicabilitySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("unconditional") }).strict(),
  z.object({
    kind: z.literal("conditional"),
    languageVersion: z.literal(ISA_APPLICABILITY_LANGUAGE),
    expression: applicabilityExpressionSchema,
    activationEventRequired: z.boolean(),
    protectedObligationBypassReviewed: z.boolean()
  }).strict()
]);

export const constraintRevisionSchema = revisionEnvelope("constraint", "icn", z.object({
  statement: nonEmpty,
  authority: z.array(authorityReferenceSchema).min(1),
  applicability: applicabilitySchema,
  reviewCondition: nonEmpty,
  derivedAntiCriterionIds: z.array(machineId("isc")).default([]),
  nonCompensable: z.literal(true)
}).strict());

export const outOfScopeRevisionSchema = revisionEnvelope("out_of_scope", "ios", z.object({
  excludedOutcomeOrCapability: nonEmpty,
  rationale: nonEmpty,
  scope: nonEmpty,
  derivedAntiCriterionIds: z.array(machineId("isc")).default([]),
  probePossible: z.boolean()
}).strict());

export const assumptionUseSchema = z.enum([
  "intent_derivation", "measurement", "planning", "forecasting", "causal_identification", "utility", "operations"
]);

export const assumptionRevisionSchema = revisionEnvelope("assumption", "ias", z.object({
  label: nonEmpty,
  statement: nonEmpty,
  semanticScope: nonEmpty,
  origin: nonEmpty,
  use: assumptionUseSchema,
  reviewState: z.enum(["proposed", "accepted_provisional", "supported", "refuted", "stale", "retired"]),
  adverseEvidenceOrReviewMethod: nonEmpty.optional(),
  evidenceIds: z.array(nonEmpty).default([]),
  owner: nonEmpty,
  reviewAt: isoDateTime.optional(),
  expiryTrigger: nonEmpty.optional(),
  affectedEntityIds: z.array(nonEmpty),
  normative: z.boolean()
}).strict());

export const measurementDefinitionRevisionSchema = revisionEnvelope("measurement_definition", "imd", z.object({
  label: nonEmpty,
  purpose: nonEmpty,
  estimandOrQuantity: nonEmpty,
  population: nonEmpty,
  inclusionRules: z.array(nonEmpty),
  exclusionRules: z.array(nonEmpty),
  samplingFrame: nonEmpty,
  unit: nonEmpty,
  scale: nonEmpty,
  direction: z.enum(["higher_better", "lower_better", "target_range", "descriptive"]),
  validRange: z.tuple([z.number().finite(), z.number().finite()]).optional(),
  timezone: nonEmpty,
  clock: nonEmpty,
  window: nonEmpty,
  aggregation: nonEmpty,
  percentile: z.number().min(0).max(100).optional(),
  roundingRule: nonEmpty,
  dataSource: nonEmpty,
  missingDataTreatment: nonEmpty,
  outlierPolicy: nonEmpty,
  qualityGates: z.array(nonEmpty),
  instrumentCalibration: nonEmpty.optional(),
  precision: z.number().positive().optional(),
  detectionLimit: z.number().finite().optional(),
  measurementErrorModel: nonEmpty.optional(),
  unitConversionProvenance: z.array(nonEmpty).default([]),
  calculationId: nonEmpty,
  proxyLimitations: z.array(nonEmpty),
  gamingRisks: z.array(nonEmpty),
  compatibility: nonEmpty,
  supersedesRevisionId: revisionId("imd").optional(),
  normative: z.boolean()
}).strict().superRefine((measurement, context) => {
  if (measurement.validRange && measurement.validRange[0] > measurement.validRange[1]) {
    context.addIssue({ code: "custom", path: ["validRange"], message: "measurement valid range must be ordered" });
  }
}));

export const criterionHorizonSchema = z.object({
  mode: z.enum(["point", "deadline", "window", "recurring", "continuous_guard"]),
  startsAt: isoDateTime.optional(),
  endsAt: isoDateTime.optional(),
  timezone: nonEmpty,
  calendar: nonEmpty,
  boundary: z.enum(["closed", "open", "left_closed", "right_closed"]),
  recurrenceRule: nonEmpty.optional(),
  gracePeriod: nonEmpty.optional(),
  observationLatency: nonEmpty.optional(),
  clockSource: nonEmpty
}).strict().superRefine((horizon, context) => {
  if (["deadline", "window", "continuous_guard"].includes(horizon.mode) && !horizon.endsAt) {
    context.addIssue({ code: "custom", path: ["endsAt"], message: `${horizon.mode} requires endsAt` });
  }
  if (horizon.mode === "recurring" && !horizon.recurrenceRule) {
    context.addIssue({ code: "custom", path: ["recurrenceRule"], message: "recurring horizon requires recurrenceRule" });
  }
});

export const evidenceRoleSchema = z.enum([
  "supports", "refutes", "resolves", "authorizes", "measures", "context_only", "provenance_only"
]);

export const verificationTypeSchema = z.enum([
  "deterministic_assertion",
  "quantitative_threshold",
  "windowed_rate",
  "document_or_artifact_review",
  "human_experience_rubric",
  "external_authority_approval",
  "statistical_model_evaluation",
  "forecast_resolution",
  "causal_identification_gate",
  "cross_system_probe"
]);

export const observationCoverageSchema = z.object({
  required: z.boolean(),
  opportunityModel: nonEmpty.optional(),
  expectedOpportunitiesOrDuration: nonEmpty.optional(),
  observableOpportunitiesOrDuration: nonEmpty.optional(),
  monitoredPopulationOrTime: nonEmpty.optional(),
  detectionSensitivity: z.number().min(0).max(1).optional(),
  detectionLimit: z.number().finite().optional(),
  expectedLatency: nonEmpty.optional(),
  missingOrCensoredIntervalsPolicy: nonEmpty,
  lateArrivalPolicy: nonEmpty,
  minimumCoverage: z.number().min(0).max(1).optional(),
  nonDetectionConclusion: z.enum(["none", "supports_absence_with_coverage", "bounded_upper_limit"])
}).strict().superRefine((coverage, context) => {
  if (coverage.required) {
    for (const field of ["opportunityModel", "monitoredPopulationOrTime", "expectedLatency", "minimumCoverage"] as const) {
      if (coverage[field] === undefined) context.addIssue({ code: "custom", path: [field], message: `required coverage needs ${field}` });
    }
  }
});

export const statisticalProtocolSchema = z.object({
  framework: z.enum(["frequentist", "bayesian", "conformal", "decision_theoretic"]),
  profile: nonEmpty,
  estimand: nonEmpty,
  uncertaintyOutput: nonEmpty,
  errorOrLossCriterion: nonEmpty,
  minimumEffectiveInformation: nonEmpty,
  stoppingRule: nonEmpty,
  multiplicityProfile: nonEmpty,
  missingnessProfile: nonEmpty,
  dependenceTreatment: nonEmpty,
  robustnessAndSensitivity: z.array(nonEmpty),
  distributionShiftProfile: nonEmpty,
  preregistered: z.boolean()
}).strict();

export const verificationCheckSchema = z.object({
  checkId: nonEmpty,
  type: verificationTypeSchema,
  procedure: nonEmpty,
  measurementDefinitionRevisionId: revisionId("imd").optional(),
  threshold: z.object({ operator: z.enum(["eq", "neq", "gt", "gte", "lt", "lte", "inside", "outside"]), values: z.array(z.number().finite()).min(1).max(2), unit: nonEmpty }).strict().optional(),
  scope: nonEmpty,
  samplingFrame: nonEmpty,
  evaluationWindow: nonEmpty,
  observationCoverage: observationCoverageSchema,
  requiredEvidenceRoles: z.array(evidenceRoleSchema).min(1),
  minimumQuality: nonEmpty,
  evaluatorCapabilityId: nonEmpty,
  evaluatorAuthority: z.array(authorityReferenceSchema).min(1),
  independenceRequirement: nonEmpty,
  freshnessPolicy: nonEmpty,
  missingDataPolicy: nonEmpty,
  disputedResultPolicy: nonEmpty,
  falsePositiveRisk: nonEmpty,
  falseNegativeRisk: nonEmpty,
  metricGamingRisk: nonEmpty,
  statisticalProtocol: statisticalProtocolSchema.optional(),
  evaluationMode: z.enum(["preapproved_automatic", "review_required", "external_approval_required"]),
  earliestEvidenceAt: isoDateTime.optional(),
  informationCutoff: isoDateTime.optional(),
  preregistrationLockedAt: isoDateTime.optional(),
  computationalBudget: z.object({ wallClockMs: z.number().int().positive(), iterations: z.number().int().positive().optional(), memoryBytes: z.number().int().positive().optional() }).strict().optional(),
  incompleteResultPolicy: z.enum(["indeterminate", "refuse", "informational_only"])
}).strict().superRefine((check, context) => {
  if (["quantitative_threshold", "windowed_rate", "statistical_model_evaluation"].includes(check.type) && !check.measurementDefinitionRevisionId) {
    context.addIssue({ code: "custom", path: ["measurementDefinitionRevisionId"], message: `${check.type} requires a frozen measurement definition` });
  }
  if (["quantitative_threshold", "windowed_rate"].includes(check.type) && !check.threshold) {
    context.addIssue({ code: "custom", path: ["threshold"], message: `${check.type} requires a threshold` });
  }
  if (check.type === "statistical_model_evaluation" && !check.statisticalProtocol) {
    context.addIssue({ code: "custom", path: ["statisticalProtocol"], message: "statistical evaluation requires a complete protocol" });
  }
  if (check.evaluationMode === "preapproved_automatic" && ![
    "deterministic_assertion", "quantitative_threshold", "cross_system_probe"
  ].includes(check.type)) {
    context.addIssue({ code: "custom", path: ["evaluationMode"], message: `${check.type} cannot be preapproved for automatic evaluation in v1` });
  }
});

export const verificationPolicyRevisionSchema = revisionEnvelope("verification_policy", "ivp", z.object({
  criterionId: machineId("isc"),
  criterionRevisionHash: hash("isa-component-v1"),
  owningArtifactVersion: z.number().int().positive(),
  checks: z.array(verificationCheckSchema).min(1),
  combiner: z.discriminatedUnion("operator", [
    z.object({ operator: z.literal("all") }).strict(),
    z.object({ operator: z.literal("any") }).strict(),
    z.object({ operator: z.literal("at_least"), threshold: z.number().int().positive() }).strict()
  ]),
  conflictRule: nonEmpty,
  policyEffectiveAt: isoDateTime,
  supersedesRevisionId: revisionId("ivp").optional()
}).strict().superRefine((policy, context) => {
  if (policy.combiner.operator === "at_least" && policy.combiner.threshold > policy.checks.length) {
    context.addIssue({ code: "custom", path: ["combiner", "threshold"], message: "check threshold exceeds the number of checks" });
  }
}));

export const criterionRevisionSchema = revisionEnvelope("criterion", "isc", z.object({
  displayKey: z.string().regex(/^ISC-[1-9][0-9]*$/),
  parentId: machineId("isc").optional(),
  claimRole: z.enum(["outcome", "anti", "guardrail", "antecedent", "epistemic", "authority", "process_integrity", "model_quality"]),
  temporalMode: z.enum(["point", "deadline", "window", "recurring", "continuous_guard"]),
  scopeRole: z.enum(["local", "inherited", "bridge"]),
  polarity: z.enum(["must_hold", "must_not_hold"]),
  statement: nonEmpty,
  rationale: nonEmpty,
  anchors: z.array(z.object({ kind: z.enum(["intent_facet", "derived_claim"]), id: nonEmpty, derivationRationale: nonEmpty.optional() }).strict()).min(1),
  scope: nonEmpty,
  horizon: criterionHorizonSchema,
  applicability: applicabilitySchema,
  resolutionRule: nonEmpty,
  adverseObservation: nonEmpty,
  verificationPolicyRevisionId: revisionId("ivp").optional(),
  authority: z.array(authorityReferenceSchema).min(1),
  obligationTier: z.enum(["required", "target", "stretch"]),
  compositionPolicy: z.discriminatedUnion("operator", [
    z.object({ operator: z.literal("all") }).strict(),
    z.object({ operator: z.literal("any") }).strict(),
    z.object({ operator: z.literal("at_least"), threshold: z.number().int().positive() }).strict()
  ]).optional(),
  atomicity: z.object({
    mode: z.enum(["leaf", "container"]),
    probes: z.array(z.object({ probeId: nonEmpty, predicate: nonEmpty, canFailIndependently: z.boolean() }).strict())
  }).strict(),
  relationships: z.array(z.object({ targetCriterionId: machineId("isc"), relation: z.enum(["depends_on", "tension_with", "supports", "contradicts", "refines"]), rationale: nonEmpty }).strict()),
  lifecycleState: z.enum(["active", "retired", "tombstone"]),
  createdInVersion: z.number().int().positive(),
  retiredInVersion: z.number().int().positive().optional(),
  splitFrom: z.array(machineId("isc")).default([]),
  mergedFrom: z.array(machineId("isc")).default([]),
  supersededBy: machineId("isc").optional(),
  protectedObligation: z.boolean()
}).strict().superRefine((criterion, context) => {
  if (criterion.claimRole === "anti" && criterion.polarity !== "must_not_hold") {
    context.addIssue({ code: "custom", path: ["polarity"], message: "anti criteria require must_not_hold over a positive forbidden predicate" });
  }
  if (criterion.protectedObligation && criterion.obligationTier !== "required") {
    context.addIssue({ code: "custom", path: ["obligationTier"], message: "protected obligations must be required" });
  }
  if (criterion.atomicity.mode === "leaf") {
    if (criterion.compositionPolicy) context.addIssue({ code: "custom", path: ["compositionPolicy"], message: "leaf criteria cannot compose children" });
    if (criterion.atomicity.probes.length !== 1) context.addIssue({ code: "custom", path: ["atomicity", "probes"], message: "a leaf criterion requires exactly one independently resolvable probe" });
    if (!criterion.verificationPolicyRevisionId) context.addIssue({ code: "custom", path: ["verificationPolicyRevisionId"], message: "a leaf criterion requires one authoritative verification policy" });
  } else {
    if (!criterion.compositionPolicy) context.addIssue({ code: "custom", path: ["compositionPolicy"], message: "a container criterion requires a composition policy" });
    if (criterion.verificationPolicyRevisionId) context.addIssue({ code: "custom", path: ["verificationPolicyRevisionId"], message: "containers derive state from children and cannot carry a leaf verification policy" });
    if (criterion.atomicity.probes.length !== 0) context.addIssue({ code: "custom", path: ["atomicity", "probes"], message: "container criteria organize leaves and do not carry evidence probes" });
  }
}));

export const fogRevisionSchema = revisionEnvelope("fog", "ifg", z.object({
  question: nonEmpty.optional(),
  whyItMatters: nonEmpty,
  imprecisionReason: nonEmpty,
  affectedVisionIds: z.array(nonEmpty),
  affectedCriterionIds: z.array(machineId("isc")),
  affectedDecisionIds: z.array(nonEmpty),
  affectedRouteIds: z.array(nonEmpty),
  potentialInformationSources: z.array(nonEmpty),
  decisionImpact: z.object({ materiality: z.enum(["low", "medium", "high", "critical"]), provenance: nonEmpty, thresholdEffects: z.array(nonEmpty), valueEstimate: z.object({ lower: z.number(), upper: z.number(), unit: nonEmpty, decisionModelId: nonEmpty }).strict().optional() }).strict(),
  researchBudget: nonEmpty.optional(),
  stopRule: nonEmpty.optional(),
  nextObservationAt: isoDateTime.optional(),
  owner: nonEmpty,
  reviewTrigger: nonEmpty,
  disposition: z.enum(["captured", "question_stated", "researchable", "blocked", "graduated_to_criterion", "resolved_by_decision", "accepted_residual_uncertainty", "transferred", "dropped_with_rationale"]),
  resultingReference: nonEmpty.optional(),
  dispositionRationale: nonEmpty.optional(),
  inScope: z.boolean()
}).strict().superRefine((fog, context) => {
  if (["question_stated", "researchable", "graduated_to_criterion"].includes(fog.disposition) && !fog.question) {
    context.addIssue({ code: "custom", path: ["question"], message: `${fog.disposition} fog requires a precise question` });
  }
  if (["graduated_to_criterion", "resolved_by_decision", "accepted_residual_uncertainty", "transferred", "dropped_with_rationale"].includes(fog.disposition) && (!fog.resultingReference || !fog.dispositionRationale)) {
    context.addIssue({ code: "custom", path: ["resultingReference"], message: "disposition requires a resulting reference and rationale" });
  }
}));

export const traceRelationSchema = z.enum([
  "derived_from_statement", "derived_from_principle", "enforces_constraint", "protects_criterion",
  "pursues_criterion", "causal_hypothesis_for_criterion", "measures_criterion", "threatens_criterion",
  "requires_criterion", "informs_decision", "resolves_fog", "forecast_for_criterion",
  "evidence_for_criterion", "monitor_for_criterion", "invalidates_if_changed", "bridges_to_criterion"
]);

export const traceEdgeRevisionSchema = revisionEnvelope("trace_edge", "ite", z.object({
  sourceId: nonEmpty,
  sourceRevisionHash: hash("isa-component-v1"),
  targetId: nonEmpty,
  targetRevisionHash: hash("isa-component-v1"),
  relation: traceRelationSchema,
  rationale: nonEmpty.optional(),
  lifecycle: z.enum(["proposed", "review_needed", "approved", "retired"]),
  authoringSource: z.enum(["human", "assistant", "deterministic_derivation", "import"]),
  validFrom: isoDateTime,
  validUntil: isoDateTime.optional(),
  causalAssumptionIds: z.array(machineId("ias")).default([])
}).strict().superRefine((edge, context) => {
  if (["causal_hypothesis_for_criterion", "informs_decision", "protects_criterion"].includes(edge.relation) && !edge.rationale) {
    context.addIssue({ code: "custom", path: ["rationale"], message: `${edge.relation} requires rationale` });
  }
  if (edge.relation === "causal_hypothesis_for_criterion" && edge.causalAssumptionIds.length === 0) {
    context.addIssue({ code: "custom", path: ["causalAssumptionIds"], message: "causal hypotheses require named assumptions" });
  }
}));

export const learningRecordSchema = z.object({
  id: machineId("ilr"),
  artifactId: machineId("isa"),
  artifactVersion: z.number().int().positive(),
  conjecture: nonEmpty,
  refutedOrUpdatedBy: z.array(nonEmpty).min(1),
  learned: nonEmpty,
  artifactChanged: z.boolean(),
  affectedCriterionIds: z.array(machineId("isc")),
  decisionOrEvidenceIds: z.array(nonEmpty),
  recordedAt: isoDateTime,
  actorSource: actorSourceSchema
}).strict();

export const currentStateSnapshotSchema = z.object({
  id: machineId("ics"),
  artifactId: machineId("isa"),
  artifactSemanticRootHash: hash("isa-sem-v1"),
  informationCutoff: isoDateTime,
  acceptedObservationIds: z.array(nonEmpty),
  currentClaimIds: z.array(nonEmpty),
  resourceState: z.record(z.string(), z.unknown()),
  activeOperationalBounds: z.array(nonEmpty),
  stakeholderObservationIds: z.array(nonEmpty),
  unresolvedConflicts: z.array(nonEmpty),
  missingness: z.array(nonEmpty),
  collectionCoverage: observationCoverageSchema,
  observationLatency: nonEmpty,
  snapshotHash: hash("isa-current-state-v1"),
  createdAt: isoDateTime,
  actorSource: actorSourceSchema
}).strict();

export const criterionEvaluationRecordSchema = z.object({
  id: machineId("ice"),
  artifactId: machineId("isa"),
  artifactVersion: z.number().int().positive(),
  criterionId: machineId("isc"),
  criterionRevisionHash: hash("isa-component-v1"),
  verificationPolicyRevisionId: revisionId("ivp"),
  verificationPolicyHash: hash("isa-component-v1"),
  currentStateSnapshotId: machineId("ics"),
  assumptionRevisionIds: z.array(revisionId("ias")),
  measurementDefinitionRevisionIds: z.array(revisionId("imd")),
  evaluatedAt: isoDateTime,
  evaluationWindow: nonEmpty,
  checkResults: z.array(z.object({ checkId: nonEmpty, result: z.enum(["pass", "fail", "indeterminate", "disputed"]), evidenceIds: z.array(nonEmpty), diagnostic: nonEmpty }).strict()).min(1),
  combinerResult: z.enum(["pass", "fail", "indeterminate", "disputed"]),
  observedPredicateResult: z.enum(["observed_true", "observed_false", "partially_observed", "indeterminate", "disputed"]),
  evidenceLinks: z.array(z.object({
    evidenceId: nonEmpty,
    checkId: nonEmpty,
    role: evidenceRoleSchema,
    modality: z.enum(["observation", "document", "human_attestation", "external_authority_record", "instrument_measurement", "experiment_result", "forecast", "forecast_resolution", "model_score"]),
    scope: nonEmpty,
    observedAt: isoDateTime,
    availableAt: isoDateTime,
    validUntil: isoDateTime.optional(),
    producerId: nonEmpty,
    dependenceGroup: nonEmpty.optional(),
    eligibility: z.enum(["eligible", "ineligible", "context_only"]),
    exclusionReason: nonEmpty.optional()
  }).strict()),
  evaluator: nonEmpty,
  evaluatorAuthority: z.array(authorityReferenceSchema).min(1),
  methodProvenance: nonEmpty,
  thresholdInputs: z.record(z.string(), z.unknown()),
  computedValue: z.number().finite().optional(),
  uncertaintyNotes: z.array(nonEmpty),
  exceptionNotes: z.array(nonEmpty),
  eligibilityDiagnostics: z.array(nonEmpty),
  independenceDiagnostics: z.array(nonEmpty),
  idempotencyKey: nonEmpty,
  adjudicationOrSupersessionReason: nonEmpty.optional(),
  supersedesEvaluationId: machineId("ice").optional(),
  resultHash: hash("isa-evaluation-v1")
}).strict();

export const gapAssessmentSchema = z.object({
  id: machineId("iga"),
  artifactId: machineId("isa"),
  artifactSemanticRootHash: hash("isa-sem-v1"),
  currentStateSnapshotHash: hash("isa-current-state-v1"),
  evaluationSelectionReceiptHash: hash("isa-evaluation-selection-v1"),
  evaluationIds: z.array(machineId("ice")),
  assumptionRevisionIds: z.array(revisionId("ias")),
  measurementDefinitionRevisionIds: z.array(revisionId("imd")),
  calculationVersion: nonEmpty,
  applicabilityLanguageVersion: z.literal(ISA_APPLICABILITY_LANGUAGE),
  compositionLanguageVersion: z.literal("isa-composition/1"),
  evaluationContextHash: hash("isa-evaluation-context-v1"),
  criterionStates: z.record(machineId("isc"), z.enum(["holds", "does_not_hold", "partially_observed", "indeterminate", "disputed", "conflicting", "inactive", "stale", "blocked"])),
  observationCoverageLimits: z.array(nonEmpty),
  responsibleAssumptionIds: z.array(machineId("ias")),
  assessmentHash: hash("isa-gap-v1"),
  createdAt: isoDateTime
}).strict();

export const idealStateArtifactSchema = z.object({
  id: machineId("isa"),
  schemaVersion: z.literal(ISA_SCHEMA_VERSION),
  version: z.number().int().positive(),
  revisionId: machineId("isar"),
  scopeType: scopeTypeSchema,
  scopeId: nonEmpty,
  title: nonEmpty,
  governanceProfile: governanceProfileSchema,
  problemRevisionId: revisionId("ipb"),
  visionRevisionId: revisionId("ivs"),
  goalRevisionId: revisionId("igl"),
  principalStatementRevisionIds: z.array(revisionId("ips")).min(1),
  intentFacetRevisionIds: z.array(revisionId("ifc")).min(1),
  stakeholderRevisionIds: z.array(revisionId("ist")),
  stakeholderTensionRevisionIds: z.array(revisionId("itn")),
  principleRevisionIds: z.array(revisionId("ipr")),
  constraintRevisionIds: z.array(revisionId("icn")),
  outOfScopeRevisionIds: z.array(revisionId("ios")),
  criterionRevisionIds: z.array(revisionId("isc")).min(1),
  fogRevisionIds: z.array(revisionId("ifg")),
  normativeAssumptionRevisionIds: z.array(revisionId("ias")),
  normativeMeasurementDefinitionRevisionIds: z.array(revisionId("imd")),
  dependencyRevisionIds: z.array(nonEmpty),
  ownedHierarchyMembershipRevisionIds: z.array(nonEmpty),
  normativeTraceEdgeRevisionIds: z.array(revisionId("ite")),
  horizon: criterionHorizonSchema.optional(),
  maintenancePolicy: nonEmpty.optional(),
  reviewCadence: nonEmpty,
  sensitivity: sensitivitySchema,
  retentionPolicy: nonEmpty,
  createdAt: isoDateTime,
  approvedAt: isoDateTime,
  actorSource: actorSourceSchema,
  semanticRootHash: hash("isa-sem-v1"),
  manifestEnvelopeHash: hash("isa-env-v1")
}).strict();

export const idealStateBundleSchema = z.object({
  artifact: idealStateArtifactSchema,
  principalStatements: z.array(principalStatementRevisionSchema),
  intentFacets: z.array(intentFacetRevisionSchema),
  problem: problemRevisionSchema,
  vision: visionRevisionSchema,
  goal: goalRevisionSchema,
  stakeholders: z.array(stakeholderRevisionSchema),
  stakeholderTensions: z.array(stakeholderTensionRevisionSchema),
  principles: z.array(principleRevisionSchema),
  constraints: z.array(constraintRevisionSchema),
  outOfScope: z.array(outOfScopeRevisionSchema),
  assumptions: z.array(assumptionRevisionSchema),
  measurementDefinitions: z.array(measurementDefinitionRevisionSchema),
  criteria: z.array(criterionRevisionSchema),
  verificationPolicies: z.array(verificationPolicyRevisionSchema),
  fog: z.array(fogRevisionSchema),
  normativeTraceEdges: z.array(traceEdgeRevisionSchema)
}).strict();

export type IdealStateArtifact = z.infer<typeof idealStateArtifactSchema>;
export type GovernanceProfile = z.infer<typeof governanceProfileSchema>;
export type IdealStateBundle = z.infer<typeof idealStateBundleSchema>;
export type IdealStateCriterionRevision = z.infer<typeof criterionRevisionSchema>;
export type VerificationPolicyRevision = z.infer<typeof verificationPolicyRevisionSchema>;
export type IntentFacetRevision = z.infer<typeof intentFacetRevisionSchema>;
export type TraceEdgeRevision = z.infer<typeof traceEdgeRevisionSchema>;
export type CurrentStateSnapshot = z.infer<typeof currentStateSnapshotSchema>;
export type GapAssessment = z.infer<typeof gapAssessmentSchema>;
export type CriterionEvaluationRecord = z.infer<typeof criterionEvaluationRecordSchema>;
export type LearningRecord = z.infer<typeof learningRecordSchema>;
