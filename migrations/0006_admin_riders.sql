-- Admins by rider (the older admins table is keyed by email, which Discord sign-ins don't have).
-- Admins see an Admin section in Settings (for now, who has connected Strava).
CREATE TABLE IF NOT EXISTS admin_riders (
  rider_id TEXT PRIMARY KEY
);

-- Seed by Peloton username so no email is written into the repo. Does nothing in an empty database.
INSERT OR IGNORE INTO admin_riders (rider_id)
  SELECT rider_id FROM riders WHERE peloton_username = 'spinzalot' COLLATE NOCASE;
