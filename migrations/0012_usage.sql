-- Usage for cost reports (merge requests to sourdoughrides.com ask what each feature costs in D1).
-- No ride data. Daily tallies per API action, which riders were active each day (counted, never listed),
-- and Cloudflare's own daily totals (imported from its analytics, which also covers days before this table).
CREATE TABLE IF NOT EXISTS usage_daily (
  day          TEXT NOT NULL,       -- UTC date, YYYY-MM-DD
  action       TEXT NOT NULL,
  requests     INTEGER NOT NULL DEFAULT 0,
  errors       INTEGER NOT NULL DEFAULT 0,
  trips        INTEGER NOT NULL DEFAULT 0,
  rows_read    INTEGER NOT NULL DEFAULT 0,
  rows_written INTEGER NOT NULL DEFAULT 0,
  ms           INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, action)
);
CREATE TABLE IF NOT EXISTS usage_riders (
  day      TEXT NOT NULL,
  rider_id TEXT NOT NULL,
  PRIMARY KEY (day, rider_id)
);
CREATE TABLE IF NOT EXISTS usage_cf (
  day           TEXT PRIMARY KEY,
  requests      INTEGER NOT NULL DEFAULT 0,
  errors        INTEGER NOT NULL DEFAULT 0,
  read_queries  INTEGER NOT NULL DEFAULT 0,
  write_queries INTEGER NOT NULL DEFAULT 0,
  rows_read     INTEGER NOT NULL DEFAULT 0,
  rows_written  INTEGER NOT NULL DEFAULT 0,
  updated_on    TEXT NOT NULL DEFAULT ''
);
