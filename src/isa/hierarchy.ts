import { z } from "zod";
import { domainSeparatedHash } from "./canonical.js";

const nonEmpty = z.string().trim().min(1);
const isoDateTime = z.string().datetime({ offset: true });
const artifactId = z.string().regex(/^isa_[0-9a-f-]{36}$/);
const semanticRoot = z.string().regex(/^isa-sem-v1:[a-f0-9]{64}$/);

const inheritedConstraintSchema = z.object({
  constraintId: nonEmpty,
  constraintRevisionId: nonEmpty,
  componentHash: z.string().regex(/^isa-component-v1:[a-f0-9]{64}$/),
  originArtifactId: artifactId,
  statement: nonEmpty,
  scope: nonEmpty
}).strict();

export const hierarchyMembershipSchema = z.object({
  membershipId: z.string().regex(/^ihm_[0-9a-f-]{36}$/),
  membershipRevisionId: z.string().regex(/^ihmr_[0-9a-f-]{36}$/),
  ownerParentArtifactId: artifactId,
  parentSemanticRootHash: semanticRoot,
  childArtifactId: artifactId,
  childSemanticRootHash: semanticRoot,
  allocation: z.object({
    parentCriterionId: nonEmpty,
    childCriterionIds: z.array(nonEmpty).min(1),
    mode: z.enum(["all", "any", "at_least"]),
    threshold: z.number().int().positive().optional()
  }).strict(),
  inheritedConstraints: z.array(inheritedConstraintSchema),
  createdAt: isoDateTime
}).strict().superRefine((membership, context) => {
  if (membership.ownerParentArtifactId === membership.childArtifactId) context.addIssue({ code: "custom", path: ["childArtifactId"], message: "an ISA cannot be its own primary parent" });
  if (membership.allocation.mode === "at_least" && (!membership.allocation.threshold || membership.allocation.threshold > membership.allocation.childCriterionIds.length)) {
    context.addIssue({ code: "custom", path: ["allocation", "threshold"], message: "at_least allocation requires an attainable threshold" });
  }
  if (membership.allocation.mode !== "at_least" && membership.allocation.threshold !== undefined) context.addIssue({ code: "custom", path: ["allocation", "threshold"], message: "threshold belongs only to at_least allocation" });
});

export const bridgeCriterionContextSchema = z.object({
  bridgeCriterionId: nonEmpty,
  ownerArtifactId: artifactId,
  ownerSemanticRootHash: semanticRoot,
  participantRevisions: z.array(z.object({ artifactId, semanticRootHash: semanticRoot }).strict()).min(2),
  state: z.enum(["holds", "does_not_hold", "indeterminate", "stale", "disputed", "not_evaluated"])
}).strict();

export const hierarchyArtifactPinSchema = z.object({
  artifactId,
  version: z.number().int().positive(),
  semanticRootHash: semanticRoot
}).strict();

export type HierarchyMembership = z.infer<typeof hierarchyMembershipSchema>;
export type HierarchyArtifactPin = z.infer<typeof hierarchyArtifactPinSchema>;

export type HierarchyEvaluationContext = {
  contractVersion: "1.0";
  artifacts: HierarchyArtifactPin[];
  memberships: HierarchyMembership[];
  bridgeCriteria: z.infer<typeof bridgeCriterionContextSchema>[];
  effectiveConstraintsByArtifact: Record<string, z.infer<typeof inheritedConstraintSchema>[]>;
  allocationStates: Record<string, "holds" | "does_not_hold" | "indeterminate">;
  blockers: Array<{ code: string; artifactIds: string[]; message: string }>;
  completeness: "complete_recorded_forest" | "blocked";
  boundaries: string[];
  contextHash: string;
};

export const hierarchyEvaluationContextSchema = z.object({
  contractVersion: z.literal("1.0"),
  artifacts: z.array(hierarchyArtifactPinSchema),
  memberships: z.array(hierarchyMembershipSchema),
  bridgeCriteria: z.array(bridgeCriterionContextSchema),
  effectiveConstraintsByArtifact: z.record(z.string(), z.array(inheritedConstraintSchema)),
  allocationStates: z.record(z.string(), z.enum(["holds", "does_not_hold", "indeterminate"])),
  blockers: z.array(z.object({ code: nonEmpty, artifactIds: z.array(artifactId), message: nonEmpty }).strict()),
  completeness: z.enum(["complete_recorded_forest", "blocked"]),
  boundaries: z.array(nonEmpty),
  contextHash: z.string().regex(/^isa-hierarchy-context-v1:[a-f0-9]{64}$/)
}).strict().superRefine((context, refinement) => {
  const { contextHash, ...core } = context;
  const expected = domainSeparatedHash("omnplanning:isa:hierarchy-context:v1\0", "isa-hierarchy-context-v1:", core);
  if (contextHash !== expected) refinement.addIssue({ code: "custom", path: ["contextHash"], message: "hierarchy context hash does not match its body" });
});

export const hierarchyWorkspaceArchiveSchema = z.object({
  memberships: z.array(z.object({
    membership: hierarchyMembershipSchema,
    approvedAt: isoDateTime,
    retiredAt: isoDateTime.nullable()
  }).strict()),
  contexts: z.array(z.object({ context: hierarchyEvaluationContextSchema, createdAt: isoDateTime }).strict())
}).strict();

export type HierarchyWorkspaceArchive = z.infer<typeof hierarchyWorkspaceArchiveSchema>;

function sorted<T>(values: T[], key: (value: T) => string): T[] {
  return [...values].sort((left, right) => key(left).localeCompare(key(right)));
}

/** Freeze and validate one hierarchy forest without introducing reciprocal semantic-root references. */
export function buildHierarchyEvaluationContext(raw: {
  artifacts: unknown[];
  memberships: unknown[];
  bridgeCriteria?: unknown[];
  childCriterionStates?: Record<string, "holds" | "does_not_hold" | "indeterminate" | "stale" | "disputed" | "not_evaluated">;
  declaredConstraintConflicts?: Array<{ leftConstraintRevisionId: string; rightConstraintRevisionId: string; rationale: string }>;
}): HierarchyEvaluationContext {
  const artifacts = raw.artifacts.map((item) => hierarchyArtifactPinSchema.parse(item));
  const memberships = raw.memberships.map((item) => hierarchyMembershipSchema.parse(item));
  const bridges = (raw.bridgeCriteria ?? []).map((item) => bridgeCriterionContextSchema.parse(item));
  const artifactMap = new Map(artifacts.map((item) => [item.artifactId, item]));
  const blockers: HierarchyEvaluationContext["blockers"] = [];
  const parentOf = new Map<string, HierarchyMembership>();
  for (const membership of memberships) {
    const prior = parentOf.get(membership.childArtifactId);
    if (prior) blockers.push({ code: "multiple_primary_parents", artifactIds: [prior.ownerParentArtifactId, membership.ownerParentArtifactId, membership.childArtifactId].sort(), message: "A child has more than one recorded primary parent." });
    else parentOf.set(membership.childArtifactId, membership);
    const parent = artifactMap.get(membership.ownerParentArtifactId);
    const child = artifactMap.get(membership.childArtifactId);
    if (!parent || !child) blockers.push({ code: "missing_hierarchy_artifact", artifactIds: [membership.ownerParentArtifactId, membership.childArtifactId], message: "A hierarchy membership references an artifact absent from this evaluation context." });
    else if (parent.semanticRootHash !== membership.parentSemanticRootHash || child.semanticRootHash !== membership.childSemanticRootHash) blockers.push({ code: "stale_hierarchy_revision_pin", artifactIds: [parent.artifactId, child.artifactId], message: "A membership does not bind the exact approved parent and child semantic roots." });
  }
  for (const start of artifactMap.keys()) {
    const seen = new Set<string>();
    let cursor = start;
    while (parentOf.has(cursor)) {
      if (seen.has(cursor)) { blockers.push({ code: "hierarchy_cycle", artifactIds: sorted([...seen], (id) => id), message: "Primary-parent memberships contain a cycle." }); break; }
      seen.add(cursor);
      cursor = parentOf.get(cursor)!.ownerParentArtifactId;
    }
  }
  const effectiveConstraintsByArtifact: HierarchyEvaluationContext["effectiveConstraintsByArtifact"] = {};
  for (const artifact of artifacts) {
    const inherited: z.infer<typeof inheritedConstraintSchema>[] = [];
    let cursor = artifact.artifactId;
    const visited = new Set<string>();
    while (parentOf.has(cursor) && !visited.has(cursor)) {
      visited.add(cursor);
      const membership = parentOf.get(cursor)!;
      inherited.push(...membership.inheritedConstraints);
      cursor = membership.ownerParentArtifactId;
    }
    const byId = new Map<string, z.infer<typeof inheritedConstraintSchema>>();
    for (const constraint of inherited) {
      const prior = byId.get(constraint.constraintId);
      if (prior && prior.constraintRevisionId !== constraint.constraintRevisionId) blockers.push({ code: "conflicting_inherited_constraint_revision", artifactIds: [artifact.artifactId, prior.originArtifactId, constraint.originArtifactId].sort(), message: `Constraint ${constraint.constraintId} reaches the child through conflicting revisions.` });
      else byId.set(constraint.constraintId, constraint);
    }
    effectiveConstraintsByArtifact[artifact.artifactId] = sorted([...byId.values()], (item) => `${item.originArtifactId}:${item.constraintId}:${item.constraintRevisionId}`);
  }
  for (const conflict of raw.declaredConstraintConflicts ?? []) {
    const participants = memberships.flatMap((item) => item.inheritedConstraints).filter((item) => [conflict.leftConstraintRevisionId, conflict.rightConstraintRevisionId].includes(item.constraintRevisionId));
    if (participants.length === 2) blockers.push({ code: "declared_inherited_constraint_conflict", artifactIds: sorted(participants.map((item) => item.originArtifactId), (id) => id), message: conflict.rationale });
  }
  for (const bridge of bridges) {
    const owner = artifactMap.get(bridge.ownerArtifactId);
    if (!owner || owner.semanticRootHash !== bridge.ownerSemanticRootHash) blockers.push({ code: "stale_bridge_owner", artifactIds: [bridge.ownerArtifactId], message: "Bridge criterion owner is absent or stale." });
    for (const participant of bridge.participantRevisions) if (artifactMap.get(participant.artifactId)?.semanticRootHash !== participant.semanticRootHash) blockers.push({ code: "stale_bridge_participant", artifactIds: [participant.artifactId], message: "Bridge criterion references a stale participant revision." });
  }
  const states = raw.childCriterionStates ?? {};
  const allocationStates: HierarchyEvaluationContext["allocationStates"] = {};
  for (const membership of memberships) {
    const values = membership.allocation.childCriterionIds.map((id) => states[id] ?? "not_evaluated");
    const holds = values.filter((state) => state === "holds").length;
    const falseCount = values.filter((state) => state === "does_not_hold").length;
    const required = membership.allocation.mode === "all" ? values.length : membership.allocation.mode === "any" ? 1 : membership.allocation.threshold!;
    allocationStates[membership.allocation.parentCriterionId] = holds >= required ? "holds" : values.length - falseCount < required ? "does_not_hold" : "indeterminate";
  }
  for (const bridge of bridges) if (bridge.state !== "holds") {
    for (const membership of memberships.filter((item) => item.ownerParentArtifactId === bridge.ownerArtifactId)) allocationStates[membership.allocation.parentCriterionId] = "indeterminate";
  }
  const core = {
    contractVersion: "1.0" as const,
    artifacts: sorted(artifacts, (item) => item.artifactId),
    memberships: sorted(memberships, (item) => item.membershipId),
    bridgeCriteria: sorted(bridges, (item) => item.bridgeCriterionId),
    effectiveConstraintsByArtifact,
    allocationStates,
    blockers: sorted(blockers, (item) => `${item.code}:${item.artifactIds.join(":")}:${item.message}`),
    completeness: blockers.length ? "blocked" as const : "complete_recorded_forest" as const,
    boundaries: [
      "This context freezes recorded parent/child revisions and does not rewrite any participant ISA.",
      "Child criterion completion cannot close a parent integration criterion while a required bridge is unresolved.",
      "Inherited constraints retain their owning artifact and revision provenance; conflicts block rather than choose a winner."
    ]
  };
  return { ...core, contextHash: domainSeparatedHash("omnplanning:isa:hierarchy-context:v1\0", "isa-hierarchy-context-v1:", core) };
}

export type LongHorizonHealthProjection = {
  required: Record<"holds" | "does_not_hold" | "unresolved", number>;
  target: Record<"holds" | "does_not_hold" | "unresolved", number>;
  stretch: Record<"holds" | "does_not_hold" | "unresolved", number>;
  protectedAtRiskIds: string[];
  recurringReviewDueIds: string[];
  windows: Array<{ windowId: string; holds: number; doesNotHold: number; unresolved: number }>;
  overallPercentage: null;
  boundary: string;
};

/** Project long-horizon health without collapsing values, recurrence, or protected conditions into task count. */
export function projectLongHorizonHealth(raw: Array<{
  criterionId: string;
  tier: "required" | "target" | "stretch";
  role: "outcome" | "guardrail" | "anti" | "authority" | "process_integrity" | "epistemic" | "antecedent" | "model_quality";
  state: "holds" | "does_not_hold" | "indeterminate" | "stale" | "disputed" | "not_evaluated";
  windowId?: string;
  reviewDue?: boolean;
}>): LongHorizonHealthProjection {
  const counters = () => ({ holds: 0, does_not_hold: 0, unresolved: 0 });
  const tiers = { required: counters(), target: counters(), stretch: counters() };
  const windows = new Map<string, { windowId: string; holds: number; doesNotHold: number; unresolved: number }>();
  for (const item of raw) {
    const bucket = item.state === "holds" ? "holds" : item.state === "does_not_hold" ? "does_not_hold" : "unresolved";
    tiers[item.tier][bucket] += 1;
    if (item.windowId) {
      const window = windows.get(item.windowId) ?? { windowId: item.windowId, holds: 0, doesNotHold: 0, unresolved: 0 };
      if (item.state === "holds") window.holds += 1; else if (item.state === "does_not_hold") window.doesNotHold += 1; else window.unresolved += 1;
      windows.set(item.windowId, window);
    }
  }
  return {
    ...tiers,
    protectedAtRiskIds: raw.filter((item) => ["guardrail", "anti", "authority"].includes(item.role) && item.state !== "holds").map((item) => item.criterionId).sort(),
    recurringReviewDueIds: raw.filter((item) => item.reviewDue).map((item) => item.criterionId).sort(),
    windows: sorted([...windows.values()], (item) => item.windowId),
    overallPercentage: null,
    boundary: "Health is separated by obligation tier, protected condition, and recurrence window; it is not task completion or one life-progress percentage."
  };
}
