CREATE TABLE isa_jobs (
  id TEXT PRIMARY KEY,
  parent_job_id TEXT REFERENCES isa_jobs(id),
  operation TEXT NOT NULL CHECK (operation IN ('audit', 'impact', 'export', 'hierarchy')),
  operation_version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'cancellation_requested', 'cancelled', 'completed', 'partial', 'failed', 'interrupted')),
  input_hash TEXT NOT NULL,
  input_json TEXT NOT NULL,
  budget_json TEXT NOT NULL,
  progress_json TEXT NOT NULL,
  output_hash TEXT,
  output_json TEXT,
  diagnostics_json TEXT NOT NULL,
  cancellation_requested_at TEXT,
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_isa_jobs_status_created
  ON isa_jobs(status, created_at, id);

CREATE INDEX idx_isa_jobs_input
  ON isa_jobs(input_hash, operation, created_at);
