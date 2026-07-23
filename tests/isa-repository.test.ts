import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { rehashIdealStateBundle } from "../src/isa/artifact.js";
import { domainSeparatedHash } from "../src/isa/canonical.js";
import { ISAConcurrencyError, ISAIntegrityError, ISARepository } from "../src/isa/repository.js";
import { isaCandidateApprovalHash, type ISABaseIdentity } from "../src/isa/versioning.js";
import { PlanningRepository } from "../src/storage/repository.js";
import { validISABundle } from "./helpers/isaFixture.js";

const actor = { actorId: "isa-test-actor", actorType: "user", source: "repository acceptance test" };

function nextVisionCandidate(base: ReturnType<typeof validISABundle>, suffix: string, statement: string) {
  const candidate = structuredClone(base);
  candidate.artifact.version += 1;
  candidate.artifact.revisionId = `isar_${suffix}`;
  candidate.artifact.approvedAt = "2026-07-24T00:00:00.000Z";
  candidate.vision.revisionId = `ivsr_${suffix}`;
  candidate.vision.content.experientialDescription = statement;
  candidate.artifact.visionRevisionId = candidate.vision.revisionId;
  return rehashIdealStateBundle(candidate);
}

function withRepository(run: (storage: PlanningRepository, isa: ISARepository) => void): void {
  const storage = new PlanningRepository(":memory:");
  try {
    run(storage, new ISARepository(storage.db));
  } finally {
    storage.close();
  }
}

describe("normalized immutable ISA repository", () => {
  it("creates and atomically approves a normalized candidate with indexed projections", () => withRepository((storage, isa) => {
    const bundle = rehashIdealStateBundle(validISABundle());
    const candidate = isa.createCandidate({
      bundle,
      expectedBase: null,
      actorSource: actor,
      createdAt: "2026-07-23T14:00:00.000Z"
    });
    expect(candidate.status).toBe("candidate");
    expect(storage.db.prepare("SELECT COUNT(*) AS count FROM isa_component_revisions").get()).toEqual({ count: 8 });
    expect(storage.db.prepare("SELECT COUNT(*) AS count FROM isa_manifest_components").get()).toEqual({ count: 8 });

    const approved = isa.approveCandidate({
      candidateRevisionId: candidate.envelope.candidateRevisionId,
      approvalHash: isaCandidateApprovalHash(candidate.envelope),
      actorSource: actor,
      approvedAt: "2026-07-23T14:01:00.000Z"
    });
    expect(approved).toMatchObject({ status: "approved", approvedVersion: 1 });
    expect(isa.currentBase(bundle.artifact.id)).toEqual({
      version: 1,
      revisionId: bundle.artifact.revisionId,
      semanticRootHash: bundle.artifact.semanticRootHash,
      manifestEnvelopeHash: bundle.artifact.manifestEnvelopeHash
    });
    const before = isa.projectionReceipt(bundle.artifact.id);
    expect(before).toMatchObject({ criterionCount: 1, traceCount: 1 });
    expect(isa.rebuildProjectionFromLedger(bundle.artifact.id)).toEqual(before);
    expect(isa.browseCriteria({ artifactId: bundle.artifact.id, query: "accepted delivery", limit: 1 })).toMatchObject({
      semanticRootHash: bundle.artifact.semanticRootHash,
      page: { returned: 1, hasMore: false, nextCursor: null },
      completeness: "complete_filtered_projection",
      items: [{ criterionId: bundle.criteria[0].entityId, statement: bundle.criteria[0].content.statement }]
    });
    expect(isa.getProjectedCriterion(bundle.artifact.id, bundle.criteria[0].entityId)).toEqual(bundle.criteria[0]);
    const approvalRow = storage.db.prepare(
      "SELECT id, payload_json FROM isa_events WHERE artifact_id = ? AND event_type = 'isa_manifest_approved'"
    ).get(bundle.artifact.id) as { id: string; payload_json: string };
    const currentPayload = JSON.parse(approvalRow.payload_json) as Record<string, unknown>;
    const { manifestRevisionId, ...legacyFields } = currentPayload;
    const legacyPayload = { ...legacyFields, manifestId: manifestRevisionId };
    storage.db.prepare(
      "UPDATE isa_events SET event_version = 1, event_type = 'manifest_approved', payload_json = ?, payload_hash = ? WHERE id = ?"
    ).run(
      JSON.stringify(legacyPayload),
      domainSeparatedHash("omnplanning:isa:event-payload:v1\0", "isa-event-v1:", legacyPayload),
      approvalRow.id
    );
    expect(isa.rebuildProjectionFromLedger(bundle.artifact.id)).toEqual(before);
    expect(storage.db.prepare(
      "EXPLAIN QUERY PLAN SELECT edge_id FROM isa_trace_projection WHERE artifact_id = ? AND target_id = ? AND relation = ?"
    ).all(bundle.artifact.id, bundle.criteria[0].entityId, "derived_from_statement").map((row) => String((row as { detail: string }).detail)).join(" ")).toMatch(/idx_isa_trace_reverse/);
  }));

  it("rolls an interrupted approval back without a partial manifest or projection", () => withRepository((_storage, isa) => {
    const bundle = rehashIdealStateBundle(validISABundle());
    const candidate = isa.createCandidate({ bundle, expectedBase: null, actorSource: actor, createdAt: "2026-07-23T15:00:00.000Z" });
    expect(() => isa.approveCandidate({
      candidateRevisionId: candidate.envelope.candidateRevisionId,
      approvalHash: isaCandidateApprovalHash(candidate.envelope),
      actorSource: actor,
      approvedAt: "2026-07-23T15:01:00.000Z",
      beforeCommit: () => { throw new Error("simulated process interruption"); }
    })).toThrow(/simulated process interruption/);
    expect(isa.currentBase(bundle.artifact.id)).toBeNull();
    expect(isa.getCandidate(candidate.envelope.candidateRevisionId)?.status).toBe("candidate");
    expect(() => isa.projectionReceipt(bundle.artifact.id)).toThrow(/no approved projection/);
  }));

  it("returns a deterministic three-way conflict instead of overwriting a concurrent approval", () => withRepository((_storage, isa) => {
    const initial = rehashIdealStateBundle(validISABundle());
    const first = isa.createCandidate({ bundle: initial, expectedBase: null, actorSource: actor, createdAt: "2026-07-23T16:00:00.000Z" });
    isa.approveCandidate({ candidateRevisionId: first.envelope.candidateRevisionId, approvalHash: isaCandidateApprovalHash(first.envelope), actorSource: actor, approvedAt: "2026-07-23T16:01:00.000Z" });
    const base = isa.currentBase(initial.artifact.id) as ISABaseIdentity;
    const leftBundle = nextVisionCandidate(initial, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "The left candidate preserves inspectable intent.");
    const rightBundle = nextVisionCandidate(initial, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "The right candidate preserves inspectable intent differently.");
    const left = isa.createCandidate({ bundle: leftBundle, expectedBase: base, actorSource: actor, createdAt: "2026-07-23T16:02:00.000Z" });
    const right = isa.createCandidate({ bundle: rightBundle, expectedBase: base, actorSource: actor, createdAt: "2026-07-23T16:03:00.000Z" });
    isa.approveCandidate({ candidateRevisionId: left.envelope.candidateRevisionId, approvalHash: isaCandidateApprovalHash(left.envelope), actorSource: actor, approvedAt: "2026-07-23T16:04:00.000Z" });
    try {
      isa.approveCandidate({ candidateRevisionId: right.envelope.candidateRevisionId, approvalHash: isaCandidateApprovalHash(right.envelope), actorSource: actor, approvedAt: "2026-07-23T16:05:00.000Z" });
      expect.unreachable("concurrent approval should fail");
    } catch (error) {
      expect(error).toBeInstanceOf(ISAConcurrencyError);
      expect((error as ISAConcurrencyError).reconciliation).toMatchObject({
        base,
        current: { version: 2, revisionId: leftBundle.artifact.revisionId },
        candidateRevisionId: rightBundle.artifact.revisionId,
        conflictingEntityIds: [initial.vision.entityId],
        requiresExplicitRebase: true
      });
    }
    expect(isa.getApprovedBundle(initial.artifact.id)?.vision.content.experientialDescription).toBe("The left candidate preserves inspectable intent.");
  }));

  it("refuses reuse of an immutable revision ID with changed content", () => withRepository((_storage, isa) => {
    const initial = rehashIdealStateBundle(validISABundle());
    const first = isa.createCandidate({ bundle: initial, expectedBase: null, actorSource: actor, createdAt: "2026-07-23T17:00:00.000Z" });
    isa.approveCandidate({ candidateRevisionId: first.envelope.candidateRevisionId, approvalHash: isaCandidateApprovalHash(first.envelope), actorSource: actor, approvedAt: "2026-07-23T17:01:00.000Z" });
    const invalid = structuredClone(initial);
    invalid.artifact.version = 2;
    invalid.artifact.revisionId = "isar_cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    invalid.artifact.approvedAt = "2026-07-23T17:02:00.000Z";
    invalid.vision.content.experientialDescription = "Changed semantics under the same immutable vision revision ID.";
    const rehashed = rehashIdealStateBundle(invalid);
    expect(() => isa.createCandidate({
      bundle: rehashed,
      expectedBase: isa.currentBase(initial.artifact.id),
      actorSource: actor,
      createdAt: "2026-07-23T17:02:00.000Z"
    })).toThrow(ISAIntegrityError);
  }));

  it("restores an older approved version only through a new explicit candidate", () => withRepository((_storage, isa) => {
    const initial = rehashIdealStateBundle(validISABundle());
    const first = isa.createCandidate({ bundle: initial, expectedBase: null, actorSource: actor, createdAt: "2026-07-23T18:00:00.000Z" });
    isa.approveCandidate({ candidateRevisionId: first.envelope.candidateRevisionId, approvalHash: isaCandidateApprovalHash(first.envelope), actorSource: actor, approvedAt: "2026-07-23T18:01:00.000Z" });
    const secondBundle = nextVisionCandidate(initial, "dddddddd-dddd-4ddd-8ddd-dddddddddddd", "A temporary second-version vision.");
    const second = isa.createCandidate({ bundle: secondBundle, expectedBase: isa.currentBase(initial.artifact.id), actorSource: actor, createdAt: "2026-07-23T18:02:00.000Z" });
    isa.approveCandidate({ candidateRevisionId: second.envelope.candidateRevisionId, approvalHash: isaCandidateApprovalHash(second.envelope), actorSource: actor, approvedAt: "2026-07-23T18:03:00.000Z" });
    const restore = isa.restoreApprovedVersionAsCandidate({
      artifactId: initial.artifact.id,
      sourceVersion: 1,
      expectedBase: isa.currentBase(initial.artifact.id)!,
      candidateRevisionId: "isar_eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      actorSource: actor,
      createdAt: "2026-07-23T18:04:00.000Z"
    });
    expect(restore).toMatchObject({ status: "candidate", approvedVersion: null });
    expect(restore.bundle.artifact.semanticRootHash).toBe(initial.artifact.semanticRootHash);
    expect(isa.currentBase(initial.artifact.id)?.version).toBe(2);
    isa.approveCandidate({ candidateRevisionId: restore.envelope.candidateRevisionId, approvalHash: isaCandidateApprovalHash(restore.envelope), actorSource: actor, approvedAt: "2026-07-23T18:05:00.000Z" });
    expect(isa.currentBase(initial.artifact.id)?.version).toBe(3);
    expect(isa.getApprovedBundle(initial.artifact.id)?.vision.content).toEqual(initial.vision.content);
  }));

  it("atomically rebuilds ancestry when a selected criterion is reparented", () => withRepository((storage, isa) => {
    const original = JSON.parse(readFileSync(resolve("examples/isa/physical-operations.json"), "utf8"));
    const first = isa.createCandidate({ bundle: original, expectedBase: null, actorSource: actor, createdAt: "2026-07-23T19:00:00.000Z" });
    isa.approveCandidate({ candidateRevisionId: first.envelope.candidateRevisionId, approvalHash: isaCandidateApprovalHash(first.envelope), actorSource: actor, approvedAt: "2026-07-23T19:01:00.000Z" });
    const changed = structuredClone(original);
    changed.artifact.version = 2;
    changed.artifact.revisionId = "isar_f0000000-0000-4000-8000-000000000001";
    changed.artifact.approvedAt = "2026-07-23T19:02:00.000Z";
    const oldParent = changed.criteria.find((item: any) => item.content.atomicity.mode === "container");
    const child = changed.criteria.find((item: any) => item.content.parentId === oldParent.entityId);
    const oldChildRevision = child.revisionId;
    const newParent = structuredClone(oldParent);
    newParent.entityId = "isc_f0000000-0000-4000-8000-000000000010";
    newParent.revisionId = "iscr_f0000000-0000-4000-8000-000000000011";
    newParent.content.displayKey = "ISC-7";
    newParent.content.statement = "The selected refill route is grouped under the approved operating envelope.";
    changed.criteria.push(newParent);
    changed.artifact.criterionRevisionIds.push(newParent.revisionId);
    child.revisionId = "iscr_f0000000-0000-4000-8000-000000000020";
    child.content.parentId = newParent.entityId;
    const policy = changed.verificationPolicies.find((item: any) => item.revisionId === child.content.verificationPolicyRevisionId);
    policy.revisionId = "ivpr_f0000000-0000-4000-8000-000000000021";
    child.content.verificationPolicyRevisionId = policy.revisionId;
    const trace = changed.normativeTraceEdges.find((item: any) => item.content.targetId === child.entityId);
    const oldTraceRevision = trace.revisionId;
    trace.revisionId = "iter_f0000000-0000-4000-8000-000000000022";
    const parentTrace = structuredClone(trace);
    parentTrace.entityId = "ite_f0000000-0000-4000-8000-000000000030";
    parentTrace.revisionId = "iter_f0000000-0000-4000-8000-000000000031";
    parentTrace.content.targetId = newParent.entityId;
    changed.normativeTraceEdges.push(parentTrace);
    changed.artifact.normativeTraceEdgeRevisionIds = changed.artifact.normativeTraceEdgeRevisionIds
      .map((id: string) => id === oldTraceRevision ? trace.revisionId : id)
      .concat(parentTrace.revisionId);
    changed.artifact.criterionRevisionIds = changed.artifact.criterionRevisionIds.map((id: string) => id === oldChildRevision ? child.revisionId : id);
    const candidateBundle = rehashIdealStateBundle(changed);
    const candidate = isa.createCandidate({ bundle: candidateBundle, expectedBase: isa.currentBase(original.artifact.id), actorSource: actor, createdAt: "2026-07-23T19:02:00.000Z" });
    isa.approveCandidate({ candidateRevisionId: candidate.envelope.candidateRevisionId, approvalHash: isaCandidateApprovalHash(candidate.envelope), actorSource: actor, approvedAt: "2026-07-23T19:03:00.000Z" });
    const rows = storage.db.prepare(
      `SELECT parent_id, ancestor_ids_json FROM isa_criterion_projection
       WHERE artifact_id = ? AND manifest_revision_id = ? AND criterion_id = ?`
    ).all(original.artifact.id, candidateBundle.artifact.revisionId, child.entityId) as Array<{ parent_id: string; ancestor_ids_json: string }>;
    expect(rows).toEqual([{ parent_id: newParent.entityId, ancestor_ids_json: JSON.stringify([newParent.entityId]) }]);
  }));
});
