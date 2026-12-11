CREATE TABLE IF NOT EXISTS management_accounts (
  customer TEXT PRIMARY KEY,
  version INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS management_receipts (
  id TEXT PRIMARY KEY,
  customer TEXT NOT NULL,
  document TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS management_receipt_customer ON management_receipts(customer,created DESC);
CREATE TABLE IF NOT EXISTS management_account_actions (
  id TEXT PRIMARY KEY,
  customer TEXT NOT NULL,
  hash TEXT NOT NULL,
  document TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS management_payment_reports (
  id TEXT PRIMARY KEY,
  customer TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pending',
  document TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS management_report_customer ON management_payment_reports(customer,created DESC);
CREATE INDEX IF NOT EXISTS management_report_status ON management_payment_reports(status,created DESC);
CREATE TABLE IF NOT EXISTS management_payment_files (
  id TEXT PRIMARY KEY,
  customer TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  data TEXT NOT NULL,
  size INTEGER NOT NULL CHECK(size>0 AND size<=1048576)
);
