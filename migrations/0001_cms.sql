-- CMS state for the Cloudflare deployment (see lib/cms-d1-state.ts).
CREATE TABLE IF NOT EXISTS cms_state (
  key TEXT PRIMARY KEY,
  json TEXT NOT NULL,
  revision INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  timestamp TEXT NOT NULL,
  outcome TEXT NOT NULL,
  username TEXT NOT NULL,
  ip_address TEXT NOT NULL,
  user_agent TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS auth_audit_timestamp ON auth_audit (timestamp);
