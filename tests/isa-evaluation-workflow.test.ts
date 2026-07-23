import { describe, expect, it } from "vitest";
import { rehashIdealStateBundle } from "../src/isa/artifact.js";
import { sealCurrentStateSnapshot } from "../src/isa/assessment.js";
import { approveCriterionEvaluation, deriveGapAssessment, previewCriterionEvaluation } from "../src/isa/evaluation.js";
import { ISARepository } from "../src/isa/repository.js";
import { isaCandidateApprovalHash } from "../src/isa/versioning.js";
import { PlanningRepository } from "../src/storage/repository.js";
import { validISABundle } from "./helpers/isaFixture.js";

const actor = { actorId: "evaluation-owner", actorType: "user" as const, source: "M5 evaluation acceptance" };
const at = "2026-07-23T23:00:00.000Z";

function setup() {
  const storage = new PlanningRepository(":memory:");
  const repository = new ISARepository(storage.db);
  const bundle = rehashIdealStateBundle(validISABundle());
  const candidate = repository.createCandidate({ bundle, expectedBase: null, actorSource: actor, createdAt: at });
  repository.approveCandidate({ candidateRevisionId: candidate.envelope.candidateRevisionId, approvalHash: isaCandidateApprovalHash(candidate.envelope), actorSource: actor, approvedAt: at });
  const snapshot = sealCurrentStateSnapshot({
    id: "ics_10000000-0000-4000-8000-000000000001",
    artifactId: bundle.artifact.id,
    artifactSemanticRootHash: bundle.artifact.semanticRootHash,
    informationCutoff: "2026-07-23T23:05:00.000Z",
    acceptedObservationIds: ["evidence.probe"], currentClaimIds: [], resourceState: {}, activeOperationalBounds: [], stakeholderObservationIds: [], unresolvedConflicts: [], missingness: [],
    collectionCoverage: { required: false, missingOrCensoredIntervalsPolicy: "Report gaps.", lateArrivalPolicy: "Reopen on late evidence.", nonDetectionConclusion: "none" },
    observationLatency: "Immediate local probe.", createdAt: "2026-07-23T23:05:00.000Z", actorSource: actor
  });
  repository.appendCurrentState(snapshot);
  return { storage, repository, bundle, snapshot };
}

function request(bundle: ReturnType<typeof validISABundle>, snapshot: ReturnType<typeof sealCurrentStateSnapshot>, overrides: Record<string, unknown> = {}) {
  const criterion = bundle.criteria[0];
  const policy = bundle.verificationPolicies[0];
  const check = policy.content.checks[0];
  return {
    contractVersion: "1.0",
    evaluationId: "ice_20000000-0000-4000-8000-000000000001",
    bundle, criterionId: criterion.entityId, currentState: snapshot,
    evidence: [{ evidenceId: "evidence.probe", checkId: check.checkId, role: check.requiredEvidenceRoles[0], modality: "observation", scope: check.scope, observedAt: "2026-07-23T23:01:00.000Z", availableAt: "2026-07-23T23:02:00.000Z", validUntil: "2026-07-24T23:00:00.000Z", producerId: "probe-engine", producerCapabilityIds: [check.evaluatorCapabilityId], authorityIds: criterion.content.authority.map((item) => item.authorityId), contentHash: `sha256:${"a".repeat(64)}` }],
    checkOutcomes: [{ checkId: check.checkId, claimedResult: "pass", evidenceIds: ["evidence.probe"], diagnostic: "The frozen probe passed." }],
    evaluator: { id: "independent-reviewer", capabilityIds: [check.evaluatorCapabilityId], authorityIds: criterion.content.authority.map((item) => item.authorityId), producedEvidenceIds: [] },
    evaluatedAt: "2026-07-23T23:05:00.000Z", evaluationWindow: "One complete probe run.", methodProvenance: "Version-pinned deterministic probe.", thresholdInputs: {}, idempotencyKey: "evaluation:probe:1",
    ...overrides
  };
}

describe("criterion evaluation workflow", () => {
  it("previews, exact-hash approves, and derives a reproducible holds projection", () => {
    const { storage, repository, bundle, snapshot } = setup();
    try {
      const preview = previewCriterionEvaluation(request(bundle, snapshot));
      expect(preview).toMatchObject({ committed: false, approvable: true, requestedResult: "observed_true", effectiveResult: "observed_true", evidenceHealth: { eligible: 1, coverageLimited: false } });
      expect(() => approveCriterionEvaluation({ repository, preview, approvalHash: "wrong" })).toThrow(/approval hash/);
      const evaluation = approveCriterionEvaluation({ repository, preview, approvalHash: preview.approvalHash });
      const gap = deriveGapAssessment({ repository, artifactId: bundle.artifact.id, snapshotId: snapshot.id, evaluationIds: [evaluation.id], assessmentId: "iga_30000000-0000-4000-8000-000000000001", asOf: "2026-07-23T23:06:00.000Z" });
      expect(gap.criterionStates[bundle.criteria[0].entityId]).toBe("holds");
      expect(deriveGapAssessment({ repository, artifactId: bundle.artifact.id, snapshotId: snapshot.id, evaluationIds: [evaluation.id], assessmentId: gap.id, asOf: "2026-07-23T23:06:00.000Z" }).assessmentHash).toBe(gap.assessmentHash);
    } finally { storage.close(); }
  });

  it("downgrades forecasts, circular evidence, post-selection, and monitoring outages instead of closing", () => {
    const { storage, bundle, snapshot } = setup();
    try {
      for (const evidenceOverride of [
        { modality: "forecast" },
        { producerId: "independent-reviewer" },
        { selectedAfterOutcomeKnown: true },
        { metricGamingUnresolved: true },
        { observationCoverage: { observed: 9, expected: 10, censored: 0, monitoringOutage: true } }
      ]) {
        const base = request(bundle, snapshot) as any;
        base.evidence[0] = { ...base.evidence[0], ...evidenceOverride };
        const preview = previewCriterionEvaluation(base);
        expect(["indeterminate", "partially_observed"]).toContain(preview.effectiveResult);
        expect(preview.effectiveResult).not.toBe("observed_true");
      }
    } finally { storage.close(); }
  });

  it("marks expired evidence stale without rewriting historical evaluation", () => {
    const { storage, repository, bundle, snapshot } = setup();
    try {
      const preview = previewCriterionEvaluation(request(bundle, snapshot));
      const evaluation = approveCriterionEvaluation({ repository, preview, approvalHash: preview.approvalHash });
      const gap = deriveGapAssessment({ repository, artifactId: bundle.artifact.id, snapshotId: snapshot.id, evaluationIds: [evaluation.id], assessmentId: "iga_30000000-0000-4000-8000-000000000002", asOf: "2026-07-25T00:00:00.000Z" });
      expect(gap.criterionStates[bundle.criteria[0].entityId]).toBe("stale");
      expect(repository.getCriterionEvaluation(evaluation.id)).toEqual(evaluation);
    } finally { storage.close(); }
  });

  it("keeps disputed and same-cutoff conflicting judgments distinct", () => {
    const { storage, repository, bundle, snapshot } = setup();
    try {
      const passPreview = previewCriterionEvaluation(request(bundle, snapshot));
      const pass = approveCriterionEvaluation({ repository, preview: passPreview, approvalHash: passPreview.approvalHash });
      const failedRequest = request(bundle, snapshot, {
        evaluationId: "ice_20000000-0000-4000-8000-000000000002",
        idempotencyKey: "evaluation:probe:2",
        checkOutcomes: [{ checkId: bundle.verificationPolicies[0].content.checks[0].checkId, claimedResult: "fail", evidenceIds: ["evidence.probe"], diagnostic: "An independent reviewer observed a failing assertion." }]
      });
      const failPreview = previewCriterionEvaluation(failedRequest);
      const fail = approveCriterionEvaluation({ repository, preview: failPreview, approvalHash: failPreview.approvalHash });
      const conflicting = deriveGapAssessment({ repository, artifactId: bundle.artifact.id, snapshotId: snapshot.id, evaluationIds: [pass.id, fail.id], assessmentId: "iga_30000000-0000-4000-8000-000000000003", asOf: "2026-07-23T23:06:00.000Z" });
      expect(conflicting.criterionStates[bundle.criteria[0].entityId]).toBe("conflicting");

      const disputedRequest = request(bundle, snapshot, {
        evaluationId: "ice_20000000-0000-4000-8000-000000000003",
        idempotencyKey: "evaluation:probe:3",
        evaluatedAt: "2026-07-23T23:07:00.000Z",
        checkOutcomes: [{ checkId: bundle.verificationPolicies[0].content.checks[0].checkId, claimedResult: "disputed", evidenceIds: ["evidence.probe"], diagnostic: "Qualified reviewers dispute interpretation of the same observation." }]
      });
      const disputedPreview = previewCriterionEvaluation(disputedRequest);
      const disputed = approveCriterionEvaluation({ repository, preview: disputedPreview, approvalHash: disputedPreview.approvalHash });
      const disputedGap = deriveGapAssessment({ repository, artifactId: bundle.artifact.id, snapshotId: snapshot.id, evaluationIds: [disputed.id], assessmentId: "iga_30000000-0000-4000-8000-000000000004", asOf: "2026-07-23T23:08:00.000Z" });
      expect(disputedGap.criterionStates[bundle.criteria[0].entityId]).toBe("disputed");
    } finally { storage.close(); }
  });
});
