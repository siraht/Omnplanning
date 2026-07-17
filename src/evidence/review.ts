import { randomUUID } from "node:crypto";
import { z } from "zod";
import { CURRENT_SCHEMA_VERSION, evidenceRecordSchema, type EvidenceRecord } from "../domain/schema.js";

const actorSourceSchema = z.object({
  actorId: z.string().min(1),
  actorType: z.enum(["user", "system", "ai", "import", "engine"]),
  source: z.string().min(1)
});

export const evidenceProposalSchema = z
  .object({
    id: z.string().min(1),
    caseId: z.string().min(1),
    schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
    sourceType: evidenceRecordSchema.shape.sourceType,
    sourceRecordId: z.string().min(1),
    observation: z.string().trim().min(1).max(50_000),
    observedAt: z.string().datetime({ offset: true }),
    provenance: z.array(z.string().trim().min(1)).min(1),
    affectedVariables: z.array(z.string().trim().min(1)),
    affectedRoutes: z.array(z.string().trim().min(1)),
    descriptiveStrength: evidenceRecordSchema.shape.descriptiveStrength,
    direction: evidenceRecordSchema.shape.direction,
    reliability: evidenceRecordSchema.shape.reliability,
    freshness: evidenceRecordSchema.shape.freshness,
    dependencyLinks: z.array(z.string().min(1)).default([]),
    duplicateEvidenceLinks: z.array(z.string().min(1)).default([]),
    proposedUpdateRule: z
      .object({
        id: z.string().min(1),
        description: z.string().min(1),
        assumptions: z.array(z.string().min(1)).min(1),
        target: z.string().min(1)
      })
      .optional(),
    status: z.enum(["review_needed", "accepted_no_change", "rejected"]),
    review: z
      .object({
        reviewer: actorSourceSchema,
        reviewedAt: z.string().datetime({ offset: true }),
        rationale: z.string().min(1),
        decision: z.enum(["accept_no_change", "reject"])
      })
      .optional(),
    actorSource: actorSourceSchema,
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true })
  })
  .superRefine((proposal, context) => {
    if (proposal.affectedVariables.length === 0 && proposal.affectedRoutes.length === 0) {
      context.addIssue({
        code: "custom",
        path: ["affectedVariables"],
        message: "evidence must identify at least one affected variable or route"
      });
    }
    if (proposal.status === "review_needed" && proposal.review) {
      context.addIssue({ code: "custom", path: ["review"], message: "pending evidence cannot carry a review" });
    }
    if (proposal.status !== "review_needed" && !proposal.review) {
      context.addIssue({ code: "custom", path: ["review"], message: "reviewed evidence requires review metadata" });
    }
  });

export type EvidenceProposal = z.infer<typeof evidenceProposalSchema>;
export type EvidenceProposalInput = Pick<
  EvidenceProposal,
  | "sourceType"
  | "sourceRecordId"
  | "observation"
  | "observedAt"
  | "provenance"
  | "affectedVariables"
  | "affectedRoutes"
  | "descriptiveStrength"
  | "direction"
  | "reliability"
  | "freshness"
  | "dependencyLinks"
  | "duplicateEvidenceLinks"
  | "proposedUpdateRule"
>;

type ActorSource = z.infer<typeof actorSourceSchema>;

export function createEvidenceProposal(
  caseId: string,
  input: EvidenceProposalInput,
  actorSource: ActorSource
): EvidenceProposal {
  const now = new Date().toISOString();
  return evidenceProposalSchema.parse({
    ...input,
    id: randomUUID(),
    caseId,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    status: "review_needed",
    actorSource,
    createdAt: now,
    updatedAt: now
  });
}

export function reviewEvidenceProposal(
  proposal: EvidenceProposal,
  decision: "accept_no_change" | "reject",
  rationale: string,
  reviewer: ActorSource
): EvidenceProposal {
  if (proposal.status !== "review_needed") throw new Error("evidence proposal was already reviewed");
  const reviewedAt = new Date().toISOString();
  return evidenceProposalSchema.parse({
    ...proposal,
    status: decision === "reject" ? "rejected" : "accepted_no_change",
    review: { reviewer, reviewedAt, rationale, decision },
    updatedAt: reviewedAt
  });
}

export function acceptedEvidenceRecord(proposal: EvidenceProposal): EvidenceRecord {
  if (proposal.status !== "accepted_no_change" || !proposal.review) {
    throw new Error("only accepted evidence proposals can become evidence records");
  }
  return evidenceRecordSchema.parse({
    id: randomUUID(),
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdAt: proposal.review.reviewedAt,
    actorSource: proposal.review.reviewer,
    provenance: proposal.provenance,
    sourceType: proposal.sourceType,
    sourceRecordId: proposal.sourceRecordId,
    observation: proposal.observation,
    timestamp: proposal.observedAt,
    affectedVariables: proposal.affectedVariables,
    affectedRoutes: proposal.affectedRoutes,
    descriptiveStrength: proposal.descriptiveStrength,
    direction: proposal.direction,
    reliability: proposal.reliability,
    freshness: proposal.freshness,
    dependencyLinks: proposal.dependencyLinks,
    duplicateEvidenceLinks: proposal.duplicateEvidenceLinks,
    updateRuleId: proposal.proposedUpdateRule?.id,
    reviewStatus: "no_change"
  });
}
