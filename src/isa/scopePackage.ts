import { z } from "zod";
import { canonicalJson, domainSeparatedHash } from "./canonical.js";
import { operationalTraceInputSchema } from "./trace.js";
import { isaBaseIdentitySchema } from "./versioning.js";

const nonEmpty = z.string().trim().min(1);
const isoDateTime = z.string().datetime({ offset: true });

/** Minimal, immutable assignment context issued to a person or fresh agent. */
export const isaScopePackageSchema = z.object({
  contractVersion: z.literal("1.0"),
  packageHash: z.string().regex(/^isa-scope-v1:[a-f0-9]{64}$/),
  artifactId: z.string().regex(/^isa_[0-9a-f-]{36}$/),
  base: isaBaseIdentitySchema,
  traceCutoffSequence: z.number().int().nonnegative(),
  criterionIds: z.array(nonEmpty).min(1),
  includedAncestorIds: z.array(nonEmpty),
  constraintIds: z.array(nonEmpty),
  principleIds: z.array(nonEmpty),
  stakeholderIds: z.array(nonEmpty),
  fogIds: z.array(nonEmpty),
  measurementRevisionIds: z.array(nonEmpty),
  assumptionRevisionIds: z.array(nonEmpty),
  traceEdgeIds: z.array(nonEmpty),
  assignment: nonEmpty,
  allowedOperations: z.array(z.enum(["propose_trace", "propose_candidate", "report_finding"])).min(1),
  prohibitedMutations: z.array(nonEmpty).min(1),
  disclosure: z.object({ included: z.array(nonEmpty), omitted: z.array(nonEmpty), sensitivity: z.enum(["public", "internal", "confidential", "restricted"]) }).strict(),
  createdAt: isoDateTime,
  expiresAt: isoDateTime.optional(),
  budget: z.object({ maxTraceEdges: z.number().int().positive(), maxProposalBytes: z.number().int().positive() }).strict()
}).strict();

export type ISAScopePackage = z.infer<typeof isaScopePackageSchema>;

/** Create the content-addressed representation after all package fields are frozen. */
export function sealISAScopePackage(input: Omit<ISAScopePackage, "packageHash">): ISAScopePackage {
  const packageHash = domainSeparatedHash("omnplanning:isa:scope-package:v1\0", "isa-scope-v1:", input);
  return isaScopePackageSchema.parse({ ...input, packageHash });
}

/** Review-only response to a frozen package. It never directly mutates an ISA. */
export const isaScopeProposalSchema = z.object({
  contractVersion: z.literal("1.0"),
  packageHash: z.string().regex(/^isa-scope-v1:[a-f0-9]{64}$/),
  proposalHash: z.string().regex(/^isa-scope-proposal-v1:[a-f0-9]{64}$/),
  proposedTraces: z.array(operationalTraceInputSchema).max(10_000),
  candidateRevisionId: z.string().optional(),
  findings: z.array(nonEmpty).max(1_000),
  createdAt: isoDateTime
}).strict();

export type ISAScopeProposal = z.infer<typeof isaScopeProposalSchema>;

/** Seal a proposal so reconciliation can distinguish transport corruption from semantic conflict. */
export function sealISAScopeProposal(input: Omit<ISAScopeProposal, "proposalHash">): ISAScopeProposal {
  const proposalHash = domainSeparatedHash("omnplanning:isa:scope-proposal:v1\0", "isa-scope-proposal-v1:", input);
  return isaScopeProposalSchema.parse({ ...input, proposalHash });
}

/** Verify the stored hashes of imported package documents. */
export function verifyScopeDocumentHash(value: ISAScopePackage | ISAScopeProposal): boolean {
  if ("assignment" in value) {
    const { packageHash, ...content } = value;
    return packageHash === domainSeparatedHash("omnplanning:isa:scope-package:v1\0", "isa-scope-v1:", content);
  }
  const { proposalHash, ...content } = value;
  return proposalHash === domainSeparatedHash("omnplanning:isa:scope-proposal:v1\0", "isa-scope-proposal-v1:", content)
    && canonicalJson(value).length > 0;
}

export type ISAScopeReconciliationReceipt = {
  packageHash: string;
  proposalHash: string;
  artifactId: string;
  status: "accepted" | "refused_stale" | "refused_conflict" | "refused_expired";
  acceptedTraceIds: string[];
  refusedReasons: string[];
  currentBase: z.infer<typeof isaBaseIdentitySchema> | null;
  createdAt: string;
  receiptHash: string;
};

/** Persisted reconciliation outcome; refusal is a first-class auditable result. */
export const isaScopeReconciliationReceiptSchema = z.object({
  packageHash: z.string().regex(/^isa-scope-v1:[a-f0-9]{64}$/),
  proposalHash: z.string().regex(/^isa-scope-proposal-v1:[a-f0-9]{64}$/),
  artifactId: z.string().regex(/^isa_[0-9a-f-]{36}$/),
  status: z.enum(["accepted", "refused_stale", "refused_conflict", "refused_expired"]),
  acceptedTraceIds: z.array(z.string().uuid()),
  refusedReasons: z.array(nonEmpty),
  currentBase: isaBaseIdentitySchema.nullable(),
  createdAt: isoDateTime,
  receiptHash: z.string().regex(/^isa-scope-receipt-v1:[a-f0-9]{64}$/)
}).strict();
