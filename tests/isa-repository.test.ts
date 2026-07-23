import { describe, expect, it } from "vitest";
import { rehashIdealStateBundle } from "../src/isa/artifact.js";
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
});
