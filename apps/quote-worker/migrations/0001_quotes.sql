CREATE TABLE IF NOT EXISTS quotes (
  id TEXT PRIMARY KEY,
  customer TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'preparing',
  input_json TEXT,
  summary_json TEXT,
  draft_name TEXT,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS quotes_customer_created ON quotes(customer, created);
