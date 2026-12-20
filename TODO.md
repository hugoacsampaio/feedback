# Roadmap — v1 shipped; M14 (suggestions) 2026-09-05; CI 2026-09-10; M15 (alerts) and M16 (filing) 2026-09-13; M17 (filed) 2026-09-17

<!--
front-matter
slot: WORK
reader: a session starting work
cadence: every milestone
last-reviewed: 2026-09-17
-->

> ## Start here
>
> The deploy gate stays off here (my shared project template's deploy-gate milestone, 2026-11-17; the template is private to me and not part of this repo). It checks
> only figure code, and this repo has none (`DECISIONS.md`, 2026-10-29), so it
> could never fire.
>
> v1, M14, M15, M16 and M17 have shipped. No feature work is planned.
> Open-sourcing (Step 7) was declined on 2026-08-31 and approved on 2026-12-20 (`DECISIONS.md`). The shipped milestone sections are
> in `TODO-shipped.md`. Find one by its ID, for example
> `grep -n '^# M16' TODO-shipped.md`.
>
> The gate is `npm run check`. Run it before and after a change. A change
> with a migration also needs the two-command deploy in the next section.
>
> Bugs and small asks go to GitHub Issues. New planned work goes in this
> file, as a milestone with its ID in the heading.
>
> To resume in a cold session, paste: "Read CLAUDE.md, then the Start here
> note in TODO.md, and say what you will work on next."

## Deploying a schema change — read before the next deploy

`npm run deploy` refuses a tree with uncommitted changes, runs `npm run check`
and `wrangler deploy`, then moves the `deployed` branch to HEAD and pushes it
(`npm run mark-deployed`). The screens check reads `origin/deployed`. It does **not** apply
migrations, and nothing in it notices that one is pending. Deploying a Worker
that reads a column the database does not have yet is a 500 on every read.

So a change with a migration is two commands, in this order:

```sh
npx wrangler d1 migrations apply feedback --remote
npm run deploy
```

This ordering is safe in both directions for M14 specifically: the new columns
are additive with a `DEFAULT`, so the old Worker keeps working against the new
schema, and applying the migration first means the new Worker never meets the
old one. A future migration that *removes* or *renames* something would not
have that property and needs thinking about separately.

**`0004_filed_status.sql` is the first one that is not an ADD COLUMN** — SQLite
cannot widen a CHECK constraint in place, so it rebuilds `reports`. It keeps the
safe-in-both-directions property anyway, and for a reason worth checking against
rather than assuming: the new CHECK is a SUPERSET of the old one, so the old
Worker never writes a value the new schema rejects, and a rolled-back Worker
reading a `filed` row just leaves it out of the default list. **Test the superset
property before trusting this shape again** — a rebuild that NARROWS a CHECK
breaks the old Worker the moment it writes.

## Where things stand

| Step | Contains | State |
| --- | --- | --- |
| **1–2** ✅ | Worker, D1 schema, `POST /report`, the origin allowlist | shipped 2026-08-20 |
| **3** ✅ | The authed `GET /reports` and `PATCH /reports/:id` | shipped 2026-08-20 |
| **4** ✅ | The embed — button, modal, Access identity | shipped 2026-08-22 |
| **5** ✅ | `npm run bugs`, the triage CLI | shipped 2026-08-22 |
| **6** ✅ | Deploy, `npm run register`, Example App integration | shipped 2026-08-22 |
| **7** | Preparing to open source | ✅ declined 2026-08-31, reversed and done 2026-12-20 — see `DECISIONS.md` |
| **M14** ✅ | Reports have a `kind`, and a recommendation is untrusted input | shipped 2026-09-05, one commit with no section here; `DECISIONS.md`, 2026-09-05 |
| **CI** ✅ | `.github/workflows/gate.yml` — runs `npm run check` and nothing else | shipped 2026-09-10 |
| **Template port** ✅ | `CLAUDE.md` against my shared project template: delta recorded and ported | shipped 2026-09-10 |
| **M15** ✅ | The alert channel — two lanes, counts only, one GitHub issue | shipped 2026-09-13 |
| **M16** ✅ | A report becomes an issue in its own app's repo, from the registry | shipped 2026-09-13 |
| **M17** ✅ | A filed report leaves the queue — the `filed` status | shipped 2026-09-17 |
| **Template alignment** ✅ | `CLAUDE.md` reconciled against my shared project template 2026-09-15 | shipped 2026-09-17 |
| **Backfill** ✅ | my shared project template's documentation kit: front matter, `ARCHITECTURE.md`, the doctor vendored | shipped 2026-09-24 |

# Deliberately not built

From `PROMPT.md`, and still true: screenshots, console-error capture, email
notifications, a web admin UI, attaching reports to git commits. Any of these
might earn their way in; none is needed to find out whether people use the button
at all.

**`--disable` and `--enable` for `npm run register`.** `disabled_at` is honoured
by `lookupActiveApp` and shown by `--list`, but setting it today means a
hand-written `wrangler d1 execute`. Worth adding the first time an app is
actually retired, and not before.
