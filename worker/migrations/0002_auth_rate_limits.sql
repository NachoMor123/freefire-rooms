-- Fixed-window request counters for public session creation endpoints.
-- The key is a SHA-256 digest of endpoint scope + Cloudflare client IP.
-- Raw client IP addresses are not stored.
CREATE TABLE IF NOT EXISTS sa_auth_rate_limits (
  rate_key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts >= 1)
) WITHOUT ROWID;
