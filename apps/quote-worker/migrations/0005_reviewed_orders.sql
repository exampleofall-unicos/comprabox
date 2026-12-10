CREATE TABLE IF NOT EXISTS reviewed_orders (
  draft_id TEXT PRIMARY KEY,
  reference TEXT UNIQUE NOT NULL,
  customer TEXT NOT NULL,
  state TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  order_id TEXT UNIQUE,
  order_name TEXT,
  failure_code TEXT,
  usd_total INTEGER NOT NULL,
  ars_total INTEGER NOT NULL,
  rate REAL NOT NULL,
  updated INTEGER NOT NULL
);
