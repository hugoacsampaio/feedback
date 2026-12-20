-- What a report IS, not what triage has done with it.
--
-- `status` already answers "have I dealt with this"; this answers "what was I
-- sent". They are deliberately separate columns: PATCH sets status and must
-- never touch kind, because kind is what the reporter said and is not ours to
-- revise.
--
-- DEFAULT 'bug' is what makes this a zero-backfill migration and what lets
-- example-app's already-deployed embed keep posting unchanged — it sends no
-- `kind` and means the thing this service was built for.
--
-- Note SQLite does not apply a CHECK added via ADD COLUMN to existing rows. It
-- does enforce it on every insert, which is the case that matters; the existing
-- rows all take the default and satisfy it anyway.
ALTER TABLE reports ADD COLUMN kind TEXT NOT NULL DEFAULT 'bug'
  CHECK (kind IN ('bug', 'recommend', 'praise', 'complaint'));

-- What the message is ABOUT, when the reader was looking at something specific
-- — a region, a place. Its own column rather than folded into `body` because
-- triage scans it: "twelve recommendations, three of them about Exampleland" is a
-- question you can answer with a column and not with prose.
ALTER TABLE reports ADD COLUMN subject TEXT;

-- "Every recommendation for app X, newest first". The triage query that did not
-- exist before this migration, added with the column rather than once the list
-- is slow enough to notice — same reasoning as reports_triage in 0001.
CREATE INDEX reports_by_kind ON reports (app_id, kind, created_at DESC);
