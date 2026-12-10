PRAGMA foreign_keys = ON;

ALTER TABLE rule_versions ADD COLUMN next_check_at TEXT;
ALTER TABLE rule_versions ADD COLUMN last_attempted_at TEXT;
ALTER TABLE rule_versions ADD COLUMN last_success_at TEXT;
ALTER TABLE rule_versions ADD COLUMN failure_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rule_versions ADD COLUMN lease_holder TEXT;
ALTER TABLE rule_versions ADD COLUMN lease_expires_at TEXT;
ALTER TABLE rule_versions ADD COLUMN recovery_state TEXT NOT NULL DEFAULT 'idle';

ALTER TABLE incidents ADD COLUMN investigation_state TEXT NOT NULL DEFAULT 'none';
ALTER TABLE incidents ADD COLUMN investigation_run_id TEXT;
ALTER TABLE incidents ADD COLUMN last_evaluation_json TEXT;
ALTER TABLE incidents ADD COLUMN recovery_at TEXT;
ALTER TABLE incidents ADD COLUMN resolved_at TEXT;

ALTER TABLE investigation_runs ADD COLUMN attempt INTEGER NOT NULL DEFAULT 1;
ALTER TABLE investigation_runs ADD COLUMN recovery_at TEXT;
ALTER TABLE investigation_runs ADD COLUMN lease_holder TEXT;
ALTER TABLE investigation_runs ADD COLUMN lease_expires_at TEXT;

UPDATE rule_versions
SET next_check_at = COALESCE(next_check_at, (SELECT next_check_at FROM watched_positions WHERE watched_positions.id = rule_versions.position_id));

CREATE INDEX IF NOT EXISTS idx_rules_due ON rule_versions(status, next_check_at, lease_expires_at);
CREATE INDEX IF NOT EXISTS idx_incident_recovery ON incidents(investigation_state, recovery_at);
CREATE INDEX IF NOT EXISTS idx_observations_baseline ON observations(position_id, metric, pool_id, observed_at);

CREATE TABLE IF NOT EXISTS provider_budget_buckets (
  provider TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (provider, window_start)
);
CREATE INDEX IF NOT EXISTS idx_provider_budget_updated ON provider_budget_buckets(updated_at);

CREATE TABLE IF NOT EXISTS provider_cache (
  cache_key TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  response_json TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_provider_cache_expiry ON provider_cache(expires_at);
