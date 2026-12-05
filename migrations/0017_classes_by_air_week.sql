-- Sync reads only the classes that aired near the rides it was sent (by air time), and the profile reads each
-- program's last week with one seek instead of every class of every program.
CREATE INDEX classes_by_air ON classes (air_epoch);
CREATE INDEX classes_by_week ON classes (challenge_id, week);
