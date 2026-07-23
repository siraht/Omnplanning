import { describe, expect, it } from "vitest";
import { rehashIdealStateBundle } from "../src/isa/artifact.js";
import { computeRevisionImpact } from "../src/isa/revisionImpact.js";
import { validISABundle } from "./helpers/isaFixture.js";

function candidate() {
  const base = rehashIdealStateBundle(validISABundle());
  const next = structuredClone(base);
  next.artifact.version = 2;
  next.artifact.revisionId = "isar_99999999-9999-4999-8999-999999999999";
  next.criteria[0]!.content.statement = "Revised bounded outcome statement";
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
});
