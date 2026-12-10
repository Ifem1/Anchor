PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS resource_budget_buckets (
  resource TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  used REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (resource, window_start)
);
CREATE INDEX IF NOT EXISTS idx_resource_budget_updated ON resource_budget_buckets(updated_at);

ALTER TABLE scheduler_runs ADD COLUMN duration_ms INTEGER;
ALTER TABLE scheduler_runs ADD COLUMN resource_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE incidents ADD COLUMN investigation_lease_holder TEXT;
ALTER TABLE incidents ADD COLUMN investigation_lease_expires_at TEXT;
