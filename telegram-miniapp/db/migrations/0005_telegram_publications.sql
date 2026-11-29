-- 0005: Owner-triggered Telegram channel publications with request idempotency.
-- Additive only: does not modify products, sales, pricing, or market-rate records.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS telegram_publications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_key TEXT NOT NULL UNIQUE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  channel_id TEXT NOT NULL,
  caption TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('sending','sent','failed','unknown')),
  message_id INTEGER,
  post_url TEXT,
  error_code TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sent_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_telegram_publications_product_time
  ON telegram_publications(product_id, created_at DESC);
