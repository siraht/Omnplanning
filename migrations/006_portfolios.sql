CREATE TABLE planning_portfolios (
  id TEXT PRIMARY KEY,
  schema_version INTEGER NOT NULL,
  name TEXT NOT NULL,
  outcome TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'approved')),
  current_version_id TEXT,
  request_json TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE portfolio_case_members (
  portfolio_id TEXT NOT NULL,
  case_id TEXT NOT NULL,
  case_version_id TEXT,
  case_snapshot_hash TEXT NOT NULL,
  joined_at TEXT NOT NULL,
  PRIMARY KEY (portfolio_id, case_id),
  FOREIGN KEY (portfolio_id) REFERENCES planning_portfolios(id) ON DELETE CASCADE,
  FOREIGN KEY (case_id) REFERENCES planning_cases(id) ON DELETE RESTRICT
);

CREATE INDEX idx_portfolio_members_case ON portfolio_case_members(case_id, portfolio_id);

CREATE TABLE portfolio_versions (
  id TEXT PRIMARY KEY,
  portfolio_id TEXT NOT NULL,
  parent_version_id TEXT,
  request_json TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  analysis_json TEXT NOT NULL,
  analysis_hash TEXT NOT NULL,
  member_snapshots_json TEXT NOT NULL,
  preview_hash TEXT NOT NULL,
  change_summary TEXT NOT NULL,
  actor_source_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (portfolio_id) REFERENCES planning_portfolios(id) ON DELETE CASCADE,
  FOREIGN KEY (parent_version_id) REFERENCES portfolio_versions(id) ON DELETE SET NULL
);

CREATE INDEX idx_portfolio_versions_created ON portfolio_versions(portfolio_id, created_at, id);

CREATE TABLE portfolio_ledger_entries (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  portfolio_id TEXT NOT NULL,
  event_version INTEGER NOT NULL DEFAULT 1,
  event_type TEXT NOT NULL,
  actor_source_json TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (portfolio_id) REFERENCES planning_portfolios(id) ON DELETE CASCADE
);

CREATE INDEX idx_portfolio_ledger_sequence ON portfolio_ledger_entries(portfolio_id, sequence);
