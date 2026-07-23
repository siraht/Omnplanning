import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { rehashIdealStateBundle } from "../src/isa/artifact.js";
import { ISAConcurrencyError, ISAIntegrityError, ISARepository } from "../src/isa/repository.js";
import { sealISAScopeProposal } from "../src/isa/scopePackage.js";
import { operationalTraceInputSchema, type OperationalTraceInput } from "../src/isa/trace.js";
import { isaCandidateApprovalHash } from "../src/isa/versioning.js";
import { PlanningRepository } from "../src/storage/repository.js";
import { validISABundle } from "./helpers/isaFixture.js";

const actor = { actorId: "trace-tester", actorType: "user" as const, source: "M4 acceptance test" };
const at = "2026-07-23T20:00:00.000Z";
const externalHash = `sha256:${"9".repeat(64)}`;

function withApproved(run: (storage: PlanningRepository, isa: ISARepository, bundle: ReturnType<typeof validISABundle>) => void): void {
  const storage = new PlanningRepository(":memory:");
  try {
    const isa = new ISARepository(storage.db);
    const bundle = rehashIdealStateBundle(validISABundle());
    const candidate = isa.createCandidate({ bundle, expectedBase: null, actorSource: actor, createdAt: at });
    isa.approveCandidate({
      candidateRevisionId: candidate.envelope.candidateRevisionId,
      approvalHash: isaCandidateApprovalHash(candidate.envelope),
      actorSource: actor,
      approvedAt: at
    });
    run(storage, isa, bundle);
  } finally {
    storage.close();
  }
}

function traceFor(bundle: ReturnType<typeof validISABundle>, taskId: string, overrides: Record<string, unknown> = {}): OperationalTraceInput {
  const criterion = bundle.criteria[0];
  return operationalTraceInputSchema.parse({
    id: randomUUID(),
    artifactId: bundle.artifact.id,
    expectedArtifactVersion: bundle.artifact.version,
    expectedManifestRevisionId: bundle.artifact.revisionId,
    expectedSemanticRootHash: bundle.artifact.semanticRootHash,
    source: { id: taskId, kind: "task", revisionHash: externalHash },
    target: { id: criterion.entityId, kind: "criterion", revisionHash: criterion.componentHash },
    relation: "pursues_criterion",
    lifecycle: "approved",
    authoringSource: "human",
    validFrom: at,
    actorSource: actor,
    createdAt: at,
    ...overrides
  });
}

describe("ISA operational trace graph", () => {
  it("appends exact-revision links idempotently and uses indexed forward/reverse lookups", () => withApproved((storage, isa, bundle) => {
    const input = traceFor(bundle, "task.ship");
    const first = isa.appendOperationalTrace(input);
    expect(isa.appendOperationalTrace(input)).toEqual(first);
    expect(isa.listOperationalTraces(bundle.artifact.id)).toHaveLength(1);
    expect(storage.db.prepare(
      "EXPLAIN QUERY PLAN SELECT id FROM isa_operational_traces WHERE artifact_id = ? AND target_id = ? AND relation = ?"
    ).all(bundle.artifact.id, bundle.criteria[0].entityId, "pursues_criterion").map((row) => String((row as { detail: string }).detail)).join(" ")).toMatch(/idx_isa_operational_trace_reverse/);
    expect(() => isa.appendOperationalTrace({ ...input, relation: "requires_criterion" })).toThrow(ISAIntegrityError);
    expect(() => isa.appendOperationalTrace({ ...input, id: randomUUID(), expectedArtifactVersion: 2 })).toThrow(ISAConcurrencyError);
  }));

  it("returns complete and budget-ended traversal receipts without hiding the frontier", () => withApproved((_storage, isa, bundle) => {
    const first = isa.appendOperationalTrace(traceFor(bundle, "task.one"));
    isa.appendOperationalTrace(traceFor(bundle, "task.two", {
      source: { id: "decision.route", kind: "decision", revisionHash: externalHash },
      target: { id: "task.one", kind: "task", revisionHash: externalHash },
      relation: "informs_decision",
      rationale: "The decision selects the work route."
    }));
    const complete = isa.traverseOperationalTraces({ artifactId: bundle.artifact.id, startIds: [bundle.criteria[0].entityId], direction: "reverse" });
    expect(complete).toMatchObject({ completeness: "complete_recorded_graph", cutoffSequence: first.sequence + 1 });
    expect(complete.visitedNodeIds).toContain("decision.route");
    const partial = isa.traverseOperationalTraces({
      artifactId: bundle.artifact.id, startIds: [bundle.criteria[0].entityId], direction: "reverse", maxNodes: 2, maxEdges: 1, maxDepth: 8
    });
    expect(partial.completeness).toBe("bounded_partial");
    expect(partial.frontierNodeIds.length).toBeGreaterThan(0);
    expect(partial.boundaries.join(" ")).toMatch(/not fully traversed/);
  }));

  it("reports pursuit gaps while explicitly withholding outcome satisfaction", () => withApproved((_storage, isa, bundle) => {
    isa.appendOperationalTrace(traceFor(bundle, "task.traced"));
    const coverage = isa.pursuitCoverage(bundle.artifact.id, [
      { id: "task.traced", revisionHash: externalHash },
      { id: "task.orphan", revisionHash: externalHash }
    ]);
    expect(coverage).toMatchObject({ tracedWorkIds: ["task.traced"], untracedWorkIds: ["task.orphan"], uncoveredRequiredCriterionIds: [] });
    expect(coverage.warnings.join(" ")).toMatch(/cannot close an outcome criterion/);
  }));

  it("accepts a frozen package proposal once and refuses it after the graph cutoff changes", () => withApproved((_storage, isa, bundle) => {
    const pkg = isa.createScopePackage({
      artifactId: bundle.artifact.id,
      criterionIds: [bundle.criteria[0].entityId],
      assignment: "Propose the smallest task-to-outcome pursuit trace.",
      createdAt: at
    });
    const accepted = isa.reconcileScopeProposal({
      proposal: sealISAScopeProposal({
        contractVersion: "1.0", packageHash: pkg.packageHash,
        proposedTraces: [traceFor(bundle, "task.from-package")], findings: [], createdAt: at
      }),
      reconciledAt: "2026-07-23T20:01:00.000Z"
    });
    expect(accepted).toMatchObject({ status: "accepted", acceptedTraceIds: [accepted.acceptedTraceIds[0]] });

    const stale = isa.reconcileScopeProposal({
      proposal: sealISAScopeProposal({
        contractVersion: "1.0", packageHash: pkg.packageHash,
        proposedTraces: [], findings: ["No further proposal."], createdAt: "2026-07-23T20:02:00.000Z"
      }),
      reconciledAt: "2026-07-23T20:03:00.000Z"
    });
    expect(stale).toMatchObject({ status: "refused_stale", acceptedTraceIds: [] });
  }));

  it("round-trips traces, packages, and reconciliation receipts through archive and deletion", () => withApproved((_storage, isa, bundle) => {
    const pkg = isa.createScopePackage({ artifactId: bundle.artifact.id, criterionIds: [bundle.criteria[0].entityId], assignment: "Trace delivery.", createdAt: at });
    isa.reconcileScopeProposal({
      proposal: sealISAScopeProposal({ contractVersion: "1.0", packageHash: pkg.packageHash, proposedTraces: [traceFor(bundle, "task.archive")], findings: [], createdAt: at }),
      reconciledAt: "2026-07-23T20:01:00.000Z"
    });
    const archive = isa.exportArchive(bundle.artifact.id, "2026-07-23T20:02:00.000Z");
    expect(archive).toMatchObject({ operationalTraces: [{ id: archive.operationalTraces[0].id }], scopePackages: [{ packageHash: pkg.packageHash }], scopeReconciliationReceipts: [{ status: "accepted" }] });
    const restoredStorage = new PlanningRepository(":memory:");
    try {
      const restored = new ISARepository(restoredStorage.db);
      expect(restored.importArchive(archive)).toEqual(archive);
      expect(restored.deleteArtifact(bundle.artifact.id).deleted).toMatchObject({ operationalTraces: 1, scopePackages: 1, scopeReconciliationReceipts: 1 });
    } finally { restoredStorage.close(); }
  }));
});
