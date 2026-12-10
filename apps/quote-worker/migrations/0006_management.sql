CREATE TABLE IF NOT EXISTS management_operations (
  number INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  customer TEXT NOT NULL,
  source_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  document TEXT NOT NULL,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS management_customer ON management_operations(customer,number DESC);
CREATE INDEX IF NOT EXISTS management_source ON management_operations(customer,source_id);
CREATE UNIQUE INDEX IF NOT EXISTS management_requote_pending ON management_operations(customer,source_id)
  WHERE source_id IS NOT NULL AND json_extract(document,'$.snapshot') IS NULL AND json_extract(document,'$.commercial')='open';
CREATE TABLE IF NOT EXISTS management_settings (
  id INTEGER PRIMARY KEY CHECK(id=1),
  version INTEGER NOT NULL DEFAULT 1,
  document TEXT NOT NULL
);
INSERT OR IGNORE INTO management_settings(id,document) VALUES(1,'{"fallbackRate":null,"whatsapp":"","defaultTerms":"HOURS_24"}');
CREATE TABLE IF NOT EXISTS management_rate (
  id INTEGER PRIMARY KEY CHECK(id=1),
  rate REAL NOT NULL,
  fetched INTEGER NOT NULL,
  attempted INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS management_preparations (
  id TEXT PRIMARY KEY,
  customer TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  payload TEXT NOT NULL,
  quote TEXT NOT NULL,
  observed TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS management_preparations_expiry ON management_preparations(expires);
CREATE TABLE IF NOT EXISTS management_request_aliases (
  id TEXT PRIMARY KEY,
  customer TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL
);
