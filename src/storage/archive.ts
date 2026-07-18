import { z } from "zod";
import { planningWorldSchema } from "../domain/schema.js";
import { hashJson } from "../domain/validation.js";
import { evidenceProposalSchema } from "../evidence/review.js";
import { notificationSchema } from "../notifications/outbox.js";

const nonEmpty = z.string().trim().min(1);
const isoDate = z.string().datetime({ offset: true });
const actorSource = z.record(z.string(), z.unknown());

export const archivedLedgerEntrySchema = z.object({
  sourceSequence: z.number().int().positive(),
  id: nonEmpty,
  eventType: nonEmpty,
  eventVersion: z.number().int().positive(),
  actorSource,
  payload: z.record(z.string(), z.unknown()),
  payloadHash: nonEmpty,
  createdAt: isoDate
});

export const archivedVersionSchema = z.object({
  id: nonEmpty,
  parentVersionId: nonEmpty.optional(),
  trigger: nonEmpty,
  snapshot: planningWorldSchema,
  snapshotHash: nonEmpty,
  ledgerSequence: z.number().int().nonnegative(),
  ledgerHash: nonEmpty,
  changeSummary: nonEmpty,
  tags: z.array(nonEmpty),
  createdAt: isoDate,
  actorSource
});

export const archivedInterviewSchema = z.object({
  id: nonEmpty,
  caseId: nonEmpty,
  mode: nonEmpty,
  status: nonEmpty,
  state: z.record(z.string(), z.unknown()),
  createdAt: isoDate,
  updatedAt: isoDate
});

export const archivedAssistantProposalSchema = z.object({
  id: nonEmpty,
  caseId: nonEmpty,
  purpose: nonEmpty,
  status: nonEmpty,
  proposal: z.record(z.string(), z.unknown()),
  createdAt: isoDate,
  updatedAt: isoDate
});

const caseArchiveBodySchema = z.object({
  contractVersion: z.literal("1.0"),
  schemaVersion: z.number().int().positive(),
  exportedAt: isoDate,
  caseId: nonEmpty,
  world: planningWorldSchema,
  ledger: z.array(archivedLedgerEntrySchema),
  versions: z.array(archivedVersionSchema),
  interviews: z.array(archivedInterviewSchema),
  evidenceProposals: z.array(evidenceProposalSchema),
  notifications: z.array(notificationSchema),
  assistantProposals: z.array(archivedAssistantProposalSchema)
});

export const caseArchiveSchema = caseArchiveBodySchema.extend({ archiveHash: nonEmpty }).superRefine((archive, context) => {
  const { archiveHash, ...body } = archive;
  if (hashJson(body) !== archiveHash) {
    context.addIssue({ code: "custom", path: ["archiveHash"], message: "case archive hash does not match its contents" });
  }
  if (archive.caseId !== archive.world.case.id) {
    context.addIssue({ code: "custom", path: ["caseId"], message: "archive and world case IDs differ" });
  }
  for (const [index, entry] of archive.ledger.entries()) {
    if (hashJson(entry.payload) !== entry.payloadHash) {
      context.addIssue({ code: "custom", path: ["ledger", index, "payloadHash"], message: "ledger payload hash mismatch" });
    }
  }
  for (const [index, version] of archive.versions.entries()) {
    if (version.snapshot.case.id !== archive.caseId) {
      context.addIssue({ code: "custom", path: ["versions", index, "snapshot", "case", "id"], message: "version belongs to another case" });
    }
  }
  for (const [name, records] of [
    ["interviews", archive.interviews],
    ["evidenceProposals", archive.evidenceProposals],
    ["notifications", archive.notifications],
    ["assistantProposals", archive.assistantProposals]
  ] as const) {
    records.forEach((record, index) => {
      if (record.caseId !== archive.caseId) {
        context.addIssue({ code: "custom", path: [name, index, "caseId"], message: `${name} record belongs to another case` });
      }
    });
  }
});

export type CaseArchive = z.infer<typeof caseArchiveSchema>;
export type CaseArchiveBody = z.infer<typeof caseArchiveBodySchema>;

export function sealCaseArchive(body: CaseArchiveBody): CaseArchive {
  const parsed = caseArchiveBodySchema.parse(body);
  return caseArchiveSchema.parse({ ...parsed, archiveHash: hashJson(parsed) });
}

const workspaceBackupBodySchema = z.object({
  contractVersion: z.literal("1.0"),
  exportedAt: isoDate,
  cases: z.array(caseArchiveSchema)
});

export const workspaceBackupSchema = workspaceBackupBodySchema.extend({ backupHash: nonEmpty }).superRefine((backup, context) => {
  const { backupHash, ...body } = backup;
  if (hashJson(body) !== backupHash) {
    context.addIssue({ code: "custom", path: ["backupHash"], message: "workspace backup hash does not match its contents" });
  }
  const ids = backup.cases.map((archive) => archive.caseId);
  if (new Set(ids).size !== ids.length) {
    context.addIssue({ code: "custom", path: ["cases"], message: "workspace backup contains duplicate case IDs" });
  }
});

export type WorkspaceBackup = z.infer<typeof workspaceBackupSchema>;

export function sealWorkspaceBackup(cases: CaseArchive[], exportedAt = new Date().toISOString()): WorkspaceBackup {
  const body = workspaceBackupBodySchema.parse({ contractVersion: "1.0", exportedAt, cases });
  return workspaceBackupSchema.parse({ ...body, backupHash: hashJson(body) });
}
