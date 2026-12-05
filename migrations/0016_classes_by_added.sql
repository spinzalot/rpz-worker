-- Which classes a library refresh added, per challenge: lets `me` tell the app the oldest air time among classes added
-- since a rider's last sync, so a refresh with only recent classes needs no full sync (an index seek, not a read of
-- every class in the challenge).
CREATE INDEX classes_by_added ON classes (challenge_id, added_on);
