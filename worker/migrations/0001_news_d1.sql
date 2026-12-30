-- Goa Connect News & Sync Schema for Cloudflare D1
-- Free tier: 5M rows read/day, 100K rows written/day, 5 GB storage.
-- Run with:
--   npx wrangler d1 execute goa-connect-news --remote --file=migrations/0001_news_d1.sql

CREATE TABLE IF NOT EXISTS news_published (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'published',
  category TEXT NOT NULL DEFAULT 'goa_news',
  locality_id TEXT NOT NULL DEFAULT 'loc_in_ga',
  publisher_id TEXT,
  source_name TEXT,
  canonical_url TEXT,
  source_published_at INTEGER NOT NULL DEFAULT 0,
  ingested_at INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER,
  is_withdrawn INTEGER NOT NULL DEFAULT 0,
  is_breaking INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_news_pub_feed
  ON news_published (status, is_withdrawn, source_published_at DESC);

CREATE INDEX IF NOT EXISTS idx_news_pub_category
  ON news_published (category, source_published_at DESC);

CREATE INDEX IF NOT EXISTS idx_news_pub_locality
  ON news_published (locality_id, source_published_at DESC);

CREATE INDEX IF NOT EXISTS idx_news_pub_url
  ON news_published (canonical_url);

CREATE TABLE IF NOT EXISTS news_articles (
  id TEXT PRIMARY KEY,
  publisher_id TEXT NOT NULL,
  source_id TEXT,
  canonical_url_hash TEXT,
  canonical_url TEXT,
  publishing_status TEXT NOT NULL DEFAULT 'queued',
  category_id TEXT NOT NULL DEFAULT 'goa_news',
  is_withdrawn INTEGER NOT NULL DEFAULT 0,
  is_breaking INTEGER NOT NULL DEFAULT 0,
  original_published_at INTEGER NOT NULL DEFAULT 0,
  imported_at INTEGER NOT NULL DEFAULT 0,
  published_at INTEGER,
  expires_at INTEGER,
  updated_at INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_news_art_status
  ON news_articles (publishing_status, imported_at DESC);

CREATE INDEX IF NOT EXISTS idx_news_art_hash
  ON news_articles (canonical_url_hash);

CREATE INDEX IF NOT EXISTS idx_news_art_source
  ON news_articles (source_id, imported_at DESC);

CREATE TABLE IF NOT EXISTS news_publishers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  is_verified INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS news_sources (
  id TEXT PRIMARY KEY,
  publisher_id TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'rss',
  feed_url TEXT NOT NULL,
  auto_sync_enabled INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active',
  last_synced_at INTEGER,
  next_sync_at INTEGER,
  updated_at INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_news_src_due
  ON news_sources (auto_sync_enabled, status, next_sync_at);

CREATE TABLE IF NOT EXISTS news_fetch_logs (
  id TEXT PRIMARY KEY,
  source_id TEXT,
  publisher_id TEXT,
  ok INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_news_logs_time
  ON news_fetch_logs (started_at DESC);
