PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  wallet_address TEXT UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wallet_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  address TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON wallet_sessions(id, expires_at);

CREATE TABLE IF NOT EXISTS auth_challenges (
  id TEXT PRIMARY KEY,
  address TEXT NOT NULL,
  origin TEXT NOT NULL,
  message TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE TABLE IF NOT EXISTS watched_positions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  wallet_address TEXT NOT NULL,
  mint TEXT NOT NULL,
  network TEXT NOT NULL DEFAULT 'mainnet-beta',
  label TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_attempted_at TEXT,
  last_success_at TEXT,
  next_check_at TEXT,
  UNIQUE(user_id, wallet_address, mint, network)
);
CREATE INDEX IF NOT EXISTS idx_positions_due ON watched_positions(status, next_check_at);

CREATE TABLE IF NOT EXISTS thesis_notes (
  id TEXT PRIMARY KEY,
  position_id TEXT NOT NULL REFERENCES watched_positions(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rule_versions (
  id TEXT PRIMARY KEY,
  position_id TEXT NOT NULL REFERENCES watched_positions(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  definition_json TEXT NOT NULL,
  source_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  approved_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(position_id, version)
);
CREATE INDEX IF NOT EXISTS idx_rules_active ON rule_versions(position_id, status);

CREATE TABLE IF NOT EXISTS observations (
  id TEXT PRIMARY KEY,
  position_id TEXT REFERENCES watched_positions(id) ON DELETE SET NULL,
  source TEXT NOT NULL,
  metric TEXT NOT NULL,
  mint TEXT NOT NULL,
  pool_id TEXT,
  value REAL,
  unit TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  provenance TEXT NOT NULL,
  status TEXT NOT NULL,
  raw_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_observations_position_time ON observations(position_id, received_at);

CREATE TABLE IF NOT EXISTS quote_snapshots (
  id TEXT PRIMARY KEY,
  position_id TEXT REFERENCES watched_positions(id) ON DELETE SET NULL,
  input_mint TEXT NOT NULL,
  output_mint TEXT NOT NULL,
  input_amount_raw TEXT NOT NULL,
  output_amount_raw TEXT,
  output_decimals INTEGER,
  received_at TEXT NOT NULL,
  router TEXT,
  price_impact_pct TEXT,
  route_json TEXT,
  status TEXT NOT NULL,
  message TEXT
);

CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY,
  position_id TEXT NOT NULL REFERENCES watched_positions(id) ON DELETE CASCADE,
  rule_version_id TEXT NOT NULL REFERENCES rule_versions(id) ON DELETE CASCADE,
  dedupe_key TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL,
  first_triggered_at TEXT NOT NULL,
  last_updated_at TEXT NOT NULL,
  acknowledged_at TEXT
);

CREATE TABLE IF NOT EXISTS investigation_runs (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  trigger TEXT NOT NULL,
  status TEXT NOT NULL,
  tool_trace_json TEXT NOT NULL,
  report_json TEXT,
  validation_json TEXT,
  model TEXT,
  started_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS claim_evidence (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES investigation_runs(id) ON DELETE CASCADE,
  claim_index INTEGER NOT NULL,
  observation_id TEXT NOT NULL REFERENCES observations(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS timeline_events (
  id TEXT PRIMARY KEY,
  position_id TEXT NOT NULL REFERENCES watched_positions(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  summary TEXT NOT NULL,
  evidence_ids_json TEXT NOT NULL,
  payload_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_timeline_position_time ON timeline_events(position_id, occurred_at);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  incident_id TEXT REFERENCES incidents(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  created_at TEXT NOT NULL,
  read_at TEXT
);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  created_at TEXT NOT NULL,
  metadata_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS scheduler_leases (
  name TEXT PRIMARY KEY,
  holder TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  acquired_at TEXT NOT NULL
);
