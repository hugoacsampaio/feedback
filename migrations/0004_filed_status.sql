-- A report routed into another repository stops asking for attention here.
--
-- `--file` marked reports `triaged`, which is an OPEN status — so recommendations
-- filed into another app's repo went on printing at
-- every session start for days, and the alert issue in this repo could not
-- close. The queue could only reach zero by hand-marking them `fixed`, which
-- would claim the work was done when it had only been moved. Neither existing
-- status was true, so there is a fifth.
--
-- `filed` means: an issue exists for this in the app's own tracker, and that
-- tracker owns it now. It is deliberately NOT in OPEN_STATUSES.
--
-- Unlike 0002 and 0003 this is not an ADD COLUMN — SQLite cannot widen a CHECK
-- constraint in place, so the table is rebuilt. The ordering property from
-- TODO.md still holds and for the same reason: the new CHECK is a SUPERSET of
-- the old one, so the old Worker keeps working against the new schema (it never
-- writes 'filed'), and a rolled-back Worker reading a 'filed' row simply omits
-- it from the default list. Apply this BEFORE `wrangler deploy`, as always.
--
-- Nothing references `reports`, so dropping it orphans no foreign key; it is
-- the child in the one relationship it has.

CREATE TABLE reports_new (
  id         TEXT PRIMARY KEY,
  app_id     TEXT NOT NULL REFERENCES apps (id),
  body       TEXT NOT NULL,
  email      TEXT,
  page_url   TEXT,
  user_agent TEXT,
  viewport   TEXT,
  build_id   TEXT,

  status     TEXT NOT NULL DEFAULT 'new'
             CHECK (status IN ('new', 'triaged', 'filed', 'fixed', 'wontfix')),

  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,

  kind       TEXT NOT NULL DEFAULT 'bug'
             CHECK (kind IN ('bug', 'recommend', 'praise', 'complaint')),
  subject    TEXT
);

-- Columns named rather than `SELECT *`: 0002 appended kind and subject after
-- the timestamps, so positional order is a fact about migration history and not
-- something to rely on here.
INSERT INTO reports_new
  (id, app_id, body, email, page_url, user_agent, viewport, build_id,
   status, created_at, updated_at, kind, subject)
SELECT
   id, app_id, body, email, page_url, user_agent, viewport, build_id,
   status, created_at, updated_at, kind, subject
FROM reports;

DROP TABLE reports;

ALTER TABLE reports_new RENAME TO reports;

-- Both indexes are recreated: dropping a table drops its indexes with it, and
-- these are the two triage queries 0001 and 0002 exist to serve.
CREATE INDEX reports_triage ON reports (app_id, status, created_at DESC);
CREATE INDEX reports_by_kind ON reports (app_id, kind, created_at DESC);
