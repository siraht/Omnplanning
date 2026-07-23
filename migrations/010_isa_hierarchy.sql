CREATE TABLE isa_hierarchy_memberships (
  membership_revision_id TEXT PRIMARY KEY,
  membership_id TEXT NOT NULL,
  owner_parent_artifact_id TEXT NOT NULL,
  child_artifact_id TEXT NOT NULL,
  parent_semantic_root_hash TEXT NOT NULL,
  child_semantic_root_hash TEXT NOT NULL,
  membership_json TEXT NOT NULL,
  approved_at TEXT NOT NULL,
  retired_at TEXT,
  FOREIGN KEY (owner_parent_artifact_id) REFERENCES isa_artifacts(id) ON DELETE CASCADE,
  FOREIGN KEY (child_artifact_id) REFERENCES isa_artifacts(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX idx_isa_hierarchy_one_active_parent
  ON isa_hierarchy_memberships(child_artifact_id) WHERE retired_at IS NULL;
CREATE INDEX idx_isa_hierarchy_parent
  ON isa_hierarchy_memberships(owner_parent_artifact_id, retired_at, child_artifact_id);

CREATE TABLE isa_hierarchy_contexts (
  context_hash TEXT PRIMARY KEY,
  context_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE isa_hierarchy_context_artifacts (
  context_hash TEXT NOT NULL,
  artifact_id TEXT NOT NULL,
  PRIMARY KEY (context_hash, artifact_id),
  FOREIGN KEY (context_hash) REFERENCES isa_hierarchy_contexts(context_hash) ON DELETE CASCADE,
  FOREIGN KEY (artifact_id) REFERENCES isa_artifacts(id) ON DELETE CASCADE
);
