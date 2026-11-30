CREATE TABLE IF NOT EXISTS draft_requests (
  id TEXT PRIMARY KEY,
  customer TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'preparing',
  input_json TEXT,
  summary_json TEXT,
  summary_hash TEXT,
  draft_id TEXT UNIQUE,
  draft_name TEXT,
  source_id TEXT,
  created INTEGER NOT NULL,
  prepared_until INTEGER
);
CREATE INDEX IF NOT EXISTS draft_requests_customer ON draft_requests(customer, created);
CREATE INDEX IF NOT EXISTS draft_requests_payload ON draft_requests(customer, payload_hash, created);
CREATE UNIQUE INDEX IF NOT EXISTS draft_requests_requote ON draft_requests(customer, source_id) WHERE source_id IS NOT NULL AND state != 'failed';
CREATE TABLE IF NOT EXISTS quote_publications (
  artifact_id TEXT PRIMARY KEY,
  draft_id TEXT NOT NULL,
  customer TEXT NOT NULL,
  issue_id TEXT,
  state TEXT NOT NULL DEFAULT 'unissued',
  snapshot_json TEXT,
  due_at TEXT,
  updated INTEGER NOT NULL,
  notice_state TEXT NOT NULL DEFAULT 'pending',
  invoice_before TEXT
);
CREATE INDEX IF NOT EXISTS quote_publications_due ON quote_publications(state, due_at);
