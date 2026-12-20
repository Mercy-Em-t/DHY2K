-- IMP-03: Durable SQL-backed rate limiting, comms outbox, 24h idempotency & DLQ persistence

CREATE TABLE IF NOT EXISTS rate_limit_hits (
  hit_id INTEGER PRIMARY KEY AUTOINCREMENT,
  bucket_key TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_bucket_time
  ON rate_limit_hits(bucket_key, created_at_ms);

CREATE TABLE IF NOT EXISTS comms_outbox (
  message_id TEXT PRIMARY KEY,
  correlation_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  channel TEXT NOT NULL,
  priority TEXT NOT NULL,
  priority_rank INTEGER NOT NULL,
  recipient TEXT NOT NULL,
  template_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('QUEUED', 'FAILED', 'DELIVERED', 'DEAD')),
  retry_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NULL,
  delivered_channel TEXT NULL,
  used_fallback INTEGER NOT NULL DEFAULT 0,
  created_at_ms INTEGER NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_comms_outbox_status_rank
  ON comms_outbox(status, priority_rank, created_at_ms);

CREATE TABLE IF NOT EXISTS comms_idempotency (
  dedup_key TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  recorded_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_comms_idempotency_time
  ON comms_idempotency(recorded_at_ms);
