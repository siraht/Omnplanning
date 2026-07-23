import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { rehashIdealStateBundle } from "../src/isa/artifact.js";
import { analysisReceiptHash } from "../src/isa/canonical.js";
import { analysisReceiptSchema } from "../src/isa/interoperability.js";
import { previewAnalysisPurposeSlice } from "../src/isa/purpose.js";
import { ISAIntegrityError, ISARepository } from "../src/isa/repository.js";
import { isaCandidateApprovalHash } from "../src/isa/versioning.js";
import { PlanningRepository } from "../src/storage/repository.js";
import { validISABundle } from "./helpers/isaFixture.js";

const actor = { actorId: "receipt-tester", actorType: "user" as const, source: "M6 receipt test" };

function withApproved(run: (storage: PlanningRepository, isa: ISARepository, bundle: ReturnType<typeof validISABundle>) => void): void {
  const storage = new PlanningRepository(":memory:");
  try {
    const isa = new ISARepository(storage.db);
    const bundle = rehashIdealStateBundle(validISABundle());
    const candidate = isa.createCandidate({
      bundle,
      expectedBase: null,
      actorSource: actor,
      createdAt: "2026-07-23T12:00:00.000Z"
    });
    isa.approveCandidate({
      candidateRevisionId: candidate.envelope.candidateRevisionId,
      approvalHash: isaCandidateApprovalHash(candidate.envelope),
      actorSource: actor,
      approvedAt: "2026-07-23T12:00:00.000Z"
    });
    run(storage, isa, bundle);
  } finally {
    storage.close();
  }
}

function analysisRecord(bundle: ReturnType<typeof validISABundle>) {
  const preview = previewAnalysisPurposeSlice({
    bundle,
    sliceId: "aps_77777777-7777-4777-8777-777777777777",
    criterionIds: [bundle.criteria[0]!.entityId],
    analysisKind: "forecast",
    capabilityId: "financial_runway",
    querySemantics: "passive_forecast",
    createdAt: "2026-07-23T12:00:00.000Z",
    expiresAt: "2026-07-24T12:00:00.000Z",
    informationCutoff: "2026-07-23T11:00:00.000Z",
    reviewedBy: "actor.owner",
    reviewedAt: "2026-07-23T11:55:00.000Z",
    actionAuthority: "not_requested",
    prohibitedUses: [
      "Do not interpret the passive forecast as an intervention effect.",
      "Do not close the linked ideal-state criterion from this forecast."
    ],
    reconciliationToken: "reconcile:project.test:v1:forecast"
  });
  const raw = JSON.parse(readFileSync(resolve("contracts/omndiction/analysis-receipt-v1.example.json"), "utf8"));
  raw.purpose = {
    sliceId: preview.slice.sliceId,
    sliceHash: preview.sliceHash,
    sourceArtifactId: bundle.artifact.id,
    sourceArtifactVersion: bundle.artifact.version,
    sourceSemanticRootHash: bundle.artifact.semanticRootHash
  };
  raw.startedAt = "2026-07-23T12:01:00.000Z";
  raw.finishedAt = "2026-07-23T12:02:00.000Z";
  raw.informationCutoff = preview.slice.informationCutoff;
  raw.request.contractName = "financial_runway";
  raw.request.contractVersion = "1.0";
  raw.request.machineValidatedPurposeClaims = [
    "recipient",
    "capability",
    "expiry",
    "contract_version",
    "analysis_kind",
    "horizon",
    "query_semantics"
  ];
  raw.request.humanAttestedPurposeClaims = ["criterion relevance", "disclosure approval"];
  raw.request.prohibitedUseChecks = preview.slice.prohibitedUses.map((use) => ({ use, status: "passed" }));
  raw.request.disclosedFields = preview.slice.disclosureManifest.fieldsDisclosed;
  raw.request.redactedFields = preview.slice.disclosureManifest.fieldsRedacted;
  raw.request.omittedFields = preview.slice.disclosureManifest.fieldsOmitted;
  raw.method.capabilityId = "financial_runway";
  raw.method.querySemantics = "passive_forecast";
  raw.analysisKind = "forecast";
  raw.outputs.resultRole = "analytical_context";
  raw.validation.structurallyRelevant = true;
  raw.validation.humanRelevanceAttested = true;
  raw.forecastLifecycle.criterionEvaluationCreated = false;
  const receipt = analysisReceiptSchema.parse(raw);
  return {
    receiptHash: analysisReceiptHash(receipt),
    purpose: preview.slice,
    receipt,
    ingestedAt: "2026-07-23T12:03:00.000Z"
  };
}

describe("ISA analysis receipt ledger", () => {
  it("appends and replays one exact purpose-bound receipt without creating criterion evidence", () =>
    withApproved((storage, isa, bundle) => {
      const record = analysisRecord(bundle);
      expect(isa.appendAnalysisReceipt(record)).toEqual(record);
      expect(isa.appendAnalysisReceipt(record)).toEqual(record);
      expect(isa.listAnalysisReceipts(bundle.artifact.id)).toEqual([record]);
      expect(storage.db.prepare("SELECT COUNT(*) AS count FROM isa_analysis_receipts").get()).toEqual({ count: 1 });
      expect(storage.db.prepare(
        "SELECT COUNT(*) AS count FROM isa_criterion_evaluations WHERE artifact_id = ?"
      ).get(bundle.artifact.id)).toEqual({ count: 0 });
    }));

  it("refuses hash, disclosure, capability, validity-window, and relevance mismatches", () =>
    withApproved((_storage, isa, bundle) => {
      const cases = [
        (record: ReturnType<typeof analysisRecord>) => { record.receiptHash = `ar-v1:${"0".repeat(64)}`; },
        (record: ReturnType<typeof analysisRecord>) => { record.receipt.request.disclosedFields = ["source.artifactId"]; },
        (record: ReturnType<typeof analysisRecord>) => { record.receipt.method.capabilityId = "service_capacity"; },
        (record: ReturnType<typeof analysisRecord>) => { record.receipt.finishedAt = "2026-07-25T12:00:00.000Z"; },
        (record: ReturnType<typeof analysisRecord>) => { record.receipt.validation.structurallyRelevant = false; }
      ];
      for (const mutate of cases) {
        const record = structuredClone(analysisRecord(bundle));
        mutate(record);
        if (record.receiptHash !== `ar-v1:${"0".repeat(64)}`) {
          record.receiptHash = analysisReceiptHash(record.receipt);
        }
        expect(() => isa.appendAnalysisReceipt(record)).toThrow(ISAIntegrityError);
      }
    }));

  it("accepts equivalent cross-runtime timestamp spellings without weakening purpose binding", () =>
    withApproved((_storage, isa, bundle) => {
      const record = analysisRecord(bundle);
      record.receipt.informationCutoff = record.receipt.informationCutoff.replace(".000Z", "+00:00");
      record.receiptHash = analysisReceiptHash(record.receipt);
      expect(isa.appendAnalysisReceipt(record).receipt.informationCutoff).toContain("+00:00");
    }));

  it("round-trips receipts through complete archive and reports them on explicit deletion", () =>
    withApproved((_storage, isa, bundle) => {
      const record = analysisRecord(bundle);
      isa.appendAnalysisReceipt(record);
      const archive = isa.exportArchive(bundle.artifact.id, "2026-07-23T12:04:00.000Z");
      expect(archive.analysisReceipts).toEqual([record]);
      expect(isa.deleteArtifact(bundle.artifact.id, "2026-07-23T12:05:00.000Z").deleted.analysisReceipts).toBe(1);

      const restoredStorage = new PlanningRepository(":memory:");
      try {
        const restored = new ISARepository(restoredStorage.db);
        restored.importArchive(archive);
        expect(restored.listAnalysisReceipts(bundle.artifact.id)).toEqual([record]);
      } finally {
        restoredStorage.close();
      }
    }));
});
