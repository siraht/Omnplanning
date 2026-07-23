import { z } from "zod";
import { diffIdealStateBundles } from "./artifact.js";
import { domainSeparatedHash } from "./canonical.js";
import {
  criterionEvaluationRecordSchema,
  gapAssessmentSchema,
  idealStateBundleSchema,
  type IdealStateBundle
} from "./domain.js";
import { analysisReceiptRecordSchema } from "./receiptLedger.js";
import { operationalTraceInputSchema } from "./trace.js";

const nonEmpty = z.string().trim().min(1);

export const revisionImpactRequestSchema = z.object({
  base: idealStateBundleSchema,
  candidate: idealStateBundleSchema,
  criterionEvaluations: z.array(criterionEvaluationRecordSchema).default([]),
  gapAssessments: z.array(gapAssessmentSchema).default([]),
  analysisReceipts: z.array(analysisReceiptRecordSchema).default([]),
  operationalTraces: z.array(operationalTraceInputSchema).default([]),
  dependencyCoverage: z.enum(["complete_recorded_graph", "bounded_partial", "unknown"]),
  cutoffSequence: z.number().int().nonnegative(),
  frontierNodeIds: z.array(nonEmpty).default([]),
  budget: z.object({ maxNodes: z.number().int().positive(), maxEdges: z.number().int().positive() }).strict()
}).strict();

export type RevisionImpactReceipt = {
  contractVersion: "1.0";
  artifactId: string;
  baseVersion: number;
  candidateVersion: number;
  baseSemanticRootHash: string;
  candidateSemanticRootHash: string;
  changes: {
    fromSemanticRootHash: string;
    toSemanticRootHash: string;
    semanticallyEqual: boolean;
    addedEntityIds: string[];
    removedEntityIds: string[];
    changedEntityIds: string[];
    unchangedEntityIds: string[];
  };
  completeness: "complete_recorded_graph" | "bounded_partial" | "unknown";
  cutoffSequence: number;
  affected: {
    criterionEvaluationIds: string[];
    gapAssessmentIds: string[];
    analysisReceiptHashes: string[];
    planningRecordIds: string[];
    forecastRecordIds: string[];
    traceEdgeIds: string[];
  };
  unaffectedProven: {
    criterionEvaluationIds: string[];
    analysisReceiptHashes: string[];
  };
  conservativeStaleness: {
    required: boolean;
    broadenedRecordIds: string[];
    frontierNodeIds: string[];
    reason?: string;
  };
  boundaries: string[];
  budget: { maxNodes: number; maxEdges: number; examinedEdges: number };
  receiptHash: string;
};

const revisionImpactReceiptBodySchema = z.object({
  contractVersion: z.literal("1.0"), artifactId: nonEmpty, baseVersion: z.number().int().positive(), candidateVersion: z.number().int().positive(),
  baseSemanticRootHash: nonEmpty, candidateSemanticRootHash: nonEmpty,
  changes: z.object({ fromSemanticRootHash: nonEmpty, toSemanticRootHash: nonEmpty, semanticallyEqual: z.boolean(), addedEntityIds: z.array(nonEmpty), removedEntityIds: z.array(nonEmpty), changedEntityIds: z.array(nonEmpty), unchangedEntityIds: z.array(nonEmpty) }).strict(),
  completeness: z.enum(["complete_recorded_graph", "bounded_partial", "unknown"]), cutoffSequence: z.number().int().nonnegative(),
  affected: z.object({ criterionEvaluationIds: z.array(nonEmpty), gapAssessmentIds: z.array(nonEmpty), analysisReceiptHashes: z.array(nonEmpty), planningRecordIds: z.array(nonEmpty), forecastRecordIds: z.array(nonEmpty), traceEdgeIds: z.array(nonEmpty) }).strict(),
  unaffectedProven: z.object({ criterionEvaluationIds: z.array(nonEmpty), analysisReceiptHashes: z.array(nonEmpty) }).strict(),
  conservativeStaleness: z.object({ required: z.boolean(), broadenedRecordIds: z.array(nonEmpty), frontierNodeIds: z.array(nonEmpty), reason: nonEmpty.optional() }).strict(),
  boundaries: z.array(nonEmpty),
  budget: z.object({ maxNodes: z.number().int().positive(), maxEdges: z.number().int().positive(), examinedEdges: z.number().int().nonnegative() }).strict()
}).strict();

/** Validate both the structure and domain-separated hash of an immutable impact receipt. */
export const revisionImpactReceiptSchema = revisionImpactReceiptBodySchema.extend({
  receiptHash: z.string().regex(/^isa-impact-receipt-v1:[a-f0-9]{64}$/)
}).superRefine((receipt, context) => {
  const { receiptHash, ...core } = receipt;
  const expected = domainSeparatedHash("omnplanning:isa:revision-impact:v1\0", "isa-impact-receipt-v1:", core);
  if (receiptHash !== expected) context.addIssue({ code: "custom", path: ["receiptHash"], message: "revision impact receipt hash does not match its body" });
});

function revisions(bundle: IdealStateBundle) {
  return [
    ...bundle.principalStatements, ...bundle.intentFacets, bundle.problem, bundle.vision, bundle.goal,
    ...bundle.stakeholders, ...bundle.stakeholderTensions, ...bundle.principles, ...bundle.constraints,
    ...bundle.outOfScope, ...bundle.assumptions, ...bundle.measurementDefinitions, ...bundle.criteria,
    ...bundle.verificationPolicies, ...bundle.fog, ...bundle.normativeTraceEdges
  ];
}

function sorted(values: Iterable<string>): string[] {
  return [...new Set(values)].sort();
}

/** Compute a sound downstream impact receipt over one explicitly frozen recorded dependency graph. */
export function computeRevisionImpact(raw: z.input<typeof revisionImpactRequestSchema>): RevisionImpactReceipt {
  const input = revisionImpactRequestSchema.parse(raw);
  if (input.base.artifact.id !== input.candidate.artifact.id) throw new TypeError("revision impact requires one stable artifact lineage");
  if (input.candidate.artifact.version !== input.base.artifact.version + 1) throw new TypeError("revision impact candidate must immediately follow its base version");
  const changes = diffIdealStateBundles(input.base, input.candidate);
  const changedIds = new Set([...changes.changedEntityIds, ...changes.removedEntityIds]);
  const oldRevisionToEntity = new Map(revisions(input.base).map((item) => [item.revisionId, item.entityId]));
  const touchedEdges = input.operationalTraces.filter((edge) => changedIds.has(edge.source.id) || changedIds.has(edge.target.id));
  const connected = new Set(touchedEdges.flatMap((edge) => [edge.source.id, edge.target.id]));
  const affectedEvaluations = input.criterionEvaluations.filter((evaluation) =>
    changedIds.has(evaluation.criterionId)
    || evaluation.assumptionRevisionIds.some((id) => changedIds.has(oldRevisionToEntity.get(id) ?? ""))
    || evaluation.measurementDefinitionRevisionIds.some((id) => changedIds.has(oldRevisionToEntity.get(id) ?? ""))
  );
  const affectedReceipts = input.analysisReceipts.filter((record) =>
    record.purpose.purpose.criterionLinks.some((link) => changedIds.has(link.criterionId))
    || record.purpose.purpose.measurements.some((measurement) => changedIds.has(measurement.measurementDefinitionId))
  );
  const planningKinds = new Set(["project", "route", "task", "decision", "risk", "stop_loss", "monitor", "dependency", "operating_guide", "analysis"]);
  const planningRecordIds = touchedEdges.flatMap((edge) => [edge.source, edge.target]).filter((node) => planningKinds.has(node.kind)).map((node) => node.id);
  const forecastRecordIds = touchedEdges.flatMap((edge) => [edge.source, edge.target]).filter((node) => node.kind === "forecast").map((node) => node.id);
  const incomplete = input.dependencyCoverage !== "complete_recorded_graph";
  const allPotential = [
    ...input.criterionEvaluations.map((item) => item.id),
    ...input.gapAssessments.map((item) => item.id),
    ...input.analysisReceipts.map((item) => item.receiptHash)
  ];
  const directlyAffected = new Set([
    ...affectedEvaluations.map((item) => item.id),
    ...affectedReceipts.map((item) => item.receiptHash)
  ]);
  const broadened = incomplete ? allPotential.filter((id) => !directlyAffected.has(id)) : [];
  const core = {
    contractVersion: "1.0" as const,
    artifactId: input.base.artifact.id,
    baseVersion: input.base.artifact.version,
    candidateVersion: input.candidate.artifact.version,
    baseSemanticRootHash: input.base.artifact.semanticRootHash,
    candidateSemanticRootHash: input.candidate.artifact.semanticRootHash,
    changes,
    completeness: input.dependencyCoverage,
    cutoffSequence: input.cutoffSequence,
    affected: {
      criterionEvaluationIds: sorted(affectedEvaluations.map((item) => item.id)),
      gapAssessmentIds: changes.addedEntityIds.length || changedIds.size ? sorted(input.gapAssessments.map((item) => item.id)) : [],
      analysisReceiptHashes: sorted(affectedReceipts.map((item) => item.receiptHash)),
      planningRecordIds: sorted(planningRecordIds),
      forecastRecordIds: sorted(forecastRecordIds),
      traceEdgeIds: sorted(touchedEdges.map((edge) => edge.id))
    },
    unaffectedProven: {
      criterionEvaluationIds: incomplete ? [] : sorted(input.criterionEvaluations.filter((item) => !affectedEvaluations.includes(item)).map((item) => item.id)),
      analysisReceiptHashes: incomplete ? [] : sorted(input.analysisReceipts.filter((item) => !affectedReceipts.includes(item)).map((item) => item.receiptHash))
    },
    conservativeStaleness: {
      required: incomplete,
      broadenedRecordIds: sorted(broadened),
      frontierNodeIds: sorted(input.frontierNodeIds),
      ...(incomplete ? { reason: "Dependency coverage is incomplete or unknown, so every unproven downstream record is conservatively stale." } : {})
    },
    boundaries: [
      "Completeness applies only to the frozen recorded dependency graph; it is not knowledge of every real-world consequence.",
      "Historical evaluations, forecasts, scores, and gaps remain immutable; impact changes current applicability, never their recorded contents.",
      "An unrelated record is proven unaffected only when recorded-graph traversal is complete."
    ],
    budget: { ...input.budget, examinedEdges: input.operationalTraces.length }
  };
  return { ...core, receiptHash: domainSeparatedHash("omnplanning:isa:revision-impact:v1\0", "isa-impact-receipt-v1:", core) };
}
