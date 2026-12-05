-- Saved power: the class's title and length with each saved ride, so Recent rides can name and graph any class
-- (not only program and challenge classes). Rides saved before this have none until Rides Sync saves them again.
ALTER TABLE power_traces ADD COLUMN title TEXT NOT NULL DEFAULT '';
ALTER TABLE power_traces ADD COLUMN length_min INTEGER NOT NULL DEFAULT 0;
