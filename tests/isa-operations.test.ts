import { describe, expect, it } from "vitest";
import { compileISAAuthoringRequest } from "../src/isa/authoring.js";
import {
  approveISACandidate,
  createAuthoredISACandidate,
  diffISACandidate,
  exportApprovedISA,
  showISA
} from "../src/isa/operations.js";
import { ISARepository } from "../src/isa/repository.js";
import { PlanningRepository } from "../src/storage/repository.js";

const actor = { actorId: "operator", actorType: "user" as const, source: "ISA operations test" };
const request = {
  interviewId: "ops-interview", scopeId: "ops-project", createdAt: "2026-07-23T20:00:00.000Z",
  literalGoal: "Launch a dependable service.", whyItMatters: "People need a dependable result.",
  currentProblem: "The desired operating state is implicit.", currentReality: "A prototype exists.",
  experientialVision: "Operators understand and trust the service.", minimumAcceptableState: "The core journey works and is recoverable.",
  protectedConditions: ["Operators can always roll back."], unacceptableOutcomes: ["Restricted records become public."],
  stakeholders: ["Operator"], principles: ["Prefer reversible changes."], hardConstraints: ["Keep restricted records private."],
  observableOutcomes: ["The core journey passes its owner-approved production check."],
  resolutionRule: "Use the signed production review and rollback rehearsal.",
  maintenanceCondition: "Review availability and recovery monthly.", materialUnknowns: ["Peak demand"],
  metricGamingRisks: ["A synthetic check can pass while the real journey fails."],
  governance: { sensitiveDomains: [], irreversibleCommitment: "no" as const, affectedPeople: "others" as const, dataSensitivity: "restricted" as const, externalAuthority: "present" as const, decisionStakes: "medium" as const, modelDependentDecision: "no" as const },
  interpretationsReviewed: true
};

describe("ISA application operations", () => {
  it("creates, shows, diffs, approves, and explicitly exports a candidate", () => {
    const storage = new PlanningRepository(":memory:");
    try {
      const repository = new ISARepository(storage.db);
      const created = createAuthoredISACandidate({ repository, request, actorSource: actor });
      expect(created.candidate).toMatchObject({ status: "candidate", approvalHash: expect.stringMatching(/^isa-approval-v1:/) });
      expect(created.currentState.artifactSemanticRootHash).toBe(created.candidate.bundle.artifact.semanticRootHash);
      expect(showISA(repository, { scopeId: request.scopeId })).toMatchObject({ approved: null, manifests: [{ status: "candidate" }] });
      expect(diffISACandidate(repository, created.candidate.envelope.candidateRevisionId)).toMatchObject({
        base: null,
        diff: { addedEntityIds: expect.arrayContaining([created.candidate.bundle.problem.entityId]) }
      });
      const approved = approveISACandidate({
        repository,
        candidateRevisionId: created.candidate.envelope.candidateRevisionId,
        approvalHash: created.candidate.approvalHash!,
        actorSource: actor,
        approvedAt: "2026-07-23T20:01:00.000Z"
      });
      expect(approved.candidate).toMatchObject({ status: "approved", approvedVersion: 1, approvalHash: null });
      expect(exportApprovedISA({ repository, artifactId: created.candidate.bundle.artifact.id, profile: "human", format: "json" })).toMatchObject({ profile: "human", replacementEligible: false });
      expect(exportApprovedISA({ repository, artifactId: created.candidate.bundle.artifact.id, profile: "portable", format: "markdown" })).toContain("Replacement eligible: yes");
    } finally {
      storage.close();
    }
  });

  it("does not persist an unreviewed authoring compilation", () => {
    const storage = new PlanningRepository(":memory:");
    try {
      const repository = new ISARepository(storage.db);
      expect(compileISAAuthoringRequest({ ...request, interpretationsReviewed: false }).approvable).toBe(false);
      expect(() => createAuthoredISACandidate({ repository, request: { ...request, interpretationsReviewed: false }, actorSource: actor })).toThrow(/not approvable/);
      expect(repository.listArtifactIds()).toEqual([]);
    } finally {
      storage.close();
    }
  });
});
