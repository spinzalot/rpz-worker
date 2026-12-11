-- Data: another Charlotte 60 min Power Zone Endurance Ride, aired Fri 2026-12-11 12:30 AM CST (06:30 UTC),
-- added to CW-PZ (Charlotte's PZ Cleaners) (Jim, Dec 11 2026).
-- Only where CW-PZ exists (so test databases, seeded after migrations, are untouched); a re-run adds nothing.
INSERT OR IGNORE INTO classes (challenge_id, peloton_class_id, class_key, title, instructor, length_min, type, air_epoch,
                               week, slot, retired, added_on, source, seq)
SELECT 'CW-PZ', '118543f8ef8d449a8fccd1e2c645f983', '1796970600|60|60 min power zone endurance ride',
       '60 min Power Zone Endurance Ride', 'Charlotte Weidenbach', 60, 'PZE', 1796970600, NULL, '', 0, '2026-12-11',
       'Library', (SELECT COALESCE(MAX(seq), 0) + 1 FROM classes)
WHERE EXISTS (SELECT 1 FROM challenges WHERE id = 'CW-PZ');

-- Riders see the "sync" prompt for CW-PZ (anyone who already rode it gets credit on their next sync).
UPDATE challenges SET library_refreshed_on = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 'CW-PZ';
