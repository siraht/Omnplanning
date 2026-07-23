import { z } from "zod";
import type { PlanningWorld } from "../domain/schema.js";
import { hashJson } from "../domain/validation.js";
import { sealCurrentStateSnapshot } from "./assessment.js";
import { createISAId, rehashIdealStateBundle } from "./artifact.js";
import { domainSeparatedHash } from "./canonical.js";
import type { CurrentStateSnapshot, IdealStateBundle } from "./domain.js";
import { validateIdealStateBundle, type ISADiagnostic } from "./validation.js";

const isoDateTime = z.string().datetime({ offset: true });
const nonEmpty = z.string().trim().min(1);

export const isaMigrationReceiptSchema = z.object({
  id: nonEmpty,
  artifactId: nonEmpty,
  sourceCaseId: nonEmpty,
  sourceSnapshotHash: nonEmpty,
  candidateRevisionId: nonEmpty,
  candidateSemanticRootHash: nonEmpty,
  currentStateSnapshotId: nonEmpty,
  mapping: z.object({
    outcomeContractId: nonEmpty,
    criterionIdsByLegacyText: z.record(z.string(), nonEmpty),
    constraintIdsByLegacyText: z.record(z.string(), nonEmpty),
    outOfScopeIdsByLegacyText: z.record(z.string(), nonEmpty),
    fogIdsByLegacyText: z.record(z.string(), nonEmpty)
  }).strict(),
  intentReviewed: z.boolean(),
  warnings: z.array(nonEmpty),
  createdAt: isoDateTime,
  receiptHash: z.string().regex(/^isa-migration-v1:[a-f0-9]{64}$/)
}).strict().superRefine((receipt, context) => {
  const { receiptHash, ...body } = receipt;
  const expected = domainSeparatedHash("omnplanning:isa:migration-receipt:v1\0", "isa-migration-v1:", body);
  if (receiptHash !== expected) context.addIssue({ code: "custom", path: ["receiptHash"], message: "migration receipt hash does not match its contents" });
});

export type ISAMigrationReceipt = z.infer<typeof isaMigrationReceiptSchema>;

export type LegacyMigrationPreview = {
  bundle: IdealStateBundle;
  currentState: CurrentStateSnapshot;
  receipt: ISAMigrationReceipt;
  diagnostics: ISADiagnostic[];
  approvable: boolean;
};

type MigrationIdAllocator = (prefix: string) => string;

/**
 * Compile legacy case intent and current reality into separate ISA candidate and
 * current-state values. The source world is read-only and no persistence occurs.
 */
export function previewLegacyWorldMigration(input: {
  world: PlanningWorld;
  actorSource: { actorId: string; actorType: "user" | "system" | "ai" | "import" | "engine"; source: string };
  createdAt: string;
  intentReviewed: boolean;
  allocateId?: MigrationIdAllocator;
}): LegacyMigrationPreview {
  const { world, actorSource, createdAt, intentReviewed } = input;
  const allocateId = input.allocateId ?? ((prefix: string) => createISAId(prefix));
  const componentHash = `isa-component-v1:${"0".repeat(64)}`;
  const provenance = [`legacy-case:${world.case.id}`, `legacy-outcome:${world.outcome.id}`];
  const entity = (prefix: string) => allocateId(prefix);
  const revision = (prefix: string) => allocateId(`${prefix}r`);
  const artifactId = entity("isa");
  const artifactRevisionId = entity("isar");
  const principalId = entity("ips");
  const principalRevisionId = revision("ips");
  const problemId = entity("ipb");
  const problemRevisionId = revision("ipb");
  const visionId = entity("ivs");
  const visionRevisionId = revision("ivs");
  const goalId = entity("igl");
  const goalRevisionId = revision("igl");
  const criterionIdsByLegacyText: Record<string, string> = {};
  const constraintIdsByLegacyText: Record<string, string> = {};
  const outOfScopeIdsByLegacyText: Record<string, string> = {};
  const fogIdsByLegacyText: Record<string, string> = {};
  const intentFacets: Array<Record<string, unknown>> = [];
  const criteria: Array<Record<string, unknown>> = [];
  const verificationPolicies: Array<Record<string, unknown>> = [];
  const normativeTraceEdges: Array<Record<string, unknown>> = [];
  const horizonEnd = world.case.horizon.endsAt;
  const authority = [{ authorityId: `legacy-principal:${world.case.id}`, role: "principal", scope: "legacy case intent", adjudicationMode: "explicit_approval" }];
  const addCriterion = (statement: string, tier: "required" | "target", role: "outcome" | "guardrail", recurring = false) => {
    const facetId = entity("ifc");
    const facetRevisionId = revision("ifc");
    const criterionId = entity("isc");
    const criterionRevisionId = revision("isc");
    const policyId = entity("ivp");
    const policyRevisionId = revision("ivp");
    const traceId = entity("ite");
    const traceRevisionId = revision("ite");
    criterionIdsByLegacyText[statement] = criterionId;
    intentFacets.push({
      entityType: "intent_facet", entityId: facetId, revisionId: facetRevisionId, schemaVersion: 1,
      createdAt, actorSource, provenance,
      content: {
        label: statement,
        surface: "goal",
        sourceStatementIds: [principalId],
        sourceSpans: [],
        derivationType: "interpretation",
        rationale: "Imported from an explicit field in the legacy outcome contract; wording still requires human review.",
        materiality: tier === "required" ? "load_bearing" : "important",
        reviewState: intentReviewed ? "reviewed" : "proposed"
      },
      componentHash
    });
    const temporalMode = recurring ? "recurring" : horizonEnd ? "deadline" : "point";
    const criterionHorizon = recurring ? {
      mode: "recurring", startsAt: world.case.horizon.startsAt ?? createdAt, timezone: "UTC", calendar: "Gregorian",
      boundary: "closed", recurrenceRule: "At every legacy maintenance review until explicitly revised.",
      observationLatency: "At the next recorded review.", clockSource: "accepted review timestamp"
    } : {
      mode: temporalMode,
      ...(world.case.horizon.startsAt ? { startsAt: world.case.horizon.startsAt } : {}),
      ...(horizonEnd ? { endsAt: horizonEnd } : {}),
      timezone: "UTC", calendar: "Gregorian", boundary: "closed", clockSource: "accepted case timeline"
    };
    criteria.push({
      entityType: "criterion", entityId: criterionId, revisionId: criterionRevisionId, schemaVersion: 1,
      createdAt, actorSource, provenance,
      content: {
        displayKey: `ISC-${criteria.length + 1}`, claimRole: role, temporalMode, scopeRole: "local",
        polarity: "must_hold", statement,
        rationale: `Preserved from legacy outcome contract ${world.outcome.id}.`,
        anchors: [{ kind: "intent_facet", id: facetId }], scope: `Legacy case ${world.case.id}`,
        horizon: criterionHorizon, applicability: { kind: "unconditional" },
        resolutionRule: world.outcome.resolutionRule,
        adverseObservation: `Accepted review finds that this legacy criterion does not hold: ${statement}`,
        verificationPolicyRevisionId: policyRevisionId, authority,
        obligationTier: tier,
        atomicity: { mode: "leaf", probes: [{ probeId: `legacy-review-${criteria.length + 1}`, predicate: statement, canFailIndependently: true }] },
        relationships: [], lifecycleState: "active", createdInVersion: 1, splitFrom: [], mergedFrom: [],
        protectedObligation: role === "guardrail"
      },
      componentHash
    });
    verificationPolicies.push({
      entityType: "verification_policy", entityId: policyId, revisionId: policyRevisionId, schemaVersion: 1,
      createdAt, actorSource, provenance,
      content: {
        criterionId, criterionRevisionHash: componentHash, owningArtifactVersion: 1,
        checks: [{
          checkId: `legacy-review-${criteria.length}`,
          type: "document_or_artifact_review",
          procedure: `Review accepted evidence against the preserved legacy resolution rule: ${world.outcome.resolutionRule}`,
          scope: `Legacy case ${world.case.id}`, samplingFrame: "All accepted evidence available by the declared information cutoff.",
          evaluationWindow: world.case.horizon.label,
          observationCoverage: { required: false, missingOrCensoredIntervalsPolicy: "Missing legacy observations remain indeterminate.", lateArrivalPolicy: "Late evidence appends a new evaluation.", nonDetectionConclusion: "none" },
          requiredEvidenceRoles: ["resolves"], minimumQuality: "Human-reviewable provenance and an explicit information cutoff.",
          evaluatorCapabilityId: "legacy-outcome-review/1", evaluatorAuthority: authority,
          independenceRequirement: "The reviewer distinguishes the original assertion from evidence about it.",
          freshnessPolicy: "Applies only to this migrated criterion revision and current-state cutoff.",
          missingDataPolicy: "Return indeterminate; never infer success from missing legacy records.",
          disputedResultPolicy: "Retain disputed and require explicit adjudication.",
          falsePositiveRisk: "Ambiguous legacy prose may be accepted too broadly.",
          falseNegativeRisk: "Legacy evidence may be incomplete or use different terminology.",
          metricGamingRisk: "Document completion may be mistaken for the desired real-world state.",
          evaluationMode: "review_required", incompleteResultPolicy: "indeterminate"
        }],
        combiner: { operator: "all" }, conflictRule: "Conflicting reviews remain disputed until explicit adjudication.", policyEffectiveAt: createdAt
      },
      componentHash
    });
    normativeTraceEdges.push({
      entityType: "trace_edge", entityId: traceId, revisionId: traceRevisionId, schemaVersion: 1,
      createdAt, actorSource, provenance,
      content: {
        sourceId: principalId, sourceRevisionHash: componentHash, targetId: criterionId,
        targetRevisionHash: componentHash, relation: "derived_from_statement", lifecycle: intentReviewed ? "approved" : "review_needed",
        authoringSource: "import", validFrom: createdAt, causalAssumptionIds: []
      },
      componentHash
    });
  };
  for (const criterion of world.outcome.successCriteria) addCriterion(criterion, "target", "outcome");
  addCriterion(world.outcome.minimumAcceptableResult, "required", "outcome");
  if (world.outcome.maintenanceCondition) addCriterion(world.outcome.maintenanceCondition, "required", "guardrail", true);

  const constraints = world.currentReality.constraints.map((statement) => {
    const entityId = entity("icn");
    constraintIdsByLegacyText[statement] = entityId;
    return {
      entityType: "constraint", entityId, revisionId: revision("icn"), schemaVersion: 1,
      createdAt, actorSource, provenance,
      content: { statement, authority, applicability: { kind: "unconditional" }, reviewCondition: "Review during migration approval and after material context change.", derivedAntiCriterionIds: [], nonCompensable: true },
      componentHash
    };
  });
  const outOfScope = world.outcome.nonGoals.map((statement) => {
    const entityId = entity("ios");
    outOfScopeIdsByLegacyText[statement] = entityId;
    return {
      entityType: "out_of_scope", entityId, revisionId: revision("ios"), schemaVersion: 1,
      createdAt, actorSource, provenance,
      content: { excludedOutcomeOrCapability: statement, rationale: "Preserved from the legacy non-goals field.", scope: `Legacy case ${world.case.id}`, derivedAntiCriterionIds: [], probePossible: false },
      componentHash
    };
  });
  const fog = world.currentReality.unknowns.map((question) => {
    const entityId = entity("ifg");
    fogIdsByLegacyText[question] = entityId;
    return {
      entityType: "fog", entityId, revisionId: revision("ifg"), schemaVersion: 1,
      createdAt, actorSource, provenance,
      content: {
        question, whyItMatters: "Preserved as an explicit legacy unknown rather than guessed into a criterion.",
        imprecisionReason: "The legacy case did not contain a complete resolution contract for this unknown.",
        affectedVisionIds: [visionId], affectedCriterionIds: [], affectedDecisionIds: [], affectedRouteIds: [],
        potentialInformationSources: ["legacy evidence review", "bounded research"],
        decisionImpact: { materiality: "medium", provenance: "Legacy unknown; numeric value was not elicited.", thresholdEffects: [] },
        researchBudget: "Set during migration review.", stopRule: "Disposition explicitly before bounded-scope closure.",
        owner: actorSource.actorId, reviewTrigger: "Migration review or material route decision.", disposition: "question_stated", inScope: true
      },
      componentHash
    };
  });
  const assumptions = world.currentReality.staleAssumptions.map((statement) => ({
    entityType: "assumption", entityId: entity("ias"), revisionId: revision("ias"), schemaVersion: 1,
    createdAt, actorSource, provenance,
    content: {
      label: statement, statement, semanticScope: `Legacy case ${world.case.id}`, origin: "legacy staleAssumptions",
      use: "planning", reviewState: "stale", adverseEvidenceOrReviewMethod: "Revalidate before reliance.",
      evidenceIds: [], owner: actorSource.actorId, affectedEntityIds: [], normative: true
    },
    componentHash
  }));
  const stakeholders = world.currentReality.stakeholders.map((identityOrRole) => ({
    entityType: "stakeholder", entityId: entity("ist"), revisionId: revision("ist"), schemaVersion: 1,
    createdAt, actorSource, provenance,
    content: {
      identityOrRole, affectedAreas: ["legacy case outcome"], decisionAuthority: [], consentRequirement: "notice",
      recognizedAuthorityScope: "Unknown until migration review; no authority is inferred from the legacy label.",
      tensionIds: [], reviewTrigger: "Migration review and any new affected commitment.", sensitivity: "internal"
    },
    componentHash
  }));
  const bundle = rehashIdealStateBundle({
    artifact: {
      id: artifactId, schemaVersion: 1, version: 1, revisionId: artifactRevisionId,
      scopeType: "project", scopeId: world.case.id, title: world.outcome.targetOutcome,
      governanceProfile: "standard", problemRevisionId, visionRevisionId, goalRevisionId,
      principalStatementRevisionIds: [principalRevisionId], intentFacetRevisionIds: intentFacets.map((item) => item.revisionId),
      stakeholderRevisionIds: stakeholders.map((item) => item.revisionId), stakeholderTensionRevisionIds: [],
      principleRevisionIds: [], constraintRevisionIds: constraints.map((item) => item.revisionId),
      outOfScopeRevisionIds: outOfScope.map((item) => item.revisionId), criterionRevisionIds: criteria.map((item) => item.revisionId),
      fogRevisionIds: fog.map((item) => item.revisionId), normativeAssumptionRevisionIds: assumptions.map((item) => item.revisionId),
      normativeMeasurementDefinitionRevisionIds: [], dependencyRevisionIds: [], ownedHierarchyMembershipRevisionIds: [],
      normativeTraceEdgeRevisionIds: normativeTraceEdges.map((item) => item.revisionId),
      ...(world.case.horizon.endsAt ? { horizon: { mode: "deadline", endsAt: world.case.horizon.endsAt, timezone: "UTC", calendar: "Gregorian", boundary: "closed", clockSource: "accepted case timeline" } } : {}),
      reviewCadence: "Review before initial approval, at the legacy monitoring cadence, and after material intent change.",
      sensitivity: world.case.privacyTags.includes("local_only") ? "restricted" : "internal",
      retentionPolicy: "Retain approved migration history and source receipt until explicit artifact deletion.",
      createdAt, approvedAt: createdAt, actorSource,
      semanticRootHash: `isa-sem-v1:${"0".repeat(64)}`, manifestEnvelopeHash: `isa-env-v1:${"0".repeat(64)}`
    },
    principalStatements: [{
      entityType: "principal_statement", entityId: principalId, revisionId: principalRevisionId, schemaVersion: 1,
      createdAt, actorSource, provenance,
      content: { verbatimText: world.case.userGoal, speakerOrSource: actorSource.actorId, authorityScope: "legacy self-authored case goal", capturedAt: world.case.createdAt, consent: "implicit_for_self", sensitivity: "internal", clarificationOfIds: [], supersedesIds: [] },
      componentHash
    }],
    intentFacets,
    problem: { entityType: "problem", entityId: problemId, revisionId: problemRevisionId, schemaVersion: 1, createdAt, actorSource, provenance, content: { statement: world.currentReality.baselineState, whyItMatters: `This is the recorded current gap before pursuing ${world.outcome.targetOutcome}.`, sourceStatementIds: [principalId] }, componentHash },
    vision: { entityType: "vision", entityId: visionId, revisionId: visionRevisionId, schemaVersion: 1, createdAt, actorSource, provenance, content: { experientialDescription: world.outcome.targetOutcome, boundaries: world.outcome.nonGoals, sourceStatementIds: [principalId] }, componentHash },
    goal: { entityType: "goal", entityId: goalId, revisionId: goalRevisionId, schemaVersion: 1, createdAt, actorSource, provenance, content: { statement: world.outcome.targetOutcome, scope: `Legacy case ${world.case.id}`, horizon: world.case.horizon.label, sourceStatementIds: [principalId] }, componentHash },
    stakeholders, stakeholderTensions: [], principles: [], constraints, outOfScope, assumptions,
    measurementDefinitions: [], criteria, verificationPolicies, fog, normativeTraceEdges
  });
  const currentStateId = entity("ics");
  const currentState = sealCurrentStateSnapshot({
    id: currentStateId, artifactId, artifactSemanticRootHash: bundle.artifact.semanticRootHash,
    informationCutoff: world.updatedAt ?? world.createdAt,
    acceptedObservationIds: world.currentReality.knownFacts.map((item, index) => `legacy-known-fact:${index + 1}:${item}`),
    currentClaimIds: [`legacy-baseline:${world.currentReality.id}`],
    resourceState: { resources: world.currentReality.resources },
    activeOperationalBounds: world.currentReality.constraints,
    stakeholderObservationIds: world.currentReality.stakeholders.map((item, index) => `legacy-stakeholder:${index + 1}:${item}`),
    unresolvedConflicts: [], missingness: world.currentReality.unknowns,
    collectionCoverage: { required: false, missingOrCensoredIntervalsPolicy: "Legacy collection coverage was not formally specified.", lateArrivalPolicy: "Late evidence creates a new snapshot.", nonDetectionConclusion: "none" },
    observationLatency: "Unknown unless stated in the source case.", createdAt, actorSource
  });
  const validation = validateIdealStateBundle(bundle);
  const receiptBody = {
    id: entity("imr"), artifactId, sourceCaseId: world.case.id, sourceSnapshotHash: hashJson(world),
    candidateRevisionId: bundle.artifact.revisionId, candidateSemanticRootHash: bundle.artifact.semanticRootHash,
    currentStateSnapshotId: currentState.id,
    mapping: { outcomeContractId: world.outcome.id, criterionIdsByLegacyText, constraintIdsByLegacyText, outOfScopeIdsByLegacyText, fogIdsByLegacyText },
    intentReviewed,
    warnings: [
      "Legacy prose is preserved but has not been proven atomic merely by migration.",
      "Current reality remains a separate snapshot and is not copied into desired-state semantics.",
      "Legacy constraints and stakeholder labels require authority review before consequential use."
    ],
    createdAt
  };
  const receipt = isaMigrationReceiptSchema.parse({
    ...receiptBody,
    receiptHash: domainSeparatedHash("omnplanning:isa:migration-receipt:v1\0", "isa-migration-v1:", receiptBody)
  });
  return { bundle, currentState, receipt, diagnostics: validation.diagnostics, approvable: validation.ok && intentReviewed };
}
