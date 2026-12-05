-- Challenges whose added classes a rider's syncs haven't covered yet (comma-separated ids). Set when an ordinary
-- sync (which reads only recent rides) runs after classes that aired earlier were added; cleared by a full sync.
-- The app asks for a full sync only when the rider shows one of these challenges.
ALTER TABLE riders ADD COLUMN full_owed TEXT NOT NULL DEFAULT '';
