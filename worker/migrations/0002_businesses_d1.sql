-- Goa Connect Phase 3: Businesses & Local Faves Schema for Cloudflare D1
-- Apply with:
--   npx wrangler d1 execute goa-connect-news --remote --file=migrations/0002_businesses_d1.sql

CREATE TABLE IF NOT EXISTS businesses (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'shops',
  locality_id TEXT NOT NULL DEFAULT 'loc_in_ga',
  status TEXT NOT NULL DEFAULT 'active',
  is_verified INTEGER NOT NULL DEFAULT 0,
  recommendation_count INTEGER NOT NULL DEFAULT 0,
  rating_average REAL,
  rating_count INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_biz_status_locality
  ON businesses (status, locality_id, recommendation_count DESC);

CREATE INDEX IF NOT EXISTS idx_biz_status_category
  ON businesses (status, category, recommendation_count DESC);

CREATE TABLE IF NOT EXISTS business_recommendations (
  business_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  rating INTEGER,
  status TEXT NOT NULL DEFAULT 'active',
  updated_at INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL,
  PRIMARY KEY (business_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_biz_rec_business
  ON business_recommendations (business_id, status);
