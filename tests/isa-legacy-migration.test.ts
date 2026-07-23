import { describe, expect, it } from "vitest";
import { hashJson } from "../src/domain/validation.js";
import { buildSampleWorld } from "../src/fixtures/sampleWorld.js";
import { previewLegacyWorldMigration } from "../src/isa/legacyMigration.js";
import { ISAIntegrityError, ISARepository } from "../src/isa/repository.js";
import { isaCandidateApprovalHash } from "../src/isa/versioning.js";
import { PlanningRepository } from "../src/storage/repository.js";

const actor = { actorId: "migration-reviewer", actorType: "user" as const, source: "explicit legacy migration review" };

function deterministicAllocator() {
  let next = 1;
  return (prefix: string): string => {
    const tail = (next++).toString(16).padStart(12, "0");
    return `${prefix}_${tail.slice(4)}-${tail.slice(8)}-4${tail.slice(9)}-8${tail.slice(9)}-${tail}`;
  };
}

describe("preview-first legacy ISA migration", () => {
  it("preserves every legacy intent class without mixing current reality into desired state", () => {
    const world = buildSampleWorld();
    const unreviewed = previewLegacyWorldMigration({
      world,
      actorSource: actor,
      createdAt: "2026-07-23T21:00:00.000Z",
      intentReviewed: false,
      allocateId: deterministicAllocator()
    });
    expect(unreviewed.approvable).toBe(false);
    expect(unreviewed.diagnostics.map((item) => item.code)).toContain("unanchored_criterion");
    const preview = previewLegacyWorldMigration({
      world,
      actorSource: actor,
      createdAt: "2026-07-23T21:00:00.000Z",
      intentReviewed: true,
      allocateId: deterministicAllocator()
    });
    expect(preview.approvable, JSON.stringify(preview.diagnostics, null, 2)).toBe(true);
    expect(Object.keys(preview.receipt.mapping.criterionIdsByLegacyText).sort()).toEqual([
      ...world.outcome.successCriteria,
      world.outcome.minimumAcceptableResult,
      world.outcome.maintenanceCondition!
    ].sort());
    expect(Object.keys(preview.receipt.mapping.constraintIdsByLegacyText)).toEqual(world.currentReality.constraints);
    expect(Object.keys(preview.receipt.mapping.outOfScopeIdsByLegacyText)).toEqual(world.outcome.nonGoals);
    expect(Object.keys(preview.receipt.mapping.fogIdsByLegacyText)).toEqual(world.currentReality.unknowns);
    expect(preview.bundle.problem.content.statement).toBe(world.currentReality.baselineState);
    expect(preview.bundle.artifact).not.toHaveProperty("resourceState");
    expect(preview.currentState.resourceState).toEqual({ resources: world.currentReality.resources });
    expect(preview.bundle.criteria.find((item) => item.content.statement === world.outcome.maintenanceCondition)?.content).toMatchObject({
      claimRole: "guardrail",
      temporalMode: "recurring",
      obligationTier: "required",
      protectedObligation: true
    });
  });

  it("stages, approves, and snapshots from a frozen source without dual-writing the legacy world", () => {
    const storage = new PlanningRepository(":memory:");
    try {
      const world = buildSampleWorld();
      storage.saveNewWorld(world);
      const sourceBefore = hashJson(storage.getWorld(world.case.id));
      const preview = previewLegacyWorldMigration({
        world,
        actorSource: actor,
        createdAt: "2026-07-23T22:00:00.000Z",
        intentReviewed: true,
        allocateId: deterministicAllocator()
      });
      const isa = new ISARepository(storage.db);
      const staged = isa.stageLegacyMigration(preview, actor);
      expect(staged.status).toBe("candidate");
      expect(isa.stageLegacyMigration(preview, actor)).toEqual(staged);
      const approved = isa.approveCandidate({
        candidateRevisionId: staged.envelope.candidateRevisionId,
        approvalHash: isaCandidateApprovalHash(staged.envelope),
        actorSource: actor,
        approvedAt: "2026-07-23T22:01:00.000Z"
      });
      expect(approved.status).toBe("approved");
      expect(isa.appendCurrentState(preview.currentState)).toEqual(preview.currentState);
      expect(hashJson(storage.getWorld(world.case.id))).toBe(sourceBefore);
      expect(isa.exportArchive(preview.bundle.artifact.id, "2026-07-23T22:02:00.000Z").migrationReceipts).toEqual([preview.receipt]);
    } finally {
      storage.close();
    }
  });

  it("refuses a staged preview after the source snapshot changes", () => {
    const storage = new PlanningRepository(":memory:");
    try {
      const world = buildSampleWorld();
      storage.saveNewWorld(world);
      const preview = previewLegacyWorldMigration({
        world,
        actorSource: actor,
        createdAt: "2026-07-23T23:00:00.000Z",
        intentReviewed: true,
        allocateId: deterministicAllocator()
      });
      storage.db.prepare("UPDATE planning_world_read_models SET world_json = ? WHERE case_id = ?").run(
        JSON.stringify({ ...world, updatedAt: "2026-07-23T22:59:00.000Z" }),
        world.case.id
      );
      expect(() => new ISARepository(storage.db).stageLegacyMigration(preview, actor)).toThrow(ISAIntegrityError);
      expect(storage.db.prepare("SELECT COUNT(*) AS count FROM isa_artifacts").get()).toEqual({ count: 0 });
    } finally {
      storage.close();
    }
  });
});
