import { describe, expect, it } from "vitest";
import { rehashIdealStateBundle } from "../src/isa/artifact.js";
import { computeRevisionImpact } from "../src/isa/revisionImpact.js";
import { previewISACandidateImpact } from "../src/isa/operations.js";
import { ISARepository } from "../src/isa/repository.js";
import { isaCandidateApprovalHash } from "../src/isa/versioning.js";
import { PlanningRepository } from "../src/storage/repository.js";
import { validISABundle } from "./helpers/isaFixture.js";

function candidate() {
  const base = rehashIdealStateBundle(validISABundle());
  const next = structuredClone(base);
  next.artifact.version = 2;
  next.artifact.revisionId = "isar_99999999-9999-4999-8999-999999999999";
  next.criteria[0]!.content.statement = "Revised bounded outcome statement";
  next.criteria[0]!.revisionId = "iscr_88888888-8888-4888-8888-888888888881";
  next.criteria[0]!.content.verificationPolicyRevisionId = "ivpr_88888888-8888-4888-8888-888888888882";
  next.verificationPolicies[0]!.revisionId = "ivpr_88888888-8888-4888-8888-888888888882";
  next.normativeTraceEdges[0]!.revisionId = "iter_88888888-8888-4888-8888-888888888883";
  next.artifact.criterionRevisionIds = [next.criteria[0]!.revisionId];
  next.artifact.normativeTraceEdgeRevisionIds = [next.normativeTraceEdges[0]!.revisionId];
  const revised = rehashIdealStateBundle(next);
  return { base, revised, criterionId: base.criteria[0]!.entityId };
}

describe("ISA revision blast radius", () => {
  it("stales linked work while proving an unrelated record unaffected on a complete graph", () => {
    const { base, revised, criterionId } = candidate();
    const linked = {
      id: "11111111-1111-4111-8111-111111111111", artifactId: base.artifact.id,
      expectedArtifactVersion: 1, expectedManifestRevisionId: base.artifact.revisionId,
      expectedSemanticRootHash: base.artifact.semanticRootHash,
      source: { id: "task-linked", kind: "task" as const, revisionHash: `sha256:${"a".repeat(64)}` },
      target: { id: criterionId, kind: "criterion" as const, revisionHash: base.criteria[0]!.componentHash },
      relation: "pursues_criterion" as const, lifecycle: "approved" as const,
      authoringSource: "human" as const, validFrom: "2026-07-23T00:00:00.000Z",
      actorSource: { actorId: "owner", actorType: "user" as const, source: "test" }, createdAt: "2026-07-23T00:00:00.000Z"
    };
    const receipt = computeRevisionImpact({
      base, candidate: revised, operationalTraces: [linked], dependencyCoverage: "complete_recorded_graph",
      cutoffSequence: 1, frontierNodeIds: [], budget: { maxNodes: 100, maxEdges: 100 }
    });
    expect(receipt.affected.planningRecordIds).toEqual(["task-linked"]);
    expect(receipt.affected.traceEdgeIds).toEqual([linked.id]);
    expect(receipt.conservativeStaleness.required).toBe(false);
    expect(receipt.boundaries[0]).toMatch(/recorded dependency graph/);
  });

  it("broadens staleness and refuses unaffected claims when traversal is partial", () => {
    const { base, revised } = candidate();
    const receipt = computeRevisionImpact({
      base, candidate: revised, dependencyCoverage: "bounded_partial", cutoffSequence: 7,
      frontierNodeIds: ["unvisited-frontier"], budget: { maxNodes: 1, maxEdges: 1 }
    });
    expect(receipt.completeness).toBe("bounded_partial");
    expect(receipt.conservativeStaleness).toMatchObject({ required: true, frontierNodeIds: ["unvisited-frontier"] });
    expect(receipt.unaffectedProven).toEqual({ criterionEvaluationIds: [], analysisReceiptHashes: [] });
  });

  it("previews a stored candidate through the indexed repository graph", () => {
    const storage = new PlanningRepository(":memory:");
    try {
      const repository = new ISARepository(storage.db);
      const { base, revised, criterionId } = candidate();
      const actor = { actorId: "impact-owner", actorType: "user" as const, source: "impact test" };
      const first = repository.createCandidate({ bundle: base, expectedBase: null, actorSource: actor, createdAt: "2026-07-23T00:00:00.000Z" });
      repository.approveCandidate({ candidateRevisionId: first.envelope.candidateRevisionId, approvalHash: isaCandidateApprovalHash(first.envelope), actorSource: actor, approvedAt: "2026-07-23T00:01:00.000Z" });
      repository.appendOperationalTrace({
        id: "44444444-4444-4444-8444-444444444444", artifactId: base.artifact.id,
        expectedArtifactVersion: 1, expectedManifestRevisionId: base.artifact.revisionId, expectedSemanticRootHash: base.artifact.semanticRootHash,
        source: { id: "forecast-linked", kind: "forecast", revisionHash: `sha256:${"f".repeat(64)}` },
        target: { id: criterionId, kind: "criterion", revisionHash: base.criteria[0]!.componentHash },
        relation: "forecast_for_criterion", lifecycle: "approved", authoringSource: "human",
        validFrom: "2026-07-23T00:02:00.000Z", actorSource: actor, createdAt: "2026-07-23T00:02:00.000Z"
      });
      const second = repository.createCandidate({ bundle: revised, expectedBase: repository.currentBase(base.artifact.id), actorSource: actor, createdAt: "2026-07-23T00:03:00.000Z" });
      const impact = previewISACandidateImpact(repository, second.envelope.candidateRevisionId);
      expect(impact.affected.forecastRecordIds).toEqual(["forecast-linked"]);
      expect(impact.completeness).toBe("complete_recorded_graph");
      expect(impact.receiptHash).toMatch(/^isa-impact-receipt-v1:/);
      repository.appendOperationalTrace({
        id: "55555555-5555-4555-8555-555555555555", artifactId: base.artifact.id,
        expectedArtifactVersion: 1, expectedManifestRevisionId: base.artifact.revisionId, expectedSemanticRootHash: base.artifact.semanticRootHash,
        source: { id: "forecast-added-after-review", kind: "forecast", revisionHash: `sha256:${"e".repeat(64)}` },
        target: { id: criterionId, kind: "criterion", revisionHash: base.criteria[0]!.componentHash },
        relation: "forecast_for_criterion", lifecycle: "approved", authoringSource: "human",
        validFrom: "2026-07-23T00:04:00.000Z", actorSource: actor, createdAt: "2026-07-23T00:04:00.000Z"
      });
      expect(previewISACandidateImpact(repository, second.envelope.candidateRevisionId)).toEqual(impact);
      expect(repository.getFrozenRevisionImpact(second.envelope.candidateRevisionId)?.cutoffSequence).toBe(1);
      const archive = repository.exportArchive(base.artifact.id, "2026-07-23T00:05:00.000Z");
      expect(archive.revisionImpactReceipts).toEqual([impact]);
      const restoredStorage = new PlanningRepository(":memory:");
      try {
        const restored = new ISARepository(restoredStorage.db);
        restored.importArchive(archive);
        expect(restored.getFrozenRevisionImpact(second.envelope.candidateRevisionId)).toEqual(impact);
      } finally { restoredStorage.close(); }
    } finally { storage.close(); }
  });
});
