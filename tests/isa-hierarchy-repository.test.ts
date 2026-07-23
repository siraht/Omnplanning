import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { compileISAAuthoringRequest } from "../src/isa/authoring.js";
import { ISAIntegrityError, ISARepository } from "../src/isa/repository.js";
import { isaCandidateApprovalHash } from "../src/isa/versioning.js";
import { PlanningRepository } from "../src/storage/repository.js";

const actor = { actorId: "hierarchy-owner", actorType: "user" as const, source: "hierarchy repository test" };

function approve(isa: ISARepository, interviewId: string, scopeId: string) {
  const request = JSON.parse(readFileSync(resolve("examples/isa/authoring-website-launch.json"), "utf8"));
  request.interviewId = interviewId;
  request.scopeId = scopeId;
  const compiled = compileISAAuthoringRequest(request);
  if (!compiled.approvable) throw new Error("test ISA is not approvable");
  const candidate = isa.createCandidate({ bundle: compiled.bundle, expectedBase: null, actorSource: actor, createdAt: request.createdAt });
  return isa.approveCandidate({ candidateRevisionId: candidate.envelope.candidateRevisionId, approvalHash: isaCandidateApprovalHash(candidate.envelope), actorSource: actor, approvedAt: request.createdAt }).bundle;
}

describe("persisted ISA hierarchy", () => {
  it("atomically records one parent, exact inherited constraints, and a frozen context", () => {
    const storage = new PlanningRepository(":memory:");
    try {
      const isa = new ISARepository(storage.db);
      const parent = approve(isa, "hierarchy-parent", "hierarchy-parent-scope");
      const child = approve(isa, "hierarchy-child", "hierarchy-child-scope");
      const constraint = parent.constraints[0]!;
      const membership = {
        membershipId: "ihm_11111111-1111-4111-8111-111111111111",
        membershipRevisionId: "ihmr_22222222-2222-4222-8222-222222222222",
        ownerParentArtifactId: parent.artifact.id,
        parentSemanticRootHash: parent.artifact.semanticRootHash,
        childArtifactId: child.artifact.id,
        childSemanticRootHash: child.artifact.semanticRootHash,
        allocation: { parentCriterionId: parent.criteria[0]!.entityId, childCriterionIds: [child.criteria[0]!.entityId], mode: "all" as const },
        inheritedConstraints: [{ constraintId: constraint.entityId, constraintRevisionId: constraint.revisionId, componentHash: constraint.componentHash, originArtifactId: parent.artifact.id, statement: constraint.content.statement, scope: "all descendants" }],
        createdAt: "2026-07-23T21:00:00.000Z"
      };
      const approved = isa.approveHierarchyReparent({ membership, expectedPriorMembershipRevisionId: null, approvedAt: membership.createdAt });
      expect(approved.context.completeness).toBe("complete_recorded_forest");
      expect(isa.listHierarchyMemberships(child.artifact.id)).toEqual([membership]);
      expect(storage.db.prepare("SELECT COUNT(*) AS count FROM isa_hierarchy_contexts").get()).toEqual({ count: 1 });

      const hierarchyArchive = isa.exportHierarchyWorkspace();
      const parentArchive = isa.exportArchive(parent.artifact.id, "2026-07-23T21:01:00.000Z");
      const childArchive = isa.exportArchive(child.artifact.id, "2026-07-23T21:01:00.000Z");
      const restoredStorage = new PlanningRepository(":memory:");
      try {
        const restored = new ISARepository(restoredStorage.db);
        restored.importArchive(parentArchive);
        restored.importArchive(childArchive);
        expect(restored.importHierarchyWorkspace(hierarchyArchive)).toEqual(hierarchyArchive);
        expect(restored.listHierarchyMemberships(child.artifact.id)).toEqual([membership]);
      } finally { restoredStorage.close(); }

      const stale = structuredClone(membership);
      stale.membershipRevisionId = "ihmr_33333333-3333-4333-8333-333333333333";
      stale.childSemanticRootHash = `isa-sem-v1:${"0".repeat(64)}`;
      expect(() => isa.approveHierarchyReparent({ membership: stale, expectedPriorMembershipRevisionId: membership.membershipRevisionId, approvedAt: membership.createdAt })).toThrow(ISAIntegrityError);
      expect(isa.listHierarchyMemberships(child.artifact.id)).toEqual([membership]);
      const deletion = isa.deleteArtifact(parent.artifact.id, "2026-07-23T21:02:00.000Z");
      expect(deletion.deleted).toMatchObject({ hierarchyMemberships: 1, hierarchyContexts: 1 });
      expect(isa.listHierarchyMemberships(child.artifact.id)).toEqual([]);
      expect(storage.db.prepare("SELECT COUNT(*) AS count FROM isa_hierarchy_contexts").get()).toEqual({ count: 0 });
    } finally {
      storage.close();
    }
  });
});
