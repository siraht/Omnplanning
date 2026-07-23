CREATE TABLE isa_operational_traces (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  artifact_id TEXT NOT NULL,
  artifact_version INTEGER NOT NULL,
  manifest_revision_id TEXT NOT NULL,
  semantic_root_hash TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  source_revision_hash TEXT NOT NULL,
  target_id TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  target_revision_hash TEXT NOT NULL,
  relation TEXT NOT NULL,
  rationale TEXT,
  lifecycle TEXT NOT NULL CHECK (lifecycle IN ('proposed', 'review_needed', 'approved', 'retired')),
  authoring_source TEXT NOT NULL CHECK (authoring_source IN ('human', 'assistant', 'deterministic_derivation', 'import')),
  valid_from TEXT NOT NULL,
  valid_until TEXT,
  actor_source_json TEXT NOT NULL,
  edge_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  FOREIGN KEY (artifact_id) REFERENCES isa_artifacts(id) ON DELETE CASCADE,
  FOREIGN KEY (manifest_revision_id) REFERENCES isa_manifests(revision_id) ON DELETE RESTRICT
);

CREATE INDEX idx_isa_operational_trace_forward
  ON isa_operational_traces(artifact_id, source_id, relation, sequence);
CREATE INDEX idx_isa_operational_trace_reverse
  ON isa_operational_traces(artifact_id, target_id, relation, sequence);
CREATE INDEX idx_isa_operational_trace_cutoff
  ON isa_operational_traces(artifact_id, sequence);

CREATE TABLE isa_scope_packages (
  package_hash TEXT PRIMARY KEY,
  artifact_id TEXT NOT NULL,
  artifact_version INTEGER NOT NULL,
  manifest_revision_id TEXT NOT NULL,
  semantic_root_hash TEXT NOT NULL,
  trace_cutoff_sequence INTEGER NOT NULL,
  package_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT,
  FOREIGN KEY (artifact_id) REFERENCES isa_artifacts(id) ON DELETE CASCADE,
  FOREIGN KEY (manifest_revision_id) REFERENCES isa_manifests(revision_id) ON DELETE RESTRICT
);

CREATE INDEX idx_isa_scope_packages_artifact
  ON isa_scope_packages(artifact_id, created_at, package_hash);

CREATE TABLE isa_scope_reconciliation_receipts (
  receipt_hash TEXT PRIMARY KEY,
  package_hash TEXT NOT NULL,
  artifact_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('accepted', 'refused_stale', 'refused_conflict', 'refused_expired')),
  proposal_hash TEXT NOT NULL,
  receipt_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (package_hash) REFERENCES isa_scope_packages(package_hash) ON DELETE CASCADE,
  FOREIGN KEY (artifact_id) REFERENCES isa_artifacts(id) ON DELETE CASCADE
);

CREATE INDEX idx_isa_scope_receipts_artifact
  ON isa_scope_reconciliation_receipts(artifact_id, created_at, receipt_hash);
