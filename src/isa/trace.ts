import { z } from "zod";
import { actorSourceSchema } from "../domain/schema.js";
import { traceRelationSchema } from "./domain.js";

const nonEmpty = z.string().trim().min(1);
const isoDateTime = z.string().datetime({ offset: true });
const sha = z.string().regex(/^(?:isa-component-v1|sha256):[a-f0-9]{64}$/);

/** Kinds that may participate in the operational intent-to-pursuit graph. */
export const operationalTraceNodeKindSchema = z.enum([
  "principal_statement", "intent_facet", "principle", "constraint", "criterion", "fog",
  "project", "route", "task", "decision", "risk", "stop_loss", "monitor", "evidence",
  "forecast", "evaluation", "measurement", "assumption", "dependency", "operating_guide",
  "analysis", "external_record"
]);

/** One endpoint pinned to the exact revision whose meaning was linked. */
export const operationalTraceEndpointSchema = z.object({
  id: nonEmpty,
  kind: operationalTraceNodeKindSchema,
  revisionHash: sha
}).strict();

/** Append-only operational link between approved intent and planning or observation records. */
export const operationalTraceInputSchema = z.object({
  id: z.string().uuid(),
  artifactId: z.string().regex(/^isa_[0-9a-f-]{36}$/),
  expectedArtifactVersion: z.number().int().positive(),
  expectedManifestRevisionId: z.string().regex(/^isar_[0-9a-f-]{36}$/),
  expectedSemanticRootHash: z.string().regex(/^isa-sem-v1:[a-f0-9]{64}$/),
  source: operationalTraceEndpointSchema,
  target: operationalTraceEndpointSchema,
  relation: traceRelationSchema,
  rationale: nonEmpty.optional(),
  lifecycle: z.enum(["proposed", "review_needed", "approved", "retired"]),
  authoringSource: z.enum(["human", "assistant", "deterministic_derivation", "import"]),
  validFrom: isoDateTime,
  validUntil: isoDateTime.optional(),
  actorSource: actorSourceSchema,
  createdAt: isoDateTime
}).strict().superRefine((edge, context) => {
  if (edge.source.id === edge.target.id) context.addIssue({ code: "custom", path: ["target", "id"], message: "operational trace edges cannot be self-referential" });
  if (edge.validUntil && edge.validUntil <= edge.validFrom) context.addIssue({ code: "custom", path: ["validUntil"], message: "validUntil must be after validFrom" });
  if (["informs_decision", "protects_criterion", "causal_hypothesis_for_criterion"].includes(edge.relation) && !edge.rationale) {
    context.addIssue({ code: "custom", path: ["rationale"], message: `${edge.relation} requires rationale` });
  }
});

export type OperationalTraceInput = z.infer<typeof operationalTraceInputSchema>;
export type OperationalTraceRecord = OperationalTraceInput & { sequence: number; edgeHash: string };

/** Explicit resource limit for graph traversal; exhaustion is a successful partial receipt, never silence. */
export const traceTraversalRequestSchema = z.object({
  artifactId: z.string().regex(/^isa_[0-9a-f-]{36}$/),
  startIds: z.array(nonEmpty).min(1).max(250),
  direction: z.enum(["forward", "reverse", "both"]),
  relations: z.array(traceRelationSchema).max(30).default([]),
  maxNodes: z.number().int().min(1).max(50_000).default(250),
  maxEdges: z.number().int().min(1).max(500_000).default(1_000),
  maxDepth: z.number().int().min(0).max(100).default(8),
  cutoffSequence: z.number().int().nonnegative().optional(),
  asOf: isoDateTime.optional(),
  approvedOnly: z.boolean().default(true)
}).strict();

export type TraceTraversalRequest = z.infer<typeof traceTraversalRequestSchema>;

/** Auditable result of one bounded traversal over the recorded graph. */
export type TraceTraversalReceipt = {
  artifactId: string;
  direction: TraceTraversalRequest["direction"];
  completeness: "complete_recorded_graph" | "bounded_partial";
  cutoffSequence: number;
  visitedNodeIds: string[];
  edges: OperationalTraceRecord[];
  frontierNodeIds: string[];
  budget: { maxNodes: number; maxEdges: number; maxDepth: number; usedNodes: number; usedEdges: number; reachedDepth: number };
  boundaries: string[];
  receiptHash: string;
};

/** Coverage result keeps action tracing separate from outcome satisfaction. */
export type ISAPursuitCoverage = {
  artifactId: string;
  artifactVersion: number;
  tracedWorkIds: string[];
  untracedWorkIds: string[];
  pursuedCriterionIds: string[];
  uncoveredRequiredCriterionIds: string[];
  warnings: string[];
};
