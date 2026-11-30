CREATE TABLE IF NOT EXISTS account_profile_locks (
  customer TEXT PRIMARY KEY,
  token TEXT NOT NULL,
  expires INTEGER NOT NULL
);
