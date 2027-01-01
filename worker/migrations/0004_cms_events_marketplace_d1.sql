-- Goa Connect Phase 5: CMS Content, Events, Event Occurrences & Marketplace for D1
-- Apply with:
--   npx wrangler d1 execute goa-connect-news --remote --file=migrations/0004_cms_events_marketplace_d1.sql

CREATE TABLE IF NOT EXISTS cms_content (
  id TEXT PRIMARY KEY,
  content_type TEXT NOT NULL DEFAULT 'article',
  workflow_state TEXT NOT NULL DEFAULT 'draft',
  locality_id TEXT NOT NULL DEFAULT 'loc_in_ga',
  updated_at INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cms_content_state_updated
  ON cms_content (workflow_state, updated_at DESC);

CREATE TABLE IF NOT EXISTS cms_events (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL DEFAULT 'festival',
  status TEXT NOT NULL DEFAULT 'active',
  locality_id TEXT NOT NULL DEFAULT 'loc_in_ga',
  updated_at INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cms_events_status_locality
  ON cms_events (status, locality_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS cms_event_occurrences (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  start_at INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'scheduled',
  locality_id TEXT NOT NULL DEFAULT 'loc_in_ga',
  updated_at INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cms_occ_status_start
  ON cms_event_occurrences (status, start_at ASC);

CREATE INDEX IF NOT EXISTS idx_cms_occ_event
  ON cms_event_occurrences (event_id);

CREATE TABLE IF NOT EXISTS marketplace_listings (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'other',
  status TEXT NOT NULL DEFAULT 'active',
  locality_id TEXT NOT NULL DEFAULT 'loc_in_ga',
  price_inr REAL NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mkt_status_locality
  ON marketplace_listings (status, locality_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_mkt_status_category
  ON marketplace_listings (status, category, updated_at DESC);
