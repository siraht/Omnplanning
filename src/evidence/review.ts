import { randomUUID } from "node:crypto";
import { z } from "zod";
import { CURRENT_SCHEMA_VERSION, evidenceRecordSchema, type EvidenceRecord, type PlanningWorld } from "../domain/schema.js";
import { hashJson } from "../domain/validation.js";

const actorSourceSchema = z.object({
  actorId: z.string().min(1),
  actorType: z.enum(["user", "system", "ai", "import", "engine"]),
  source: z.string().min(1)
});

export const evidenceUpdateRuleSchema = z.object({
  contractVersion: z.literal("1.0"),
  id: z.string().trim().min(1).max(255),
  description: z.string().trim().min(1).max(2_000),
  assumptions: z.array(z.string().trim().min(1).max(1_000)).min(1).max(20),
  operation: z.literal("append_unique"),
  target: z.object({
    entityType: z.enum(["current_reality", "route"]),
    entityId: z.string().trim().min(1).max(255).optional(),
    field: z.enum(["knownFacts", "unknowns", "leadingIndicators", "decisionTriggers"])
  }),
  value: z.string().trim().min(1).max(1_000)
}).superRefine((rule, context) => {
  if (rule.target.entityType === "current_reality") {
    if (rule.target.entityId) context.addIssue({ code: "custom", path: ["target", "entityId"], message: "current reality targets do not use entityId" });
    if (rule.target.field !== "knownFacts" && rule.target.field !== "unknowns") {
      context.addIssue({ code: "custom", path: ["target", "field"], message: "current reality rules may update knownFacts or unknowns" });
    }
  } else {
    if (!rule.target.entityId) context.addIssue({ code: "custom", path: ["target", "entityId"], message: "route targets require entityId" });
    if (rule.target.field !== "leadingIndicators" && rule.target.field !== "decisionTriggers") {
      context.addIssue({ code: "custom", path: ["target", "field"], message: "route rules may update leadingIndicators or decisionTriggers" });
    }
  }
});

const impactChangeSchema = z.object({
  entityType: z.enum(["current_reality", "route"]),
  entityId: z.string().min(1).optional(),
  field: z.enum(["knownFacts", "unknowns", "leadingIndicators", "decisionTriggers"]),
  operation: z.literal("append_unique"),
  before: z.array(z.string()),
  after: z.array(z.string()),
  appendedValue: z.string().min(1),
  semanticKind: z.literal("descriptive_plan_field"),
  explanation: z.string().min(1)
});

export const evidenceImpactPreviewSchema = z.object({
  contractVersion: z.literal("1.0"),
  proposalId: z.string().min(1),
  updateRuleId: z.string().min(1),
  baseVersionId: z.string().min(1),
  baseSnapshotHash: z.string().min(1),
  changes: z.array(impactChangeSchema).length(1),
  changesPlanState: z.literal(true),
  changesForecastState: z.literal(false),
  changesProbabilityState: z.literal(false),
  dependenceDisclosed: z.boolean(),
  previewHash: z.string().min(1)
});

export type EvidenceImpactPreview = z.infer<typeof evidenceImpactPreviewSchema>;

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
    proposedUpdateRule: evidenceUpdateRuleSchema.optional(),
    status: z.enum(["review_needed", "accepted_no_change", "change_proposed", "applied", "rejected"]),
    review: z
      .object({
        reviewer: actorSourceSchema,
        reviewedAt: z.string().datetime({ offset: true }),
        rationale: z.string().min(1),
        decision: z.enum(["accept_no_change", "propose_change", "reject"])
      })
      .optional(),
    impactPreview: evidenceImpactPreviewSchema.optional(),
    application: z.object({
      approver: actorSourceSchema,
      appliedAt: z.string().datetime({ offset: true }),
      previewHash: z.string().min(1),
      evidenceRecordId: z.string().min(1),
      committedVersionId: z.string().min(1)
    }).optional(),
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
    if ((proposal.status === "change_proposed" || proposal.status === "applied") && !proposal.impactPreview) {
      context.addIssue({ code: "custom", path: ["impactPreview"], message: "change proposals require an impact preview" });
    }
    if (proposal.status === "applied" && !proposal.application) {
      context.addIssue({ code: "custom", path: ["application"], message: "applied evidence requires application metadata" });
    }
    if (proposal.status !== "applied" && proposal.application) {
      context.addIssue({ code: "custom", path: ["application"], message: "only applied evidence may carry application metadata" });
    }
    if (proposal.impactPreview && proposal.impactPreview.proposalId !== proposal.id) {
      context.addIssue({ code: "custom", path: ["impactPreview", "proposalId"], message: "impact preview must belong to this proposal" });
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
  decision: "accept_no_change" | "propose_change" | "reject",
  rationale: string,
  reviewer: ActorSource,
  impactPreview?: EvidenceImpactPreview
): EvidenceProposal {
  if (proposal.status !== "review_needed") throw new Error("evidence proposal was already reviewed");
  if (decision === "propose_change" && (!proposal.proposedUpdateRule || !impactPreview)) {
    throw new Error("proposing a plan change requires a declared update rule and impact preview");
  }
  const reviewedAt = new Date().toISOString();
  return evidenceProposalSchema.parse({
    ...proposal,
    status: decision === "reject" ? "rejected" : decision === "propose_change" ? "change_proposed" : "accepted_no_change",
    review: { reviewer, reviewedAt, rationale, decision },
    ...(impactPreview ? { impactPreview } : {}),
    updatedAt: reviewedAt
  });
}

function reviewedEvidenceRecord(
  proposal: EvidenceProposal,
  reviewStatus: "applied" | "no_change",
  evidenceRecordId: string = randomUUID()
): EvidenceRecord {
  if (!proposal.review) throw new Error("reviewed evidence requires review metadata");
  return evidenceRecordSchema.parse({
    id: evidenceRecordId,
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
    reviewStatus
  });
}

export function acceptedEvidenceRecord(proposal: EvidenceProposal): EvidenceRecord {
  if ((proposal.status !== "accepted_no_change" && proposal.status !== "applied") || !proposal.review) {
    throw new Error("only accepted evidence proposals can become evidence records");
  }
  return reviewedEvidenceRecord(
    proposal,
    proposal.status === "applied" ? "applied" : "no_change",
    proposal.application?.evidenceRecordId
  );
}

function previewPayload(preview: Omit<EvidenceImpactPreview, "previewHash">) {
  return preview;
}

export function previewEvidenceImpact(proposal: EvidenceProposal, world: PlanningWorld): EvidenceImpactPreview {
  if (proposal.status !== "review_needed") throw new Error("only pending evidence can preview a plan change");
  if (!proposal.proposedUpdateRule) throw new Error("evidence has no declared update rule");
  if (proposal.duplicateEvidenceLinks.length) {
    throw new Error("duplicate-linked evidence cannot independently apply an update rule; accept it as descriptive or reject it");
  }
  const baseVersion = world.planVersions.at(-1);
  if (!baseVersion) throw new Error("evidence impact previews require a versioned planning world");
  const rule = proposal.proposedUpdateRule;
  let before: string[];
  if (rule.target.entityType === "current_reality") {
    before = rule.target.field === "knownFacts" ? world.currentReality.knownFacts : world.currentReality.unknowns;
  } else {
    const route = world.routes.find((candidate) => candidate.id === rule.target.entityId);
    if (!route) throw new Error(`update rule refers to unknown route ${rule.target.entityId}`);
    before = rule.target.field === "leadingIndicators" ? route.leadingIndicators : route.decisionTriggers;
  }
  if (before.includes(rule.value)) throw new Error("the declared update rule produces no plan change; review this evidence as no-change");
  const change = {
    entityType: rule.target.entityType,
    ...(rule.target.entityId ? { entityId: rule.target.entityId } : {}),
    field: rule.target.field,
    operation: rule.operation,
    before,
    after: [...before, rule.value],
    appendedValue: rule.value,
    semanticKind: "descriptive_plan_field" as const,
    explanation: `${rule.description} This appends a reviewed descriptive value; it does not alter any forecast or probability.`
  };
  const withoutHash = previewPayload({
    contractVersion: "1.0",
    proposalId: proposal.id,
    updateRuleId: rule.id,
    baseVersionId: baseVersion.id,
    baseSnapshotHash: baseVersion.snapshotHash,
    changes: [change],
    changesPlanState: true,
    changesForecastState: false,
    changesProbabilityState: false,
    dependenceDisclosed: proposal.dependencyLinks.length > 0
  });
  return evidenceImpactPreviewSchema.parse({ ...withoutHash, previewHash: hashJson(withoutHash) });
}

export function applyEvidenceImpact(
  world: PlanningWorld,
  proposal: EvidenceProposal,
  previewHash: string,
  actorSource: ActorSource
): { world: PlanningWorld; evidence: EvidenceRecord } {
  if (proposal.status !== "change_proposed" || !proposal.review || !proposal.impactPreview || !proposal.proposedUpdateRule) {
    throw new Error("evidence does not have an approved change proposal");
  }
  const preview = proposal.impactPreview;
  const { previewHash: storedHash, ...withoutHash } = preview;
  if (previewHash !== storedHash || hashJson(withoutHash) !== storedHash) throw new Error("evidence impact preview hash does not match");
  const currentVersion = world.planVersions.at(-1);
  if (!currentVersion || currentVersion.id !== preview.baseVersionId || currentVersion.snapshotHash !== preview.baseSnapshotHash) {
    throw new Error("evidence impact preview is stale; create a new preview against the current plan version");
  }
  const change = preview.changes[0];
  const now = new Date().toISOString();
  let proposed = world;
  if (change.entityType === "current_reality") {
    proposed = {
      ...world,
      currentReality: {
        ...world.currentReality,
        [change.field]: change.after,
        updatedAt: now,
        actorSource
      }
    };
  } else {
    proposed = {
      ...world,
      routes: world.routes.map((route) => route.id === change.entityId
        ? { ...route, [change.field]: change.after, updatedAt: now, actorSource }
        : route)
    };
  }
  const evidence = reviewedEvidenceRecord(proposal, "applied");
  return {
    world: { ...proposed, evidence: [...proposed.evidence, evidence], updatedAt: now, actorSource },
    evidence
  };
}

export function markEvidenceApplied(
  proposal: EvidenceProposal,
  evidenceRecordId: string,
  committedVersionId: string,
  approver: ActorSource
): EvidenceProposal {
  if (proposal.status !== "change_proposed" || !proposal.impactPreview) throw new Error("evidence has no proposed change to apply");
  const appliedAt = new Date().toISOString();
  return evidenceProposalSchema.parse({
    ...proposal,
    status: "applied",
    application: {
      approver,
      appliedAt,
      previewHash: proposal.impactPreview.previewHash,
      evidenceRecordId,
      committedVersionId
    },
    updatedAt: appliedAt
  });
}
