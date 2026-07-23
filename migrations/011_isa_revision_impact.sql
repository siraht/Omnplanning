CREATE TABLE isa_revision_impact_receipts (
  candidate_revision_id TEXT PRIMARY KEY REFERENCES isa_manifests(revision_id) ON DELETE CASCADE,
  artifact_id TEXT NOT NULL REFERENCES isa_artifacts(id) ON DELETE CASCADE,
  receipt_hash TEXT NOT NULL UNIQUE,
  cutoff_sequence INTEGER NOT NULL CHECK (cutoff_sequence >= 0),
  completeness TEXT NOT NULL CHECK (completeness IN ('complete_recorded_graph', 'bounded_partial', 'unknown')),
  receipt_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_isa_revision_impact_artifact
  ON isa_revision_impact_receipts(artifact_id, created_at, candidate_revision_id);
