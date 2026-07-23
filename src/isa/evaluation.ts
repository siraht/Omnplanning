import { z } from "zod";
import { domainSeparatedHash } from "./canonical.js";
import { sealCriterionEvaluation, sealGapAssessment } from "./assessment.js";
import {
  currentStateSnapshotSchema,
  evidenceRoleSchema,
  idealStateBundleSchema,
  type CriterionEvaluationRecord,
  type GapAssessment,
  type IdealStateBundle
} from "./domain.js";
import { composeCriterionStates } from "./rules.js";
import type { ISARepository } from "./repository.js";

const nonEmpty = z.string().trim().min(1);
const isoDateTime = z.string().datetime({ offset: true });

/** Evidence metadata sufficient to judge eligibility without copying sensitive evidence bodies. */
export const criterionEvidenceSchema = z.object({
  evidenceId: nonEmpty,
  checkId: nonEmpty,
  role: evidenceRoleSchema,
  modality: z.enum(["observation", "document", "human_attestation", "external_authority_record", "instrument_measurement", "experiment_result", "forecast", "forecast_resolution", "model_score"]),
  scope: nonEmpty,
  observedAt: isoDateTime,
  availableAt: isoDateTime,
  validUntil: isoDateTime.optional(),
  producerId: nonEmpty,
  producerCapabilityIds: z.array(nonEmpty),
  authorityIds: z.array(nonEmpty),
  dependenceGroup: nonEmpty.optional(),
  measurementDefinitionRevisionId: nonEmpty.optional(),
  contentHash: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  selectedAfterOutcomeKnown: z.boolean().default(false),
  leakedPostCutoffInformation: z.boolean().default(false),
  multiplicityResolved: z.boolean().default(true),
  metricGamingUnresolved: z.boolean().default(false),
  preregistrationId: nonEmpty.optional(),
  observationCoverage: z.object({ observed: z.number().nonnegative(), expected: z.number().positive(), censored: z.number().nonnegative().default(0), monitoringOutage: z.boolean().default(false) }).strict().optional()
}).strict();

export const criterionEvaluationPreviewRequestSchema = z.object({
  contractVersion: z.literal("1.0"),
  evaluationId: z.string().regex(/^ice_[0-9a-f-]{36}$/),
  bundle: idealStateBundleSchema,
  criterionId: z.string().regex(/^isc_[0-9a-f-]{36}$/),
  currentState: currentStateSnapshotSchema,
  evidence: z.array(criterionEvidenceSchema).max(10_000),
  checkOutcomes: z.array(z.object({ checkId: nonEmpty, claimedResult: z.enum(["pass", "fail", "indeterminate", "disputed"]), evidenceIds: z.array(nonEmpty), diagnostic: nonEmpty, computedValue: z.number().finite().optional() }).strict()).min(1),
  evaluator: z.object({ id: nonEmpty, capabilityIds: z.array(nonEmpty), authorityIds: z.array(nonEmpty), producedEvidenceIds: z.array(nonEmpty).default([]) }).strict(),
  evaluatedAt: isoDateTime,
  evaluationWindow: nonEmpty,
  methodProvenance: nonEmpty,
  thresholdInputs: z.record(z.string(), z.unknown()),
  idempotencyKey: nonEmpty,
  supersedesEvaluationId: z.string().regex(/^ice_[0-9a-f-]{36}$/).optional(),
  adjudicationOrSupersessionReason: nonEmpty.optional()
}).strict();

export type CriterionEvidence = z.infer<typeof criterionEvidenceSchema>;
export type CriterionEvaluationPreviewRequest = z.infer<typeof criterionEvaluationPreviewRequestSchema>;

export type CriterionEvaluationPreview = {
  committed: false;
  evaluation: CriterionEvaluationRecord;
  approvalHash: string;
  requestedResult: CriterionEvaluationRecord["observedPredicateResult"];
  effectiveResult: CriterionEvaluationRecord["observedPredicateResult"];
  reviewMode: "preapproved_automatic" | "review_required" | "external_approval_required";
  approvable: boolean;
  blockers: string[];
  warnings: string[];
  evidenceHealth: { eligible: number; ineligible: number; contextOnly: number; dependenceGroups: number; coverageLimited: boolean };
  semanticBoundary: string;
};

function evaluateEvidence(evidence: CriterionEvidence, check: IdealStateBundle["verificationPolicies"][number]["content"]["checks"][number], request: CriterionEvaluationPreviewRequest) {
  const reasons: string[] = [];
  if (evidence.checkId !== check.checkId) reasons.push("evidence is assigned to another check");
  if (!check.requiredEvidenceRoles.includes(evidence.role)) reasons.push(`role ${evidence.role} is not eligible for this check`);
  if (evidence.scope !== check.scope) reasons.push("evidence scope does not match the frozen check scope");
  if (evidence.availableAt > request.evaluatedAt || evidence.leakedPostCutoffInformation) reasons.push("evidence was unavailable at the evaluation cutoff");
  if (check.informationCutoff && evidence.availableAt > check.informationCutoff) reasons.push("evidence is post-cutoff");
  if (check.earliestEvidenceAt && evidence.observedAt < check.earliestEvidenceAt) reasons.push("evidence predates the eligible window");
  if (evidence.validUntil && evidence.validUntil < request.evaluatedAt) reasons.push("evidence expired before evaluation");
  if (request.evaluator.producedEvidenceIds.includes(evidence.evidenceId) || evidence.producerId === request.evaluator.id) reasons.push("evaluator is not independent of the evidence producer");
  if (evidence.selectedAfterOutcomeKnown) reasons.push("evidence was selected after the outcome was known");
  if (!evidence.multiplicityResolved) reasons.push("multiplicity remains unresolved");
  if (evidence.metricGamingUnresolved) reasons.push("the declared metric-gaming threat remains unresolved");
  if (check.statisticalProtocol?.preregistered && !evidence.preregistrationId) reasons.push("the preregistered check lacks a preregistration binding");
  if (check.measurementDefinitionRevisionId && evidence.measurementDefinitionRevisionId !== check.measurementDefinitionRevisionId) reasons.push("measurement-definition revision does not match");
  if (evidence.modality === "forecast" && check.type !== "forecast_resolution") reasons.push("a forecast is not actual-outcome evidence");
  if (check.type === "human_experience_rubric" && evidence.modality !== "human_attestation") reasons.push("human-experience review requires a human attestation");
  if (check.type === "external_authority_approval" && evidence.modality !== "external_authority_record") reasons.push("external approval requires an authority record");
  const contextOnly = evidence.role === "context_only" || evidence.role === "provenance_only";
  return { eligibility: contextOnly ? "context_only" as const : reasons.length ? "ineligible" as const : "eligible" as const, reasons };
}

function combine(results: Array<"pass" | "fail" | "indeterminate" | "disputed">, policy: IdealStateBundle["verificationPolicies"][number]["content"]["combiner"]): "pass" | "fail" | "indeterminate" | "disputed" {
  if (results.includes("disputed")) return "disputed";
  const passes = results.filter((result) => result === "pass").length;
  if (policy.operator === "all") return results.includes("fail") ? "fail" : passes === results.length ? "pass" : "indeterminate";
  if (policy.operator === "any") return passes ? "pass" : results.every((result) => result === "fail") ? "fail" : "indeterminate";
  return passes >= policy.threshold ? "pass" : results.filter((result) => result === "fail").length > results.length - policy.threshold ? "fail" : "indeterminate";
}

/** Validate evidence health and compile an exact, non-persistent criterion evaluation candidate. */
export function previewCriterionEvaluation(input: unknown): CriterionEvaluationPreview {
  const request = criterionEvaluationPreviewRequestSchema.parse(input);
  const criterion = request.bundle.criteria.find((item) => item.entityId === request.criterionId);
  if (!criterion || criterion.content.atomicity.mode !== "leaf") throw new TypeError("evaluation requires a leaf criterion in the supplied bundle");
  const policy = request.bundle.verificationPolicies.find((item) => item.revisionId === criterion.content.verificationPolicyRevisionId);
  if (!policy) throw new TypeError("evaluation criterion has no matching verification policy");
  if (request.currentState.artifactId !== request.bundle.artifact.id || request.currentState.artifactSemanticRootHash !== request.bundle.artifact.semanticRootHash) throw new TypeError("current state does not bind the supplied approved semantics");
  const outcomes = new Map(request.checkOutcomes.map((outcome) => [outcome.checkId, outcome]));
  const evidence = new Map(request.evidence.map((item) => [item.evidenceId, item]));
  const blockers: string[] = [];
  const warnings: string[] = [];
  const evidenceLinks: CriterionEvaluationRecord["evidenceLinks"] = [];
  let coverageLimited = false;
  const checkResults = policy.content.checks.map((check) => {
    const outcome = outcomes.get(check.checkId);
    if (!outcome) {
      blockers.push(`Missing outcome for check ${check.checkId}.`);
      return { checkId: check.checkId, result: "indeterminate" as const, evidenceIds: [], diagnostic: "No check outcome was supplied." };
    }
    let effective = outcome.claimedResult;
    const seenDependenceGroups = new Set<string>();
    for (const evidenceId of outcome.evidenceIds) {
      const item = evidence.get(evidenceId);
      if (!item) { blockers.push(`Check ${check.checkId} references missing evidence ${evidenceId}.`); continue; }
      const health = evaluateEvidence(item, check, request);
      if (health.eligibility === "eligible" && item.dependenceGroup) {
        if (seenDependenceGroups.has(item.dependenceGroup)) {
          health.eligibility = "ineligible";
          health.reasons.push("dependent duplicate cannot count as independent evidence");
        } else seenDependenceGroups.add(item.dependenceGroup);
      }
      evidenceLinks.push({ evidenceId, checkId: check.checkId, role: item.role, modality: item.modality, scope: item.scope, observedAt: item.observedAt, availableAt: item.availableAt, ...(item.validUntil ? { validUntil: item.validUntil } : {}), producerId: item.producerId, ...(item.dependenceGroup ? { dependenceGroup: item.dependenceGroup } : {}), eligibility: health.eligibility, ...(health.reasons.length ? { exclusionReason: health.reasons.join("; ") } : {}) });
      if (health.eligibility === "ineligible") warnings.push(`${item.evidenceId}: ${health.reasons.join("; ")}`);
      if (item.observationCoverage) {
        const ratio = item.observationCoverage.observed / item.observationCoverage.expected;
        if ((check.observationCoverage.required && ratio < (check.observationCoverage.minimumCoverage ?? 1)) || item.observationCoverage.monitoringOutage || item.observationCoverage.censored > 0) coverageLimited = true;
      }
    }
    const eligible = evidenceLinks.filter((link) => link.checkId === check.checkId && link.eligibility === "eligible");
    if (effective === "pass" && !eligible.length) effective = "indeterminate";
    if (effective === "pass" && coverageLimited) effective = "indeterminate";
    return { checkId: check.checkId, result: effective, evidenceIds: outcome.evidenceIds, diagnostic: effective === outcome.claimedResult ? outcome.diagnostic : `${outcome.diagnostic} Effective result downgraded because evidence eligibility or observation coverage is incomplete.` };
  });
  const combinerResult = combine(checkResults.map((item) => item.result), policy.content.combiner);
  const observedPredicateResult = combinerResult === "pass" ? "observed_true" as const : combinerResult === "fail" ? "observed_false" as const : combinerResult === "disputed" ? "disputed" as const : coverageLimited ? "partially_observed" as const : "indeterminate" as const;
  const requestedCombiner = combine(request.checkOutcomes.map((item) => item.claimedResult), policy.content.combiner);
  const requestedResult = requestedCombiner === "pass" ? "observed_true" as const : requestedCombiner === "fail" ? "observed_false" as const : requestedCombiner === "disputed" ? "disputed" as const : "indeterminate" as const;
  const reviewModes = policy.content.checks.map((check) => check.evaluationMode);
  const reviewMode = reviewModes.includes("external_approval_required") ? "external_approval_required" as const : reviewModes.includes("review_required") ? "review_required" as const : "preapproved_automatic" as const;
  if (!policy.content.checks.every((check) => request.evaluator.capabilityIds.includes(check.evaluatorCapabilityId))) blockers.push("Evaluator lacks a required capability.");
  const requiredAuthorityIds = new Set(policy.content.checks.flatMap((check) => check.evaluatorAuthority.map((authority) => authority.authorityId)));
  if ([...requiredAuthorityIds].some((authorityId) => !request.evaluator.authorityIds.includes(authorityId))) blockers.push("Evaluator lacks a required authority binding.");
  const evaluation = sealCriterionEvaluation({
    id: request.evaluationId,
    artifactId: request.bundle.artifact.id,
    artifactVersion: request.bundle.artifact.version,
    criterionId: criterion.entityId,
    criterionRevisionHash: criterion.componentHash,
    verificationPolicyRevisionId: policy.revisionId,
    verificationPolicyHash: policy.componentHash,
    currentStateSnapshotId: request.currentState.id,
    assumptionRevisionIds: request.bundle.artifact.normativeAssumptionRevisionIds,
    measurementDefinitionRevisionIds: request.bundle.artifact.normativeMeasurementDefinitionRevisionIds,
    evaluatedAt: request.evaluatedAt,
    evaluationWindow: request.evaluationWindow,
    checkResults,
    combinerResult,
    observedPredicateResult,
    evidenceLinks,
    evaluator: request.evaluator.id,
    evaluatorAuthority: criterion.content.authority,
    methodProvenance: request.methodProvenance,
    thresholdInputs: request.thresholdInputs,
    uncertaintyNotes: coverageLimited ? ["Observation coverage is incomplete; non-detection cannot close the criterion."] : [],
    exceptionNotes: warnings,
    eligibilityDiagnostics: [...new Set(evidenceLinks.map((link) => `${link.evidenceId}:${link.eligibility}`))],
    independenceDiagnostics: [...new Set(evidenceLinks.map((link) => link.producerId === request.evaluator.id ? `${link.evidenceId}:circular` : `${link.evidenceId}:independent-producer`))],
    idempotencyKey: request.idempotencyKey,
    ...(request.supersedesEvaluationId ? { supersedesEvaluationId: request.supersedesEvaluationId } : {}),
    ...(request.adjudicationOrSupersessionReason ? { adjudicationOrSupersessionReason: request.adjudicationOrSupersessionReason } : {})
  });
  const approvalHash = domainSeparatedHash("omnplanning:isa:evaluation-approval:v1\0", "isa-evaluation-approval-v1:", { resultHash: evaluation.resultHash, reviewMode, blockers });
  return {
    committed: false,
    evaluation,
    approvalHash,
    requestedResult,
    effectiveResult: observedPredicateResult,
    reviewMode,
    approvable: blockers.length === 0,
    blockers,
    warnings,
    evidenceHealth: {
      eligible: evidenceLinks.filter((link) => link.eligibility === "eligible").length,
      ineligible: evidenceLinks.filter((link) => link.eligibility === "ineligible").length,
      contextOnly: evidenceLinks.filter((link) => link.eligibility === "context_only").length,
      dependenceGroups: new Set(evidenceLinks.flatMap((link) => link.dependenceGroup ? [link.dependenceGroup] : [])).size,
      coverageLimited
    },
    semanticBoundary: "This evaluates observed criterion evidence under one frozen policy. It does not score a forecast, infer causal impact, or convert completed tasks into outcome evidence."
  };
}

/** Append the exact reviewed evaluation candidate after verifying its approval capability. */
export function approveCriterionEvaluation(input: { repository: ISARepository; preview: CriterionEvaluationPreview; approvalHash: string }): CriterionEvaluationRecord {
  if (!input.preview.approvable) throw new TypeError("criterion evaluation preview has unresolved blockers");
  if (input.approvalHash !== input.preview.approvalHash) throw new TypeError("evaluation approval hash does not bind this exact preview");
  const snapshot = input.repository.getCurrentState(input.preview.evaluation.currentStateSnapshotId);
  if (!snapshot) throw new TypeError("evaluation current-state snapshot must be persisted before approval");
  return input.repository.appendCriterionEvaluation(input.preview.evaluation);
}

/** Deterministically project current criterion states from a selected immutable evaluation cutoff. */
export function deriveGapAssessment(input: {
  repository: ISARepository;
  artifactId: string;
  snapshotId: string;
  evaluationIds: string[];
  assessmentId: string;
  asOf: string;
}): GapAssessment {
  const bundle = input.repository.getApprovedBundle(input.artifactId);
  const snapshot = input.repository.getCurrentState(input.snapshotId);
  if (!bundle || !snapshot) throw new TypeError("gap projection requires an approved ISA and stored current-state snapshot");
  const evaluations = input.evaluationIds.map((id) => input.repository.getCriterionEvaluation(id));
  if (evaluations.some((item) => !item)) throw new TypeError("gap projection references a missing evaluation");
  const selected = evaluations as CriterionEvaluationRecord[];
  const criterionStates: GapAssessment["criterionStates"] = {};
  for (const criterion of bundle.criteria) {
    if (criterion.content.lifecycleState !== "active") { criterionStates[criterion.entityId] = "inactive"; continue; }
    if (criterion.content.atomicity.mode === "leaf") {
      const records = selected.filter((evaluation) => evaluation.criterionId === criterion.entityId).sort((left, right) => left.evaluatedAt.localeCompare(right.evaluatedAt));
      const latest = records.at(-1);
      if (!latest) { criterionStates[criterion.entityId] = "indeterminate"; continue; }
      const equallyLatest = records.filter((record) => record.evaluatedAt === latest.evaluatedAt);
      if (new Set(equallyLatest.map((record) => record.observedPredicateResult)).size > 1) { criterionStates[criterion.entityId] = "conflicting"; continue; }
      if (latest.evidenceLinks.some((link) => link.validUntil && link.validUntil < input.asOf)) { criterionStates[criterion.entityId] = "stale"; continue; }
      const observed = latest.observedPredicateResult;
      if (observed === "partially_observed") criterionStates[criterion.entityId] = "partially_observed";
      else if (observed === "disputed") criterionStates[criterion.entityId] = "disputed";
      else if (observed === "indeterminate") criterionStates[criterion.entityId] = "indeterminate";
      else {
        const positive = observed === "observed_true";
        const holds = criterion.content.polarity === "must_hold" ? positive : !positive;
        criterionStates[criterion.entityId] = holds ? "holds" : "does_not_hold";
      }
    }
  }
  const containers = bundle.criteria.filter((criterion) => criterion.content.atomicity.mode === "container");
  for (let pass = 0; pass < containers.length; pass += 1) for (const criterion of containers) {
    const children = bundle.criteria.filter((candidate) => candidate.content.parentId === criterion.entityId);
    if (children.some((child) => criterionStates[child.entityId] === undefined)) continue;
    const mapped = children.map((child) => {
      const state = criterionStates[child.entityId];
      return {
        criterionId: child.entityId,
        applicability: state === "inactive" ? "inactive" as const : "active" as const,
        satisfaction: state === "holds" ? "holds" as const : state === "does_not_hold" ? "does_not_hold" as const : state === "partially_observed" ? "partially_observed" as const : state === "disputed" ? "disputed" as const : "indeterminate" as const,
        evidenceCurrent: state !== "stale"
      };
    });
    const composed = composeCriterionStates(criterion.content.compositionPolicy!, mapped);
    criterionStates[criterion.entityId] = composed.result === "true" ? "holds" : composed.result === "false" ? "does_not_hold" : "indeterminate";
  }
  const evaluationSelectionReceiptHash = domainSeparatedHash("omnplanning:isa:evaluation-selection:v1\0", "isa-evaluation-selection-v1:", { artifactId: input.artifactId, evaluationIds: [...new Set(input.evaluationIds)].sort(), asOf: input.asOf });
  return sealGapAssessment({
    id: input.assessmentId,
    artifactId: input.artifactId,
    artifactSemanticRootHash: bundle.artifact.semanticRootHash,
    currentStateSnapshotHash: snapshot.snapshotHash,
    evaluationSelectionReceiptHash,
    evaluationIds: [...new Set(input.evaluationIds)].sort(),
    assumptionRevisionIds: bundle.artifact.normativeAssumptionRevisionIds,
    measurementDefinitionRevisionIds: bundle.artifact.normativeMeasurementDefinitionRevisionIds,
    calculationVersion: "isa-gap-calculation/1",
    applicabilityLanguageVersion: "isa-applicability/1",
    compositionLanguageVersion: "isa-composition/1",
    evaluationContextHash: domainSeparatedHash("omnplanning:isa:evaluation-context:v1\0", "isa-evaluation-context-v1:", { artifactId: input.artifactId, semanticRootHash: bundle.artifact.semanticRootHash, snapshotHash: snapshot.snapshotHash, asOf: input.asOf }),
    criterionStates,
    observationCoverageLimits: selected.filter((evaluation) => evaluation.observedPredicateResult === "partially_observed").map((evaluation) => `Coverage limited for ${evaluation.criterionId}.`),
    responsibleAssumptionIds: bundle.assumptions.map((item) => item.entityId),
    createdAt: input.asOf
  });
}
