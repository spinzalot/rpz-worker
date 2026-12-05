-- Data: Charlotte's 45 min Power Zone EDM Ride, aired Fri 2026-12-04, added to CW-PZ (Charlotte's PZ Cleaners).
-- The air time of day isn't on sourdoughrides.com; 06:30 UTC (her London live time, like the Nov 27 class) is used.
-- Matching also accepts a class aired within 12 hours with the same length, title and instructor, so riders are
-- credited even if the real time differs.
-- Only where CW-PZ exists (so test databases, seeded after migrations, are untouched); a re-run adds nothing.
INSERT OR IGNORE INTO classes (challenge_id, peloton_class_id, class_key, title, instructor, length_min, type, air_epoch,
                               week, slot, retired, added_on, source, seq)
SELECT 'CW-PZ', '61bd2a083ba54aa8b59cb169f3070f7c', '1796365800|45|45 min power zone edm ride', '45 min Power Zone EDM Ride',
       'Charlotte Weidenbach', 45, 'PZ', 1796365800, NULL, '', 0, '2026-12-05', 'Library',
       (SELECT COALESCE(MAX(seq), 0) + 1 FROM classes)
WHERE EXISTS (SELECT 1 FROM challenges WHERE id = 'CW-PZ');

-- Riders see the "sync" prompt for CW-PZ (anyone who already rode it gets credit on their next sync).
UPDATE challenges SET library_refreshed_on = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 'CW-PZ';
