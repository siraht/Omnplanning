import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { hashJson } from "../domain/validation.js";
import { canonicalJson, domainSeparatedHash } from "./canonical.js";
import { isaArchiveSchema, sealISAArchive, type ISAArchive } from "./archive.js";
import {
  isaMigrationReceiptSchema,
  type ISAMigrationReceipt,
  type LegacyMigrationPreview
} from "./legacyMigration.js";
import {
  criterionEvaluationHash,
  currentStateSnapshotHash,
  gapAssessmentHash
} from "./assessment.js";
import {
  diffIdealStateBundles,
  finalizeIdealStateBundle,
  type ISADiff
} from "./artifact.js";
import {
  criterionEvaluationRecordSchema,
  currentStateSnapshotSchema,
  gapAssessmentSchema,
  idealStateBundleSchema,
  learningRecordSchema,
  type CriterionEvaluationRecord,
  type CurrentStateSnapshot,
  type GapAssessment,
  type IdealStateBundle,
  type LearningRecord
} from "./domain.js";
import {
  isaCandidateApprovalHash,
  isaCandidateEnvelopeSchema,
  type ISABaseIdentity,
  type ISACandidateEnvelope,
  type ISAThreeWayReconciliation
} from "./versioning.js";

const ISA_EVENT_VERSION = 2;

type RevisionRow = {
  entityType: string;
  entityId: string;
  revisionId: string;
  schemaVersion: number;
  createdAt: string;
  componentHash: string;
  content: unknown;
};

export type StoredISACandidate = {
  envelope: ISACandidateEnvelope;
  status: "candidate" | "approved" | "superseded" | "abandoned";
  approvedVersion: number | null;
  bundle: IdealStateBundle;
};

export type ISAProjectionReceipt = {
  artifactId: string;
  manifestRevisionId: string;
  criterionCount: number;
  traceCount: number;
  projectionHash: string;
};

export type ISADeletionReceipt = {
  artifactId: string;
  deletedAt: string;
  deleted: Record<
    "migrationReceipts" | "learningRecords" | "gapAssessments" | "criterionEvaluations" | "currentStateSnapshots"
    | "traceProjections" | "criterionProjections" | "events" | "manifestComponents" | "manifests"
    | "artifacts" | "unreferencedComponentRevisions",
    number
  >;
};

export class ISAConcurrencyError extends Error {
  readonly code = "isa_concurrency_conflict";

  constructor(readonly reconciliation: ISAThreeWayReconciliation) {
    super("ISA approved base changed; explicitly rebase or abandon the candidate");
  }
}

export class ISAIntegrityError extends Error {
  readonly code = "isa_integrity_error";
}

function sameBase(left: ISABaseIdentity | null, right: ISABaseIdentity | null): boolean {
  return canonicalJson(left) === canonicalJson(right);
}

function allRevisions(bundle: IdealStateBundle): RevisionRow[] {
  return [
    ...bundle.principalStatements,
    ...bundle.intentFacets,
    bundle.problem,
    bundle.vision,
    bundle.goal,
    ...bundle.stakeholders,
    ...bundle.stakeholderTensions,
    ...bundle.principles,
    ...bundle.constraints,
    ...bundle.outOfScope,
    ...bundle.assumptions,
    ...bundle.measurementDefinitions,
    ...bundle.criteria,
    ...bundle.verificationPolicies,
    ...bundle.fog,
    ...bundle.normativeTraceEdges
  ];
}

function impactPreviewHash(base: IdealStateBundle | null, candidate: IdealStateBundle): string {
  const changes = base ? diffIdealStateBundles(base, candidate) : {
    addedEntityIds: allRevisions(candidate).map((item) => item.entityId).sort(),
    removedEntityIds: [],
    changedEntityIds: []
  };
  return domainSeparatedHash("omnplanning:isa:impact-preview:v1\0", "isa-impact-v1:", {
    baseSemanticRootHash: base?.artifact.semanticRootHash ?? null,
    candidateSemanticRootHash: candidate.artifact.semanticRootHash,
    changes
  });
}

function baseIdentity(bundle: IdealStateBundle): ISABaseIdentity {
  return {
    version: bundle.artifact.version,
    revisionId: bundle.artifact.revisionId,
    semanticRootHash: bundle.artifact.semanticRootHash,
    manifestEnvelopeHash: bundle.artifact.manifestEnvelopeHash
  };
}

function diffSummary(diff: ISADiff): ISAThreeWayReconciliation["candidateChanges"] {
  return {
    addedEntityIds: diff.addedEntityIds,
    removedEntityIds: diff.removedEntityIds,
    changedEntityIds: diff.changedEntityIds
  };
}

/** Immutable normalized ISA storage over the application's migrated SQLite database. */
export class ISARepository {
  constructor(readonly db: Database.Database) {}

  listArtifactIds(): string[] {
    return (this.db.prepare("SELECT id FROM isa_artifacts ORDER BY id").all() as Array<{ id: string }>).map((row) => row.id);
  }

  /** Resolve the stable ISA identity for one declared scope. */
  findArtifactId(scopeType: string, scopeId: string): string | undefined {
    const row = this.db.prepare(
      "SELECT id FROM isa_artifacts WHERE scope_type = ? AND scope_id = ?"
    ).get(scopeType, scopeId) as { id: string } | undefined;
    return row?.id;
  }

  /** List every stored manifest for an artifact in deterministic lifecycle order. */
  listCandidates(artifactId: string): StoredISACandidate[] {
    const rows = this.db.prepare(
      "SELECT revision_id FROM isa_manifests WHERE artifact_id = ? ORDER BY created_at, revision_id"
    ).all(artifactId) as Array<{ revision_id: string }>;
    return rows.map((row) => this.getCandidate(row.revision_id)).filter((item): item is StoredISACandidate => item !== undefined);
  }

  currentBase(artifactId: string): ISABaseIdentity | null {
    const row = this.db.prepare(
      `SELECT current_approved_version, current_manifest_revision_id, current_semantic_root_hash,
              current_manifest_envelope_hash FROM isa_artifacts WHERE id = ?`
    ).get(artifactId) as Record<string, string | number | null> | undefined;
    if (!row?.current_manifest_revision_id) return null;
    return {
      version: Number(row.current_approved_version),
      revisionId: String(row.current_manifest_revision_id),
      semanticRootHash: String(row.current_semantic_root_hash),
      manifestEnvelopeHash: String(row.current_manifest_envelope_hash)
    };
  }

  getApprovedBundle(artifactId: string, version?: number): IdealStateBundle | undefined {
    const row = version === undefined
      ? this.db.prepare(
        `SELECT bundle_json FROM isa_manifests
         WHERE artifact_id = ? AND approved_version IS NOT NULL
         ORDER BY approved_version DESC LIMIT 1`
      ).get(artifactId)
      : this.db.prepare(
        `SELECT bundle_json FROM isa_manifests WHERE artifact_id = ? AND approved_version = ?`
      ).get(artifactId, version);
    return row ? idealStateBundleSchema.parse(JSON.parse(String((row as { bundle_json: string }).bundle_json))) : undefined;
  }

  getCandidate(candidateRevisionId: string): StoredISACandidate | undefined {
    const row = this.db.prepare(
      `SELECT status, approved_version, base_version, base_revision_id, base_semantic_root_hash,
              base_manifest_envelope_hash, candidate_semantic_root_hash,
              candidate_manifest_envelope_hash, impact_preview_hash, bundle_json, creator_json,
              created_at, expires_at, artifact_id
       FROM isa_manifests WHERE revision_id = ?`
    ).get(candidateRevisionId) as Record<string, string | number | null> | undefined;
    if (!row) return undefined;
    const base = row.base_revision_id ? {
      version: Number(row.base_version),
      revisionId: String(row.base_revision_id),
      semanticRootHash: String(row.base_semantic_root_hash),
      manifestEnvelopeHash: String(row.base_manifest_envelope_hash)
    } : null;
    const envelope = isaCandidateEnvelopeSchema.parse({
      candidateRevisionId,
      artifactId: row.artifact_id,
      base,
      candidateSemanticRootHash: row.candidate_semantic_root_hash,
      candidateManifestEnvelopeHash: row.candidate_manifest_envelope_hash,
      impactPreviewHash: row.impact_preview_hash,
      creator: JSON.parse(String(row.creator_json)),
      createdAt: row.created_at,
      ...(row.expires_at ? { expiresAt: row.expires_at } : {})
    });
    return {
      envelope,
      status: row.status as StoredISACandidate["status"],
      approvedVersion: row.approved_version === null ? null : Number(row.approved_version),
      bundle: idealStateBundleSchema.parse(JSON.parse(String(row.bundle_json)))
    };
  }

  createCandidate(input: {
    bundle: unknown;
    expectedBase: ISABaseIdentity | null;
    actorSource: Record<string, unknown>;
    createdAt: string;
    expiresAt?: string;
  }): StoredISACandidate {
    const finalized = finalizeIdealStateBundle(input.bundle);
    if (!finalized.ok || !finalized.bundle) {
      throw new TypeError(`invalid ISA candidate: ${finalized.diagnostics.map((item) => `${item.code}@${item.path}`).join(", ")}`);
    }
    const bundle = finalized.bundle;
    const actualBase = this.currentBase(bundle.artifact.id);
    if (!sameBase(actualBase, input.expectedBase)) {
      throw new ISAConcurrencyError(this.reconcileUnstoredCandidate(bundle, input.expectedBase, actualBase));
    }
    const expectedVersion = (actualBase?.version ?? 0) + 1;
    if (bundle.artifact.version !== expectedVersion) {
      throw new TypeError(`candidate artifact version must be ${expectedVersion} for its exact base`);
    }
    const baseBundle = actualBase ? this.getApprovedBundle(bundle.artifact.id, actualBase.version) ?? null : null;
    const envelope = isaCandidateEnvelopeSchema.parse({
      candidateRevisionId: bundle.artifact.revisionId,
      artifactId: bundle.artifact.id,
      base: actualBase,
      candidateSemanticRootHash: bundle.artifact.semanticRootHash,
      candidateManifestEnvelopeHash: bundle.artifact.manifestEnvelopeHash,
      impactPreviewHash: impactPreviewHash(baseBundle, bundle),
      creator: input.actorSource,
      createdAt: input.createdAt,
      ...(input.expiresAt ? { expiresAt: input.expiresAt } : {})
    });
    this.db.transaction(() => {
      const lockedBase = this.currentBase(bundle.artifact.id);
      if (!sameBase(lockedBase, input.expectedBase)) {
        throw new ISAConcurrencyError(this.reconcileUnstoredCandidate(bundle, input.expectedBase, lockedBase));
      }
      this.ensureArtifact(bundle, input.createdAt);
      this.insertComponentRevisions(bundle);
      this.db.prepare(
        `INSERT INTO isa_manifests(revision_id, artifact_id, status, approved_version, base_version,
           base_revision_id, base_semantic_root_hash, base_manifest_envelope_hash,
           candidate_semantic_root_hash, candidate_manifest_envelope_hash, impact_preview_hash,
           bundle_json, creator_json, created_at, expires_at)
         VALUES (?, ?, 'candidate', NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        envelope.candidateRevisionId, envelope.artifactId, envelope.base?.version ?? null,
        envelope.base?.revisionId ?? null, envelope.base?.semanticRootHash ?? null,
        envelope.base?.manifestEnvelopeHash ?? null, envelope.candidateSemanticRootHash,
        envelope.candidateManifestEnvelopeHash, envelope.impactPreviewHash, JSON.stringify(bundle),
        JSON.stringify(envelope.creator), envelope.createdAt, envelope.expiresAt ?? null
      );
      const select = this.db.prepare(
        `INSERT INTO isa_manifest_components(manifest_revision_id, revision_id, component_role, entity_id, component_hash)
         VALUES (?, ?, ?, ?, ?)`
      );
      for (const revision of allRevisions(bundle)) {
        select.run(envelope.candidateRevisionId, revision.revisionId, revision.entityType, revision.entityId, revision.componentHash);
      }
      this.appendEvent(bundle.artifact.id, "isa_candidate_created", {
        candidateRevisionId: envelope.candidateRevisionId,
        base: envelope.base,
        candidateSemanticRootHash: envelope.candidateSemanticRootHash,
        candidateManifestEnvelopeHash: envelope.candidateManifestEnvelopeHash,
        impactPreviewHash: envelope.impactPreviewHash
      }, input.actorSource, input.createdAt);
    })();
    return this.getCandidate(envelope.candidateRevisionId)!;
  }

  approveCandidate(input: {
    candidateRevisionId: string;
    approvalHash: string;
    actorSource: Record<string, unknown>;
    approvedAt: string;
    disclosureSummary?: Record<string, unknown>;
    beforeCommit?: () => void;
  }): StoredISACandidate {
    const candidate = this.getCandidate(input.candidateRevisionId);
    if (!candidate) throw new Error(`ISA candidate not found: ${input.candidateRevisionId}`);
    if (candidate.status !== "candidate") throw new Error(`ISA candidate is ${candidate.status}`);
    if (candidate.envelope.expiresAt && candidate.envelope.expiresAt <= input.approvedAt) throw new Error("ISA candidate approval expired");
    const expectedApprovalHash = isaCandidateApprovalHash(candidate.envelope, input.disclosureSummary);
    if (input.approvalHash !== expectedApprovalHash) throw new ISAIntegrityError("ISA approval hash does not bind this exact candidate and disclosure");
    this.db.transaction(() => {
      const locked = this.getCandidate(input.candidateRevisionId);
      if (!locked || locked.status !== "candidate") throw new ISAConcurrencyError(this.reconcileCandidate(candidate));
      const current = this.currentBase(candidate.envelope.artifactId);
      if (!sameBase(current, candidate.envelope.base)) throw new ISAConcurrencyError(this.reconcileCandidate(candidate));
      const approvedVersion = (current?.version ?? 0) + 1;
      if (candidate.bundle.artifact.version !== approvedVersion) throw new ISAIntegrityError("candidate version no longer follows its exact approved base");
      this.db.prepare(
        `UPDATE isa_manifests SET status = 'superseded', superseded_by_revision_id = ?
         WHERE artifact_id = ? AND status = 'approved'`
      ).run(candidate.envelope.candidateRevisionId, candidate.envelope.artifactId);
      this.db.prepare(
        `UPDATE isa_manifests SET status = 'approved', approved_version = ?, approved_at = ?
         WHERE revision_id = ? AND status = 'candidate'`
      ).run(approvedVersion, input.approvedAt, candidate.envelope.candidateRevisionId);
      this.db.prepare(
        `UPDATE isa_artifacts SET current_approved_version = ?, current_manifest_revision_id = ?,
           current_semantic_root_hash = ?, current_manifest_envelope_hash = ?, updated_at = ? WHERE id = ?`
      ).run(
        approvedVersion, candidate.envelope.candidateRevisionId,
        candidate.envelope.candidateSemanticRootHash, candidate.envelope.candidateManifestEnvelopeHash,
        input.approvedAt, candidate.envelope.artifactId
      );
      this.appendEvent(candidate.envelope.artifactId, "isa_manifest_approved", {
        manifestRevisionId: candidate.envelope.candidateRevisionId,
        approvedVersion,
        approvalHash: input.approvalHash,
        impactPreviewHash: candidate.envelope.impactPreviewHash
      }, input.actorSource, input.approvedAt);
      this.rebuildManifestProjection(candidate.bundle);
      input.beforeCommit?.();
    })();
    return this.getCandidate(input.candidateRevisionId)!;
  }

  abandonCandidate(candidateRevisionId: string, actorSource: Record<string, unknown>, abandonedAt: string): void {
    this.db.transaction(() => {
      const result = this.db.prepare(
        `UPDATE isa_manifests SET status = 'abandoned', abandoned_at = ?
         WHERE revision_id = ? AND status = 'candidate'`
      ).run(abandonedAt, candidateRevisionId);
      if (result.changes !== 1) throw new Error(`active ISA candidate not found: ${candidateRevisionId}`);
      const candidate = this.getCandidate(candidateRevisionId)!;
      this.appendEvent(candidate.envelope.artifactId, "isa_candidate_abandoned", { candidateRevisionId }, actorSource, abandonedAt);
    })();
  }

  restoreApprovedVersionAsCandidate(input: {
    artifactId: string;
    sourceVersion: number;
    expectedBase: ISABaseIdentity;
    candidateRevisionId: string;
    actorSource: Record<string, unknown>;
    createdAt: string;
  }): StoredISACandidate {
    const current = this.currentBase(input.artifactId);
    if (!current || !sameBase(current, input.expectedBase)) {
      const source = this.getApprovedBundle(input.artifactId, input.sourceVersion);
      if (!source) throw new Error(`approved ISA version not found: ${input.artifactId}@${input.sourceVersion}`);
      throw new ISAConcurrencyError(this.reconcileUnstoredCandidate(source, input.expectedBase, current, input.candidateRevisionId));
    }
    const source = this.getApprovedBundle(input.artifactId, input.sourceVersion);
    if (!source) throw new Error(`approved ISA version not found: ${input.artifactId}@${input.sourceVersion}`);
    const restored = structuredClone(source);
    restored.artifact.version = current.version + 1;
    restored.artifact.revisionId = input.candidateRevisionId;
    restored.artifact.approvedAt = input.createdAt;
    return this.db.transaction(() => {
      const candidate = this.createCandidate({
        bundle: restored,
        expectedBase: current,
        actorSource: input.actorSource,
        createdAt: input.createdAt
      });
      this.appendEvent(input.artifactId, "isa_version_restore_staged", {
        sourceVersion: input.sourceVersion,
        candidateRevisionId: candidate.envelope.candidateRevisionId,
        sourceSemanticRootHash: source.artifact.semanticRootHash
      }, input.actorSource, input.createdAt);
      return candidate;
    })();
  }

  appendCurrentState(input: unknown): CurrentStateSnapshot {
    const snapshot = currentStateSnapshotSchema.parse(input);
    const { snapshotHash, ...body } = snapshot;
    if (currentStateSnapshotHash(body) !== snapshotHash) throw new ISAIntegrityError("current-state snapshot hash mismatch");
    const manifest = this.db.prepare(
      `SELECT 1 FROM isa_manifests WHERE artifact_id = ? AND candidate_semantic_root_hash = ?
       AND approved_version IS NOT NULL`
    ).get(snapshot.artifactId, snapshot.artifactSemanticRootHash);
    if (!manifest) throw new ISAIntegrityError("current-state snapshot references an unapproved ISA semantic root");
    this.db.transaction(() => {
      this.db.prepare(
        `INSERT INTO isa_current_state_snapshots(id, artifact_id, snapshot_hash, snapshot_json,
           information_cutoff, created_at) VALUES (?, ?, ?, ?, ?, ?)`
      ).run(snapshot.id, snapshot.artifactId, snapshot.snapshotHash, JSON.stringify(snapshot), snapshot.informationCutoff, snapshot.createdAt);
      this.appendEvent(snapshot.artifactId, "isa_current_state_recorded", {
        snapshotId: snapshot.id,
        snapshotHash: snapshot.snapshotHash,
        informationCutoff: snapshot.informationCutoff
      }, snapshot.actorSource, snapshot.createdAt);
    })();
    return snapshot;
  }

  getCurrentState(snapshotId: string): CurrentStateSnapshot | undefined {
    const row = this.db.prepare("SELECT snapshot_json FROM isa_current_state_snapshots WHERE id = ?").get(snapshotId) as { snapshot_json: string } | undefined;
    return row ? currentStateSnapshotSchema.parse(JSON.parse(row.snapshot_json)) : undefined;
  }

  appendCriterionEvaluation(input: unknown): CriterionEvaluationRecord {
    const evaluation = criterionEvaluationRecordSchema.parse(input);
    const { resultHash, ...body } = evaluation;
    if (criterionEvaluationHash(body) !== resultHash) throw new ISAIntegrityError("criterion evaluation hash mismatch");
    const approved = this.getApprovedBundle(evaluation.artifactId, evaluation.artifactVersion);
    if (!approved) throw new ISAIntegrityError("criterion evaluation references an unapproved artifact version");
    const criterion = approved.criteria.find((item) => item.entityId === evaluation.criterionId);
    const policy = approved.verificationPolicies.find((item) => item.revisionId === evaluation.verificationPolicyRevisionId);
    if (!criterion || criterion.componentHash !== evaluation.criterionRevisionHash) {
      throw new ISAIntegrityError("criterion evaluation references the wrong criterion revision hash");
    }
    if (!policy || policy.componentHash !== evaluation.verificationPolicyHash || policy.content.criterionId !== criterion.entityId) {
      throw new ISAIntegrityError("criterion evaluation references the wrong verification policy revision");
    }
    const snapshot = this.getCurrentState(evaluation.currentStateSnapshotId);
    if (!snapshot || snapshot.artifactId !== evaluation.artifactId) {
      throw new ISAIntegrityError("criterion evaluation references a missing current-state snapshot");
    }
    const allowedAssumptions = new Set(approved.assumptions.map((item) => item.revisionId));
    const allowedMeasurements = new Set(approved.measurementDefinitions.map((item) => item.revisionId));
    if (evaluation.assumptionRevisionIds.some((id) => !allowedAssumptions.has(id))) {
      throw new ISAIntegrityError("criterion evaluation references an assumption outside the approved manifest");
    }
    if (evaluation.measurementDefinitionRevisionIds.some((id) => !allowedMeasurements.has(id))) {
      throw new ISAIntegrityError("criterion evaluation references a measurement outside the approved manifest");
    }
    const existing = this.db.prepare(
      `SELECT evaluation_json, result_hash FROM isa_criterion_evaluations
       WHERE artifact_id = ? AND idempotency_key = ?`
    ).get(evaluation.artifactId, evaluation.idempotencyKey) as { evaluation_json: string; result_hash: string } | undefined;
    if (existing) {
      if (existing.result_hash !== evaluation.resultHash) throw new ISAIntegrityError("evaluation idempotency key was reused for a different result");
      return criterionEvaluationRecordSchema.parse(JSON.parse(existing.evaluation_json));
    }
    if (evaluation.supersedesEvaluationId) {
      const prior = this.db.prepare(
        `SELECT criterion_id FROM isa_criterion_evaluations WHERE id = ? AND artifact_id = ?`
      ).get(evaluation.supersedesEvaluationId, evaluation.artifactId) as { criterion_id: string } | undefined;
      if (!prior || prior.criterion_id !== evaluation.criterionId) throw new ISAIntegrityError("evaluation supersession must reference the same artifact and criterion");
    }
    this.db.transaction(() => {
      this.db.prepare(
        `INSERT INTO isa_criterion_evaluations(id, artifact_id, criterion_id, artifact_version,
           result_hash, idempotency_key, evaluation_json, evaluated_at, supersedes_evaluation_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        evaluation.id, evaluation.artifactId, evaluation.criterionId, evaluation.artifactVersion,
        evaluation.resultHash, evaluation.idempotencyKey, JSON.stringify(evaluation), evaluation.evaluatedAt,
        evaluation.supersedesEvaluationId ?? null
      );
      this.appendEvent(evaluation.artifactId, "isa_criterion_evaluated", {
        evaluationId: evaluation.id,
        criterionId: evaluation.criterionId,
        resultHash: evaluation.resultHash,
        supersedesEvaluationId: evaluation.supersedesEvaluationId ?? null
      }, { actorId: evaluation.evaluator, actorType: "engine", source: evaluation.methodProvenance }, evaluation.evaluatedAt);
    })();
    return evaluation;
  }

  appendGapAssessment(input: unknown): GapAssessment {
    const assessment = gapAssessmentSchema.parse(input);
    const { assessmentHash, ...body } = assessment;
    if (gapAssessmentHash(body) !== assessmentHash) throw new ISAIntegrityError("gap assessment hash mismatch");
    const manifest = this.db.prepare(
      `SELECT 1 FROM isa_manifests WHERE artifact_id = ? AND candidate_semantic_root_hash = ?
       AND approved_version IS NOT NULL`
    ).get(assessment.artifactId, assessment.artifactSemanticRootHash);
    if (!manifest) throw new ISAIntegrityError("gap assessment references an unapproved ISA semantic root");
    const snapshot = this.db.prepare(
      `SELECT id FROM isa_current_state_snapshots WHERE artifact_id = ? AND snapshot_hash = ?`
    ).get(assessment.artifactId, assessment.currentStateSnapshotHash);
    if (!snapshot) throw new ISAIntegrityError("gap assessment references a missing current-state snapshot hash");
    const evaluations = assessment.evaluationIds.length === 0 ? [] : this.db.prepare(
      `SELECT id FROM isa_criterion_evaluations WHERE artifact_id = ? AND id IN (${assessment.evaluationIds.map(() => "?").join(",")})`
    ).all(assessment.artifactId, ...assessment.evaluationIds) as Array<{ id: string }>;
    if (evaluations.length !== new Set(assessment.evaluationIds).size) throw new ISAIntegrityError("gap assessment references missing evaluations");
    this.db.prepare(
      `INSERT INTO isa_gap_assessments(id, artifact_id, assessment_hash, assessment_json, created_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(assessment.id, assessment.artifactId, assessment.assessmentHash, JSON.stringify(assessment), assessment.createdAt);
    return assessment;
  }

  appendLearningRecord(input: unknown): LearningRecord {
    const record = learningRecordSchema.parse(input);
    if (!this.getApprovedBundle(record.artifactId, record.artifactVersion)) {
      throw new ISAIntegrityError("learning record references an unapproved artifact version");
    }
    this.db.transaction(() => {
      this.db.prepare(
        `INSERT INTO isa_learning_records(id, artifact_id, record_json, recorded_at) VALUES (?, ?, ?, ?)`
      ).run(record.id, record.artifactId, JSON.stringify(record), record.recordedAt);
      this.appendEvent(record.artifactId, "isa_learning_appended", {
        learningRecordId: record.id,
        artifactVersion: record.artifactVersion,
        affectedCriterionIds: record.affectedCriterionIds
      }, record.actorSource, record.recordedAt);
    })();
    return record;
  }

  stageLegacyMigration(
    preview: LegacyMigrationPreview,
    actorSource: Record<string, unknown>,
    expiresAt?: string
  ): StoredISACandidate {
    if (!preview.approvable) throw new TypeError("legacy ISA migration is not approvable until intent review and semantic validation pass");
    const receipt = isaMigrationReceiptSchema.parse(preview.receipt);
    if (
      receipt.artifactId !== preview.bundle.artifact.id
      || receipt.candidateRevisionId !== preview.bundle.artifact.revisionId
      || receipt.candidateSemanticRootHash !== preview.bundle.artifact.semanticRootHash
      || receipt.currentStateSnapshotId !== preview.currentState.id
    ) throw new ISAIntegrityError("migration receipt does not bind the exact preview values");
    const source = this.db.prepare(
      "SELECT world_json FROM planning_world_read_models WHERE case_id = ?"
    ).get(receipt.sourceCaseId) as { world_json: string } | undefined;
    if (!source || hashJson(JSON.parse(source.world_json)) !== receipt.sourceSnapshotHash) {
      throw new ISAIntegrityError("legacy migration source snapshot no longer matches the preview");
    }
    const existing = this.db.prepare(
      `SELECT receipt_json FROM isa_migration_receipts WHERE source_case_id = ? AND source_snapshot_hash = ?`
    ).get(receipt.sourceCaseId, receipt.sourceSnapshotHash) as { receipt_json: string } | undefined;
    if (existing) {
      const storedReceipt = isaMigrationReceiptSchema.parse(JSON.parse(existing.receipt_json));
      if (storedReceipt.receiptHash !== receipt.receiptHash) throw new ISAIntegrityError("legacy source snapshot already has a different migration receipt");
      const candidate = this.getCandidate(storedReceipt.candidateRevisionId);
      if (!candidate) throw new ISAIntegrityError("migration receipt references a missing candidate");
      return candidate;
    }
    return this.db.transaction(() => {
      const candidate = this.createCandidate({
        bundle: preview.bundle,
        expectedBase: null,
        actorSource,
        createdAt: receipt.createdAt,
        ...(expiresAt ? { expiresAt } : {})
      });
      this.db.prepare(
        `INSERT INTO isa_migration_receipts(id, artifact_id, source_case_id, source_snapshot_hash,
           candidate_revision_id, receipt_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        receipt.id, receipt.artifactId, receipt.sourceCaseId, receipt.sourceSnapshotHash,
        receipt.candidateRevisionId, JSON.stringify(receipt), receipt.createdAt
      );
      this.appendEvent(receipt.artifactId, "isa_legacy_migration_staged", {
        migrationReceiptId: receipt.id,
        migrationReceiptHash: receipt.receiptHash,
        sourceCaseId: receipt.sourceCaseId,
        sourceSnapshotHash: receipt.sourceSnapshotHash
      }, actorSource, receipt.createdAt);
      return candidate;
    })();
  }

  exportArchive(artifactId: string, exportedAt = new Date().toISOString()): ISAArchive {
    const artifact = this.db.prepare(
      `SELECT scope_type, scope_id, current_approved_version, current_manifest_revision_id,
              current_semantic_root_hash, current_manifest_envelope_hash, created_at, updated_at
       FROM isa_artifacts WHERE id = ?`
    ).get(artifactId) as Record<string, string | number | null> | undefined;
    if (!artifact) throw new Error(`ISA artifact not found: ${artifactId}`);
    const manifestRows = this.db.prepare(
      `SELECT revision_id, status, approved_version, approved_at, superseded_by_revision_id, abandoned_at
       FROM isa_manifests WHERE artifact_id = ? ORDER BY created_at, revision_id`
    ).all(artifactId) as Array<Record<string, string | number | null>>;
    const manifests = manifestRows.map((row) => {
      const stored = this.getCandidate(String(row.revision_id));
      if (!stored) throw new ISAIntegrityError(`manifest disappeared during archive: ${row.revision_id}`);
      return {
        envelope: stored.envelope,
        status: stored.status,
        approvedVersion: stored.approvedVersion,
        bundle: stored.bundle,
        approvedAt: row.approved_at === null ? null : String(row.approved_at),
        supersededByRevisionId: row.superseded_by_revision_id === null ? null : String(row.superseded_by_revision_id),
        abandonedAt: row.abandoned_at === null ? null : String(row.abandoned_at)
      };
    });
    const eventRows = this.db.prepare(
      `SELECT id, event_version, event_type, actor_source_json, payload_json, payload_hash, created_at
       FROM isa_events WHERE artifact_id = ? ORDER BY sequence`
    ).all(artifactId) as Array<Record<string, string | number>>;
    const parseRows = <T>(table: string, column: string, orderColumn: string, schema: { parse(value: unknown): T }): T[] =>
      (this.db.prepare(`SELECT ${column} AS value FROM ${table} WHERE artifact_id = ? ORDER BY ${orderColumn}, id`).all(artifactId) as Array<{ value: string }>)
        .map((row) => schema.parse(JSON.parse(row.value)));
    return sealISAArchive({
      contractVersion: "1.0",
      exportedAt,
      artifactId,
      scopeType: String(artifact.scope_type),
      scopeId: String(artifact.scope_id),
      currentApprovedVersion: artifact.current_approved_version === null ? null : Number(artifact.current_approved_version),
      currentManifestRevisionId: artifact.current_manifest_revision_id === null ? null : String(artifact.current_manifest_revision_id),
      currentSemanticRootHash: artifact.current_semantic_root_hash === null ? null : String(artifact.current_semantic_root_hash),
      currentManifestEnvelopeHash: artifact.current_manifest_envelope_hash === null ? null : String(artifact.current_manifest_envelope_hash),
      createdAt: String(artifact.created_at),
      updatedAt: String(artifact.updated_at),
      manifests,
      events: eventRows.map((row, index) => ({
        ordinal: index + 1,
        id: String(row.id),
        eventVersion: Number(row.event_version),
        eventType: String(row.event_type),
        actorSource: JSON.parse(String(row.actor_source_json)),
        payload: JSON.parse(String(row.payload_json)),
        payloadHash: String(row.payload_hash),
        createdAt: String(row.created_at)
      })),
      currentStateSnapshots: parseRows("isa_current_state_snapshots", "snapshot_json", "created_at", currentStateSnapshotSchema),
      criterionEvaluations: parseRows("isa_criterion_evaluations", "evaluation_json", "evaluated_at", criterionEvaluationRecordSchema),
      gapAssessments: parseRows("isa_gap_assessments", "assessment_json", "created_at", gapAssessmentSchema),
      learningRecords: (this.db.prepare(
        `SELECT record_json FROM isa_learning_records WHERE artifact_id = ? ORDER BY recorded_at, id`
      ).all(artifactId) as Array<{ record_json: string }>).map((row) => learningRecordSchema.parse(JSON.parse(row.record_json))),
      migrationReceipts: (this.db.prepare(
        `SELECT receipt_json FROM isa_migration_receipts WHERE artifact_id = ? ORDER BY created_at, id`
      ).all(artifactId) as Array<{ receipt_json: string }>).map((row) => JSON.parse(row.receipt_json))
    });
  }

  importArchive(input: unknown): ISAArchive {
    const archive = isaArchiveSchema.parse(input);
    if (this.db.prepare("SELECT 1 FROM isa_artifacts WHERE id = ?").get(archive.artifactId)) {
      throw new Error(`ISA artifact already exists: ${archive.artifactId}`);
    }
    for (const manifest of archive.manifests) {
      const finalized = finalizeIdealStateBundle(manifest.bundle);
      if (!finalized.ok || !finalized.bundle || canonicalJson(finalized.bundle) !== canonicalJson(manifest.bundle)) {
        throw new ISAIntegrityError(`archive manifest is not canonical and valid: ${manifest.envelope.candidateRevisionId}`);
      }
      if (
        manifest.envelope.candidateSemanticRootHash !== manifest.bundle.artifact.semanticRootHash
        || manifest.envelope.candidateManifestEnvelopeHash !== manifest.bundle.artifact.manifestEnvelopeHash
      ) throw new ISAIntegrityError("archive candidate envelope hashes do not match its bundle");
    }
    for (const event of archive.events) {
      const expected = domainSeparatedHash("omnplanning:isa:event-payload:v1\0", "isa-event-v1:", event.payload);
      if (event.payloadHash !== expected) throw new ISAIntegrityError(`archive event payload hash mismatch: ${event.id}`);
    }
    for (const snapshot of archive.currentStateSnapshots) {
      const { snapshotHash, ...body } = snapshot;
      if (snapshot.artifactId !== archive.artifactId || currentStateSnapshotHash(body) !== snapshotHash) throw new ISAIntegrityError(`invalid archived current-state snapshot: ${snapshot.id}`);
    }
    for (const evaluation of archive.criterionEvaluations) {
      const { resultHash, ...body } = evaluation;
      if (evaluation.artifactId !== archive.artifactId || criterionEvaluationHash(body) !== resultHash) throw new ISAIntegrityError(`invalid archived evaluation: ${evaluation.id}`);
    }
    for (const assessment of archive.gapAssessments) {
      const { assessmentHash, ...body } = assessment;
      if (assessment.artifactId !== archive.artifactId || gapAssessmentHash(body) !== assessmentHash) throw new ISAIntegrityError(`invalid archived gap assessment: ${assessment.id}`);
    }
    this.db.transaction(() => {
      this.db.prepare(
        `INSERT INTO isa_artifacts(id, scope_type, scope_id, current_approved_version,
           current_manifest_revision_id, current_semantic_root_hash, current_manifest_envelope_hash,
           created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        archive.artifactId, archive.scopeType, archive.scopeId, archive.currentApprovedVersion,
        archive.currentManifestRevisionId, archive.currentSemanticRootHash, archive.currentManifestEnvelopeHash,
        archive.createdAt, archive.updatedAt
      );
      for (const manifest of archive.manifests) {
        this.insertComponentRevisions(manifest.bundle);
        const envelope = manifest.envelope;
        this.db.prepare(
          `INSERT INTO isa_manifests(revision_id, artifact_id, status, approved_version, base_version,
             base_revision_id, base_semantic_root_hash, base_manifest_envelope_hash,
             candidate_semantic_root_hash, candidate_manifest_envelope_hash, impact_preview_hash,
             bundle_json, creator_json, created_at, expires_at, approved_at,
             superseded_by_revision_id, abandoned_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          envelope.candidateRevisionId, archive.artifactId, manifest.status, manifest.approvedVersion,
          envelope.base?.version ?? null, envelope.base?.revisionId ?? null,
          envelope.base?.semanticRootHash ?? null, envelope.base?.manifestEnvelopeHash ?? null,
          envelope.candidateSemanticRootHash, envelope.candidateManifestEnvelopeHash,
          envelope.impactPreviewHash, JSON.stringify(manifest.bundle), JSON.stringify(envelope.creator),
          envelope.createdAt, envelope.expiresAt ?? null, manifest.approvedAt,
          manifest.supersededByRevisionId, manifest.abandonedAt
        );
        const insertSelection = this.db.prepare(
          `INSERT INTO isa_manifest_components(manifest_revision_id, revision_id, component_role, entity_id, component_hash)
           VALUES (?, ?, ?, ?, ?)`
        );
        for (const revision of allRevisions(manifest.bundle)) insertSelection.run(
          envelope.candidateRevisionId, revision.revisionId, revision.entityType, revision.entityId, revision.componentHash
        );
      }
      const insertEvent = this.db.prepare(
        `INSERT INTO isa_events(id, artifact_id, event_version, event_type, actor_source_json,
           payload_json, payload_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const event of archive.events) insertEvent.run(
        event.id, archive.artifactId, event.eventVersion, event.eventType, JSON.stringify(event.actorSource),
        JSON.stringify(event.payload), event.payloadHash, event.createdAt
      );
      for (const snapshot of archive.currentStateSnapshots) this.db.prepare(
        `INSERT INTO isa_current_state_snapshots(id, artifact_id, snapshot_hash, snapshot_json, information_cutoff, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(snapshot.id, archive.artifactId, snapshot.snapshotHash, JSON.stringify(snapshot), snapshot.informationCutoff, snapshot.createdAt);
      for (const evaluation of archive.criterionEvaluations) this.db.prepare(
        `INSERT INTO isa_criterion_evaluations(id, artifact_id, criterion_id, artifact_version, result_hash,
           idempotency_key, evaluation_json, evaluated_at, supersedes_evaluation_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        evaluation.id, archive.artifactId, evaluation.criterionId, evaluation.artifactVersion,
        evaluation.resultHash, evaluation.idempotencyKey, JSON.stringify(evaluation), evaluation.evaluatedAt,
        evaluation.supersedesEvaluationId ?? null
      );
      for (const assessment of archive.gapAssessments) this.db.prepare(
        `INSERT INTO isa_gap_assessments(id, artifact_id, assessment_hash, assessment_json, created_at) VALUES (?, ?, ?, ?, ?)`
      ).run(assessment.id, archive.artifactId, assessment.assessmentHash, JSON.stringify(assessment), assessment.createdAt);
      for (const record of archive.learningRecords) this.db.prepare(
        `INSERT INTO isa_learning_records(id, artifact_id, record_json, recorded_at) VALUES (?, ?, ?, ?)`
      ).run(record.id, archive.artifactId, JSON.stringify(record), record.recordedAt);
      for (const receipt of archive.migrationReceipts) this.insertMigrationReceiptFromArchive(archive.artifactId, receipt);
      if (archive.currentManifestRevisionId) {
        const current = archive.manifests.find((item) => item.envelope.candidateRevisionId === archive.currentManifestRevisionId);
        if (!current) throw new ISAIntegrityError("archive current manifest disappeared during import");
        this.rebuildManifestProjection(current.bundle);
      }
    })();
    return this.exportArchive(archive.artifactId, archive.exportedAt);
  }

  deleteArtifact(artifactId: string, deletedAt = new Date().toISOString()): ISADeletionReceipt {
    if (!this.db.prepare("SELECT 1 FROM isa_artifacts WHERE id = ?").get(artifactId)) throw new Error(`ISA artifact not found: ${artifactId}`);
    const count = (table: string): number => Number((this.db.prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE artifact_id = ?`).get(artifactId) as { count: number }).count);
    const selectedRevisionIds = (this.db.prepare(
      `SELECT DISTINCT revision_id FROM isa_manifest_components WHERE manifest_revision_id IN
       (SELECT revision_id FROM isa_manifests WHERE artifact_id = ?) ORDER BY revision_id`
    ).all(artifactId) as Array<{ revision_id: string }>).map((row) => row.revision_id);
    const deleted: ISADeletionReceipt["deleted"] = {
      migrationReceipts: count("isa_migration_receipts"),
      learningRecords: count("isa_learning_records"),
      gapAssessments: count("isa_gap_assessments"),
      criterionEvaluations: count("isa_criterion_evaluations"),
      currentStateSnapshots: count("isa_current_state_snapshots"),
      traceProjections: count("isa_trace_projection"),
      criterionProjections: count("isa_criterion_projection"),
      events: count("isa_events"),
      manifestComponents: Number((this.db.prepare(
        `SELECT COUNT(*) AS count FROM isa_manifest_components WHERE manifest_revision_id IN
         (SELECT revision_id FROM isa_manifests WHERE artifact_id = ?)`
      ).get(artifactId) as { count: number }).count),
      manifests: count("isa_manifests"),
      artifacts: 0,
      unreferencedComponentRevisions: 0
    };
    this.db.transaction(() => {
      const evaluations = this.db.prepare(
        `SELECT id FROM isa_criterion_evaluations WHERE artifact_id = ? ORDER BY evaluated_at DESC, id DESC`
      ).all(artifactId) as Array<{ id: string }>;
      for (const evaluation of evaluations) this.db.prepare("DELETE FROM isa_criterion_evaluations WHERE id = ?").run(evaluation.id);
      deleted.artifacts = this.db.prepare("DELETE FROM isa_artifacts WHERE id = ?").run(artifactId).changes;
      if (selectedRevisionIds.length > 0) deleted.unreferencedComponentRevisions = this.db.prepare(
        `DELETE FROM isa_component_revisions WHERE revision_id IN (${selectedRevisionIds.map(() => "?").join(",")})
         AND revision_id NOT IN (SELECT DISTINCT revision_id FROM isa_manifest_components)`
      ).run(...selectedRevisionIds).changes;
    })();
    return { artifactId, deletedAt, deleted };
  }

  reconcileCandidate(candidate: StoredISACandidate): ISAThreeWayReconciliation {
    return this.reconcileUnstoredCandidate(
      candidate.bundle,
      candidate.envelope.base,
      this.currentBase(candidate.envelope.artifactId),
      candidate.envelope.candidateRevisionId
    );
  }

  rebuildProjectionFromLedger(artifactId: string): ISAProjectionReceipt {
    return this.db.transaction(() => {
      const events = this.verifiedEvents(artifactId);
      const approvals = events.filter((event) => event.eventType === "isa_manifest_approved");
      const latest = approvals.at(-1);
      if (!latest) throw new Error(`ISA artifact has no approval event: ${artifactId}`);
      const revisionId = String(latest.payload.manifestRevisionId);
      const candidate = this.getCandidate(revisionId);
      if (!candidate || candidate.approvedVersion === null) throw new ISAIntegrityError(`approval event references missing manifest ${revisionId}`);
      this.db.prepare("DELETE FROM isa_trace_projection WHERE artifact_id = ?").run(artifactId);
      this.db.prepare("DELETE FROM isa_criterion_projection WHERE artifact_id = ?").run(artifactId);
      return this.rebuildManifestProjection(candidate.bundle);
    })();
  }

  projectionReceipt(artifactId: string): ISAProjectionReceipt {
    const current = this.currentBase(artifactId);
    if (!current) throw new Error(`ISA artifact has no approved projection: ${artifactId}`);
    const criteria = this.db.prepare(
      `SELECT criterion_id, criterion_revision_id, parent_id, ancestor_ids_json, display_key,
              obligation_tier, lifecycle_state FROM isa_criterion_projection
       WHERE artifact_id = ? AND manifest_revision_id = ? ORDER BY criterion_id`
    ).all(artifactId, current.revisionId);
    const traces = this.db.prepare(
      `SELECT edge_id, source_id, target_id, relation, lifecycle FROM isa_trace_projection
       WHERE artifact_id = ? AND manifest_revision_id = ? ORDER BY edge_id`
    ).all(artifactId, current.revisionId);
    return {
      artifactId,
      manifestRevisionId: current.revisionId,
      criterionCount: criteria.length,
      traceCount: traces.length,
      projectionHash: domainSeparatedHash("omnplanning:isa:projection:v1\0", "isa-projection-v1:", { criteria, traces })
    };
  }

  private reconcileUnstoredCandidate(
    bundle: IdealStateBundle,
    expectedBase: ISABaseIdentity | null,
    current: ISABaseIdentity | null,
    candidateRevisionId = bundle.artifact.revisionId
  ): ISAThreeWayReconciliation {
    const empty = { addedEntityIds: [] as string[], removedEntityIds: [] as string[], changedEntityIds: [] as string[] };
    const baseBundle = expectedBase ? this.getApprovedBundle(bundle.artifact.id, expectedBase.version) : undefined;
    const currentBundle = current ? this.getApprovedBundle(bundle.artifact.id, current.version) : undefined;
    const candidateChanges = baseBundle ? diffSummary(diffIdealStateBundles(baseBundle, bundle)) : {
      ...empty,
      addedEntityIds: allRevisions(bundle).map((item) => item.entityId).sort()
    };
    const currentChanges = baseBundle && currentBundle ? diffSummary(diffIdealStateBundles(baseBundle, currentBundle)) : empty;
    const candidateTouched = new Set([...candidateChanges.addedEntityIds, ...candidateChanges.removedEntityIds, ...candidateChanges.changedEntityIds]);
    const currentTouched = new Set([...currentChanges.addedEntityIds, ...currentChanges.removedEntityIds, ...currentChanges.changedEntityIds]);
    return {
      base: expectedBase,
      current,
      candidateRevisionId,
      candidateChanges,
      currentChanges,
      conflictingEntityIds: [...candidateTouched].filter((id) => currentTouched.has(id)).sort(),
      requiresExplicitRebase: true
    };
  }

  private ensureArtifact(bundle: IdealStateBundle, createdAt: string): void {
    const existing = this.db.prepare("SELECT scope_type, scope_id FROM isa_artifacts WHERE id = ?").get(bundle.artifact.id) as { scope_type: string; scope_id: string } | undefined;
    if (existing) {
      if (existing.scope_type !== bundle.artifact.scopeType || existing.scope_id !== bundle.artifact.scopeId) {
        throw new ISAIntegrityError("stable ISA identity cannot be reused for another scope");
      }
      return;
    }
    this.db.prepare(
      `INSERT INTO isa_artifacts(id, scope_type, scope_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`
    ).run(bundle.artifact.id, bundle.artifact.scopeType, bundle.artifact.scopeId, createdAt, createdAt);
  }

  private insertMigrationReceiptFromArchive(artifactId: string, input: ISAMigrationReceipt): void {
    const receipt = isaMigrationReceiptSchema.parse(input);
    if (receipt.artifactId !== artifactId) throw new ISAIntegrityError("archived migration receipt belongs to another artifact");
    this.db.prepare(
      `INSERT INTO isa_migration_receipts(id, artifact_id, source_case_id, source_snapshot_hash,
         candidate_revision_id, receipt_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      receipt.id, artifactId, receipt.sourceCaseId, receipt.sourceSnapshotHash,
      receipt.candidateRevisionId, JSON.stringify(receipt), receipt.createdAt
    );
  }

  private insertComponentRevisions(bundle: IdealStateBundle): void {
    const insert = this.db.prepare(
      `INSERT OR IGNORE INTO isa_component_revisions(revision_id, entity_type, entity_id, schema_version,
         component_hash, revision_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    const lookup = this.db.prepare(
      `SELECT entity_type, entity_id, schema_version, component_hash, revision_json
       FROM isa_component_revisions WHERE revision_id = ?`
    );
    for (const revision of allRevisions(bundle)) {
      const serialized = JSON.stringify(revision);
      insert.run(
        revision.revisionId, revision.entityType, revision.entityId, revision.schemaVersion,
        revision.componentHash, serialized, revision.createdAt
      );
      const stored = lookup.get(revision.revisionId) as Record<string, string | number>;
      if (
        stored.entity_type !== revision.entityType || stored.entity_id !== revision.entityId
        || Number(stored.schema_version) !== revision.schemaVersion || stored.component_hash !== revision.componentHash
        || canonicalJson(JSON.parse(String(stored.revision_json))) !== canonicalJson(revision)
      ) throw new ISAIntegrityError(`immutable ISA revision ID collision: ${revision.revisionId}`);
    }
  }

  private appendEvent(
    artifactId: string,
    eventType: string,
    payload: Record<string, unknown>,
    actorSource: Record<string, unknown>,
    createdAt: string
  ): void {
    const payloadHash = domainSeparatedHash("omnplanning:isa:event-payload:v1\0", "isa-event-v1:", payload);
    this.db.prepare(
      `INSERT INTO isa_events(id, artifact_id, event_version, event_type, actor_source_json,
         payload_json, payload_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(randomUUID(), artifactId, ISA_EVENT_VERSION, eventType, JSON.stringify(actorSource), JSON.stringify(payload), payloadHash, createdAt);
  }

  private verifiedEvents(artifactId: string): Array<{ eventType: string; payload: Record<string, unknown> }> {
    const rows = this.db.prepare(
      `SELECT event_version, event_type, payload_json, payload_hash FROM isa_events
       WHERE artifact_id = ? ORDER BY sequence`
    ).all(artifactId) as Array<Record<string, string | number>>;
    return rows.map((row) => {
      const payload = JSON.parse(String(row.payload_json)) as Record<string, unknown>;
      const expected = domainSeparatedHash("omnplanning:isa:event-payload:v1\0", "isa-event-v1:", payload);
      if (expected !== row.payload_hash) throw new ISAIntegrityError("ISA event payload hash mismatch");
      const version = Number(row.event_version);
      if (version === 2) return { eventType: String(row.event_type), payload };
      if (version === 1 && row.event_type === "manifest_approved") {
        return {
          eventType: "isa_manifest_approved",
          payload: { ...payload, manifestRevisionId: payload.manifestRevisionId ?? payload.manifestId }
        };
      }
      throw new ISAIntegrityError(`unsupported ISA event version ${version}`);
    });
  }

  private rebuildManifestProjection(bundle: IdealStateBundle): ISAProjectionReceipt {
    const artifactId = bundle.artifact.id;
    const manifestRevisionId = bundle.artifact.revisionId;
    this.db.prepare("DELETE FROM isa_trace_projection WHERE manifest_revision_id = ?").run(manifestRevisionId);
    this.db.prepare("DELETE FROM isa_criterion_projection WHERE manifest_revision_id = ?").run(manifestRevisionId);
    const insertTrace = this.db.prepare(
      `INSERT INTO isa_trace_projection(artifact_id, manifest_revision_id, edge_id, source_id, target_id, relation, lifecycle)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const edge of bundle.normativeTraceEdges) insertTrace.run(
      artifactId, manifestRevisionId, edge.entityId, edge.content.sourceId,
      edge.content.targetId, edge.content.relation, edge.content.lifecycle
    );
    const parents = new Map(bundle.criteria.map((item) => [item.entityId, item.content.parentId]));
    const ancestors = (criterionId: string): string[] => {
      const result: string[] = [];
      let parent = parents.get(criterionId);
      while (parent) {
        result.push(parent);
        parent = parents.get(parent);
      }
      return result;
    };
    const insertCriterion = this.db.prepare(
      `INSERT INTO isa_criterion_projection(artifact_id, manifest_revision_id, criterion_id,
         criterion_revision_id, parent_id, ancestor_ids_json, display_key, obligation_tier, lifecycle_state)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const criterion of bundle.criteria) insertCriterion.run(
      artifactId, manifestRevisionId, criterion.entityId, criterion.revisionId,
      criterion.content.parentId ?? null, JSON.stringify(ancestors(criterion.entityId)),
      criterion.content.displayKey, criterion.content.obligationTier, criterion.content.lifecycleState
    );
    return this.projectionReceipt(artifactId);
  }
}
