-- Goa Connect Phase 4: Admin Overview Aggregate Snapshots for Cloudflare D1
-- Apply with:
--   npx wrangler d1 execute goa-connect-news --remote --file=migrations/0003_admin_overview_d1.sql

CREATE TABLE IF NOT EXISTS admin_overview_snapshots (
  date_key TEXT PRIMARY KEY,
  captured_at INTEGER NOT NULL,
  data_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_overview_captured_at
  ON admin_overview_snapshots (captured_at DESC);
