ALTER TABLE idempotency_records ADD COLUMN case_id TEXT;

CREATE INDEX idx_idempotency_case ON idempotency_records(case_id);

CREATE TABLE notification_outbox (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  urgency TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  status TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  available_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  acknowledged_at TEXT,
  last_error TEXT,
  FOREIGN KEY (case_id) REFERENCES planning_cases(id),
  UNIQUE (case_id, kind, source_type, source_id)
);

CREATE INDEX idx_notification_case_status ON notification_outbox(case_id, status, available_at);

CREATE TABLE assistant_proposals (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL,
  purpose TEXT NOT NULL,
  status TEXT NOT NULL,
  proposal_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (case_id) REFERENCES planning_cases(id)
);

CREATE INDEX idx_assistant_case_status ON assistant_proposals(case_id, status, updated_at DESC);
