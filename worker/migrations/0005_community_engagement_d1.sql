-- Goa Connect Phase 6: Community Posts, Comments, Likes, Bookmarks & Follows for D1
-- Retain Firebase Auth & Push Notifications on Firebase/Expo.
-- Apply with:
--   npx wrangler d1 execute goa-connect-news --remote --file=migrations/0005_community_engagement_d1.sql

CREATE TABLE IF NOT EXISTS community_posts (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'text',
  locality_id TEXT NOT NULL DEFAULT 'loc_in_ga',
  visibility TEXT NOT NULL DEFAULT 'locality',
  moderation_status TEXT NOT NULL DEFAULT 'active',
  like_count INTEGER NOT NULL DEFAULT 0,
  comment_count INTEGER NOT NULL DEFAULT 0,
  bookmark_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_posts_status_created
  ON community_posts (moderation_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_posts_locality_created
  ON community_posts (moderation_status, locality_id, created_at DESC);

CREATE TABLE IF NOT EXISTS community_comments (
  id TEXT PRIMARY KEY,
  target_type TEXT NOT NULL DEFAULT 'post',
  target_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  parent_comment_id TEXT,
  moderation_status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_comments_target
  ON community_comments (target_type, target_id, created_at ASC);

CREATE TABLE IF NOT EXISTS community_likes (
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (target_type, target_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_likes_user
  ON community_likes (user_id, target_type);

CREATE TABLE IF NOT EXISTS community_bookmarks (
  user_id TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL,
  PRIMARY KEY (user_id, target_type, target_id)
);

CREATE TABLE IF NOT EXISTS community_follows (
  follower_id TEXT NOT NULL,
  target_user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (follower_id, target_user_id)
);
