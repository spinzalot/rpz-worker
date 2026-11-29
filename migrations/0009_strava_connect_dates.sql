-- Actual Strava connect times (from Jim, US Eastern = UTC-5) for the first riders, who were backfilled with
-- the date the column was added. Only rows still holding that backfill date (2026-11-29) are changed.
-- Matches by Peloton username, so nothing personal is written here. Does nothing in an empty database.
UPDATE strava_links SET connected_on = '2026-11-18T18:40:00.000Z' WHERE connected_on LIKE '2026-11-29%'
  AND rider_id IN (SELECT rider_id FROM riders WHERE peloton_username = 'spinzalot' COLLATE NOCASE);  -- 11/18 1:40pm ET
UPDATE strava_links SET connected_on = '2026-11-18T21:52:00.000Z' WHERE connected_on LIKE '2026-11-29%'
  AND rider_id IN (SELECT rider_id FROM riders WHERE peloton_username = 'TheFinder' COLLATE NOCASE);  -- 11/18 4:52pm ET
UPDATE strava_links SET connected_on = '2026-11-18T22:28:00.000Z' WHERE connected_on LIKE '2026-11-29%'
  AND rider_id IN (SELECT rider_id FROM riders WHERE peloton_username = 'KeepOnSmiling' COLLATE NOCASE);  -- 11/18 5:28pm ET
UPDATE strava_links SET connected_on = '2026-11-24T21:29:00.000Z' WHERE connected_on LIKE '2026-11-29%'
  AND rider_id IN (SELECT rider_id FROM riders WHERE peloton_username = 'phil_d_burn' COLLATE NOCASE);  -- 11/24 4:29pm ET
UPDATE strava_links SET connected_on = '2026-11-25T00:21:00.000Z' WHERE connected_on LIKE '2026-11-29%'
  AND rider_id IN (SELECT rider_id FROM riders WHERE peloton_username = 'SourdoughBagels' COLLATE NOCASE);  -- 11/24 7:21pm ET
UPDATE strava_links SET connected_on = '2026-11-25T01:31:00.000Z' WHERE connected_on LIKE '2026-11-29%'
  AND rider_id IN (SELECT rider_id FROM riders WHERE peloton_username = 'BigRed_in_KY' COLLATE NOCASE);  -- 11/24 8:31pm ET
