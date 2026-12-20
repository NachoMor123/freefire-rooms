-- Support efficient daily deletion of old fixed-window rate-limit counters.
CREATE INDEX IF NOT EXISTS idx_sa_auth_rate_limits_window_start
  ON sa_auth_rate_limits(window_start);
