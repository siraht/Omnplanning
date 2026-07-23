CREATE TABLE isa_analysis_receipts (
  receipt_hash TEXT PRIMARY KEY,
  receipt_id TEXT NOT NULL UNIQUE,
  artifact_id TEXT NOT NULL,
  artifact_version INTEGER NOT NULL,
  manifest_revision_id TEXT NOT NULL,
  semantic_root_hash TEXT NOT NULL,
  slice_id TEXT NOT NULL,
  slice_hash TEXT NOT NULL,
  analysis_kind TEXT NOT NULL,
  capability_id TEXT NOT NULL,
  status TEXT NOT NULL,
  purpose_slice_json TEXT NOT NULL,
  receipt_json TEXT NOT NULL,
  ingested_at TEXT NOT NULL,
  FOREIGN KEY (artifact_id) REFERENCES isa_artifacts(id) ON DELETE CASCADE,
  FOREIGN KEY (manifest_revision_id) REFERENCES isa_manifests(revision_id) ON DELETE RESTRICT
);

CREATE INDEX idx_isa_analysis_receipts_artifact
  ON isa_analysis_receipts(artifact_id, ingested_at, receipt_hash);
CREATE INDEX idx_isa_analysis_receipts_slice
  ON isa_analysis_receipts(slice_hash, receipt_hash);
