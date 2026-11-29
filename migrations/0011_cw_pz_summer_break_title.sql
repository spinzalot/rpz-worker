-- Fix: Peloton titles this class "30 min Summer Break Power Zone Endurance" (no "Ride"), so riders' rides of it
-- didn't match the title added in 0010. Correct the title and its key, and prompt riders to sync again.
UPDATE classes SET title = '30 min Summer Break Power Zone Endurance',
                   class_key = '1722229200|30|30 min summer break power zone endurance'
 WHERE challenge_id = 'CW-PZ' AND peloton_class_id = 'fc684ac133614494a211a746f27efc8a';

UPDATE challenges SET library_refreshed_on = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 'CW-PZ';
