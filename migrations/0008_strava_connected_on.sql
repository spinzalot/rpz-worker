-- When each rider connected Strava (for the admin list). Riders already connected get today's date.
ALTER TABLE strava_links ADD COLUMN connected_on TEXT NOT NULL DEFAULT '';
UPDATE strava_links SET connected_on = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE connected_on = '';
