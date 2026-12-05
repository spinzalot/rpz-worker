-- Data: three classes added to PZ60Plus (Jim, Dec 5 2026). Titles as Peloton gives them (from sourdoughrides.com,
-- without its "with <instructor>"); air times from the Peloton app, Central time:
--   60 min Two for One Power Zone Ride      Ben & Matt     Sat 2026-11-21 7:00 AM CST (13:00 UTC)
--   120 min Power Zone Endurance Ride       Erik Jäger     Mon 2026-11-02 11:00 AM CST (17:00 UTC; German class)
--   60 min Halloween Power Zone Endurance   Matt Wilpers   Sat 2026-10-31 7:00 AM CDT (12:00 UTC; no "Ride" in the title)
-- Only where PZ60Plus exists (test databases are seeded after migrations); a re-run adds nothing.
INSERT OR IGNORE INTO classes (challenge_id, peloton_class_id, class_key, title, instructor, length_min, type, air_epoch,
                               week, slot, retired, added_on, source, seq)
SELECT 'PZ60Plus', v.id, v.k, v.title, v.instructor, v.len, v.type, v.air, NULL, '', 0, '2026-12-05', 'Library',
       (SELECT COALESCE(MAX(seq), 0) FROM classes) + v.n
FROM (SELECT 1 AS n, '6bdb9764ecb84d389aa7c52bcd62a1fb' AS id, '1795266000|60|60 min two for one power zone ride' AS k,
             '60 min Two for One Power Zone Ride' AS title, 'Ben Alldis & Matt Wilpers' AS instructor, 60 AS len, 'PZ' AS type, 1795266000 AS air
      UNION ALL SELECT 2, '834acdb412da4d07ad0171caabc1e5f4', '1793638800|120|120 min power zone endurance ride',
             '120 min Power Zone Endurance Ride', 'Erik Jäger', 120, 'PZE', 1793638800
      UNION ALL SELECT 3, '8e93c376c19d42b296197a199dbb181e', '1793448000|60|60 min halloween power zone endurance',
             '60 min Halloween Power Zone Endurance', 'Matt Wilpers', 60, 'PZE', 1793448000) AS v
WHERE EXISTS (SELECT 1 FROM challenges WHERE id = 'PZ60Plus');

-- Riders who show PZ60Plus are asked to sync (these aired before most riders' recent rides, so a full sync).
UPDATE challenges SET library_refreshed_on = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 'PZ60Plus';
