import { z } from "zod";
import { domainSeparatedHash } from "./canonical.js";

const nonEmpty = z.string().trim().min(1);
const isoDateTime = z.string().datetime({ offset: true });
const prefixedHash = (prefix: string) => z.string().regex(new RegExp(`^${prefix}:[a-f0-9]{64}$`));

export const isaBaseIdentitySchema = z.object({
  version: z.number().int().positive(),
  revisionId: nonEmpty,
  semanticRootHash: prefixedHash("isa-sem-v1"),
  manifestEnvelopeHash: prefixedHash("isa-env-v1")
}).strict();

export const isaCandidateEnvelopeSchema = z.object({
  candidateRevisionId: nonEmpty,
  artifactId: nonEmpty,
  base: isaBaseIdentitySchema.nullable(),
  candidateSemanticRootHash: prefixedHash("isa-sem-v1"),
  candidateManifestEnvelopeHash: prefixedHash("isa-env-v1"),
  impactPreviewHash: prefixedHash("isa-impact-v1"),
  creator: z.record(z.string(), z.unknown()),
  createdAt: isoDateTime,
  expiresAt: isoDateTime.optional()
}).strict();

export type ISABaseIdentity = z.infer<typeof isaBaseIdentitySchema>;
export type ISACandidateEnvelope = z.infer<typeof isaCandidateEnvelopeSchema>;

/** Bind one human approval to the exact base, candidate, impact preview, disclosure, and expiry. */
export function isaCandidateApprovalHash(
  envelope: ISACandidateEnvelope,
  disclosureSummary: Record<string, unknown> = { profile: "local-full", omitted: [] }
): string {
  return domainSeparatedHash("omnplanning:isa:candidate-approval:v1\0", "isa-approval-v1:", {
    envelope: isaCandidateEnvelopeSchema.parse(envelope),
    disclosureSummary
  });
}

export type ISAThreeWayReconciliation = {
  base: ISABaseIdentity | null;
  current: ISABaseIdentity | null;
  candidateRevisionId: string;
  candidateChanges: {
    addedEntityIds: string[];
    removedEntityIds: string[];
    changedEntityIds: string[];
  };
  currentChanges: {
    addedEntityIds: string[];
    removedEntityIds: string[];
    changedEntityIds: string[];
  };
  conflictingEntityIds: string[];
  requiresExplicitRebase: true;
};
