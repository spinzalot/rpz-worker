-- Verified by sync: Rides Sync reads the rider's own Peloton account (/api/me) and sends its user id (32 hex
-- characters). The first sync whose Peloton username matches the rider's stores the id and the date; later syncs
-- with the same id and a new username rename the rider. One Peloton id belongs to one account (unique when set).
ALTER TABLE riders ADD COLUMN peloton_user_id TEXT;
ALTER TABLE riders ADD COLUMN verified_on TEXT;
CREATE UNIQUE INDEX riders_by_peloton_id ON riders (peloton_user_id) WHERE peloton_user_id IS NOT NULL;
