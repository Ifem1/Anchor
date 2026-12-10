PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS rule_evaluations (
  id TEXT PRIMARY KEY,
  position_id TEXT NOT NULL REFERENCES watched_positions(id) ON DELETE CASCADE,
  rule_version_id TEXT NOT NULL REFERENCES rule_versions(id) ON DELETE CASCADE,
  scheduler_run_id TEXT REFERENCES scheduler_runs(id) ON DELETE SET NULL,
  state TEXT NOT NULL,
  reason TEXT NOT NULL,
  change_pct REAL,
  baseline_observation_id TEXT REFERENCES observations(id) ON DELETE SET NULL,
  current_observation_id TEXT REFERENCES observations(id) ON DELETE SET NULL,
  baseline_value REAL,
  current_value REAL,
  baseline_observed_at TEXT,
  current_observed_at TEXT,
  coverage_status TEXT NOT NULL DEFAULT 'unavailable',
  pool_set_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rule_evaluations_latest ON rule_evaluations(position_id, rule_version_id, created_at);
CREATE INDEX IF NOT EXISTS idx_rule_evaluations_state ON rule_evaluations(state, created_at);

ALTER TABLE quote_snapshots ADD COLUMN wallet_address TEXT;
ALTER TABLE quote_snapshots ADD COLUMN expires_at TEXT;
CREATE INDEX IF NOT EXISTS idx_quotes_wallet_time ON quote_snapshots(wallet_address, input_mint, received_at);
