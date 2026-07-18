import { describe, expect, it } from "vitest";
import {
  EVIDENCE_INGESTION_MAX_BYTES,
  previewEvidenceIngestion
} from "../src/evidence/ingestion.js";

function request(format: "text" | "csv" | "json", fileName: string, content: string) {
  return {
    format,
    fileName,
    content,
    defaults: {
      sourceRecordIdPrefix: "pilot-evidence",
      observedAt: "2026-07-17T12:00:00.000Z",
      provenance: ["user-selected local file"],
      affectedVariables: ["qualified conversations"],
      affectedRoutes: [],
      descriptiveStrength: "moderate",
      direction: "neutral",
      reliability: "unknown",
      freshness: "fresh",
      dependencyLinks: [],
      duplicateEvidenceLinks: []
    }
  };
}

describe("bounded evidence ingestion", () => {
  it("previews text deterministically without accepting a server path", () => {
    const input = request("text", "interview-notes.txt", "Three buyers confirmed the problem.");
    const first = previewEvidenceIngestion(input);
    const second = previewEvidenceIngestion(input);
    expect(first).toEqual(second);
    expect(first).toMatchObject({ format: "text", recordCount: 1, records: [{ sourceType: "file_upload" }] });
    expect(first.records[0].provenance).toEqual(expect.arrayContaining([
      "file:interview-notes.txt",
      `sha256:${first.contentSha256}`
    ]));
  });

  it("parses bounded quoted CSV rows with per-record fields", () => {
    const preview = previewEvidenceIngestion(request(
      "csv",
      "outcomes.csv",
      "observation,source_record_id,reliability,affected_variables\n\"Paid, signed pilot\",invoice-1,high,revenue;customers\nSecond interview,call-2,medium,conversations\n"
    ));
    expect(preview.recordCount).toBe(2);
    expect(preview.records[0]).toMatchObject({
      observation: "Paid, signed pilot",
      sourceRecordId: "invoice-1",
      reliability: "high",
      affectedVariables: ["revenue", "customers"]
    });
  });

  it("parses strict JSON records and rejects unknown fields", () => {
    const preview = previewEvidenceIngestion(request(
      "json",
      "observations.json",
      JSON.stringify([{ observation: "Delivery took six hours", source_record_id: "delivery-1", direction: "positive" }])
    ));
    expect(preview.records[0]).toMatchObject({ sourceType: "json_import", direction: "positive" });
    expect(() => previewEvidenceIngestion(request(
      "json",
      "observations.json",
      JSON.stringify({ observation: "Claim", unexpected: true })
    ))).toThrow("Unrecognized key");
  });

  it("fails closed on paths, invalid text, excess bytes, and duplicate record ids", () => {
    expect(() => previewEvidenceIngestion(request("text", "../notes.txt", "Claim"))).toThrow("plain file name");
    expect(() => previewEvidenceIngestion(request("text", "notes.txt", "bad\uFFFDtext"))).toThrow("invalid UTF-8");
    expect(() => previewEvidenceIngestion(request("text", "notes.txt", "x".repeat(EVIDENCE_INGESTION_MAX_BYTES + 1)))).toThrow("ingestion limit");
    expect(() => previewEvidenceIngestion(request(
      "json",
      "observations.json",
      JSON.stringify([
        { observation: "A", source_record_id: "same" },
        { observation: "B", source_record_id: "same" }
      ])
    ))).toThrow("unique within the file");
  });
});
