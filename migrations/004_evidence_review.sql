CREATE TABLE evidence_proposals (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL,
  source_record_id TEXT NOT NULL,
  status TEXT NOT NULL,
  proposal_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (case_id) REFERENCES planning_cases(id),
  UNIQUE (case_id, source_record_id)
);

CREATE INDEX idx_evidence_proposals_case_status ON evidence_proposals(case_id, status, updated_at DESC);
