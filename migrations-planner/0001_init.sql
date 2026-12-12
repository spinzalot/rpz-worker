-- RPZ Planner (program designer): a copy of Sean's class catalog and past programs, refreshed by
-- scripts/refresh-planner.mjs, plus the planner's allowlist. Its own database (PLANNER_DB), separate from
-- the riders' RPZ_DB. GET /planner/api/catalog is the only reader of the catalog tables.

-- One row per Peloton class (Sean's peloton_rides). seq keeps Sean's row order; zone_sec and seg are
-- JSON text, served as they are: zone_sec = [z1..z7] seconds, seg = [start, end, zone, ...] seconds.
CREATE TABLE planner_classes (
  seq        INTEGER PRIMARY KEY,
  id         TEXT NOT NULL UNIQUE,     -- peloton_rides.external_id
  title      TEXT NOT NULL,
  instructor TEXT NOT NULL DEFAULT '',
  min        INTEGER NOT NULL,
  type       TEXT NOT NULL,            -- PZE | PZ | PZMax | PZR | ProC | FTP | Other
  aired      TEXT,                     -- YYYY-MM-DD
  tss        REAL,
  zone_sec   TEXT,
  seg        TEXT,
  purged     INTEGER NOT NULL DEFAULT 0,
  lang       TEXT
);

-- Past programs (Sean's custom_program), in start order.
CREATE TABLE planner_programs (
  slug  TEXT PRIMARY KEY,              -- friendly_name, e.g. rpz-28
  name  TEXT NOT NULL,
  start TEXT,                          -- YYYY-MM-DD
  days  TEXT NOT NULL,                 -- Mon,Wed,Thu,Sat
  weeks INTEGER NOT NULL,
  seq   INTEGER NOT NULL
) WITHOUT ROWID;

-- A program's rides in order (custom_program_rides by sort_order). class_id is null when Sean's ride row
-- has no class, as in the old extract.
CREATE TABLE planner_program_rides (
  slug     TEXT NOT NULL,
  pos      INTEGER NOT NULL,
  week     INTEGER NOT NULL,
  day      TEXT NOT NULL,
  class_id TEXT,
  PRIMARY KEY (slug, pos)
) WITHOUT ROWID;

-- snapshot (newest peloton_rides.updated_at), loaded_at, and the row counts of the last refresh.
CREATE TABLE planner_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;

-- Who may use the planner: rider ids from rpz-worker's sign-in (the session's riderId).
CREATE TABLE planner_admins (
  rider_id TEXT PRIMARY KEY,
  name     TEXT NOT NULL DEFAULT '',
  added_on TEXT
) WITHOUT ROWID;
