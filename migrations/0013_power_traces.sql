-- Saved Peloton power: a rider's own choice (Settings, off by default) to keep the power, cadence and heart rate
-- of their last 5 rides, so Graph ⚡ can draw them over the class graph without Strava.
ALTER TABLE riders ADD COLUMN power_save INTEGER NOT NULL DEFAULT 0;

-- One row per saved ride, at most 5 per rider (the newest by ride time; older ones are deleted as new ones arrive,
-- and all of them when the rider turns the setting off). Traces are JSON arrays of whole numbers, one per `step`
-- seconds of pedaling time (Peloton's clock, which is also the class graph's).
CREATE TABLE power_traces (
  rider_id   TEXT NOT NULL,
  workout_id TEXT NOT NULL,                       -- Peloton workout id
  class_id   TEXT NOT NULL DEFAULT '',            -- Peloton class (ride) id
  ridden_at  INTEGER NOT NULL,                    -- ride start, epoch seconds
  ftp        INTEGER NOT NULL DEFAULT 0,          -- the rider's FTP for that ride, per Peloton
  step       INTEGER NOT NULL DEFAULT 5,          -- seconds between readings
  watts      TEXT NOT NULL DEFAULT '[]',
  heartrate  TEXT NOT NULL DEFAULT '[]',
  cadence    TEXT NOT NULL DEFAULT '[]',
  saved_on   TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (rider_id, workout_id)
);
CREATE INDEX power_traces_by_time ON power_traces (rider_id, ridden_at);
