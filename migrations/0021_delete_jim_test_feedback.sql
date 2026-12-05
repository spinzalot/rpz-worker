-- Data: delete Jim's (spinzalot) test feedback sent while trying out Settings › Feedback on Dec 5, 2026.
-- Only his notes sent before this was written; any other rider's notes are untouched.
DELETE FROM feedback WHERE username = 'spinzalot' AND created_at < '2026-12-05T21:40:00.000Z';
