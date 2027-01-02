-- Goa Connect: Remaining News Sync Dependencies for Cloudflare D1
-- Local migration file only. Do NOT run against --remote until approved.
-- Apply later with:
--   npx wrangler d1 execute goa-connect-news --remote --file=migrations/0006_news_sync_d1.sql

CREATE TABLE IF NOT EXISTS publisher_audit_logs (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL DEFAULT '',
  actor_uid TEXT,
  publisher_id TEXT,
  source_id TEXT,
  created_at INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pub_audit_created
  ON publisher_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pub_audit_publisher
  ON publisher_audit_logs (publisher_id, created_at DESC);

CREATE TABLE IF NOT EXISTS publisher_notifications (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info',
  publisher_id TEXT,
  source_id TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pub_notif_unread_created
  ON publisher_notifications (is_read, created_at DESC);

CREATE TABLE IF NOT EXISTS cms_location_aliases (
  id TEXT PRIMARY KEY,
  alias TEXT NOT NULL,
  locality_id TEXT NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cms_loc_alias_locality
  ON cms_location_aliases (locality_id);

CREATE TABLE IF NOT EXISTS news_publishing_settings (
  id TEXT PRIMARY KEY,
  updated_at INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL
);
