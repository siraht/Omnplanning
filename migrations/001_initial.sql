CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS planning_cases (
  id TEXT PRIMARY KEY,
  schema_version INTEGER NOT NULL,
  user_goal TEXT NOT NULL,
  status TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS ledger_entries (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  case_id TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  actor_source_json TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (case_id) REFERENCES planning_cases(id)
);

CREATE TABLE IF NOT EXISTS planning_world_read_models (
  case_id TEXT PRIMARY KEY,
  schema_version INTEGER NOT NULL,
  current_version_id TEXT,
  world_json TEXT NOT NULL,
  world_hash TEXT NOT NULL,
  rebuilt_through_sequence INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (case_id) REFERENCES planning_cases(id)
);

CREATE TABLE IF NOT EXISTS plan_versions (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  parent_version_id TEXT,
  trigger TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  snapshot_hash TEXT NOT NULL,
  ledger_sequence INTEGER NOT NULL,
  ledger_hash TEXT NOT NULL,
  change_summary TEXT NOT NULL,
  tags_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  actor_source_json TEXT NOT NULL,
  FOREIGN KEY (case_id) REFERENCES planning_cases(id)
);

CREATE INDEX IF NOT EXISTS idx_ledger_case_sequence ON ledger_entries(case_id, sequence);
CREATE INDEX IF NOT EXISTS idx_versions_case_created ON plan_versions(case_id, created_at);

INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (1, datetime('now'));
