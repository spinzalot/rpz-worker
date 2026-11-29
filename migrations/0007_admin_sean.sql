-- Sean (sourdoughrides.com) as an admin, by Peloton username. Does nothing in an empty database.
INSERT OR IGNORE INTO admin_riders (rider_id)
  SELECT rider_id FROM riders WHERE peloton_username = 'SourdoughBagels' COLLATE NOCASE;
