-- Dedicated Mac mini push server outbox table in D1 (NEWS_DB).
-- Jobs persist here across Mac mini restarts/outages until claimed and acked.
CREATE TABLE IF NOT EXISTS notification_job_outbox (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | processing | completed | dead_letter
  payload_json TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  next_run_at INTEGER NOT NULL,
  lease_until INTEGER,
  lock_owner TEXT,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notif_outbox_status_next
  ON notification_job_outbox (status, next_run_at);

CREATE INDEX IF NOT EXISTS idx_notif_outbox_lease
  ON notification_job_outbox (status, lease_until);
