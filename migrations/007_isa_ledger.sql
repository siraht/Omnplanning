CREATE TABLE isa_artifacts (
  id TEXT PRIMARY KEY,
  scope_type TEXT NOT NULL,
  scope_id TEXT NOT NULL,
  current_approved_version INTEGER,
  current_manifest_revision_id TEXT,
  current_semantic_root_hash TEXT,
  current_manifest_envelope_hash TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (scope_type, scope_id)
);

CREATE TABLE isa_component_revisions (
  revision_id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  component_hash TEXT NOT NULL,
  revision_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_isa_components_entity ON isa_component_revisions(entity_id, created_at, revision_id);
CREATE INDEX idx_isa_components_hash ON isa_component_revisions(component_hash, entity_type, entity_id);

CREATE TABLE isa_manifests (
  revision_id TEXT PRIMARY KEY,
  artifact_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('candidate', 'approved', 'superseded', 'abandoned')),
  approved_version INTEGER,
  base_version INTEGER,
  base_revision_id TEXT,
  base_semantic_root_hash TEXT,
  base_manifest_envelope_hash TEXT,
  candidate_semantic_root_hash TEXT NOT NULL,
  candidate_manifest_envelope_hash TEXT NOT NULL,
  impact_preview_hash TEXT NOT NULL,
  bundle_json TEXT NOT NULL,
  creator_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT,
  approved_at TEXT,
  superseded_by_revision_id TEXT,
  abandoned_at TEXT,
  FOREIGN KEY (artifact_id) REFERENCES isa_artifacts(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX idx_isa_manifest_approved_version
  ON isa_manifests(artifact_id, approved_version) WHERE approved_version IS NOT NULL;
CREATE INDEX idx_isa_manifest_status ON isa_manifests(artifact_id, status, created_at, revision_id);

CREATE TABLE isa_manifest_components (
  manifest_revision_id TEXT NOT NULL,
  revision_id TEXT NOT NULL,
  component_role TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  component_hash TEXT NOT NULL,
  PRIMARY KEY (manifest_revision_id, revision_id),
  FOREIGN KEY (manifest_revision_id) REFERENCES isa_manifests(revision_id) ON DELETE CASCADE,
  FOREIGN KEY (revision_id) REFERENCES isa_component_revisions(revision_id) ON DELETE RESTRICT
);

CREATE INDEX idx_isa_manifest_component_entity ON isa_manifest_components(entity_id, manifest_revision_id);

CREATE TABLE isa_events (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  artifact_id TEXT NOT NULL,
  event_version INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  actor_source_json TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (artifact_id) REFERENCES isa_artifacts(id) ON DELETE CASCADE
);

CREATE INDEX idx_isa_events_artifact ON isa_events(artifact_id, sequence);

CREATE TABLE isa_trace_projection (
  artifact_id TEXT NOT NULL,
  manifest_revision_id TEXT NOT NULL,
  edge_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  relation TEXT NOT NULL,
  lifecycle TEXT NOT NULL,
  PRIMARY KEY (manifest_revision_id, edge_id),
  FOREIGN KEY (artifact_id) REFERENCES isa_artifacts(id) ON DELETE CASCADE,
  FOREIGN KEY (manifest_revision_id) REFERENCES isa_manifests(revision_id) ON DELETE CASCADE
);

CREATE INDEX idx_isa_trace_reverse ON isa_trace_projection(artifact_id, target_id, relation, edge_id);
CREATE INDEX idx_isa_trace_forward ON isa_trace_projection(artifact_id, source_id, relation, edge_id);

CREATE TABLE isa_criterion_projection (
  artifact_id TEXT NOT NULL,
  manifest_revision_id TEXT NOT NULL,
  criterion_id TEXT NOT NULL,
  criterion_revision_id TEXT NOT NULL,
  parent_id TEXT,
  ancestor_ids_json TEXT NOT NULL,
  display_key TEXT NOT NULL,
  obligation_tier TEXT NOT NULL,
  lifecycle_state TEXT NOT NULL,
  PRIMARY KEY (manifest_revision_id, criterion_id),
  FOREIGN KEY (artifact_id) REFERENCES isa_artifacts(id) ON DELETE CASCADE,
  FOREIGN KEY (manifest_revision_id) REFERENCES isa_manifests(revision_id) ON DELETE CASCADE
);

CREATE INDEX idx_isa_criterion_parent ON isa_criterion_projection(artifact_id, parent_id, display_key);

CREATE TABLE isa_current_state_snapshots (
  id TEXT PRIMARY KEY,
  artifact_id TEXT NOT NULL,
  snapshot_hash TEXT NOT NULL UNIQUE,
  snapshot_json TEXT NOT NULL,
  information_cutoff TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (artifact_id) REFERENCES isa_artifacts(id) ON DELETE CASCADE
);

CREATE TABLE isa_criterion_evaluations (
  id TEXT PRIMARY KEY,
  artifact_id TEXT NOT NULL,
  criterion_id TEXT NOT NULL,
  artifact_version INTEGER NOT NULL,
  result_hash TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL,
  evaluation_json TEXT NOT NULL,
  evaluated_at TEXT NOT NULL,
  supersedes_evaluation_id TEXT,
  FOREIGN KEY (artifact_id) REFERENCES isa_artifacts(id) ON DELETE CASCADE,
  FOREIGN KEY (supersedes_evaluation_id) REFERENCES isa_criterion_evaluations(id) ON DELETE RESTRICT,
  UNIQUE (artifact_id, idempotency_key)
);

CREATE INDEX idx_isa_evaluations_criterion ON isa_criterion_evaluations(artifact_id, criterion_id, evaluated_at, id);

CREATE TABLE isa_gap_assessments (
  id TEXT PRIMARY KEY,
  artifact_id TEXT NOT NULL,
  assessment_hash TEXT NOT NULL UNIQUE,
  assessment_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (artifact_id) REFERENCES isa_artifacts(id) ON DELETE CASCADE
);

CREATE TABLE isa_learning_records (
  id TEXT PRIMARY KEY,
  artifact_id TEXT NOT NULL,
  record_json TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  FOREIGN KEY (artifact_id) REFERENCES isa_artifacts(id) ON DELETE CASCADE
);

CREATE TABLE isa_migration_receipts (
  id TEXT PRIMARY KEY,
  artifact_id TEXT NOT NULL,
  source_case_id TEXT NOT NULL,
  source_snapshot_hash TEXT NOT NULL,
  candidate_revision_id TEXT NOT NULL,
  receipt_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (artifact_id) REFERENCES isa_artifacts(id) ON DELETE CASCADE,
  FOREIGN KEY (candidate_revision_id) REFERENCES isa_manifests(revision_id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX idx_isa_migration_source ON isa_migration_receipts(source_case_id, source_snapshot_hash);
