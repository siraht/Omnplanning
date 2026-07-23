import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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

  it("propagates assumption and measurement revisions into dependent evaluations and planning records", () => {
    const baseDraft = structuredClone(validISABundle());
    const envelope = { schemaVersion: 1 as const, createdAt: "2026-07-23T00:00:00.000Z", actorSource: { actorId: "owner", actorType: "user" as const, source: "impact test" }, provenance: ["impact fixture"], componentHash: `isa-component-v1:${"0".repeat(64)}` };
    baseDraft.assumptions = [{ ...envelope, entityType: "assumption", entityId: "ias_66666666-6666-4666-8666-666666666661", revisionId: "iasr_66666666-6666-4666-8666-666666666662", content: { label: "Demand", statement: "Demand remains stable", semanticScope: "forecast and plan", origin: "planning review", use: "planning", reviewState: "accepted_provisional", owner: "owner", affectedEntityIds: ["task-demand"], normative: false, evidenceIds: [] } }];
    baseDraft.measurementDefinitions = [{ ...envelope, entityType: "measurement_definition", entityId: "imd_77777777-7777-4777-8777-777777777771", revisionId: "imdr_77777777-7777-4777-8777-777777777772", content: { label: "Cycle time", purpose: "Plan capacity", estimandOrQuantity: "elapsed hours", population: "completed work", inclusionRules: ["accepted work"], exclusionRules: ["cancelled work"], samplingFrame: "ledger", unit: "hours", scale: "ratio", direction: "lower_better", timezone: "UTC", clock: "system UTC", window: "rolling 30 days", aggregation: "median", roundingRule: "nearest minute", dataSource: "work ledger", missingDataTreatment: "indeterminate", outlierPolicy: "retain and flag", qualityGates: ["complete timestamps"], calculationId: "cycle-time-v1", proxyLimitations: ["speed is not quality"], gamingRisks: ["split work artificially"], compatibility: "v1", normative: false, unitConversionProvenance: [] } }];
    const base = rehashIdealStateBundle(baseDraft);
    const next = structuredClone(base);
    next.artifact.version = 2; next.artifact.revisionId = "isar_99999999-9999-4999-8999-999999999998";
    next.assumptions[0]!.revisionId = "iasr_88888888-8888-4888-8888-888888888884"; next.assumptions[0]!.content.statement = "Demand is volatile";
    next.measurementDefinitions[0]!.revisionId = "imdr_88888888-8888-4888-8888-888888888885"; next.measurementDefinitions[0]!.content.window = "rolling 90 days";
    const revised = rehashIdealStateBundle(next);
    const evaluation = JSON.parse(readFileSync(resolve("contracts/isa/criterion-evaluation-v1.example.json"), "utf8"));
    Object.assign(evaluation, { artifactId: base.artifact.id, artifactVersion: 1, criterionId: base.criteria[0]!.entityId, criterionRevisionHash: base.criteria[0]!.componentHash, verificationPolicyRevisionId: base.verificationPolicies[0]!.revisionId, verificationPolicyHash: base.verificationPolicies[0]!.componentHash, assumptionRevisionIds: [base.assumptions[0]!.revisionId], measurementDefinitionRevisionIds: [base.measurementDefinitions[0]!.revisionId] });
    const trace = { id: "66666666-6666-4666-8666-666666666666", artifactId: base.artifact.id, expectedArtifactVersion: 1, expectedManifestRevisionId: base.artifact.revisionId, expectedSemanticRootHash: base.artifact.semanticRootHash, source: { id: "task-demand", kind: "task" as const, revisionHash: `sha256:${"d".repeat(64)}` }, target: { id: base.assumptions[0]!.entityId, kind: "assumption" as const, revisionHash: base.assumptions[0]!.componentHash }, relation: "invalidates_if_changed" as const, lifecycle: "approved" as const, authoringSource: "human" as const, validFrom: "2026-07-23T00:00:00.000Z", actorSource: envelope.actorSource, createdAt: "2026-07-23T00:00:00.000Z" };
    const impact = computeRevisionImpact({ base, candidate: revised, criterionEvaluations: [evaluation], operationalTraces: [trace], dependencyCoverage: "complete_recorded_graph", cutoffSequence: 1, budget: { maxNodes: 50, maxEdges: 50 } });
    expect(impact.affected.criterionEvaluationIds).toEqual([evaluation.id]);
    expect(impact.affected.planningRecordIds).toEqual(["task-demand"]);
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
        id: "77777777-7777-4777-8777-777777777777", artifactId: base.artifact.id,
        expectedArtifactVersion: 1, expectedManifestRevisionId: base.artifact.revisionId, expectedSemanticRootHash: base.artifact.semanticRootHash,
        source: { id: "unrelated-task", kind: "task", revisionHash: `sha256:${"7".repeat(64)}` },
        target: { id: "unrelated-external", kind: "external_record", revisionHash: `sha256:${"8".repeat(64)}` },
        relation: "invalidates_if_changed", lifecycle: "approved", authoringSource: "human",
        validFrom: "2026-07-23T00:03:30.000Z", actorSource: actor, createdAt: "2026-07-23T00:03:30.000Z"
      });
      expect(() => repository.assertCandidateImpactFresh(second.envelope.candidateRevisionId)).not.toThrow();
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
      expect(() => repository.assertCandidateImpactFresh(second.envelope.candidateRevisionId)).toThrow(/relevant dependency changed/);
      expect(() => repository.approveCandidate({ candidateRevisionId: second.envelope.candidateRevisionId, approvalHash: isaCandidateApprovalHash(second.envelope), actorSource: actor, approvedAt: "2026-07-23T00:04:30.000Z" })).toThrow(/relevant dependency changed/);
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
