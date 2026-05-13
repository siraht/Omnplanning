import { randomUUID } from "node:crypto";
import type { EvidenceRecord } from "../domain/schema.js";

export type EvidenceConnectorInput = {
  caseId: string;
  observation: string;
  affectedVariables?: string[];
  affectedRoutes?: string[];
  provenance?: string[];
};

export interface EvidenceConnector {
  id: string;
  sourceType: EvidenceRecord["sourceType"];
  ingest(input: EvidenceConnectorInput): EvidenceRecord;
}

const now = () => new Date().toISOString();

export class ManualEvidenceConnector implements EvidenceConnector {
  id = "manual";
  sourceType = "manual_observation" as const;

  ingest(input: EvidenceConnectorInput): EvidenceRecord {
    return {
      id: randomUUID(),
      schemaVersion: 1,
      createdAt: now(),
      provenance: input.provenance ?? ["manual"],
      sourceType: this.sourceType,
      observation: input.observation,
      timestamp: now(),
      affectedVariables: input.affectedVariables ?? [],
      affectedRoutes: input.affectedRoutes ?? [],
      descriptiveStrength: "weak",
      direction: "neutral",
      reliability: "unknown",
      freshness: "fresh",
      dependencyLinks: [],
      duplicateEvidenceLinks: [],
      reviewStatus: "review_needed"
    };
  }
}

export class FileEvidenceConnector implements EvidenceConnector {
  id = "file";
  sourceType = "file_upload" as const;

  ingest(input: EvidenceConnectorInput): EvidenceRecord {
    return {
      id: randomUUID(),
      schemaVersion: 1,
      createdAt: now(),
      provenance: input.provenance ?? ["file"],
      sourceType: this.sourceType,
      observation: input.observation,
      timestamp: now(),
      affectedVariables: input.affectedVariables ?? [],
      affectedRoutes: input.affectedRoutes ?? [],
      descriptiveStrength: "weak",
      direction: "neutral",
      reliability: "unknown",
      freshness: "fresh",
      extractionConfidence: "low",
      dependencyLinks: [],
      duplicateEvidenceLinks: [],
      reviewStatus: "review_needed"
    };
  }
}
