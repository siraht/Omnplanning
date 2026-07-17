ALTER TABLE ledger_entries ADD COLUMN event_version INTEGER NOT NULL DEFAULT 1;

CREATE TABLE idempotency_records (
  scope TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response_status INTEGER NOT NULL,
  response_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (scope, idempotency_key)
);

CREATE INDEX idx_idempotency_created_at ON idempotency_records(created_at);
