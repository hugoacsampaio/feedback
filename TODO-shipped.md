# Shipped milestones

<!--
front-matter
slot: HISTORY
reader: a session looking up a shipped milestone by its ID
cadence: when a milestone ships
last-reviewed: 2026-10-18
-->

Each section below moved here verbatim from `TODO.md` when it shipped, or
when it was declined. Its
one-line row stays in `TODO.md`, under "Where things stand". Never read this
file whole. Grep it by milestone ID or keyword.

# Documentation backfill to my shared project template v2.2.5 — 2026-09-24

*"My shared project template", here and below, is my private template, not part of this repo.*

my shared project template's `TODO.md`, _Phase 3 · Estate backfill_, wave 2, run from
the `docs/retrofit.md` of my shared project template at v2.2.5. `DECISIONS.md`,
2026-09-24, holds each call and its verification.

- [x] Save each tracked document's last content date before the first edit
- [x] Doctor run from my shared project template with `--root`, `--only D11` then whole
- [x] STRUCTURE filled by `ARCHITECTURE.md`
- [x] Front matter on every tracked document; `docs/OWNERSHIP.md` generated
- [x] `CLAUDE.md` read against the whole template, global rules made
      pointers, Git authority fixed, marker at 2026-09-24
- [x] `gate.yml` aligned to its template, pins kept; `dependabot.yml`
      already aligned at 2026-09-19
- [x] Audit standard in `docs/AUDIT_PROMPT.md` and `docs/audits/README.md`
- [x] Doctor, its selftest, its profiles and `check-vendored` vendored at
      v2.2.5; selftest and `check-vendored .` in the gate, Prettier and ESLint
      kept off them
- [x] Verified by breaking: D12 twice, D6 once, a flipped vendored byte, the
      gate without the selftest
- [x] Every line removed from `CLAUDE.md` found again or recorded
- [x] Diff reviewed by a code-reviewer subagent
- [x] Pushed, and the CI run on that commit is green

---

# M17 — a filed report leaves the queue `[needs-review]` — shipped 2026-09-17

**Why:** M16 routed reports into the repository that owns them and then marked
them `triaged`, which is an OPEN status. So routing changed nothing anybody
could see: the recommendations filed into another app's repo were
still printing at every session start days later, and still
holding the alert issue open. The queue could only reach zero by hand-marking
them `fixed`, which would claim work that had only been moved.

- [x] `migrations/0004_filed_status.sql` — a fifth status, `filed`. A table
      rebuild rather than an ADD COLUMN, because SQLite cannot widen a CHECK in
      place; both indexes recreated, all columns named rather than `SELECT *`
- [x] `filed` sits OUTSIDE `OPEN_STATUSES`, which is the whole change in one
      line. `triaged` stays in: it means somebody looked and the work is still
      this queue's
- [x] `filed` has no hand-settable CLI flag. `MARK_FLAGS` derives from
      `STATUSES`, so a fifth status would have produced `--filed` — one letter
      from `--file`, same argument, opposite effect
- [x] `src/routes/reports.ts`'s two `fail(400, …)` messages build their list of
      valid statuses from `STATUSES` rather than naming four by hand
- [x] Six new tests in `test/file-report.test.ts`: the filed report is gone from
      the default list and from `GET /reports/summary`, still findable under
      `--status filed`, an unfiled report is untouched, `--filed` is refused
      without marking anything, and both 400 messages name `filed`
- [x] Each new assertion broken on purpose: marking `triaged` again, putting
      `filed` back into `OPEN_STATUSES`, making `--filed` hand-settable, and
      reverting both error messages to literals each fail the test that claims
      to catch them
- [x] **252 tests**, `npm run check` run 2026-09-17
- [x] code-reviewer run in full — no functional defect. It found three places
      still naming exactly four statuses and a pointer to a `DECISIONS.md` entry
      that did not exist yet; all four fixed
- [x] Migration applied `--remote` BEFORE `wrangler deploy`, in that order,
      2026-09-17. **The rebuild was fingerprinted on both sides** rather than
      trusted: the report, body-byte, app, kind and subject counts matched before and
      after, and `reports_triage` and `reports_by_kind` both read back from
      `sqlite_master`. A row count alone would not have caught a column silently
      emptied by a bad `INSERT … SELECT`
- [x] The already-filed reports moved to `filed` by re-running
      `--file` on each. **The duplicate guard did the work**: each
      found its existing issue, created nothing, and re-marked
      the report — which is the half-done-run path M16 built, used for real
- [x] `npm run nag` silent, `GET /reports/summary` returning `groups: []`, and
      `--status filed` still listing the moved reports. Measured against the
      deployment
- [x] The alert issue closed **by the alert's own state machine** on the next run,
      not by hand — 2026-09-17
- [x] CI green on `main`, **252 of 252 tests read out of the
      run log**, not inferred from the tick

**`[needs-review]` because it qualifies twice:** a schema change, and a change
to what an authed route accepts and to how a report is stored.

## What this does not do, on purpose

- **`filed` is not `fixed`.** The work is not done on the site. The issue in
  the other repository is where that question now lives.
- **Nothing backfills.** The reports already filed are moved by
  hand, once, because a migration that rewrites triage decisions cannot tell a
  report that was filed from one somebody triaged by hand.

---

# M16 — a report becomes work in the right repo `[needs-review]` — shipped 2026-09-13

**Why:** there are two travel apps. `example-app` and `example-guides` both
file reports and track their work in different repositories, so "turn this
report into an issue" cannot name either one.

- [x] `migrations/0003_app_repo.sql` — nullable `repo` on `apps`, zero backfill
- [x] `isValidAppRepo` in `src/lib/apps.ts` — `owner/name`, narrow enough that
      it cannot become a URL, a path, or anything but a `--repo` argument
- [x] `GET /apps`, authed — the registry, including disabled apps, carrying no
      report data
- [x] `GET /reports/:id`, authed — a real read, replacing a first version that
      read by PATCHing a report to the status it already held
- [x] `npm run register -- <id> <origin> --repo owner/name` and
      `npm run register -- --set-repo <id> <owner/name>`
- [x] `npm run bugs -- --file <id>` — reads the registry, opens the issue with
      `gh` via `execFile`, marks the report **triaged** (not fixed)
- [x] `test/file-report.test.ts` — 18 cases, including two apps filing into two
      repositories from one command
- [x] Each new assertion broken on purpose: hardcoding one repo, putting the
      reporter's email and page URL in the issue body, and marking `fixed`
      instead of `triaged` each fail the test that claims to catch them
- [x] Migration applied `--remote` BEFORE `wrangler deploy`, in that order
- [x] Both apps registered against their repositories, read back with
      `npm run register -- --list --remote`
- [x] Walked for real: the waiting reports for another app were filed as issues
      in that app's repo, each checked to carry
      no reporter email, page URL, user agent or viewport
- [x] code-reviewer run in full — no defect at reporting confidence. It raised
      a create-then-mark race that could double-file on a retry, at ~60
      confidence; fixed anyway, because the cost of being wrong lands in another
      repository
- [x] `--file` searches the target repo for the report id before creating, and
      **refuses rather than creating when that search itself fails**. Verified
      by breaking the fail-closed branch, and for real by re-filing an already
      filed report: it said "already filed" and opened nothing
- [x] **244 tests** after the guard, `npm run check` run 2026-09-13

**`[needs-review]` because it qualifies three times:** a new authed route, a
schema change, and reporter-submitted text crossing into a repository this
service does not own.

## What this does not do, on purpose

- **No repository is guessed.** An app without one is refused with the command
  that fixes it. Null is a real state.
- **`--file` needs `gh` on the PATH.** It does nothing inside workerd, so the
  seam is an optional `createIssue` on `Deps` and the command says filing is
  unavailable rather than crashing.
- **A repository reference is not checked against GitHub.** A typo registers
  cleanly and fails at `gh issue create`, with GitHub's own words.

---

# M15 — the alert channel `[needs-review]` — shipped 2026-09-13

**The gap it closes:** nothing told me a report had arrived. Reports
sat unread until somebody remembered to pull.

**The shape, decided 2026-09-13** — see `DECISIONS.md` for why each half is what
it is:

- **Two lanes.** `bug` interrupts. `recommend`, `praise`, `complaint`
  accumulate and arrive as a weekly round-up.
- **Counts leave D1; content never does.** `GET /reports/summary` is a separate
  authed route returning app id, kind, status, count and the oldest timestamp.
- **GitHub Issues are the doorbell, not the filing cabinet.** One reused issue
  in this repo, labelled `feedback-alert`, open while anything waits.
- **Cloudflare email was ruled out**, not deferred: no custom domain, so no
  DNS to sign mail with.

- [x] `URGENT_KINDS` / `isUrgent` in `src/lib/schema.ts` — the lane rule
- [x] `GET /reports/summary`, authed, counts only
- [x] `?subject=` on `GET /reports`, with LIKE wildcards escaped
- [x] `npm run bugs --subject <place>`
- [x] `scripts/lib/notify.ts` — lanes, rendering, the `decide()` state machine
- [x] `scripts/notify.ts` — the Actions poller
- [x] `npm run nag` — the local half, always exits 0
- [x] `.github/workflows/alert.yml` — every 15 min, plus Mondays 08:00 UTC
- [x] Tests: `test/summary.test.ts`, `test/notify.test.ts`, `?subject=` cases in
      `test/reports.test.ts`. **222 tests, up from 173** — `npm run check` run
      2026-09-13.
- [x] Each new assertion broken on purpose first: leaking `subject` into the
      summary SELECT, reversing the router ordering, and dropping the LIKE
      escaping each fail the test that claims to catch them
- [x] Deployed and checked against the deployment 2026-09-13 by `curl`:
      unauthed 401, wrong token 401, `PATCH` 405, authed 200 with live counts
- [x] `FEEDBACK_URL` repo variable, `FEEDBACK_TOKEN` repo secret and the
      `feedback-alert` label created — each verified by reading state back with
      `gh variable list` / `gh secret list` / `gh label list`, not from the
      command's own confirmation
- [x] code-reviewer run in full, per CLAUDE.md's risk gate — no defect at
      reporting confidence; it raised the Monday-08:00 cron collision, fixed by
      queueing runs instead of cancelling them
- [x] Merged with the gate green in CI — **222 tests read out of the run
      log**, not inferred from the tick
- [x] Walked end to end 2026-09-13 against `main`: a manual run opened the alert issue, a
      second run decided `update` and posted no comment, and a digest run posted
      the weekly round-up. The published body was checked for every free-text
      field name and carries none
- [x] A `SessionStart` hook runs the nag. It lives in the owner's Claude Code settings file,
      NOT in this repo — the reports come from other apps, so a project-scoped
      hook announced them in the one place they were least useful. The project
      copy was added and removed the same day; see `DECISIONS.md`
- [x] `sharp` lifted past a high advisory by an `overrides` entry. It is a
      dev-only transitive under miniflare, so `check:deps --omit=dev` never saw
      it and the gate was green with the alert open

**`[needs-review]` because it qualifies twice:** a new authed read route, and a
new path by which data could leave the service. No Cloudflare Access rule
changed, so there is no Access rejection box on this phase.

## The box that was open — closed 2026-09-17

- [x] **A schedule-triggered alert run has been observed.** Measured
      2026-09-17 by
      `gh run list --workflow alert.yml --json event,createdAt,conclusion`:
      schedule-triggered runs going back to 2026-09-14, every one `success`.
      GitHub's scheduler started on its own, as the note below predicted it
      might; nothing was changed to make it.

      **The cadence is not what `alert.yml` asks for, and that is the finding.**
      The cron is `*/15`. The observed spacing on
      2026-09-15 to 2026-09-17 is **hours** rather than minutes.
      GitHub is dropping the large majority of the firings, which is what its
      own documentation warns about for short intervals under load.

      **Nothing is being changed about it.** A few checks a day is a doorbell
      that works, `npm run nag` reads the service directly at every session
      start and is unaffected, and lengthening the cron to `*/30` or hourly
      would ask for what is already being delivered while making the honest
      promise worse. **What matters is that the promise in prose now matches
      what was measured**: five to fifteen minutes was never true, and several
      hours is.

## What this does not do, on purpose

- **No push within seconds.** GitHub's cron is approximate, and "approximate"
  was measured on 2026-09-17 as **hours** between schedule-triggered
  runs against a `*/15` cron. Several hours is the honest promise. This said
  five to fifteen minutes until that measurement; day one saw no scheduled run
  at all.
- **No place names in the alert.** "Pointer only" was chosen on 2026-09-13, so
  the issue says *3 recommendations*, never *3 about Exampleland*. Turning that on is
  a one-line change to `describeLine` plus `subject` in the summary SELECT — and
  it would put reporter-typed text into GitHub, which is the whole thing this
  design avoids. Decide it deliberately or not at all.
- **Nothing reaches a phone if the workflow is disabled.** GitHub switches off a
  scheduled workflow after 60 days with no commit to `main`, and says nothing in
  the repo. See `CLAUDE.md`.

---

# Step 7 — preparing to open source — declined 2026-08-31, reversed 2026-12-20

See `DECISIONS.md`, 2026-12-20: the repo was open-sourced as a single cleaned commit. The old scrub plan was removed from this file.

---

# CI — the gate runs on push and PR — ✅ 2026-09-10

`.github/workflows/` did not exist, while
`package.json` had defined the five-step gate since 2026-08-31. The gate was
written and nothing ran it, on a deployed Worker that takes cross-origin POSTs
into D1.

Risk question (`CLAUDE.md`, "Before starting a feature"): **no.** A workflow
file adds no route, changes nothing the embed accepts, changes nothing a
reporter can submit, and creates no data path — the deployed Worker is
byte-identical. It matches "renaming an internal function, no behaviour
change" and "copy or styling changes with no new data path", and none of the
four yes-examples. Self-reviewed; `code-reviewer` not run.

- [x] `.github/workflows/gate.yml` runs `npm run check` and nothing else
- [x] The gate needed no changes to run in CI — proved, not assumed. See
      `DECISIONS.md`, 2026-09-10.
- [x] `permissions: contents: read`; the workflow never deploys and is given
      no Cloudflare credentials
- [x] `fetch-depth: 0`, kept deliberately though no check reads git history
      today (`grep` for `git log|rev-list|ls-files|rev-parse|blame|diff` over
      `scripts/` and `src/`: none)
- [x] A step that fails if CI's Node is below `engines.node`
- [x] **First CI run observed green** — 2026-09-10, 1m5s,
      **173 of 173 tests**, the same count as locally. Not inferred from a
      green tick: the log was read for the test count, the toolchain line and
      the embed budget.

**If a run goes red, fix forward.** Read the failure, correct the workflow or
the gate, push again. Do not revert the workflow to make the red go away and
do not weaken a check to get green — a gate loosened to pass is worse than no
gate.

**Deliberately not in this workflow**, and each omission is a decision rather
than a gap:

- No `google-chrome --version` step (my shared project template's). This repo has no
  browser tests, so the step would assert nothing.
- No coverage report or upload. There is no `coverage` script, so
  `npm run coverage --if-present` is a silent no-op and the artifact upload has
  nothing to find. An empty box, by this repo's own rule.
- **No deploy.** `npm run deploy` needs Cloudflare credentials; this workflow
  is given none, and that is the point.

---

# CLAUDE.md vs my shared project template — delta recorded and ported, 2026-09-10 ✅

**Why this is written down rather than remembered.** It was derived in a
session and lived only in that session's scrollback, which is not a record. A
fresh session must be able to act on it from this file alone.

**The comparison, as it stood before the port.** This repo's `CLAUDE.md` was
at `template-version: 2026-09-06`; my shared project template's `templates/CLAUDE.md` is at
`2026-09-09`. It is now at `2026-09-09`. The
template is unfilled — it is `{{PLACEHOLDER}}`s — so a refresh means porting
*sections*, not merging prose. Section headings present in the template and
absent here, one line each:

| Template section | What it says | Applies here? |
| --- | --- | --- |
| `### A vendored script is a copy, and a copy drifts` | CI has no plugin cache, so a check resolving a tool through `$HOME` finds nothing, reports it could not determine anything, and degrades to not gating — invisibly. Vendored copies carry a header naming canonical + a SHA256 so CI can verify the copy without a shared project template. | **Yes, highest value.** `scripts/check-toolchain.ts` is a port from example-app with no such header. Nothing here resolves through `$HOME` — proved by the `env -i` run on 2026-09-10 — so this is a rule worth having, not a live defect. |
| `### Bugs go to GitHub Issues; TODO.md holds planned work` | The boundary, plus: cite an issue rather than copying it, write cross-repo refs as `owner/repo#12` never bare, describe shapes not values in issue text, close from the commit. | **Yes.** This task followed exactly that boundary — filed as an issue, phase in `TODO.md`, closed from the commit — while the rule is written nowhere in this repo. |
| `### Never assume. Test the assumption instead` | Check against a file, a command's real output, or git — never memory, never what a document claims about itself. | **Yes.** It is already how this repo works; stating it makes it survive a session that has not read `DECISIONS.md`. |
| `### Automate the verification; do not hand back manual steps` | Run the check, write the assertion, drive the browser. Ask for a blocking permission by name. The bound: automate verification, never authorization — commits and pushes still ask. | **Yes.** The bound is the load-bearing half here. |
| `### Read the repo before asking` | Check whether a file already answers it before putting a question back to the user. | **Yes**, cheap. |
| `### In a comment, describe the shape — never write an instance of it` | A scanner cannot tell your explanation from the thing it explains; a comment quoting the value it warns about gets matched by the check. | **Yes**, and pointed: `scripts/check-embed.ts` asserts on literal needles, and `DECISIONS.md` describes the Access identity response by shape only. |
| `## Traps` | A dedicated section for code that looks safe to simplify but is not. | **Partly.** The content exists here, scattered through "Before you write anything" and "Running it" (the 5-minute embed cache, the TypeScript-7 pin). A reorganisation, not new content. |
| `### Multi-step work is delivered as numbered blocks, each with one owner` | A run of work is emitted up front as numbered blocks, each declaring its owner. | **Judgement call.** Session-shape guidance rather than a fact about this codebase. |
| `### Close a milestone so a fresh session can pick it up` | The test is a fresh session, not a compact: `TODO.md` boxes, `DECISIONS.md` calls, `CLAUDE.md` for a new trap. | **Partly** — "Working agreements" covers the stop-for-review half but not the fresh-session test. |
| `## UI/UX` + `### Building a screen: journey → tokens → artboard → code → proof` | Design-system rules, `DESIGN.md`, artboards, visual regression. | **No.** This repo renders one modal from a hand-rolled embed, has no `DESIGN.md` and no `UX-INTENT.md`. |
| `## The thing that surprises people first` | One named non-obvious fact that costs an hour if missed. | **Already present as prose** — `npm run register` defaulting to `--local`. A heading, not new content. |

## What was ported, and what was left out — 2026-09-10

**Ported**, each adapted to this repo rather than pasted: the vendored-script
rule (naming `scripts/check-toolchain.ts` and the header it does not yet
carry), the Issues/`TODO.md` boundary, "Never assume", "Read the repo before
asking", "Automate the verification" with its authorization bound, "Describe
the shape, never an instance" (pointed at `check-embed.ts`'s two live
scanners), and the fresh-session milestone close. Two bullets were added to
"Working agreements": ask before destructive git operations, and say so if a
requirement looks wrong.

**Left out, deliberately:**

- `## UI/UX` and `### Building a screen` — no rendering surface beyond one
  hand-rolled modal, no `DESIGN.md`, no `UX-INTENT.md`. Porting it would
  install a five-step process for screens this repo does not have.
- `### Multi-step work is delivered as numbered blocks` — session-shape
  guidance rather than a fact about this codebase, and `CLAUDE.md` is
  preloaded into every message.
- `## Traps` as a heading — the content is already here, in "Before you write
  anything" and "Running it". A rename would churn the file without adding a
  trap.
- `## The thing that surprises people first` — already present as prose
  (`npm run register` defaults to `--local`). A heading, not new content.

**The marker moved to `2026-09-09`** — the template's date, the version
aligned to, not the date of the edit. See `DECISIONS.md`, 2026-09-10, on the
marker briefly claiming an alignment that had not occurred.

**`TODO.md` and `DECISIONS.md` still carry inherited markers.** One commit
bumped both to `2026-09-10` under the old edit-date reading; they are back at
`2026-08-31` and `2026-09-02`, the dates they held before. Those dates come
from the old convention and are **not verified alignment dates** — neither
file has been diffed against `templates/TODO.md` or `templates/DECISIONS.md`
(both `2026-08-30`). `README.md` is at `2026-08-31`, likewise unverified. Doing
that comparison is the obvious next maintenance job and was not done here.

**The next refresh is cheaper because of the `also-governs` comments** carried
in with each ported section: they mark which headings came from the template
and which are this repo's own.

---

# Template alignment — reconciled against my shared project template 2026-09-15, on 2026-09-17 ✅

**Measured, not assumed**, by diffing headings against
the `templates/CLAUDE.md` of my shared project template and `templates/gate.yml`.

`CLAUDE.md` was aligned to my shared project template's `2026-09-10` template and my shared project template is
now at `2026-09-15`. One section was genuinely new:

- [x] `### A reviewing session audits and never instructs` — **ported**,
      adapted to name `code-reviewer` and this repo's risk gate rather than the
      shared project template's generic reviewing session. It applies here for a specific reason:
      `CLAUDE.md` is the one file preloaded into feature-dev's subagents, so a
      rule about how a reviewer hands findings back reaches the reviewer.
- [x] Marker moved to `2026-09-15` — **the version aligned to**, and earned by
      this reconciliation rather than by the file having been edited.

**Judged out by name rather than silently dropped**, all three unchanged from
the 2026-09-10 reasoning: `## UI/UX` and `### Building a screen` (no rendering
surface beyond one hand-rolled modal, no `DESIGN.md`), and `### Multi-step work
is delivered as numbered blocks` (session-shape guidance, and this file is
preloaded into every message).

**`.github/workflows/gate.yml` carries `2026-09-08` against a `2026-09-13`
template, and stays there.** The delta was measured and is three steps this repo
excluded on purpose in the CI phase above — a coverage report, an artifact
upload, and a browser-version check for browser tests that do not exist. This
repo is also AHEAD on two action pins (`checkout` v7.0.1 against the template's
v5.1.0). **Nothing to port, so nothing to bump**: moving the marker would assert
a reconciliation that would have changed no line.

`.github/dependabot.yml` is at `2026-09-13`, level with the template.

---

# History notes — moved verbatim from `TODO.md` on 2026-10-19

The dated state notes `TODO.md` carried above and below its "Where things
stand" table.

**v1 shipped on 2026-08-22** — the Worker, the app registry, the embed, and both
CLIs, deployed and walked end to end. A report filed from the button on a
phone arrived carrying the reporter's Cloudflare Access email, and was listed
and marked fixed from `npm run bugs`. That is the definition of done at the end
of `PROMPT.md`, met by a person rather than by a test.

Everything below is written to be picked up cold — you should not need to read
`PROMPT.md` first to know what these mean or why they were specified this way.

**The last v1 criterion is now met in production.** "A report filed from a
second app id is clearly separate" held in the tests against real D1 from the
start — `test/bugs.test.ts` and `test/apps.test.ts` each register two apps and
assert the separation — but waited on a second real app. It has one:
`example-guides` is registered, and
`GET /reports/summary` returns it as its own group, separate from
`example-app`.

**`typescript` bumped to `^6.0.3` (from `^5.9.3`), 2026-08-31 — v15, planned
and run from `example-app`.** See `DECISIONS.md`. `npm run check` verified
this locally; **this repo had no `.github/workflows`, so nothing verified it
in CI** — pre-existing, unrelated to the bump, noted here rather than fixed.
**Fixed 2026-09-10** — see the CI phase below. The bump itself was never
re-verified in CI retroactively; it is simply covered from now on.

**`npm run check:toolchain` added to the gate, same day** — ported unmodified
from example-app, asserts `typescript` resolves to one version. See
`DECISIONS.md`.
