import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  sealCriterionEvaluation,
  sealCurrentStateSnapshot,
  sealGapAssessment
} from "../src/isa/assessment.js";
import { rehashIdealStateBundle } from "../src/isa/artifact.js";
import type {
  CriterionEvaluationRecord,
  CurrentStateSnapshot,
  GapAssessment,
  LearningRecord
} from "../src/isa/domain.js";
import { ISAIntegrityError, ISARepository } from "../src/isa/repository.js";
import { isaCandidateApprovalHash } from "../src/isa/versioning.js";
import { PlanningRepository } from "../src/storage/repository.js";
import { validISABundle } from "./helpers/isaFixture.js";

const actor = { actorId: "assessment-reviewer", actorType: "user", source: "assessment ledger test" };
const example = <T>(name: string): T => JSON.parse(readFileSync(resolve(`contracts/isa/${name}-v1.example.json`), "utf8")) as T;

describe("append-only ISA assessment ledgers", () => {
  it("binds snapshots, evaluations, gaps, and learning to exact approved inputs", () => {
    const storage = new PlanningRepository(":memory:");
    try {
      const isa = new ISARepository(storage.db);
      const bundle = rehashIdealStateBundle(validISABundle());
      const candidate = isa.createCandidate({ bundle, expectedBase: null, actorSource: actor, createdAt: "2026-07-23T18:00:00.000Z" });
      isa.approveCandidate({ candidateRevisionId: candidate.envelope.candidateRevisionId, approvalHash: isaCandidateApprovalHash(candidate.envelope), actorSource: actor, approvedAt: "2026-07-23T18:01:00.000Z" });
      const currentTemplate = example<CurrentStateSnapshot>("current-state");
      const { snapshotHash: _snapshotHash, ...currentBody } = currentTemplate;
      const current = sealCurrentStateSnapshot({
        ...currentBody,
        artifactId: bundle.artifact.id,
        artifactSemanticRootHash: bundle.artifact.semanticRootHash
      });
      expect(isa.appendCurrentState(current)).toEqual(current);

      const evaluationTemplate = example<CriterionEvaluationRecord>("criterion-evaluation");
      const { resultHash: _resultHash, ...evaluationBody } = evaluationTemplate;
      const evaluation = sealCriterionEvaluation({
        ...evaluationBody,
        artifactId: bundle.artifact.id,
        artifactVersion: bundle.artifact.version,
        criterionId: bundle.criteria[0].entityId,
        criterionRevisionHash: bundle.criteria[0].componentHash,
        verificationPolicyRevisionId: bundle.verificationPolicies[0].revisionId,
        verificationPolicyHash: bundle.verificationPolicies[0].componentHash,
        currentStateSnapshotId: current.id,
        assumptionRevisionIds: [],
        measurementDefinitionRevisionIds: []
      });
      expect(isa.appendCriterionEvaluation(evaluation)).toEqual(evaluation);
      expect(isa.appendCriterionEvaluation(structuredClone(evaluation))).toEqual(evaluation);

      const gapTemplate = example<GapAssessment>("gap-assessment");
      const { assessmentHash: _assessmentHash, ...gapBody } = gapTemplate;
      const gap = sealGapAssessment({
        ...gapBody,
        artifactId: bundle.artifact.id,
        artifactSemanticRootHash: bundle.artifact.semanticRootHash,
        currentStateSnapshotHash: current.snapshotHash,
        evaluationIds: [evaluation.id],
        assumptionRevisionIds: [],
        measurementDefinitionRevisionIds: [],
        criterionStates: { [bundle.criteria[0].entityId]: "holds" },
        responsibleAssumptionIds: []
      });
      expect(isa.appendGapAssessment(gap)).toEqual(gap);

      const learningTemplate = example<LearningRecord>("learning-record");
      const learning = {
        ...learningTemplate,
        artifactId: bundle.artifact.id,
        artifactVersion: bundle.artifact.version,
        refutedOrUpdatedBy: [evaluation.id],
        affectedCriterionIds: [bundle.criteria[0].entityId]
      };
      expect(isa.appendLearningRecord(learning)).toEqual(learning);
      expect(storage.db.prepare("SELECT COUNT(*) AS count FROM isa_current_state_snapshots").get()).toEqual({ count: 1 });
      expect(storage.db.prepare("SELECT COUNT(*) AS count FROM isa_criterion_evaluations").get()).toEqual({ count: 1 });
      expect(storage.db.prepare("SELECT COUNT(*) AS count FROM isa_gap_assessments").get()).toEqual({ count: 1 });
      expect(storage.db.prepare("SELECT COUNT(*) AS count FROM isa_learning_records").get()).toEqual({ count: 1 });

      const archive = isa.exportArchive(bundle.artifact.id, "2026-07-23T20:00:00.000Z");
      const restoredStorage = new PlanningRepository(":memory:");
      try {
        const restored = new ISARepository(restoredStorage.db);
        expect(restored.importArchive(archive)).toEqual(archive);
        expect(restored.projectionReceipt(bundle.artifact.id)).toEqual(isa.projectionReceipt(bundle.artifact.id));
        const deletion = restored.deleteArtifact(bundle.artifact.id, "2026-07-23T20:01:00.000Z");
        expect(deletion.deleted).toMatchObject({
          learningRecords: 1,
          gapAssessments: 1,
          criterionEvaluations: 1,
          currentStateSnapshots: 1,
          manifests: 1,
          artifacts: 1,
          unreferencedComponentRevisions: 8
        });
        expect(restoredStorage.db.prepare("SELECT COUNT(*) AS count FROM isa_artifacts").get()).toEqual({ count: 0 });
        expect(restoredStorage.db.prepare("SELECT COUNT(*) AS count FROM isa_component_revisions").get()).toEqual({ count: 0 });
      } finally {
        restoredStorage.close();
      }
    } finally {
      storage.close();
    }
  });

  it("rejects forged hashes and references outside an approved manifest", () => {
    const storage = new PlanningRepository(":memory:");
    try {
      const isa = new ISARepository(storage.db);
      const template = example<CurrentStateSnapshot>("current-state");
      expect(() => isa.appendCurrentState(template)).toThrow(ISAIntegrityError);
      const bundle = rehashIdealStateBundle(validISABundle());
      const candidate = isa.createCandidate({ bundle, expectedBase: null, actorSource: actor, createdAt: "2026-07-23T19:00:00.000Z" });
      isa.approveCandidate({ candidateRevisionId: candidate.envelope.candidateRevisionId, approvalHash: isaCandidateApprovalHash(candidate.envelope), actorSource: actor, approvedAt: "2026-07-23T19:01:00.000Z" });
      const { snapshotHash: _snapshotHash, ...body } = template;
      const valid = sealCurrentStateSnapshot({ ...body, artifactId: bundle.artifact.id, artifactSemanticRootHash: bundle.artifact.semanticRootHash });
      expect(() => isa.appendCurrentState({ ...valid, snapshotHash: `isa-current-state-v1:${"0".repeat(64)}` })).toThrow(/hash mismatch/);
    } finally {
      storage.close();
    }
  });
});
