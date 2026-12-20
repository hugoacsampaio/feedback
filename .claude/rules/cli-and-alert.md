---
paths:
  - "scripts/bugs.ts"
  - "scripts/nag.ts"
  - "scripts/notify.ts"
  - "scripts/register-app.ts"
  - "test/notify.test.ts"
  - ".github/workflows/alert.yml"
  - ".dev.vars*"
---
<!--
front-matter
slot: CONSTRAINTS
reader: a session that edits a CLI, the alert poller or its workflow
cadence: when a CLI or the alert path changes
last-reviewed: 2026-11-11
-->

# The CLIs and the alert channel

## The CLIs

- `npm run bugs` needs a `FEEDBACK_TOKEN` in `.dev.vars` (gitignored; see the comment there) and, for anything beyond
  the `localhost:8787` default, a `FEEDBACK_URL`. It refuses to run without a token rather than guessing.
- `npm run nag` reads the same two and prints the waiting count, or nothing at all. It is **not** a check and
  deliberately exits 0 on every path, including no token: it runs from a `SessionStart` hook in
  a Claude Code settings file, and a hook that errors on a flaky network gets deleted along with the alert. **That hook
  lives outside this repo**, so nothing here tests it and a fresh clone does not inherit it.
- `npm run register` writes to the app registry through `wrangler d1 execute`, so it needs account credentials, not a
  token. **It defaults to `--local`; `--remote` is the deployed database**, and every line it prints names which one it
  used. Local runs need `npx wrangler d1 migrations apply DB --local` first. The argument is the origin the app is
  *served from*, not its repository and not a URL with a path. It refuses one that carries a path rather than quietly
  registering the first two thirds of it, a mistake already made once.

## The alert channel is a cron in GitHub, and GitHub switches crons off

**A scheduled workflow is disabled after 60 days with no commit to `main`.** It stops silently: no run, no failure,
no red tick. GitHub emails the repo owner once; nothing in this repo can prevent or detect it from the inside.

**It is also slow to start, and delivers a fraction of what it asks for.** GitHub delays scheduled workflows under
load and drops short intervals first. Measured 2026-09-13: the workflow landed on `main` at 15:08 and had produced
**no** schedule-triggered run by 15:45, while running correctly on every manual dispatch. Measured again 2026-09-17,
once it had started: runs arrive **hours apart** against a `*/15` cron, far fewer than the 96 a day requested.

So **feedback going quiet is not evidence that no feedback arrived.** Check whether `alert.yml` still runs before
believing an empty queue: `gh run list --workflow alert.yml --json event,createdAt`, and look for
`"event": "schedule"` rather than a green tick on a dispatch you triggered. `npm run nag` reads the service directly
and is unaffected, which makes it the second opinion.

**The alert issue and the weekly digest show totals only** (urgent and calm counts, and the oldest report's age), with no app ids and no kinds (Hugo, 2026-12-20). The console log of the poller prints counts only too.

**The alert is allowed to know counts and nothing else.** `GET /reports/summary` exists to keep it that way: the
poller runs in GitHub Actions, whose logs outlive the run and cannot be deleted, so it must never fetch the route that
returns whole reports. `test/notify.test.ts` enforces that by reading `scripts/notify.ts`'s own source, so **prose in
that file is scanned too**, and the first draft of its header failed its own test by quoting the path it forbids. Name
the route there; never spell it.
