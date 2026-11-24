CREATE TABLE IF NOT EXISTS quote_orders (
  id TEXT PRIMARY KEY,
  customer TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'preparing',
  input_json TEXT,
  order_id TEXT,
  order_name TEXT,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS quote_orders_customer_created ON quote_orders(customer, created);
CREATE INDEX IF NOT EXISTS quote_orders_payload ON quote_orders(customer, payload_hash, created);
