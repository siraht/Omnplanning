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
import {
  operationalTraceInputSchema,
  traceTraversalRequestSchema,
  type ISAPursuitCoverage,
  type OperationalTraceInput,
  type OperationalTraceRecord,
  type TraceTraversalReceipt
} from "./trace.js";
import {
  isaScopePackageSchema,
  isaScopeProposalSchema,
  sealISAScopePackage,
  verifyScopeDocumentHash,
  type ISAScopePackage,
  type ISAScopeProposal,
  type ISAScopeReconciliationReceipt
} from "./scopePackage.js";
import {
  analysisReceiptRecordSchema,
  validateAnalysisReceiptIngestion,
  type AnalysisReceiptRecord
} from "./receiptLedger.js";
import {
  buildHierarchyEvaluationContext,
  hierarchyEvaluationContextSchema,
  hierarchyMembershipSchema,
  hierarchyWorkspaceArchiveSchema,
  type HierarchyEvaluationContext,
  type HierarchyMembership,
  type HierarchyWorkspaceArchive
} from "./hierarchy.js";
import { computeRevisionImpact, revisionImpactReceiptSchema, type RevisionImpactReceipt } from "./revisionImpact.js";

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
    "migrationReceipts" | "analysisReceipts" | "learningRecords" | "gapAssessments" | "criterionEvaluations" | "currentStateSnapshots"
    | "traceProjections" | "criterionProjections" | "events" | "manifestComponents" | "manifests"
    | "operationalTraces" | "scopePackages" | "scopeReconciliationReceipts" | "hierarchyMemberships" | "hierarchyContexts"
    | "jobs" | "artifacts" | "unreferencedComponentRevisions",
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

function impactPreviewHash(base: IdealStateBundle | null, candidate: IdealStateBundle, frozenReceipt?: RevisionImpactReceipt): string {
  const changes = base ? diffIdealStateBundles(base, candidate) : {
    addedEntityIds: allRevisions(candidate).map((item) => item.entityId).sort(),
    removedEntityIds: [],
    changedEntityIds: []
  };
  return domainSeparatedHash("omnplanning:isa:impact-preview:v1\0", "isa-impact-v1:", {
    baseSemanticRootHash: base?.artifact.semanticRootHash ?? null,
    candidateSemanticRootHash: candidate.artifact.semanticRootHash,
    changes,
    frozenRevisionImpactReceiptHash: frozenReceipt?.receiptHash ?? null,
    frozenTraceCutoffSequence: frozenReceipt?.cutoffSequence ?? null,
    frozenDependencyCompleteness: frozenReceipt?.completeness ?? null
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
    const frozenImpact = baseBundle ? this.computeRevisionImpact(baseBundle, bundle) : undefined;
    const envelope = isaCandidateEnvelopeSchema.parse({
      candidateRevisionId: bundle.artifact.revisionId,
      artifactId: bundle.artifact.id,
      base: actualBase,
      candidateSemanticRootHash: bundle.artifact.semanticRootHash,
      candidateManifestEnvelopeHash: bundle.artifact.manifestEnvelopeHash,
      impactPreviewHash: impactPreviewHash(baseBundle, bundle, frozenImpact),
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
      if (frozenImpact) this.db.prepare(
        `INSERT INTO isa_revision_impact_receipts(candidate_revision_id, artifact_id, receipt_hash,
         cutoff_sequence, completeness, receipt_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(envelope.candidateRevisionId, envelope.artifactId, frozenImpact.receiptHash,
        frozenImpact.cutoffSequence, frozenImpact.completeness, JSON.stringify(frozenImpact), input.createdAt);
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

  /** Return the immutable recorded-graph impact receipt bound into a revision candidate's approval hash. */
  getFrozenRevisionImpact(candidateRevisionId: string): RevisionImpactReceipt | undefined {
    const row = this.db.prepare(
      "SELECT receipt_json FROM isa_revision_impact_receipts WHERE candidate_revision_id = ?"
    ).get(candidateRevisionId) as { receipt_json: string } | undefined;
    if (!row) return undefined;
    return revisionImpactReceiptSchema.parse(JSON.parse(row.receipt_json));
  }

  /** Refuse approval when a post-preview dependency append entered the candidate's affected graph. */
  assertCandidateImpactFresh(candidateRevisionId: string): void {
    const candidate = this.getCandidate(candidateRevisionId);
    const frozen = this.getFrozenRevisionImpact(candidateRevisionId);
    if (!candidate?.envelope.base || !frozen) return;
    const latest = Number((this.db.prepare(
      "SELECT COALESCE(MAX(sequence), 0) AS sequence FROM isa_operational_traces WHERE artifact_id = ?"
    ).get(candidate.envelope.artifactId) as { sequence: number }).sequence);
    if (latest <= frozen.cutoffSequence) return;
    if (frozen.completeness !== "complete_recorded_graph") {
      throw new ISAIntegrityError("dependency graph changed after an incomplete impact preview; recreate the candidate");
    }
    const base = this.getApprovedBundle(candidate.envelope.artifactId, candidate.envelope.base.version);
    if (!base) throw new ISAIntegrityError("revision impact base disappeared before approval");
    const changes = diffIdealStateBundles(base, candidate.bundle);
    const startIds = [...new Set([...changes.changedEntityIds, ...changes.removedEntityIds])].sort();
    if (!startIds.length) return;
    const traversal = this.traverseOperationalTraces({
      artifactId: candidate.envelope.artifactId, startIds, direction: "both",
      maxNodes: frozen.budget.maxNodes, maxEdges: frozen.budget.maxEdges, maxDepth: 16
    });
    if (traversal.completeness !== "complete_recorded_graph" || traversal.edges.some((edge) => edge.sequence > frozen.cutoffSequence)) {
      throw new ISAIntegrityError("a relevant dependency changed after impact preview; recreate the candidate and review a new receipt");
    }
  }

  private computeRevisionImpact(base: IdealStateBundle, candidate: IdealStateBundle): RevisionImpactReceipt {
    const changes = diffIdealStateBundles(base, candidate);
    const startIds = [...new Set([...changes.changedEntityIds, ...changes.removedEntityIds])].sort();
    const budget = { maxNodes: 5_000, maxEdges: 20_000, maxDepth: 16 };
    const traversal = startIds.length ? this.traverseOperationalTraces({
      artifactId: base.artifact.id, startIds, direction: "both", ...budget
    }) : undefined;
    const criterionEvaluations = (this.db.prepare(
      "SELECT evaluation_json FROM isa_criterion_evaluations WHERE artifact_id = ? ORDER BY evaluated_at, id"
    ).all(base.artifact.id) as Array<{ evaluation_json: string }>).map((row) => criterionEvaluationRecordSchema.parse(JSON.parse(row.evaluation_json)));
    const gapAssessments = (this.db.prepare(
      "SELECT assessment_json FROM isa_gap_assessments WHERE artifact_id = ? ORDER BY created_at, id"
    ).all(base.artifact.id) as Array<{ assessment_json: string }>).map((row) => gapAssessmentSchema.parse(JSON.parse(row.assessment_json)));
    const operationalTraces = (traversal?.edges ?? []).map(({ sequence: _sequence, edgeHash: _edgeHash, ...edge }) => edge);
    return computeRevisionImpact({
      base, candidate, criterionEvaluations, gapAssessments, analysisReceipts: this.listAnalysisReceipts(base.artifact.id), operationalTraces,
      dependencyCoverage: traversal?.completeness ?? "complete_recorded_graph", cutoffSequence: traversal?.cutoffSequence ?? 0,
      frontierNodeIds: traversal?.frontierNodeIds ?? [], budget: { maxNodes: budget.maxNodes, maxEdges: budget.maxEdges }
    });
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
    this.assertCandidateImpactFresh(input.candidateRevisionId);
    this.db.transaction(() => {
      const locked = this.getCandidate(input.candidateRevisionId);
      if (!locked || locked.status !== "candidate") throw new ISAConcurrencyError(this.reconcileCandidate(candidate));
      this.assertCandidateImpactFresh(input.candidateRevisionId);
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

  /** Read one immutable criterion evaluation by stable record identity. */
  getCriterionEvaluation(evaluationId: string): CriterionEvaluationRecord | undefined {
    const row = this.db.prepare(
      "SELECT evaluation_json FROM isa_criterion_evaluations WHERE id = ?"
    ).get(evaluationId) as { evaluation_json: string } | undefined;
    return row ? criterionEvaluationRecordSchema.parse(JSON.parse(row.evaluation_json)) : undefined;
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

  /** Append one externally produced analysis receipt after exact purpose and ISA binding checks. */
  appendAnalysisReceipt(input: unknown): AnalysisReceiptRecord {
    const candidate = analysisReceiptRecordSchema.parse(input);
    const bundle = this.getApprovedBundle(
      candidate.purpose.source.artifactId,
      candidate.purpose.source.artifactVersion
    );
    if (!bundle) throw new ISAIntegrityError("analysis receipt references an unapproved artifact version");
    let record: AnalysisReceiptRecord;
    try {
      record = validateAnalysisReceiptIngestion({ bundle, ...candidate });
    } catch (error) {
      throw new ISAIntegrityError(error instanceof Error ? error.message : "analysis receipt integrity validation failed");
    }
    const existing = this.db.prepare(
      "SELECT purpose_slice_json, receipt_json, ingested_at FROM isa_analysis_receipts WHERE receipt_hash = ?"
    ).get(record.receiptHash) as {
      purpose_slice_json: string;
      receipt_json: string;
      ingested_at: string;
    } | undefined;
    if (existing) {
      return analysisReceiptRecordSchema.parse({
        receiptHash: record.receiptHash,
        purpose: JSON.parse(existing.purpose_slice_json),
        receipt: JSON.parse(existing.receipt_json),
        ingestedAt: existing.ingested_at
      });
    }
    this.db.transaction(() => {
      this.db.prepare(
        `INSERT INTO isa_analysis_receipts(receipt_hash, receipt_id, artifact_id, artifact_version,
         manifest_revision_id, semantic_root_hash, slice_id, slice_hash, analysis_kind, capability_id,
         status, purpose_slice_json, receipt_json, ingested_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        record.receiptHash,
        record.receipt.receiptId,
        record.purpose.source.artifactId,
        record.purpose.source.artifactVersion,
        record.purpose.source.artifactRevisionId,
        record.purpose.source.semanticRootHash,
        record.purpose.sliceId,
        record.receipt.purpose.sliceHash,
        record.receipt.analysisKind,
        record.receipt.method.capabilityId,
        record.receipt.status,
        JSON.stringify(record.purpose),
        JSON.stringify(record.receipt),
        record.ingestedAt
      );
      this.appendEvent(record.purpose.source.artifactId, "isa_analysis_receipt_ingested", {
        receiptId: record.receipt.receiptId,
        receiptHash: record.receiptHash,
        sliceId: record.purpose.sliceId,
        sliceHash: record.receipt.purpose.sliceHash,
        analysisKind: record.receipt.analysisKind,
        capabilityId: record.receipt.method.capabilityId,
        criterionEvaluationCreated: false
      }, {
        actorId: record.purpose.authority.reviewedBy,
        actorType: "engine",
        source: "omndiction purpose-bound analysis receipt"
      }, record.ingestedAt);
    })();
    return record;
  }

  /** List immutable analysis receipts for one ISA in ingestion order. */
  listAnalysisReceipts(artifactId: string): AnalysisReceiptRecord[] {
    const rows = this.db.prepare(
      `SELECT receipt_hash, purpose_slice_json, receipt_json, ingested_at
       FROM isa_analysis_receipts WHERE artifact_id = ? ORDER BY ingested_at, receipt_hash`
    ).all(artifactId) as Array<{
      receipt_hash: string;
      purpose_slice_json: string;
      receipt_json: string;
      ingested_at: string;
    }>;
    return rows.map((row) => analysisReceiptRecordSchema.parse({
      receiptHash: row.receipt_hash,
      purpose: JSON.parse(row.purpose_slice_json),
      receipt: JSON.parse(row.receipt_json),
      ingestedAt: row.ingested_at
    }));
  }

  /** List the active single-owned primary-parent definitions touching one artifact. */
  listHierarchyMemberships(artifactId?: string): HierarchyMembership[] {
    const rows = artifactId
      ? this.db.prepare(
        `SELECT membership_json FROM isa_hierarchy_memberships
         WHERE retired_at IS NULL AND (owner_parent_artifact_id = ? OR child_artifact_id = ?)
         ORDER BY membership_id, membership_revision_id`
      ).all(artifactId, artifactId)
      : this.db.prepare(
        `SELECT membership_json FROM isa_hierarchy_memberships
         WHERE retired_at IS NULL ORDER BY membership_id, membership_revision_id`
      ).all();
    return (rows as Array<{ membership_json: string }>).map((row) => hierarchyMembershipSchema.parse(JSON.parse(row.membership_json)));
  }

  /** Export the complete workspace-level hierarchy ledger for backup after all ISA archives are collected. */
  exportHierarchyWorkspace(): HierarchyWorkspaceArchive {
    const memberships = (this.db.prepare(
      `SELECT membership_json, approved_at, retired_at FROM isa_hierarchy_memberships
       ORDER BY approved_at, membership_revision_id`
    ).all() as Array<{ membership_json: string; approved_at: string; retired_at: string | null }>).map((row) => ({
      membership: hierarchyMembershipSchema.parse(JSON.parse(row.membership_json)),
      approvedAt: row.approved_at,
      retiredAt: row.retired_at
    }));
    const contexts = (this.db.prepare(
      "SELECT context_json, created_at FROM isa_hierarchy_contexts ORDER BY created_at, context_hash"
    ).all() as Array<{ context_json: string; created_at: string }>).map((row) => ({
      context: hierarchyEvaluationContextSchema.parse(JSON.parse(row.context_json)), createdAt: row.created_at
    }));
    return hierarchyWorkspaceArchiveSchema.parse({ memberships, contexts });
  }

  /** Restore a hierarchy only after every referenced ISA artifact has been restored. */
  importHierarchyWorkspace(raw: unknown): HierarchyWorkspaceArchive {
    const archive = hierarchyWorkspaceArchiveSchema.parse(raw);
    const existingCount = Number((this.db.prepare("SELECT COUNT(*) AS count FROM isa_hierarchy_memberships").get() as { count: number }).count);
    if (existingCount > 0) throw new ISAIntegrityError("cannot import hierarchy into a workspace that already has memberships");
    const roots = (artifactId: string) => new Set((this.db.prepare(
      "SELECT candidate_semantic_root_hash FROM isa_manifests WHERE artifact_id = ?"
    ).all(artifactId) as Array<{ candidate_semantic_root_hash: string }>).map((row) => row.candidate_semantic_root_hash));
    for (const record of archive.memberships) {
      const membership = record.membership;
      if (!roots(membership.ownerParentArtifactId).has(membership.parentSemanticRootHash) || !roots(membership.childArtifactId).has(membership.childSemanticRootHash)) {
        throw new ISAIntegrityError(`hierarchy backup references an absent participant revision: ${membership.membershipRevisionId}`);
      }
    }
    this.db.transaction(() => {
      const insertMembership = this.db.prepare(
        `INSERT INTO isa_hierarchy_memberships(membership_revision_id, membership_id, owner_parent_artifact_id,
         child_artifact_id, parent_semantic_root_hash, child_semantic_root_hash, membership_json, approved_at, retired_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const record of archive.memberships) {
        const membership = record.membership;
        insertMembership.run(membership.membershipRevisionId, membership.membershipId, membership.ownerParentArtifactId,
          membership.childArtifactId, membership.parentSemanticRootHash, membership.childSemanticRootHash,
          JSON.stringify(membership), record.approvedAt, record.retiredAt);
      }
      const insertContext = this.db.prepare("INSERT INTO isa_hierarchy_contexts(context_hash, context_json, created_at) VALUES (?, ?, ?)");
      const insertParticipant = this.db.prepare("INSERT INTO isa_hierarchy_context_artifacts(context_hash, artifact_id) VALUES (?, ?)");
      for (const record of archive.contexts) {
        insertContext.run(record.context.contextHash, JSON.stringify(record.context), record.createdAt);
        for (const artifact of record.context.artifacts) insertParticipant.run(record.context.contextHash, artifact.artifactId);
      }
    })();
    return this.exportHierarchyWorkspace();
  }

  /** Atomically replace one child's primary-parent definition and freeze the resulting forest context. */
  approveHierarchyReparent(input: {
    membership: unknown;
    expectedPriorMembershipRevisionId: string | null;
    approvedAt: string;
  }): { membership: HierarchyMembership; context: HierarchyEvaluationContext } {
    const membership = hierarchyMembershipSchema.parse(input.membership);
    const parent = this.getApprovedBundle(membership.ownerParentArtifactId);
    const child = this.getApprovedBundle(membership.childArtifactId);
    if (!parent || !child) throw new ISAIntegrityError("hierarchy membership requires approved parent and child ISAs");
    if (parent.artifact.semanticRootHash !== membership.parentSemanticRootHash || child.artifact.semanticRootHash !== membership.childSemanticRootHash) {
      throw new ISAIntegrityError("hierarchy membership has stale parent or child semantic-root pins");
    }
    for (const inherited of membership.inheritedConstraints) {
      const source = parent.constraints.find((item) => item.entityId === inherited.constraintId && item.revisionId === inherited.constraintRevisionId);
      if (!source || source.componentHash !== inherited.componentHash || inherited.originArtifactId !== parent.artifact.id) {
        throw new ISAIntegrityError(`inherited constraint does not bind an exact parent-owned revision: ${inherited.constraintId}`);
      }
    }
    return this.db.transaction(() => {
      const prior = this.db.prepare(
        "SELECT membership_revision_id FROM isa_hierarchy_memberships WHERE child_artifact_id = ? AND retired_at IS NULL"
      ).get(membership.childArtifactId) as { membership_revision_id: string } | undefined;
      if ((prior?.membership_revision_id ?? null) !== input.expectedPriorMembershipRevisionId) {
        throw new ISAConcurrencyError({
          base: null, current: null, candidateRevisionId: membership.membershipRevisionId,
          candidateChanges: { addedEntityIds: [membership.membershipId], removedEntityIds: [], changedEntityIds: [] },
          currentChanges: { addedEntityIds: prior ? [prior.membership_revision_id] : [], removedEntityIds: [], changedEntityIds: [] },
          conflictingEntityIds: [membership.childArtifactId], requiresExplicitRebase: true
        });
      }
      if (prior) this.db.prepare("UPDATE isa_hierarchy_memberships SET retired_at = ? WHERE membership_revision_id = ?").run(input.approvedAt, prior.membership_revision_id);
      const prospective = [...this.listHierarchyMemberships().filter((item) => item.childArtifactId !== membership.childArtifactId), membership];
      const artifactIds = [...new Set(prospective.flatMap((item) => [item.ownerParentArtifactId, item.childArtifactId]))].sort();
      const artifacts = artifactIds.map((id) => {
        const bundle = this.getApprovedBundle(id);
        if (!bundle) throw new ISAIntegrityError(`hierarchy artifact disappeared during approval: ${id}`);
        return { artifactId: id, version: bundle.artifact.version, semanticRootHash: bundle.artifact.semanticRootHash };
      });
      const context = buildHierarchyEvaluationContext({ artifacts, memberships: prospective });
      if (context.completeness === "blocked") throw new ISAIntegrityError(`hierarchy approval blocked: ${context.blockers.map((item) => item.code).join(", ")}`);
      this.db.prepare(
        `INSERT INTO isa_hierarchy_memberships(membership_revision_id, membership_id, owner_parent_artifact_id,
         child_artifact_id, parent_semantic_root_hash, child_semantic_root_hash, membership_json, approved_at, retired_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`
      ).run(membership.membershipRevisionId, membership.membershipId, membership.ownerParentArtifactId, membership.childArtifactId, membership.parentSemanticRootHash, membership.childSemanticRootHash, JSON.stringify(membership), input.approvedAt);
      this.db.prepare(
        "INSERT OR IGNORE INTO isa_hierarchy_contexts(context_hash, context_json, created_at) VALUES (?, ?, ?)"
      ).run(context.contextHash, JSON.stringify(context), input.approvedAt);
      const contextArtifact = this.db.prepare(
        "INSERT OR IGNORE INTO isa_hierarchy_context_artifacts(context_hash, artifact_id) VALUES (?, ?)"
      );
      for (const artifact of context.artifacts) contextArtifact.run(context.contextHash, artifact.artifactId);
      return { membership, context };
    })();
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
      ).all(artifactId) as Array<{ receipt_json: string }>).map((row) => JSON.parse(row.receipt_json)),
      operationalTraces: this.listOperationalTraces(artifactId, { approvedOnly: false })
        .map(({ sequence: _sequence, edgeHash: _edgeHash, ...trace }) => trace),
      scopePackages: (this.db.prepare(
        `SELECT package_json FROM isa_scope_packages WHERE artifact_id = ? ORDER BY created_at, package_hash`
      ).all(artifactId) as Array<{ package_json: string }>).map((row) => JSON.parse(row.package_json)),
      scopeReconciliationReceipts: (this.db.prepare(
        `SELECT receipt_json FROM isa_scope_reconciliation_receipts WHERE artifact_id = ? ORDER BY created_at, receipt_hash`
      ).all(artifactId) as Array<{ receipt_json: string }>).map((row) => JSON.parse(row.receipt_json)),
      analysisReceipts: this.listAnalysisReceipts(artifactId),
      revisionImpactReceipts: (this.db.prepare(
        `SELECT receipt_json FROM isa_revision_impact_receipts WHERE artifact_id = ? ORDER BY created_at, candidate_revision_id`
      ).all(artifactId) as Array<{ receipt_json: string }>).map((row) => revisionImpactReceiptSchema.parse(JSON.parse(row.receipt_json)))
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
    for (const record of archive.analysisReceipts) {
      const manifest = archive.manifests.find((item) =>
        item.approvedVersion === record.purpose.source.artifactVersion
        && item.bundle.artifact.semanticRootHash === record.purpose.source.semanticRootHash
      );
      if (!manifest) throw new ISAIntegrityError("archived analysis receipt references an absent approved manifest");
      try {
        validateAnalysisReceiptIngestion({ bundle: manifest.bundle, ...record });
      } catch (error) {
        throw new ISAIntegrityError(error instanceof Error ? error.message : "invalid archived analysis receipt");
      }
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
      for (const trace of archive.operationalTraces) this.insertArchivedOperationalTrace(trace);
      for (const pkg of archive.scopePackages) this.db.prepare(
        `INSERT INTO isa_scope_packages(package_hash, artifact_id, artifact_version, manifest_revision_id,
         semantic_root_hash, trace_cutoff_sequence, package_json, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(pkg.packageHash, pkg.artifactId, pkg.base.version, pkg.base.revisionId, pkg.base.semanticRootHash,
        pkg.traceCutoffSequence, JSON.stringify(pkg), pkg.createdAt, pkg.expiresAt ?? null);
      for (const receipt of archive.scopeReconciliationReceipts) this.db.prepare(
        `INSERT INTO isa_scope_reconciliation_receipts(receipt_hash, package_hash, artifact_id, status,
         proposal_hash, receipt_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(receipt.receiptHash, receipt.packageHash, receipt.artifactId, receipt.status,
        receipt.proposalHash, JSON.stringify(receipt), receipt.createdAt);
      for (const record of archive.analysisReceipts) this.db.prepare(
        `INSERT INTO isa_analysis_receipts(receipt_hash, receipt_id, artifact_id, artifact_version,
         manifest_revision_id, semantic_root_hash, slice_id, slice_hash, analysis_kind, capability_id,
         status, purpose_slice_json, receipt_json, ingested_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        record.receiptHash, record.receipt.receiptId, record.purpose.source.artifactId,
        record.purpose.source.artifactVersion, record.purpose.source.artifactRevisionId,
        record.purpose.source.semanticRootHash, record.purpose.sliceId, record.receipt.purpose.sliceHash,
        record.receipt.analysisKind, record.receipt.method.capabilityId, record.receipt.status,
        JSON.stringify(record.purpose), JSON.stringify(record.receipt), record.ingestedAt
      );
      for (const receipt of archive.revisionImpactReceipts) {
        const manifest = archive.manifests.find((item) => item.envelope.candidateRevisionId === receipt.candidateSemanticRootHash || item.bundle.artifact.semanticRootHash === receipt.candidateSemanticRootHash);
        if (!manifest) throw new ISAIntegrityError("archived revision impact does not bind a manifest semantic root");
        this.db.prepare(
          `INSERT INTO isa_revision_impact_receipts(candidate_revision_id, artifact_id, receipt_hash,
           cutoff_sequence, completeness, receipt_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(manifest.envelope.candidateRevisionId, archive.artifactId, receipt.receiptHash, receipt.cutoffSequence,
          receipt.completeness, JSON.stringify(receipt), manifest.envelope.createdAt);
      }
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
      analysisReceipts: count("isa_analysis_receipts"),
      operationalTraces: count("isa_operational_traces"),
      scopePackages: count("isa_scope_packages"),
      scopeReconciliationReceipts: count("isa_scope_reconciliation_receipts"),
      hierarchyMemberships: Number((this.db.prepare(
        "SELECT COUNT(*) AS count FROM isa_hierarchy_memberships WHERE owner_parent_artifact_id = ? OR child_artifact_id = ?"
      ).get(artifactId, artifactId) as { count: number }).count),
      hierarchyContexts: Number((this.db.prepare(
        "SELECT COUNT(*) AS count FROM isa_hierarchy_context_artifacts WHERE artifact_id = ?"
      ).get(artifactId) as { count: number }).count),
      jobs: Number((this.db.prepare(
        `SELECT COUNT(*) AS count FROM isa_jobs WHERE json_extract(input_json, '$.artifactId') = ?
         OR json_extract(input_json, '$.candidateRevisionId') IN (SELECT revision_id FROM isa_manifests WHERE artifact_id = ?)`
      ).get(artifactId, artifactId) as { count: number }).count),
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
      this.db.prepare(
        `DELETE FROM isa_jobs WHERE json_extract(input_json, '$.artifactId') = ?
         OR json_extract(input_json, '$.candidateRevisionId') IN (SELECT revision_id FROM isa_manifests WHERE artifact_id = ?)`
      ).run(artifactId, artifactId);
      this.db.prepare(
        `DELETE FROM isa_hierarchy_contexts WHERE context_hash IN
         (SELECT context_hash FROM isa_hierarchy_context_artifacts WHERE artifact_id = ?)`
      ).run(artifactId);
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

  /** Search one immutable approved criterion projection through a stable bounded cursor. */
  browseCriteria(input: { artifactId: string; query?: string; parentId?: string | null; cursor?: string; limit?: number }) {
    const current = this.currentBase(input.artifactId);
    if (!current) throw new Error(`ISA artifact has no approved projection: ${input.artifactId}`);
    const limit = input.limit ?? 100;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 250) throw new TypeError("criterion page limit must be between 1 and 250");
    const query = (input.query ?? "").trim().toLocaleLowerCase("en-US");
    if (query.length > 200) throw new TypeError("criterion search is limited to 200 characters");
    let afterDisplayKey = "";
    let afterCriterionId = "";
    if (input.cursor) {
      let decoded: { manifestRevisionId: string; query: string; parentId: string | null | undefined; displayKey: string; criterionId: string };
      try { decoded = JSON.parse(Buffer.from(input.cursor, "base64url").toString("utf8")); }
      catch { throw new TypeError("criterion cursor is invalid"); }
      if (decoded.manifestRevisionId !== current.revisionId || decoded.query !== query || decoded.parentId !== input.parentId) {
        throw new TypeError("criterion cursor does not match the current projection and filters");
      }
      afterDisplayKey = decoded.displayKey;
      afterCriterionId = decoded.criterionId;
    }
    const conditions = ["p.artifact_id = ?", "p.manifest_revision_id = ?", "(p.display_key > ? OR (p.display_key = ? AND p.criterion_id > ?))"];
    const parameters: unknown[] = [input.artifactId, current.revisionId, afterDisplayKey, afterDisplayKey, afterCriterionId];
    if (query) { conditions.push("p.search_text LIKE ? ESCAPE '\\'"); parameters.push(`%${query.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_")}%`); }
    if (input.parentId === null) conditions.push("p.parent_id IS NULL");
    else if (input.parentId !== undefined) { conditions.push("p.parent_id = ?"); parameters.push(input.parentId); }
    const rows = this.db.prepare(
      `SELECT p.criterion_id, p.criterion_revision_id, p.parent_id, p.ancestor_ids_json, p.display_key,
       p.obligation_tier, p.lifecycle_state, r.revision_json FROM isa_criterion_projection p
       JOIN isa_component_revisions r ON r.revision_id = p.criterion_revision_id
       WHERE ${conditions.join(" AND ")} ORDER BY p.display_key, p.criterion_id LIMIT ?`
    ).all(...parameters, limit + 1) as Array<Record<string, string | null>>;
    const hasMore = rows.length > limit;
    const selected = rows.slice(0, limit);
    const items = selected.map((row) => {
      const revision = JSON.parse(String(row.revision_json)) as { content?: { statement?: unknown; claimRole?: unknown; temporalMode?: unknown; protectedObligation?: unknown } };
      return {
        criterionId: String(row.criterion_id), criterionRevisionId: String(row.criterion_revision_id),
        parentId: row.parent_id, ancestorIds: JSON.parse(String(row.ancestor_ids_json)) as string[],
        displayKey: String(row.display_key), statement: String(revision.content?.statement ?? ""),
        obligationTier: String(row.obligation_tier), lifecycleState: String(row.lifecycle_state),
        claimRole: String(revision.content?.claimRole ?? "outcome"), temporalMode: String(revision.content?.temporalMode ?? "point"),
        protectedObligation: revision.content?.protectedObligation === true
      };
    });
    const last = selected.at(-1);
    const nextCursor = hasMore && last ? Buffer.from(JSON.stringify({
      manifestRevisionId: current.revisionId, query, parentId: input.parentId,
      displayKey: last.display_key, criterionId: last.criterion_id
    }), "utf8").toString("base64url") : null;
    return {
      artifactId: input.artifactId, semanticRootHash: current.semanticRootHash, manifestRevisionId: current.revisionId,
      filters: { query, parentId: input.parentId ?? undefined },
      page: { limit, returned: items.length, hasMore, nextCursor }, items,
      completeness: hasMore ? "bounded_partial" : "complete_filtered_projection",
      boundary: "This page covers the current approved local projection and does not imply real-world criterion satisfaction."
    };
  }

  /** Load one approved criterion revision after a user selects it from a bounded projection page. */
  getProjectedCriterion(artifactId: string, criterionId: string): unknown | undefined {
    const current = this.currentBase(artifactId);
    if (!current) return undefined;
    const row = this.db.prepare(
      `SELECT r.revision_json FROM isa_criterion_projection p JOIN isa_component_revisions r
       ON r.revision_id = p.criterion_revision_id WHERE p.artifact_id = ? AND p.manifest_revision_id = ? AND p.criterion_id = ?`
    ).get(artifactId, current.revisionId, criterionId) as { revision_json: string } | undefined;
    return row ? JSON.parse(row.revision_json) : undefined;
  }

  /** Append one exact-base operational trace without changing the approved desired state. */
  appendOperationalTrace(input: unknown): OperationalTraceRecord {
    const edge = operationalTraceInputSchema.parse(input);
    const current = this.currentBase(edge.artifactId);
    if (!current) throw new Error(`operational trace requires an approved ISA: ${edge.artifactId}`);
    if (
      current.version !== edge.expectedArtifactVersion
      || current.revisionId !== edge.expectedManifestRevisionId
      || current.semanticRootHash !== edge.expectedSemanticRootHash
    ) throw new ISAConcurrencyError({
      base: {
        version: edge.expectedArtifactVersion,
        revisionId: edge.expectedManifestRevisionId,
        semanticRootHash: edge.expectedSemanticRootHash,
        manifestEnvelopeHash: current.manifestEnvelopeHash
      },
      current,
      candidateRevisionId: edge.id,
      candidateChanges: { addedEntityIds: [edge.id], removedEntityIds: [], changedEntityIds: [] },
      currentChanges: { addedEntityIds: [], removedEntityIds: [], changedEntityIds: [] },
      conflictingEntityIds: [],
      requiresExplicitRebase: true
    });
    this.verifyOperationalEndpointBindings(edge);
    const edgeHash = domainSeparatedHash("omnplanning:isa:operational-trace:v1\0", "isa-operational-trace-v1:", edge);
    const existing = this.db.prepare(
      "SELECT sequence, edge_hash FROM isa_operational_traces WHERE id = ?"
    ).get(edge.id) as { sequence: number; edge_hash: string } | undefined;
    if (existing) {
      if (existing.edge_hash !== edgeHash) throw new ISAIntegrityError(`operational trace ID collision: ${edge.id}`);
      return { ...edge, sequence: existing.sequence, edgeHash };
    }
    const inserted = this.db.prepare(
      `INSERT INTO isa_operational_traces(
        id, artifact_id, artifact_version, manifest_revision_id, semantic_root_hash,
        source_id, source_kind, source_revision_hash, target_id, target_kind, target_revision_hash,
        relation, rationale, lifecycle, authoring_source, valid_from, valid_until,
        actor_source_json, edge_hash, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      edge.id, edge.artifactId, edge.expectedArtifactVersion, edge.expectedManifestRevisionId,
      edge.expectedSemanticRootHash, edge.source.id, edge.source.kind, edge.source.revisionHash,
      edge.target.id, edge.target.kind, edge.target.revisionHash, edge.relation, edge.rationale ?? null,
      edge.lifecycle, edge.authoringSource, edge.validFrom, edge.validUntil ?? null,
      JSON.stringify(edge.actorSource), edgeHash, edge.createdAt
    );
    return { ...edge, sequence: Number(inserted.lastInsertRowid), edgeHash };
  }

  /** Read the append-only graph through an explicit sequence and time cutoff. */
  listOperationalTraces(artifactId: string, options: {
    cutoffSequence?: number;
    asOf?: string;
    approvedOnly?: boolean;
  } = {}): OperationalTraceRecord[] {
    const cutoff = options.cutoffSequence ?? this.operationalTraceCutoff(artifactId);
    const rows = this.db.prepare(
      `SELECT * FROM isa_operational_traces
       WHERE artifact_id = ? AND sequence <= ?
         AND (? = 0 OR lifecycle = 'approved')
         AND (? IS NULL OR (valid_from <= ? AND (valid_until IS NULL OR valid_until > ?)))
       ORDER BY sequence`
    ).all(artifactId, cutoff, options.approvedOnly === false ? 0 : 1, options.asOf ?? null, options.asOf ?? null, options.asOf ?? null) as Array<Record<string, unknown>>;
    return rows.map((row) => this.operationalTraceFromRow(row));
  }

  /** Return the latest immutable-ledger sequence visible to a derived projection. */
  operationalTraceCutoff(artifactId: string): number {
    const row = this.db.prepare(
      "SELECT COALESCE(MAX(sequence), 0) AS cutoff FROM isa_operational_traces WHERE artifact_id = ?"
    ).get(artifactId) as { cutoff: number };
    return Number(row.cutoff);
  }

  /** Traverse recorded operational edges with explicit frontier and budget exhaustion receipts. */
  traverseOperationalTraces(input: unknown): TraceTraversalReceipt {
    const request = traceTraversalRequestSchema.parse(input);
    const cutoffSequence = request.cutoffSequence ?? this.operationalTraceCutoff(request.artifactId);
    const all = this.listOperationalTraces(request.artifactId, {
      cutoffSequence,
      ...(request.asOf ? { asOf: request.asOf } : {}),
      approvedOnly: request.approvedOnly
    }).filter((edge) => !request.relations.length || request.relations.includes(edge.relation));
    const outgoing = new Map<string, OperationalTraceRecord[]>();
    const incoming = new Map<string, OperationalTraceRecord[]>();
    for (const edge of all) {
      outgoing.set(edge.source.id, [...(outgoing.get(edge.source.id) ?? []), edge]);
      incoming.set(edge.target.id, [...(incoming.get(edge.target.id) ?? []), edge]);
    }
    const visited = new Set(request.startIds);
    const selected: OperationalTraceRecord[] = [];
    const selectedIds = new Set<string>();
    const queue = request.startIds.map((id) => ({ id, depth: 0 }));
    const frontier = new Set<string>();
    let reachedDepth = 0;
    let exhausted = false;
    while (queue.length) {
      const current = queue.shift()!;
      reachedDepth = Math.max(reachedDepth, current.depth);
      const adjacent = [
        ...(request.direction !== "reverse" ? outgoing.get(current.id) ?? [] : []),
        ...(request.direction !== "forward" ? incoming.get(current.id) ?? [] : [])
      ].sort((left, right) => left.sequence - right.sequence);
      if (current.depth >= request.maxDepth) {
        if (adjacent.some((edge) => !selectedIds.has(edge.id))) frontier.add(current.id);
        continue;
      }
      for (const edge of adjacent) {
        if (selectedIds.has(edge.id)) continue;
        const next = edge.source.id === current.id ? edge.target.id : edge.source.id;
        if (selected.length >= request.maxEdges || (!visited.has(next) && visited.size >= request.maxNodes)) {
          exhausted = true;
          frontier.add(current.id);
          frontier.add(next);
          continue;
        }
        selectedIds.add(edge.id);
        selected.push(edge);
        if (!visited.has(next)) {
          visited.add(next);
          queue.push({ id: next, depth: current.depth + 1 });
        }
      }
    }
    const completeness = exhausted || frontier.size ? "bounded_partial" as const : "complete_recorded_graph" as const;
    const receiptCore = {
      artifactId: request.artifactId,
      direction: request.direction,
      completeness,
      cutoffSequence,
      visitedNodeIds: [...visited].sort(),
      edges: selected,
      frontierNodeIds: [...frontier].sort(),
      budget: {
        maxNodes: request.maxNodes, maxEdges: request.maxEdges, maxDepth: request.maxDepth,
        usedNodes: visited.size, usedEdges: selected.length, reachedDepth
      },
      boundaries: [
        "Completeness describes only the frozen recorded operational graph.",
        ...(completeness === "bounded_partial" ? ["The returned frontier was not fully traversed within the declared budget."] : [])
      ]
    };
    return {
      ...receiptCore,
      receiptHash: domainSeparatedHash("omnplanning:isa:trace-traversal:v1\0", "isa-traversal-v1:", receiptCore)
    };
  }

  /** Diagnose work-to-purpose coverage without inferring that pursued criteria hold. */
  pursuitCoverage(artifactId: string, work: Array<{ id: string; revisionHash?: string }>): ISAPursuitCoverage {
    const bundle = this.getApprovedBundle(artifactId);
    if (!bundle) throw new Error(`pursuit coverage requires an approved ISA: ${artifactId}`);
    const traces = this.listOperationalTraces(artifactId, { approvedOnly: true });
    const workIds = new Set(work.map((item) => item.id));
    const eligibleRelations = new Set(["pursues_criterion", "protects_criterion", "resolves_fog", "informs_decision", "enforces_constraint", "requires_criterion"]);
    const relevant = traces.filter((edge) => workIds.has(edge.source.id) && eligibleRelations.has(edge.relation));
    const tracedWorkIds = [...new Set(relevant.map((edge) => edge.source.id))].sort();
    const pursuedCriterionIds = [...new Set(relevant.filter((edge) => edge.target.kind === "criterion").map((edge) => edge.target.id))].sort();
    const required = bundle.criteria.filter((criterion) =>
      criterion.content.atomicity.mode === "leaf"
      && criterion.content.lifecycleState === "active"
      && criterion.content.obligationTier === "required"
    ).map((criterion) => criterion.entityId);
    return {
      artifactId,
      artifactVersion: bundle.artifact.version,
      tracedWorkIds,
      untracedWorkIds: [...workIds].filter((id) => !tracedWorkIds.includes(id)).sort(),
      pursuedCriterionIds,
      uncoveredRequiredCriterionIds: required.filter((id) => !pursuedCriterionIds.includes(id)).sort(),
      warnings: [
        "Pursuit coverage is a plan-trace diagnostic, not evidence that any criterion holds.",
        "Completing every listed work item cannot close an outcome criterion without a separate eligible evaluation."
      ]
    };
  }

  /** Derive and persist a minimum-disclosure package against one exact approved base and trace cutoff. */
  createScopePackage(input: {
    artifactId: string;
    criterionIds: string[];
    assignment: string;
    allowedOperations?: ISAScopePackage["allowedOperations"];
    sensitivity?: ISAScopePackage["disclosure"]["sensitivity"];
    createdAt: string;
    expiresAt?: string;
    maxTraceEdges?: number;
    maxProposalBytes?: number;
  }): ISAScopePackage {
    const bundle = this.getApprovedBundle(input.artifactId);
    const base = this.currentBase(input.artifactId);
    if (!bundle || !base) throw new Error(`scope package requires an approved ISA: ${input.artifactId}`);
    const selected = input.criterionIds.map((id) => {
      const criterion = bundle.criteria.find((item) => item.entityId === id);
      if (!criterion) throw new Error(`scope package criterion is unknown: ${id}`);
      return criterion;
    });
    const ancestorIds = new Set<string>();
    for (const criterion of selected) {
      let parentId = criterion.content.parentId;
      while (parentId) {
        ancestorIds.add(parentId);
        parentId = bundle.criteria.find((item) => item.entityId === parentId)?.content.parentId;
      }
    }
    const traceCutoffSequence = this.operationalTraceCutoff(input.artifactId);
    const traces = this.listOperationalTraces(input.artifactId, { cutoffSequence: traceCutoffSequence, approvedOnly: true });
    const selectedIds = new Set([...input.criterionIds, ...ancestorIds]);
    const relevantTraces = traces.filter((edge) => selectedIds.has(edge.source.id) || selectedIds.has(edge.target.id));
    const pkg = sealISAScopePackage({
      contractVersion: "1.0",
      artifactId: input.artifactId,
      base,
      traceCutoffSequence,
      criterionIds: [...new Set(input.criterionIds)].sort(),
      includedAncestorIds: [...ancestorIds].sort(),
      constraintIds: bundle.constraints.map((item) => item.entityId).sort(),
      principleIds: bundle.principles.map((item) => item.entityId).sort(),
      stakeholderIds: bundle.stakeholders.map((item) => item.entityId).sort(),
      fogIds: bundle.fog.filter((item) => item.content.inScope).map((item) => item.entityId).sort(),
      measurementRevisionIds: bundle.measurementDefinitions.map((item) => item.revisionId).sort(),
      assumptionRevisionIds: bundle.assumptions.map((item) => item.revisionId).sort(),
      traceEdgeIds: relevantTraces.map((item) => item.id).sort(),
      assignment: input.assignment,
      allowedOperations: input.allowedOperations ?? ["propose_trace", "report_finding"],
      prohibitedMutations: ["No direct approved-ISA mutation.", "No planning-case mutation.", "No authority, consent, or outcome-evaluation claim."],
      disclosure: {
        included: ["selected criterion identities", "ancestor identities", "governance identities", "approved operational trace identities"],
        omitted: ["principal statement bodies", "evidence bodies", "unrelated criterion bodies", "contact and protected-attribute data"],
        sensitivity: input.sensitivity ?? bundle.artifact.sensitivity
      },
      createdAt: input.createdAt,
      ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
      budget: { maxTraceEdges: input.maxTraceEdges ?? 1_000, maxProposalBytes: input.maxProposalBytes ?? 1_000_000 }
    });
    this.db.prepare(
      `INSERT OR IGNORE INTO isa_scope_packages(package_hash, artifact_id, artifact_version,
       manifest_revision_id, semantic_root_hash, trace_cutoff_sequence, package_json, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(pkg.packageHash, pkg.artifactId, pkg.base.version, pkg.base.revisionId, pkg.base.semanticRootHash,
      pkg.traceCutoffSequence, JSON.stringify(pkg), pkg.createdAt, pkg.expiresAt ?? null);
    return pkg;
  }

  /** Reconcile a review-only package response atomically; stale, expired, oversized, or conflicting work is refused. */
  reconcileScopeProposal(input: { proposal: unknown; reconciledAt: string }): ISAScopeReconciliationReceipt {
    const proposal = isaScopeProposalSchema.parse(input.proposal);
    if (!verifyScopeDocumentHash(proposal)) throw new ISAIntegrityError("scope proposal hash mismatch");
    const packageRow = this.db.prepare(
      "SELECT package_json FROM isa_scope_packages WHERE package_hash = ?"
    ).get(proposal.packageHash) as { package_json: string } | undefined;
    if (!packageRow) throw new Error(`scope package not found: ${proposal.packageHash}`);
    const pkg = isaScopePackageSchema.parse(JSON.parse(packageRow.package_json));
    if (!verifyScopeDocumentHash(pkg)) throw new ISAIntegrityError("stored scope package hash mismatch");
    const currentBase = this.currentBase(pkg.artifactId);
    const reasons: string[] = [];
    let status: ISAScopeReconciliationReceipt["status"] = "accepted";
    if (pkg.expiresAt && input.reconciledAt >= pkg.expiresAt) {
      status = "refused_expired";
      reasons.push("The package expired before reconciliation.");
    } else if (!sameBase(pkg.base, currentBase) || this.operationalTraceCutoff(pkg.artifactId) !== pkg.traceCutoffSequence) {
      status = "refused_stale";
      reasons.push("The approved ISA base or recorded operational trace cutoff changed.");
    } else if (
      proposal.proposedTraces.length > pkg.budget.maxTraceEdges
      || Buffer.byteLength(JSON.stringify(proposal), "utf8") > pkg.budget.maxProposalBytes
      || (proposal.proposedTraces.length > 0 && !pkg.allowedOperations.includes("propose_trace"))
    ) {
      status = "refused_conflict";
      reasons.push("The proposal exceeds its operation or size budget.");
    }
    const acceptedTraceIds: string[] = [];
    if (status === "accepted") {
      this.db.transaction(() => {
        for (const trace of proposal.proposedTraces) {
          if (
            trace.artifactId !== pkg.artifactId
            || trace.expectedArtifactVersion !== pkg.base.version
            || trace.expectedManifestRevisionId !== pkg.base.revisionId
            || trace.expectedSemanticRootHash !== pkg.base.semanticRootHash
          ) throw new ISAIntegrityError("scope proposal trace escapes its frozen package base");
          this.appendOperationalTrace(trace);
          acceptedTraceIds.push(trace.id);
        }
      })();
    }
    const receiptCore = {
      packageHash: pkg.packageHash,
      proposalHash: proposal.proposalHash,
      artifactId: pkg.artifactId,
      status,
      acceptedTraceIds,
      refusedReasons: reasons,
      currentBase,
      createdAt: input.reconciledAt
    };
    const receipt = {
      ...receiptCore,
      receiptHash: domainSeparatedHash("omnplanning:isa:scope-reconciliation:v1\0", "isa-scope-receipt-v1:", receiptCore)
    };
    this.db.prepare(
      `INSERT OR IGNORE INTO isa_scope_reconciliation_receipts(receipt_hash, package_hash, artifact_id,
       status, proposal_hash, receipt_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(receipt.receiptHash, receipt.packageHash, receipt.artifactId, receipt.status,
      receipt.proposalHash, JSON.stringify(receipt), receipt.createdAt);
    return receipt;
  }

  private verifyOperationalEndpointBindings(edge: OperationalTraceInput): void {
    const bundle = this.getApprovedBundle(edge.artifactId, edge.expectedArtifactVersion)!;
    const revisions = allRevisions(bundle);
    const known = new Map(revisions.map((revision) => [revision.entityId, revision.componentHash]));
    for (const endpoint of [edge.source, edge.target]) {
      const expected = known.get(endpoint.id);
      if (expected && endpoint.revisionHash !== expected) {
        throw new ISAIntegrityError(`operational trace endpoint revision mismatch: ${endpoint.id}`);
      }
      if (["principal_statement", "intent_facet", "principle", "constraint", "criterion", "fog", "measurement", "assumption"].includes(endpoint.kind) && !expected) {
        throw new ISAIntegrityError(`operational trace references unknown ISA endpoint: ${endpoint.id}`);
      }
    }
  }

  private operationalTraceFromRow(row: Record<string, unknown>): OperationalTraceRecord {
    const parsed = operationalTraceInputSchema.parse({
      id: row.id,
      artifactId: row.artifact_id,
      expectedArtifactVersion: row.artifact_version,
      expectedManifestRevisionId: row.manifest_revision_id,
      expectedSemanticRootHash: row.semantic_root_hash,
      source: { id: row.source_id, kind: row.source_kind, revisionHash: row.source_revision_hash },
      target: { id: row.target_id, kind: row.target_kind, revisionHash: row.target_revision_hash },
      relation: row.relation,
      ...(row.rationale ? { rationale: row.rationale } : {}),
      lifecycle: row.lifecycle,
      authoringSource: row.authoring_source,
      validFrom: row.valid_from,
      ...(row.valid_until ? { validUntil: row.valid_until } : {}),
      actorSource: JSON.parse(String(row.actor_source_json)),
      createdAt: row.created_at
    });
    return { ...parsed, sequence: Number(row.sequence), edgeHash: String(row.edge_hash) };
  }

  private insertArchivedOperationalTrace(input: OperationalTraceInput): void {
    const edge = operationalTraceInputSchema.parse(input);
    const edgeHash = domainSeparatedHash("omnplanning:isa:operational-trace:v1\0", "isa-operational-trace-v1:", edge);
    this.db.prepare(
      `INSERT INTO isa_operational_traces(
        id, artifact_id, artifact_version, manifest_revision_id, semantic_root_hash,
        source_id, source_kind, source_revision_hash, target_id, target_kind, target_revision_hash,
        relation, rationale, lifecycle, authoring_source, valid_from, valid_until,
        actor_source_json, edge_hash, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(edge.id, edge.artifactId, edge.expectedArtifactVersion, edge.expectedManifestRevisionId,
      edge.expectedSemanticRootHash, edge.source.id, edge.source.kind, edge.source.revisionHash,
      edge.target.id, edge.target.kind, edge.target.revisionHash, edge.relation, edge.rationale ?? null,
      edge.lifecycle, edge.authoringSource, edge.validFrom, edge.validUntil ?? null,
      JSON.stringify(edge.actorSource), edgeHash, edge.createdAt);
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
         criterion_revision_id, parent_id, ancestor_ids_json, display_key, obligation_tier, lifecycle_state, search_text)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const criterion of bundle.criteria) insertCriterion.run(
      artifactId, manifestRevisionId, criterion.entityId, criterion.revisionId,
      criterion.content.parentId ?? null, JSON.stringify(ancestors(criterion.entityId)),
      criterion.content.displayKey, criterion.content.obligationTier, criterion.content.lifecycleState,
      `${criterion.content.displayKey} ${criterion.content.statement}`.toLocaleLowerCase("en-US")
    );
    return this.projectionReceipt(artifactId);
  }
}
