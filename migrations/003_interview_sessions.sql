CREATE TABLE interview_sessions (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  mode TEXT NOT NULL,
  status TEXT NOT NULL,
  state_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (case_id) REFERENCES planning_cases(id)
);

CREATE INDEX idx_interview_sessions_case_updated ON interview_sessions(case_id, updated_at DESC);
