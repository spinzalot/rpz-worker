-- Beta feedback riders send from the app (Settings › Feedback). Admins read it in the app; when the
-- FEEDBACK_WEBHOOK secret is set, each one is also posted to that Discord channel.
CREATE TABLE feedback (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  rider_id    TEXT NOT NULL,
  username    TEXT NOT NULL DEFAULT '',    -- Peloton username when sent
  message     TEXT NOT NULL,               -- up to 2,000 characters
  context     TEXT NOT NULL DEFAULT '',    -- what the app was showing, and the device (up to 300)
  created_at  TEXT NOT NULL                -- ISO time
);
CREATE INDEX feedback_by_rider ON feedback (rider_id, created_at);
