import { z } from "zod";
import { analysisPurposeSliceHash, analysisReceiptHash } from "./canonical.js";
import { idealStateBundleSchema, type IdealStateBundle } from "./domain.js";
import {
  analysisPurposeSliceSchema,
  analysisReceiptSchema,
  type AnalysisPurposeSlice,
  type AnalysisReceipt
} from "./interoperability.js";

const isoDateTime = z.string().datetime({ offset: true });

export const analysisReceiptRecordSchema = z.object({
  receiptHash: z.string().regex(/^ar-v1:[a-f0-9]{64}$/),
  purpose: analysisPurposeSliceSchema,
  receipt: analysisReceiptSchema,
  ingestedAt: isoDateTime
}).strict();

export type AnalysisReceiptRecord = z.infer<typeof analysisReceiptRecordSchema>;

function sameStrings(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

/** Verify that a returned receipt binds one exact approved ISA projection and disclosure. */
export function validateAnalysisReceiptIngestion(input: {
  bundle: IdealStateBundle;
  purpose: AnalysisPurposeSlice;
  receipt: AnalysisReceipt;
  receiptHash: string;
  ingestedAt: string;
}): AnalysisReceiptRecord {
  const bundle = idealStateBundleSchema.parse(input.bundle);
  const record = analysisReceiptRecordSchema.parse({
    purpose: input.purpose,
    receipt: input.receipt,
    receiptHash: input.receiptHash,
    ingestedAt: input.ingestedAt
  });
  const { purpose, receipt } = record;
  const exactPurposeHash = analysisPurposeSliceHash(purpose);
  if (record.receiptHash !== analysisReceiptHash(receipt)) {
    throw new TypeError("analysis receipt hash does not bind the exact stored receipt");
  }
  if (receipt.purpose.sliceId !== purpose.sliceId || receipt.purpose.sliceHash !== exactPurposeHash) {
    throw new TypeError("analysis receipt does not bind the exact purpose slice");
  }
  if (
    purpose.source.artifactId !== bundle.artifact.id
    || purpose.source.artifactVersion !== bundle.artifact.version
    || purpose.source.artifactRevisionId !== bundle.artifact.revisionId
    || purpose.source.semanticRootHash !== bundle.artifact.semanticRootHash
  ) {
    throw new TypeError("analysis purpose does not bind the supplied approved ISA revision");
  }
  if (
    receipt.purpose.sourceArtifactId !== bundle.artifact.id
    || receipt.purpose.sourceArtifactVersion !== bundle.artifact.version
    || receipt.purpose.sourceSemanticRootHash !== bundle.artifact.semanticRootHash
  ) {
    throw new TypeError("analysis receipt does not bind the supplied approved ISA revision");
  }
  for (const link of purpose.purpose.criterionLinks) {
    const criterion = bundle.criteria.find((candidate) => candidate.entityId === link.criterionId);
    if (!criterion || criterion.revisionId !== link.criterionRevisionId) {
      throw new TypeError(`analysis purpose criterion revision is absent from the approved ISA: ${link.criterionId}`);
    }
  }
  if (
    receipt.analysisKind !== purpose.purpose.analysisKind
    || receipt.method.capabilityId !== purpose.requestedContract.capabilityId
    || receipt.method.querySemantics !== purpose.requestedContract.querySemantics
    || receipt.request.contractVersion !== purpose.requestedContract.contractVersion
  ) {
    throw new TypeError("analysis receipt changed the reviewed operation contract");
  }
  if (Date.parse(receipt.informationCutoff) !== Date.parse(purpose.informationCutoff)) {
    throw new TypeError("analysis receipt changed the reviewed information cutoff");
  }
  if (Date.parse(receipt.startedAt) < Date.parse(purpose.createdAt) || Date.parse(receipt.finishedAt) > Date.parse(purpose.expiresAt)) {
    throw new TypeError("analysis execution falls outside the purpose slice validity window");
  }
  if (Date.parse(record.ingestedAt) < Date.parse(receipt.finishedAt)) {
    throw new TypeError("analysis receipt cannot be ingested before execution finished");
  }
  const disclosure = purpose.disclosureManifest;
  if (
    !sameStrings(receipt.request.disclosedFields, disclosure.fieldsDisclosed)
    || !sameStrings(receipt.request.redactedFields, disclosure.fieldsRedacted)
    || !sameStrings(receipt.request.omittedFields, disclosure.fieldsOmitted)
  ) {
    throw new TypeError("analysis receipt disclosure does not match the reviewed manifest");
  }
  if (
    receipt.request.prohibitedUseChecks.length !== purpose.prohibitedUses.length
    || receipt.request.prohibitedUseChecks.some((check, index) =>
      check.use !== purpose.prohibitedUses[index] || check.status !== "passed"
    )
  ) {
    throw new TypeError("analysis receipt did not pass every reviewed prohibited-use check");
  }
  const requiredMachineClaims = ["recipient", "capability", "expiry", "contract_version", "analysis_kind", "query_semantics"];
  if (requiredMachineClaims.some((claim) => !receipt.request.machineValidatedPurposeClaims.includes(claim))) {
    throw new TypeError("analysis receipt omits a required machine-validated purpose claim");
  }
  const allHumanAttested = purpose.purpose.criterionLinks.every((link) => link.authority.humanAttested);
  if (allHumanAttested !== receipt.validation.humanRelevanceAttested) {
    throw new TypeError("analysis receipt changed the human relevance attestation state");
  }
  if (!receipt.validation.structurallyRelevant) {
    throw new TypeError("structurally irrelevant analysis output cannot enter the receipt ledger");
  }
  if (receipt.forecastLifecycle.criterionEvaluationCreated) {
    throw new TypeError("analysis receipt must not create a criterion evaluation");
  }
  if (receipt.analysisKind === "forecast" && receipt.outputs.resultRole !== "analytical_context") {
    throw new TypeError("forecast receipts must remain analytical context");
  }
  if (receipt.analysisKind === "evaluation" && receipt.outputs.resultRole !== "model_quality_evidence") {
    throw new TypeError("model evaluation receipts must remain model-quality evidence");
  }
  return record;
}
