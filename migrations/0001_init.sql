-- Feedback, initial schema.
--
-- No seed data. Registering an app here would put a hostname and an
-- allowlist into the repo, which is public. Apps are registered as data, at
-- deploy time.

CREATE TABLE apps (
  id          TEXT PRIMARY KEY,
  origin      TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  -- Set rather than deleting the row: reports reference the app, and a retired
  -- app's history is the reason to keep it.
  disabled_at INTEGER
);

CREATE TABLE reports (
  id         TEXT PRIMARY KEY,   -- crypto.randomUUID()
  app_id     TEXT NOT NULL REFERENCES apps (id),
  body       TEXT NOT NULL,      -- what the person typed
  email      TEXT,               -- from Access; NULL is a first-class case
  page_url   TEXT,
  user_agent TEXT,
  viewport   TEXT,               -- "390x844"
  build_id   TEXT,

  -- Checked here as well as in the PATCH handler. The handler is the friendly
  -- error; this is the one that holds if a future caller forgets to validate.
  status     TEXT NOT NULL DEFAULT 'new'
             CHECK (status IN ('new', 'triaged', 'fixed', 'wontfix')),

  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- "Every open report for app X, newest first" — the query PROMPT.md gives as the
-- reason D1 was chosen over KV. It exists in the first migration rather than
-- being added once the list is slow enough to notice.
CREATE INDEX reports_triage ON reports (app_id, status, created_at DESC);
