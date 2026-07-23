import { z } from "zod";
import { planningWorldSchema } from "../domain/schema.js";
import { hashJson } from "../domain/validation.js";
import { evidenceProposalSchema } from "../evidence/review.js";
import { notificationSchema } from "../notifications/outbox.js";
import { planningPortfolioRequestSchema } from "../planning/portfolio.js";
import { isaArchiveSchema, type ISAArchive } from "../isa/archive.js";
import { hierarchyWorkspaceArchiveSchema, type HierarchyWorkspaceArchive } from "../isa/hierarchy.js";
import { isaJobRecordSchema, type ISAJobRecord } from "../isa/jobs.js";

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

export const archivedPortfolioMemberSnapshotSchema = z.object({
  caseId: nonEmpty,
  caseVersionId: nonEmpty.nullable(),
  caseSnapshotHash: nonEmpty
});

export const archivedPortfolioVersionSchema = z.object({
  id: nonEmpty,
  portfolioId: nonEmpty,
  parentVersionId: nonEmpty.nullable(),
  request: planningPortfolioRequestSchema,
  requestHash: nonEmpty,
  analysis: z.record(z.string(), z.unknown()),
  analysisHash: nonEmpty,
  memberSnapshots: z.array(archivedPortfolioMemberSnapshotSchema),
  previewHash: nonEmpty,
  changeSummary: nonEmpty,
  actorSource,
  createdAt: isoDate
});

export const archivedPortfolioLedgerEntrySchema = z.object({
  sourceSequence: z.number().int().positive(),
  id: nonEmpty,
  eventVersion: z.number().int().positive(),
  eventType: nonEmpty,
  actorSource,
  payload: z.record(z.string(), z.unknown()),
  payloadHash: nonEmpty,
  createdAt: isoDate
});

const portfolioArchiveBodySchema = z.object({
  contractVersion: z.literal("1.0"),
  schemaVersion: z.number().int().positive(),
  exportedAt: isoDate,
  portfolioId: nonEmpty,
  status: z.enum(["draft", "approved"]),
  currentVersionId: nonEmpty.nullable(),
  request: planningPortfolioRequestSchema,
  requestHash: nonEmpty,
  memberSnapshots: z.array(archivedPortfolioMemberSnapshotSchema),
  createdAt: isoDate,
  updatedAt: isoDate,
  versions: z.array(archivedPortfolioVersionSchema),
  ledger: z.array(archivedPortfolioLedgerEntrySchema)
});

export const portfolioArchiveSchema = portfolioArchiveBodySchema.extend({ archiveHash: nonEmpty }).superRefine((archive, context) => {
  const { archiveHash, ...body } = archive;
  if (hashJson(body) !== archiveHash) context.addIssue({ code: "custom", path: ["archiveHash"], message: "portfolio archive hash does not match its contents" });
  if (archive.portfolioId !== archive.request.portfolioId) context.addIssue({ code: "custom", path: ["portfolioId"], message: "portfolio archive and request IDs differ" });
  if (hashJson(archive.request) !== archive.requestHash) context.addIssue({ code: "custom", path: ["requestHash"], message: "portfolio request hash mismatch" });
  const requestCaseIds = archive.request.cases.map((member) => member.caseId).sort();
  const snapshotCaseIds = archive.memberSnapshots.map((snapshot) => snapshot.caseId).sort();
  if (hashJson(requestCaseIds) !== hashJson(snapshotCaseIds)) context.addIssue({ code: "custom", path: ["memberSnapshots"], message: "portfolio member snapshots do not exactly cover request cases" });
  const versionIds = new Set(archive.versions.map((version) => version.id));
  if (versionIds.size !== archive.versions.length) context.addIssue({ code: "custom", path: ["versions"], message: "portfolio archive contains duplicate version IDs" });
  if (archive.currentVersionId && !versionIds.has(archive.currentVersionId)) context.addIssue({ code: "custom", path: ["currentVersionId"], message: "current portfolio version is absent from history" });
  if (archive.status === "approved" && !archive.currentVersionId) context.addIssue({ code: "custom", path: ["currentVersionId"], message: "approved portfolio requires a current version" });
  for (const [index, version] of archive.versions.entries()) {
    if (version.portfolioId !== archive.portfolioId || version.request.portfolioId !== archive.portfolioId) context.addIssue({ code: "custom", path: ["versions", index], message: "portfolio version belongs to another portfolio" });
    if (version.parentVersionId && !versionIds.has(version.parentVersionId)) context.addIssue({ code: "custom", path: ["versions", index, "parentVersionId"], message: "portfolio version parent is absent" });
    if (hashJson(version.request) !== version.requestHash) context.addIssue({ code: "custom", path: ["versions", index, "requestHash"], message: "portfolio version request hash mismatch" });
    if (hashJson(version.analysis) !== version.analysisHash) context.addIssue({ code: "custom", path: ["versions", index, "analysisHash"], message: "portfolio version analysis hash mismatch" });
    if (version.analysis.requestHash !== version.requestHash || version.analysis.portfolioId !== archive.portfolioId) context.addIssue({ code: "custom", path: ["versions", index, "analysis"], message: "portfolio version analysis references a different request" });
    if (hashJson({ requestHash: version.requestHash, analysisHash: version.analysisHash, memberSnapshots: version.memberSnapshots }) !== version.previewHash) context.addIssue({ code: "custom", path: ["versions", index, "previewHash"], message: "portfolio version preview hash mismatch" });
  }
  for (const [index, entry] of archive.ledger.entries()) if (hashJson(entry.payload) !== entry.payloadHash) context.addIssue({ code: "custom", path: ["ledger", index, "payloadHash"], message: "portfolio ledger payload hash mismatch" });
});

export type PortfolioArchive = z.infer<typeof portfolioArchiveSchema>;
export type PortfolioArchiveBody = z.infer<typeof portfolioArchiveBodySchema>;

export function sealPortfolioArchive(body: PortfolioArchiveBody): PortfolioArchive {
  const parsed = portfolioArchiveBodySchema.parse(body);
  return portfolioArchiveSchema.parse({ ...parsed, archiveHash: hashJson(parsed) });
}

const workspaceBackupBodySchema = z.object({
  contractVersion: z.enum(["1.0", "1.1", "1.2", "1.3", "1.4"]),
  exportedAt: isoDate,
  cases: z.array(caseArchiveSchema),
  portfolios: z.array(portfolioArchiveSchema).optional(),
  idealStates: z.array(isaArchiveSchema).optional(),
  idealStateHierarchy: hierarchyWorkspaceArchiveSchema.optional(),
  idealStateJobs: z.array(isaJobRecordSchema).optional()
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
  const portfolioIds = (backup.portfolios ?? []).map((archive) => archive.portfolioId);
  if (new Set(portfolioIds).size !== portfolioIds.length) context.addIssue({ code: "custom", path: ["portfolios"], message: "workspace backup contains duplicate portfolio IDs" });
  const caseIds = new Set(ids);
  for (const [portfolioIndex, portfolio] of (backup.portfolios ?? []).entries()) for (const [memberIndex, member] of portfolio.request.cases.entries()) {
    if (!caseIds.has(member.caseId)) context.addIssue({ code: "custom", path: ["portfolios", portfolioIndex, "request", "cases", memberIndex], message: `portfolio member case is absent from workspace backup: ${member.caseId}` });
  }
  const artifactIds = (backup.idealStates ?? []).map((archive) => archive.artifactId);
  if (new Set(artifactIds).size !== artifactIds.length) context.addIssue({ code: "custom", path: ["idealStates"], message: "workspace backup contains duplicate ISA artifact IDs" });
  for (const [index, artifact] of (backup.idealStates ?? []).entries()) {
    if (artifact.scopeType === "case" && !caseIds.has(artifact.scopeId)) {
      context.addIssue({ code: "custom", path: ["idealStates", index, "scopeId"], message: `case-scoped ISA is missing its case archive: ${artifact.scopeId}` });
    }
  }
  const artifactIdSet = new Set(artifactIds);
  for (const [index, record] of (backup.idealStateHierarchy?.memberships ?? []).entries()) {
    if (!artifactIdSet.has(record.membership.ownerParentArtifactId) || !artifactIdSet.has(record.membership.childArtifactId)) {
      context.addIssue({ code: "custom", path: ["idealStateHierarchy", "memberships", index], message: "hierarchy participant is absent from workspace backup" });
    }
  }
});

export type WorkspaceBackup = z.infer<typeof workspaceBackupSchema>;

export function sealWorkspaceBackup(
  cases: CaseArchive[],
  exportedAt = new Date().toISOString(),
  portfolios: PortfolioArchive[] = [],
  idealStates: ISAArchive[] = [],
  idealStateHierarchy: HierarchyWorkspaceArchive = { memberships: [], contexts: [] },
  idealStateJobs: ISAJobRecord[] = []
): WorkspaceBackup {
  const body = workspaceBackupBodySchema.parse({ contractVersion: "1.4", exportedAt, cases, portfolios, idealStates, idealStateHierarchy, idealStateJobs });
  return workspaceBackupSchema.parse({ ...body, backupHash: hashJson(body) });
}
