# Running the service

<!--
front-matter
slot: WORK
reader: the owner of a deployed copy, registering apps and triaging reports
cadence: when a route, a CLI or the embed tag changes
last-reviewed: 2026-12-20
-->

The commands for registering apps, reading reports and being told when one
arrives. The overview and the deploy steps are in the [README](../README.md).

## Registering an app

A report is refused unless its `data-app` names a registered, enabled app *and*
the request's `Origin` matches what that app registered. A fresh database is
inert until something is in it:

```
npm run register -- <id> <origin>            # the local DB, for `wrangler dev`
npm run register -- <id> <origin> --repo owner/name
npm run register -- --set-repo <id> owner/name  # for an app already registered
npm run register -- <id> <origin> --remote   # the deployed one
npm run register -- --list                   # also takes --remote
```

The origin is the one the app is **served from to a browser** — not its
repository. A URL carrying a path is refused rather than quietly reduced to its
host, so a clone URL cannot register `https://github.com` as a trusted origin;
`https://App.Example:443/` is fine and is stored as `https://app.example`.

The id must be a slug (lowercase letters, digits and hyphens). An id that
already exists is refused rather than moved to a new origin. **`--local` is the
default and every line of output names the target**, because a registry read
from the wrong database looks exactly like an empty one.

Local runs need the schema first — `npx wrangler d1 migrations apply DB --local`.

## Triage

```
npm run bugs                                  # open reports, all apps, newest first
npm run bugs -- --app example-app
npm run bugs -- --status fixed                # or new, triaged, filed, wontfix, all
npm run bugs -- --kind recommend              # or bug, praise, complaint
npm run bugs -- --subject exampleland             # substring, case-insensitive
npm run bugs -- --fix <id>                    # also --triaged, --wontfix, --new
npm run bugs -- --file <id>                   # open an issue in that app's repo
```

`--file` turns one report into a GitHub issue **in the repository that owns the
app**, taken from the registry — there is more than one app here and they track
work in different places, so nothing guesses. An app with no `repo` registered
is refused with the command that sets one. The issue carries the report text,
its subject and its id; the reporter's email, page URL and user agent stay
behind the token.

**Filing marks the report `filed`, which takes it out of the queue.** The work
is the other repository's now, so it stops printing at session start and stops
holding the alert issue open. `filed` is not `fixed`: it says an issue exists,
not that the thing was done. Ask for them with `--status filed`. There is no
`--filed` flag to set by hand — it would sit one letter from `--file` and do the
opposite, and only `--file` knows an issue was actually created.

`--kind` filters what a report IS; `--status` filters what triage has done with
it, and they compose. `--subject` searches the place or region a reader was
writing about — it is what makes a pile of recommendations answerable
("everything anyone said about Exampleland") rather than merely long.

## Being told a report arrived

```
npm run nag                                   # the count, or nothing at all
```

Reports are announced rather than waiting to be remembered. A `bug` opens a
GitHub issue in this repo; recommendations, praise and complaints batch into a
weekly comment on the same issue. The issue stays open while anything waits and
closes when the queue clears, so the nag needs nothing to maintain it.

**How long "announced" takes was measured on 2026-09-17: hours, not minutes.**
`alert.yml` asks for every fifteen minutes and GitHub delivers far fewer
runs than requested, dropping the rest. `npm run nag` reads the
service directly at every session start and is unaffected, which is the half to
rely on.

**The alert carries counts and never content.** `GET /reports/summary` exists
for exactly that: the poller runs in GitHub Actions, whose logs outlive the run,
so it is given a route that cannot return what anybody typed.

`npm run nag` is the local half — it prints the waiting count, or nothing when
there is none, and always exits 0 because it runs from a `SessionStart` hook
rather than as a check. See `.github/workflows/alert.yml` and `DECISIONS.md`,
2026-09-13.

Reads `FEEDBACK_TOKEN` and `FEEDBACK_URL` from the environment or `.dev.vars`
(gitignored — the comment there explains why). `FEEDBACK_URL` defaults to
`http://localhost:8787`, so it runs against `wrangler dev` with no
configuration; every run prints which endpoint it read from, so a local run
and a deployed one are never confused for each other. `FEEDBACK_TOKEN` has no
default and must match whatever is deployed with `wrangler secret put
FEEDBACK_TOKEN` — the CLI refuses to run without one.
