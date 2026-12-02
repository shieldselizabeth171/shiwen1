CREATE TABLE IF NOT EXISTS pages (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_entries_page ON entries(page_id, created_at);

CREATE TABLE IF NOT EXISTS usage_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  bucket TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_usage ON usage_log(day, kind, bucket);

CREATE TABLE IF NOT EXISTS appreciate_jobs (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL,
  status TEXT NOT NULL,
  title TEXT NOT NULL,
  article TEXT NOT NULL,
  error TEXT NOT NULL,
  draft TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_jobs_page ON appreciate_jobs(page_id, created_at);

CREATE TABLE IF NOT EXISTS page_passwords (
  password_hash TEXT PRIMARY KEY,
  page_id TEXT NOT NULL UNIQUE,
  key_wrap TEXT NOT NULL
);
