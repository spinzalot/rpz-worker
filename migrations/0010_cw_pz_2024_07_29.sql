-- Data: Charlotte's 30 min Summer Break Power Zone Endurance Ride, aired Mon 2024-07-29 12:00 AM CT (05:00 UTC),
-- found by TheFinder, added to CW-PZ.
-- Only where CW-PZ exists (so test databases, seeded after migrations, are untouched); a re-run adds nothing.
INSERT OR IGNORE INTO classes (challenge_id, peloton_class_id, class_key, title, instructor, length_min, type, air_epoch,
                               week, slot, retired, added_on, source, seq)
SELECT 'CW-PZ', 'fc684ac133614494a211a746f27efc8a', '1722229200|30|30 min summer break power zone endurance ride',
       '30 min Summer Break Power Zone Endurance Ride', 'Charlotte Weidenbach', 30, 'PZE', 1722229200, NULL, '', 0,
       '2026-11-29', 'Library', (SELECT COALESCE(MAX(seq), 0) + 1 FROM classes)
WHERE EXISTS (SELECT 1 FROM challenges WHERE id = 'CW-PZ');

-- Riders see the "sync" prompt for CW-PZ (anyone who already rode it gets credit on their next sync).
UPDATE challenges SET library_refreshed_on = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 'CW-PZ';
