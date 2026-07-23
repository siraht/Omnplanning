import { z } from "zod";
import { domainSeparatedHash } from "./canonical.js";
import {
  criterionEvaluationRecordSchema,
  currentStateSnapshotSchema,
  gapAssessmentSchema,
  idealStateBundleSchema,
  learningRecordSchema
} from "./domain.js";
import { isaCandidateEnvelopeSchema } from "./versioning.js";
import { isaMigrationReceiptSchema } from "./legacyMigration.js";
import { isaScopePackageSchema, isaScopeReconciliationReceiptSchema } from "./scopePackage.js";
import { operationalTraceInputSchema } from "./trace.js";
import { analysisReceiptRecordSchema } from "./receiptLedger.js";
import { revisionImpactReceiptSchema } from "./revisionImpact.js";

const nonEmpty = z.string().trim().min(1);
const isoDateTime = z.string().datetime({ offset: true });
const actorSource = z.record(z.string(), z.unknown());

export const archivedISAManifestSchema = z.object({
  envelope: isaCandidateEnvelopeSchema,
  status: z.enum(["candidate", "approved", "superseded", "abandoned"]),
  approvedVersion: z.number().int().positive().nullable(),
  bundle: idealStateBundleSchema,
  approvedAt: isoDateTime.nullable(),
  supersededByRevisionId: nonEmpty.nullable(),
  abandonedAt: isoDateTime.nullable()
}).strict();

export const archivedISAEventSchema = z.object({
  ordinal: z.number().int().positive(),
  id: nonEmpty,
  eventVersion: z.number().int().positive(),
  eventType: nonEmpty,
  actorSource,
  payload: z.record(z.string(), z.unknown()),
  payloadHash: nonEmpty,
  createdAt: isoDateTime
}).strict();

const isaArchiveBodySchema = z.object({
  contractVersion: z.literal("1.0"),
  exportedAt: isoDateTime,
  artifactId: nonEmpty,
  scopeType: nonEmpty,
  scopeId: nonEmpty,
  currentApprovedVersion: z.number().int().positive().nullable(),
  currentManifestRevisionId: nonEmpty.nullable(),
  currentSemanticRootHash: nonEmpty.nullable(),
  currentManifestEnvelopeHash: nonEmpty.nullable(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
  manifests: z.array(archivedISAManifestSchema).min(1),
  events: z.array(archivedISAEventSchema),
  currentStateSnapshots: z.array(currentStateSnapshotSchema),
  criterionEvaluations: z.array(criterionEvaluationRecordSchema),
  gapAssessments: z.array(gapAssessmentSchema),
  learningRecords: z.array(learningRecordSchema),
  migrationReceipts: z.array(isaMigrationReceiptSchema),
  operationalTraces: z.array(operationalTraceInputSchema).default([]),
  scopePackages: z.array(isaScopePackageSchema).default([]),
  scopeReconciliationReceipts: z.array(isaScopeReconciliationReceiptSchema).default([]),
  analysisReceipts: z.array(analysisReceiptRecordSchema).default([])
  ,revisionImpactReceipts: z.array(revisionImpactReceiptSchema).default([])
}).strict().superRefine((archive, context) => {
  const revisionIds = new Set(archive.manifests.map((item) => item.envelope.candidateRevisionId));
  if (revisionIds.size !== archive.manifests.length) context.addIssue({ code: "custom", path: ["manifests"], message: "ISA archive contains duplicate manifest revision IDs" });
  for (const [index, manifest] of archive.manifests.entries()) {
    if (manifest.envelope.artifactId !== archive.artifactId || manifest.bundle.artifact.id !== archive.artifactId) {
      context.addIssue({ code: "custom", path: ["manifests", index], message: "manifest belongs to another ISA artifact" });
    }
    if (manifest.envelope.candidateRevisionId !== manifest.bundle.artifact.revisionId) {
      context.addIssue({ code: "custom", path: ["manifests", index, "envelope"], message: "candidate envelope and bundle revision IDs differ" });
    }
    if (manifest.approvedVersion !== null && manifest.approvedVersion !== manifest.bundle.artifact.version) {
      context.addIssue({ code: "custom", path: ["manifests", index, "approvedVersion"], message: "approved version and bundle version differ" });
    }
  }
  if (archive.currentManifestRevisionId && !revisionIds.has(archive.currentManifestRevisionId)) {
    context.addIssue({ code: "custom", path: ["currentManifestRevisionId"], message: "current manifest is absent from archive history" });
  }
  archive.events.forEach((event, index) => {
    if (event.ordinal !== index + 1) context.addIssue({ code: "custom", path: ["events", index, "ordinal"], message: "ISA event ordinals must be contiguous" });
  });
});

export const isaArchiveSchema = isaArchiveBodySchema.extend({
  archiveHash: z.string().regex(/^isa-archive-v1:[a-f0-9]{64}$/)
}).superRefine((archive, context) => {
  const { archiveHash, ...body } = archive;
  const expected = domainSeparatedHash("omnplanning:isa:archive:v1\0", "isa-archive-v1:", body);
  if (archiveHash !== expected) context.addIssue({ code: "custom", path: ["archiveHash"], message: "ISA archive hash does not match its contents" });
});

export type ISAArchive = z.infer<typeof isaArchiveSchema>;
export type ISAArchiveBody = z.infer<typeof isaArchiveBodySchema>;

/** Seal one complete ISA history after structural and referential archive validation. */
export function sealISAArchive(input: ISAArchiveBody): ISAArchive {
  const body = isaArchiveBodySchema.parse(input);
  const archiveHash = domainSeparatedHash("omnplanning:isa:archive:v1\0", "isa-archive-v1:", body);
  return isaArchiveSchema.parse({ ...body, archiveHash });
}
