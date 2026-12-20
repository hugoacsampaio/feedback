# Decisions

<!--
front-matter
slot: HISTORY
reader: a session about to change something non-obvious
cadence: every non-obvious call
last-reviewed: 2026-09-19
-->

Non-obvious architectural choices, newest first. Each entry says what was decided,
why, and what it costs — so future-me can tell a deliberate choice from an
accident.

Old entries stay as written even when superseded; a later entry points back
rather than rewriting history.

References like §Identity point at sections of `PROMPT.md`, the original brief.

"My shared project template" in older entries means the owner's private template repo, which is not part of this repo.

---

## 2026-12-20 — The alert issue and digest show totals only

The alert issue body, the urgent comment and the weekly digest comment now show the urgent and calm totals and the
age of the oldest waiting report, and no app ids or kinds. The alert lives in a public repo's issue tracker, and an
app name there tells a stranger which apps use the service. `npm run nag` and `npm run bugs` still list apps, because
they run on the owner's machine. The digest line now says to run `npm run bugs -- --kind recommend` or
`--subject <place>` to see which apps and places.

Verified by: `test/notify.test.ts` ("shows totals and the oldest age, and never an app id"), 2026-12-20.

---

## 2026-12-20 — Open-sourced as a single cleaned commit

Hugo approved making this a public portfolio repo, reversing the 2026-08-31 entry (whose only reason was effort).
The old history holds personal data in early commits and cannot be scrubbed, so it is never published. Instead one
cleaned export of this repo's HEAD becomes the first and only commit of a new public repo, which becomes the only
feedback repo. This repo is renamed `feedback-archive` and archived, private, as the record of its issues and history.
The live Worker, its D1 database and its secret do not change, so no host app needs an edit.

The one exception to leaving old entries as written: in the 2026-08-31 entry the owner's quoted words became a plain
summary, and across the old entries usage counts, commit hashes and CI run, issue or PR numbers that pointed at the
private archive or other repos were dropped. Every decision and its reason stays.

What changed to make the export safe: personal values were removed from tracked files, the gate no longer needs a
global rules folder or sibling repos (checks that read them skip with a notice), and `scripts/check-private.mjs`
fails the gate on an email, an IP address or a word from an owner-kept private list. A LICENSE (MIT), a SECURITY.md
and a README for strangers were added.

Verified by: `npm run check` exit 0; a `git archive` export passes `npm ci`, `npm run check` with an empty HOME,
gitleaks without git, and `check-private` with the private list, all on 2026-12-20.

---

## 2026-12-05 — The screens check compares against the deployed branch

The check compared against `origin/main`, so a screen change that was pushed but not deployed raised no warning
(Hugo's decision of 2026-12-05). The repo had no `deployed` branch. It now starts at the commit that matched the live deploy:
the newest Cloudflare deployment was created 33 seconds before that commit, from the working tree that became it,
and no Worker or screen code changed after it. `doctor.config.json` sets `screens.base` to `origin/deployed`, the
same setting another app of mine uses, so the vendored script stays unedited. `npm run deploy` now refuses
uncommitted changes, because an uncommitted deploy left no record of the live commit, and moves `deployed` forward
after `wrangler deploy` (`npm run mark-deployed`). A fast-forward fetch cannot move the branch backwards.

Verified by: the check exits 1 naming an undeployed screen commit with a `--base` set one commit before it, and exits 0
against `origin/deployed` read from the config, on 2026-12-05.

---

## 2026-10-29 — Aligned to my shared project template v2.8.0: one global rules file, CI runs less

Verified by: `npm run check` and `npm run doctor` exit 0 on 2026-10-29. This repo has no figure code: it stores text reports only. CI runs the fast checks on a push and skips a docs-only push; Dependabot opens security updates only.

---

## 2026-10-26 — The audit counts development packages

Verified by: `npm audit --audit-level=high` exits 0, and `npm run check` exits 0, on 2026-10-26.

`npm run check:deps` now runs `npm audit --audit-level=high` without `--omit=dev`. Hugo chose
this on 2026-10-26: that day's `undici` and `zod` advisories were all in development
packages, and no gate saw them. With this change, an override that turns vulnerable,
as the `undici` pin of 2026-10-03 did, fails the gate the same day.

---

## 2026-10-26 — `undici` 7.30.1 under `miniflare` and `zod` 4.6.7 under the test pool, by npm override

Verified by: `npm audit` printed "found 0 vulnerabilities" and `npm run check`
exited 0, on 2026-10-26.

Three advisories name `undici` below 7.30.1: one high and two medium, all in
development packages. `wrangler` 4.152.0, the newest, needs `miniflare`
5.20261019.2-beta, which pins `undici` 7.29.1 exactly. So no update reaches the
fix. `package.json` overrides `undici` to 7.30.1 under `miniflare`, a patch
release in the same major.

The override of 2026-10-03 (`undici` 7.29.1 under
`@cloudflare/vitest-pool-workers` > `miniflare`) is replaced, because 7.29.1 is
now in the vulnerable range. The new one applies to every `miniflare`, so it
covers the test pool's copy and `wrangler`'s. The GitHub alerts page showed no
alert for this repo, but `npm audit` found the three. It also found a high
advisory in `zod` below 4.6.6. `@cloudflare/vitest-pool-workers` 0.23.0, the
newest, pins `zod` 4.4.3 exactly, so `zod` is overridden to 4.6.7 under it.

What it costs: one override to delete when `wrangler` brings a fixed `miniflare`.
my shared project template v2.7.2 deleted `check-overrides.mjs` the same day. The gate's
`npm audit` counts development packages, so it fails on a vulnerable pin.

---

## 2026-10-03 — `undici` overridden to 7.29.1 under `@cloudflare/vitest-pool-workers`

Risk question: no. Test-time dependency only; nothing deployed changes.

**What was decided.** `package.json` overrides `undici` to `7.29.1` inside
`@cloudflare/vitest-pool-workers` → `miniflare`. Dependabot raised ten alerts
(2 high, 5 medium, 3 low), all `undici >=7.0.0 <7.29.1`, all development
scope. `vitest-pool-workers@0.22.0`, the latest published, pins
`miniflare@5.20260815.0-alpha` exactly, which pins `undici@7.29.0`, so no
update or `npm update` can reach the fix. `wrangler`'s own miniflare already
carried 7.29.1.

**What it costs.** One override to delete when `vitest-pool-workers` ships a
miniflare on `undici >= 7.29.1`. A patch-level bump inside a 7.x line, so the
pool runs unchanged.

Verified by: `npm ls undici --all` (both paths at 7.29.1, one `overridden`)
and `npm run check` green, 252 tests, on 2026-10-03.

---

## 2026-09-24 — Backfill to my shared project template's documentation kit at v2.2.5

Risk question: no. Documents, CI configuration and vendored check scripts; no
route, input path, stored data or Access rule touched.

**What was decided.** This repo now meets the `docs/retrofit.md` of my shared project template
at v2.2.5, as wave 2 of my shared project template's Phase 3 estate backfill.
Every tracked document declares its slot in front matter,
`docs/OWNERSHIP.md` is generated from it, and `npm run doctor` runs the
shared project template's documentation doctor from a vendored copy.

**Doctor at the start** (run from my shared project template with `--root`, exit 1): D6 failed
on five `CLAUDE.md` lines restating the owner's global rules folder word for word; D11
failed, no document filled STRUCTURE; D12 failed, five documents without front
matter and no `docs/OWNERSHIP.md`. **At the end**: D6, D11 and D12's front
matter pass; D12 still names `CLAUDE.md`'s `last-reviewed: 2026-09-24` as
newer than its last commit until this commit lands it, which is the date
`retrofit.md` step 3 prescribes for a file realigned in full.

The calls, one per file:

- **STRUCTURE is a new `ARCHITECTURE.md`**, the retrofit's default for a
  project that renders no pages. It maps routes, tables, CLIs and the alert
  workflow to files.
- **The four existing documents keep their saved dates**, taken by
  `git log -1 --format=%cs` before the first edit: `README.md` 2026-09-17
  (ENTRY), `PROMPT.md` 2026-09-13 (CONSTRAINTS, the brief fills it by name),
  `TODO.md` 2026-09-17 (WORK), `DECISIONS.md` 2026-09-19 (HISTORY). This
  change adds front matter and a phase to them and reviews nothing else in
  them. There is no `ACCESS.md` or `SETUP.md` here, and no
  `doctor.config.json`, because no tracked document needs an exemption.
- **The audit standard is new**: `docs/AUDIT_PROMPT.md` and
  `docs/audits/README.md`, from `adversarial-audit`'s 2026-09-23 templates,
  both marked. Its data boundary names the deployed D1 database as the only
  place real data lives, and records the absence of a boundary check as a
  standing finding.
- **`CLAUDE.md` was read against the whole template diff from 2026-09-15 to
  2026-09-24** and realigned in full; marker at 2026-09-24. Global rules are
  pointers; this repo's rules, constraints and traps stay. **Git authority is
  corrected**: the file said *Commit or push only when asked*, which
  the owner's global working-style rules name as superseded in this repo.
- **The template's UI/UX section and its five-step screen recipe are left
  out.** They apply to a project that renders pages; this service's only UI is
  the embed's dialog, whose constraints are its byte budget and
  self-containment, both in `scripts/check-embed.ts`.
- **`gate.yml` aligned to the 2026-09-24 template**, marker moved. The browser
  check, the docs-only filter and the coverage steps are left out: no browser
  suite and no coverage script here, so the gate stays one `npm run check`
  step. The action pins already equal the template's. The engines.node
  assertion is this repo's own and stays.
- **`dependabot.yml` is untouched.** Its template has not changed since
  2026-09-19, the date its marker already records.
- **The doctor, its selftest, its profiles and `check-vendored` are vendored
  at v2.2.5** with headers from `npm run vendor:header`. The selftest and
  `check-vendored .` run first in `npm run check`; Prettier and ESLint skip
  the four copies and `docs/OWNERSHIP.md`.

**What left `CLAUDE.md`, checked sentence by sentence** against the new file,
the other documents and the owner's global rules folder. Each removed sentence is reworded in
the new file, stated in a global rule file, or one of these:

- *Every check exits 1*, *Verify a check by breaking it*, *Write the decision
  down*, *Comments explain why*, *CI runs this exact command*, the reviewer
  rules, the scope-table rules and the fresh-session test: in
  the owner's global rules files (engineering, working style, milestones) and global
  `CLAUDE.md`, which load in every session. They are private and optional, not part of this repo.
- *Small, reversible steps*: dropped with the template, which dropped it on
  2026-09-24. Stopping at each milestone for review stays.
- *Commit or push only when asked*: superseded, above.
- *Four things are re-validated continuously*: dropped with the template; the
  global *Never assume. Run the command.* covers the practice.
- The *Status* section is condensed. Its detail on M15 and M17 is in
  `TODO.md`'s milestone records, and the routes list is in `ARCHITECTURE.md`.
  *That project's second month was cheaper than its first* is dropped as
  history with no instruction in it.
- *`scripts/vendorable.json` names three files*: dropped because it is false
  at v2.2.5, which names six. `check-toolchain.ts` is still in none of them,
  and the file says so.

**`CLAUDE.md` grew**, 416 lines to 509 on disk and 21.7 to 24.6 KiB injected
(D7), against a template target of about 300 lines. The template's new
sections (the handover block, numbered blocks, the tracker slot, the vendored
header) account for it, and D8 reports this with no target. Cutting further
means dropping a repo trap, so the size is accepted for now.

Verified by: the shared template's `scripts/doctor.mjs --root .` before and
after; the gate, `npm run check`, exit 0 with `doctor.selftest: 71/71` and 252
tests. **Broken on purpose, each then restored:** D12 with `README.md`'s front
matter removed, and again with `PROMPT.md`'s `last-reviewed` moved past its
last commit; D6 with a line of `engineering.md` appended to `CLAUDE.md`; one
flipped byte in `scripts/doctor-profiles.mjs` failing `check-vendored` with
the shared template's root environment variable set and again under `env -i` with no shared project template or plugin
cache; the gate red with `doctor.selftest.mjs` deleted, and red with D12
blinded in `scripts/doctor.mjs` (`FAIL: D12 missing front matter`).

Verified by: code-reviewer, on the uncommitted diff. One finding held: four
`TODO.md` boxes for finished work were unticked, and are ticked. It also noted
that the local definition of "the gate passed" had gone, and it is back under
*Never assume*. Every route, CLI, header hash and ignore entry it checked held.

---

## 2026-09-19 — Hold vitest majors: `@cloudflare/vitest-pool-workers` cannot run vitest 5

Risk question: no — a Dependabot configuration change, no auth, input or stored
data touched.

**What was decided.** `vitest` majors join `typescript` in `dependabot.yml`'s
`ignore` list. A Dependabot PR (vitest 4.1.11 to 5.0.1) was closed unmerged.

**Measured 2026-09-19** in a throwaway worktree, by installing each
combination and running the suite rather than by reading a peer range:

| Installed | Result |
| --- | --- |
| vitest 5.0.1 (npm install --force) | `@cloudflare/vitest-pool-workers@0.22.0` cannot boot its worker: a SyntaxError raised inside miniflare's proxy worker. 9 errors, zero tests executed. |
| ...plus miniflare overridden to `5.20260918.0-alpha` | Identical failure. The newest miniflare fixes nothing. |
| vitest 4.1.11, same directory | 9 files, 252 tests pass. |

Both worktrees were removed afterwards.

**The first run of this experiment reported a second blocker that does not
exist, and the method is the lesson.** It used `npm install --legacy-peer-deps`
to get past the peer conflict, and that flag ALSO switches off npm's automatic
installation of peer dependencies. vitest 5 declares `vite` as a peer where
vitest 4 carried it as a dependency, so the suite failed at a missing `vite`
module and that was written up as "vitest 5 requires the host to supply vite".
Re-run with `--force`, npm installs `vite@8.3.0` unprompted and the run reaches
the real failure. **Use `--force` for this test, never `--legacy-peer-deps`** —
the legacy flag changes what gets installed, not merely what gets checked.

**Why the peer range was not the evidence.** pool-workers declares
`vitest@^4.1.0`, and npm installs vitest 5 against it under either flag without
complaint — the same trick that installs TypeScript 7 in the entry below. An
install that succeeds proves nothing here; the suite running is the fact. This
is the second time on this stack that a peer range turned out to be
load-bearing, and the first time the range was accurate about a runtime failure
rather than merely conservative.

**There is nothing to wait out short of upstream.** Measured 2026-09-19:
`@cloudflare/vitest-pool-workers` publishes no prerelease — `dist-tags` is
`latest: 0.22.0` alone — so no combination available today runs this suite on
vitest 5.

**Why this ignore lives in this repo and not in my shared project template.**
`feedback` is the only repo on the stack that uses `@cloudflare/vitest-pool-workers`.
Measured the same day: `example-guides`, `example-app`, another app and
another app of mine all run `vitest@^5.0.0` today and none of them carry that
package. The TypeScript hold generalised because every repo has a type checker;
this one does not. The file header records the divergence so a reconcile against
the template keeps it.

**What it costs.** No vitest major reaches this repo until someone removes the
entry, including one that fixes something. `ignore` suppresses version updates
alone, so a security advisory against vitest still raises a Dependabot alert.
The lift condition is written into the comment: a pool-workers release whose
peer range names vitest 5, then a repeat of the worktree run.

---

## 2026-09-17 — A report routed to another repository leaves this queue: `filed` is a status

Verified by: code-reviewer. Risk question: yes — a schema change, a new value an
authed route accepts, and a change to how a report is stored.

**The defect, measured.** `--file` marked a report `triaged`, and `triaged` is in
`OPEN_STATUSES`. Recommendations filed into another app's repo were therefore still in the open queue days later: they
printed at every session start and held the alert
issue open. Routing work out of this service changed nothing anybody could see,
which is the whole point of routing it.

**Neither existing status was true.** `fixed` would claim the work is done on
the site — a different and later thing, and the reason the 2026-09-13 entry below
chose `triaged` in the first place. That entry's reasoning about `fixed` still
stands; what it got wrong was assuming `triaged` was therefore right. `triaged`
means somebody looked and the work is still this queue's. A filed report is
neither. So there is a fifth status, `filed`, and it sits outside
`OPEN_STATUSES`.

**`filed` cannot be set by hand, and that is deliberate.** `MARK_FLAGS` derives
one CLI flag per status from `STATUSES`, so adding a fifth would have produced
`--filed` — one letter from `--file`, taking the same argument, doing the
opposite thing. The typo would drop a report out of the queue having never
created the issue meant to replace it. `filed` asserts that an issue exists in
another repository, and only `--file` is in a position to know that.
`--status filed` still filters for them, which is the half worth having.

**The migration rebuilds the table, unlike 0002 and 0003.** SQLite cannot widen
a CHECK constraint in place. The ordering rule in `TODO.md` still holds and for
the same reason: the new CHECK is a superset of the old, so the old Worker runs
against the new schema (it never writes `filed`) and a rolled-back Worker
reading a `filed` row simply omits it from the default list. Nothing references
`reports`, so the drop orphans no foreign key. Both indexes are recreated, since
dropping a table drops its indexes with it.

**What code-reviewer found, and it was the documentation half.** No functional
defect in the migration or the lanes. It found three places still naming exactly
four statuses — a comment in `schema.ts` saying "these four", and the two
`fail(400, …)` messages in `src/routes/reports.ts` listing the valid values by
hand. Those messages now build from `STATUSES.join(', ')`, and two tests assert
the word `filed` appears in each. **A hand-written list of the valid values is a
second copy of the enum**, and it went stale the same day the enum grew.

**What it costs.** A fifth status is a fifth thing every reader of `--status`
has to understand, and the queue now has two ways to be empty — nothing waiting,
and everything routed elsewhere. `npm run bugs -- --status filed` is the answer
to "what did I hand off", and it is a question nobody had to ask before.

---

## 2026-09-13 — Which repository a report becomes work in is registry data, not a rule

Verified by: code-reviewer. Risk question: yes — a new authed read route, a
schema change, and reporter text crossing into a repository this service does
not own.

**There are two travel apps.** `example-app` and `example-guides` are both
registered, both active, both filing reports — and they track their work in
different repositories. Anything that names one of them is wrong the day the
other gets a report, which is a thing that had already happened: the reports
waiting at the time were all for one app, and the first attempt
at filing them hardcoded that repository.

**So the mapping is a column.** Migration `0003_app_repo.sql` adds a nullable
`repo` to `apps`, `npm run register` takes `--repo owner/name` and
`--set-repo`, and `npm run bugs --file <id>` reads the registry to decide where
the issue goes. `test/file-report.test.ts` asserts it by filing two reports from
two apps and checking they land in two different repositories — a test that
fails if anybody reintroduces a name.

**An app with no repository is refused, not guessed at.** The message names the
command that fixes it. Null is a real state: an app can collect feedback long
before anybody decides where its issues live.

**`GET /apps` is a new authed route** because the CLI talks to the Worker over
HTTP and had no way to read the registry — `npm run register` reaches D1
directly through `wrangler d1 execute`, which needs account credentials rather
than the token. Unlike `lookupActiveApp`, it includes disabled apps: that
function hides unknown and disabled behind one 404 so `POST /report` cannot
enumerate ids, while this one is behind the token and the reader is the person
who disabled the row. It returns no report data at all, asserted.

**`GET /reports/:id` was added rather than faking a read.** The first version
read a report by PATCHing it to the status it already held and using the row
that came back. That is a write wearing a read's clothes — it moves
`updated_at` — so the route exists now and the trick is gone.

**What crosses into the other repository, and what does not.** The body, the
subject and the report id go. The reporter's email, the page URL and the user
agent do not: an address given to this service was not given to that one, and
the id is enough to read the rest from behind the token. Asserted by a test that
fails if any of the three is added back.

**`execFile`, never a shell.** The title and body are a reporter's words and
reach `gh` as separate argv entries, so a body containing backticks or a
semicolon is an issue body rather than a command. This is the one place in the
repo where reporter text reaches a subprocess, and the comment there says so.

**`gh` rather than a stored GitHub token**, which is the same reasoning as the
alert poller in the other direction: `gh` is already authenticated on this
machine, and a second credential is a second thing to rotate and leak.

**Filed means `triaged`, never `fixed`.** The report has been routed and the
work is another tracker's now; `fixed` would claim the work is done on the
site, which is a different and later thing. It also keeps the report in the open
queue, so the alert stays honest about what has actually been done.

**Filing twice is refused, and the guard is the issue itself.** The issue is
created first and the report marked second, so a failure between the two leaves
a filed report still reading `new` — and a re-run looked exactly like a first
run and opened a duplicate. Raised by code-reviewer at around 60 confidence,
below its own reporting bar, and fixed anyway because the cost of being wrong is
an issue in somebody else's tracker. There is no id column to key on, so the key
is the report id the body already carries: `--file` searches the target
repository for it first, and an issue that cites it means "already filed" —
which then re-applies the mark, finishing the half-done run. **A search that
ERRORS stops the run rather than falling through to create**, which is the
opposite of the rate limiter's asymmetry in the Worker and for the opposite
reason: there, failing closed costs somebody the sentence they typed; here,
failing open costs a duplicate somebody has to clean up. Verified by
re-running `--file` against a report already filed — it reported "already filed" and
the target repository gained no new issue.

**What it costs.** `--file` needs `gh` on the PATH and does nothing inside
workerd, where the tests run — so the seam is an optional `createIssue` on
`Deps`, and the command says filing is unavailable rather than crashing. And a
repository reference is validated by a regex rather than by asking GitHub, so a
typo registers cleanly and fails at `gh issue create` with GitHub's own words.

---

## 2026-09-13 — The nag is one hook in user settings, not one per repo; `sharp` pinned by override

Verified by: self-review. Risk question: no — a shell hook and a dev-only
dependency pin. No route, no data path, no credential.

**The nag moved from this repo to user settings.** `.claude/settings.json` was
added and then removed the same day. A project hook only fires inside this repo,
and the reports it counts come from `example-app` and `example-guides` — so
it announced them in the one place I was least likely to be. The hook now lives
in the owner's Claude Code settings file and runs `scripts/nag.ts` by absolute path from
whatever project is open. Both copies would have printed twice in this repo,
which is why this is a move rather than an addition.

**It is guarded to be silent rather than wrong.** The command is
`test -f <path> && node <path> || echo '<one line>'`, so a moved or broken
checkout prints a sentence instead of a Node stack trace on every session start
in every project. Measured 2026-09-13 from a checkout of a host app:
0.2s, exit 0. `scripts/nag.ts` itself exits 0 against a wrong token and an
unreachable host, checked the same day.

**The cost, stated plainly:** a user-level hook is outside this repo, so nothing
here can test it and no fresh clone inherits it. A checkout on another machine
gets `npm run bugs` and nothing automatic.

**`sharp` is pinned with an `overrides` entry.** Dependabot raised a high
advisory against `sharp@0.35.2`, which arrives transitively under
`@cloudflare/vitest-pool-workers` → `miniflare`. It never reaches the Worker and
`npm run check:deps` runs `--omit=dev`, so the gate was green and stayed green
while an alert sat open — **which is the part worth writing down: a green gate
was not evidence of no advisory, because the gate was scoped not to look.**
`overrides: { "sharp": "^0.35.4" }` lifts it to the patched version. `npm run
check` passes at 222 tests with the override in place, verified 2026-09-13.

Removing the override once miniflare ships a bumped `sharp` is optional — it is
a floor, not a pin to an exact version, so it stops mattering on its own.

---

## 2026-09-13 — Feedback is alerted through GitHub Issues carrying counts, never content

Verified by: code-reviewer. Risk question: yes — a new authed read route, a new
outbound credential, and the whole question of what may leave D1.

**The problem.** Nothing told me a report had arrived. `npm run bugs` is a pull,
and a pull only happens when you remember to pull. Reports
sat unread until somebody remembered to pull — which
is the failure, stated plainly.

**Cloudflare Email Service was the obvious answer and it is not available.**
Sending needs SPF and DKIM records on a zone the sender controls. The service runs on its
workers.dev URL with no custom domain, and `workers.dev` and
`<team>.cloudflareaccess.com` are Cloudflare-owned parents with no
DNS to write to, so there is nowhere to publish those records. Buying a
domain only to deliver a notification was declined.

**So: two lanes, and GitHub as the doorbell.**

`bug` interrupts; `recommend`, `praise` and `complaint` accumulate. A broken app
gets worse while it waits and a recommendation somebody liked does not, and one
channel for both ends only one way — the tips outnumber the defects, the
channel gets muted, and the defect is muted with it. `URGENT_KINDS` in
`schema.ts` is written as the SMALL list so a fifth kind lands in the calm lane
by default: a late reply is the cheaper failure.

**GitHub Issues were rejected for report CONTENT on the same day they were
adopted for alerts, and the two are not in tension.** §Privacy and CLAUDE.md's
"describe shapes, never values" rule out copying bodies — booking references,
addresses — into a searchable tracker that outlives the context. What the alert
carries is an app id, a kind, a count and an age. That is why
`GET /reports/summary` exists as a separate route rather than the poller
filtering the list route's output: a poller that FETCHES bodies has already put
them in a runner log I cannot delete, whatever it then chooses to print.

**The poller runs in GitHub Actions, not in the Worker.** The Worker takes
cross-origin POSTs from every app I build and its input boundary is the whole of
its attack surface; a GitHub token with issue-write inside it would add a
credential to that boundary for no reason. The Action's `GITHUB_TOKEN` is scoped
to this repository's issues and expires with the run.

**One issue, reused, rather than one issue per report.** It stays open while
anything waits and closes when the queue clears, so the nag is the issue's own
existence and needs nothing to maintain it. The previous urgent count rides in
an HTML comment in the body — state with nowhere else to live, and a database
for one integer would be worse. A comment is posted only when that count has
GROWN: re-announcing the same two bugs every fifteen minutes is how a channel
earns a mute.

**What it costs.**

- **Five to fifteen minutes of latency**, and GitHub's scheduler runs late under
  load. This is a doorbell, not a pager.
- **A scheduled workflow is disabled after 60 days without a commit to the
  default branch, silently.** The alerts simply stop. GitHub emails the owner;
  nothing in this repo can prevent it. Written into `alert.yml` and `CLAUDE.md`
  rather than left to be discovered.
- **`FEEDBACK_TOKEN` is now a repository secret** as well as a Worker secret,
  which widens where it can be used to any workflow run on this repo. It is
  read-only in effect for the alert — the poller only GETs — but the token
  itself can also PATCH. Accepted; the alternative was a second token and a
  second thing to rotate.
- **`scripts/nag.ts` deliberately exits 0 always**, against this repo's rule that
  every check exits 1. It is not a check. A shell hook that paints an error on
  every new terminal when the network is flaky gets deleted, and then so does
  the alert.

**`?subject=` was added in the same change** because it is what makes the calm
lane readable at volume: `reports_by_kind` was indexed in migration 0002 for
"twelve recommendations, three of them about Exampleland" and nothing could ask that
question until now. Substring and case-insensitive — a subject is typed by hand,
so exact match would be precise and useless. `%` and `_` are escaped, because
unescaped they return MORE rows rather than an error, and a wrong answer that
looks right is the kind that survives.

**A trap this change walked into, kept as the warning.** The test that forbids
the poller from calling the list route reads the script's SOURCE, so it matches
comments too — and the first draft of that file's header explained the rule by
quoting the very path it forbids, and failed its own test. That is CLAUDE.md's
"describe the shape, never write an instance of it", biting in the explanation
exactly as that section says it does.

---

## 2026-09-10 — `CLAUDE.md` refreshed from my shared project template, section by section

Verified by: self-review. Risk question: no — a documentation change with no
code, no route and no data path.

**The deferral this reverses was reasoned from the wrong repo.** The refresh
was first put off as my shared project template → consumer document flow that my shared project template's
M20 examined. That framing came from another app of mine, which declares in
writing that it is governed by its own documents rather than by the templates.
**This repo makes no such claim and carries four `template-version` markers —
it is a consumer by construction**, so a refresh is ordinary maintenance, not
a boundary question. What was right about the deferral was only not bundling
it into the CI diff; it is its own commit.

**Each section was judged against this repo rather than accepted wholesale.**
Seven ported, four left out — the full list, with reasons, is in `TODO.md`
under the delta heading rather than duplicated here.

**Two ported sections are pointed at something real here, which is why they
were ranked first.** The vendored-script rule names
`scripts/check-toolchain.ts` as a copy from example-app and states plainly
that it does **not** yet carry the `CANONICAL-SHA256` header the canonical
rule requires — an un-headered copy is `UNVERIFIED`, not clean, and saying so
is the point. The Issues/`TODO.md` boundary is the rule this very task
followed — filed as an issue, phase in `TODO.md`, closed from the commit — while
being written nowhere in the repo.

**"Describe the shape, never an instance" was rewritten rather than copied,**
because this repo has two live instances of the trap the template describes in
the abstract: `scripts/check-embed.ts` greps the built bundle for `http://`
and `https://`, so a comment in `src/embed/` illustrating a URL fails the
build; and its `/report` / `/cdn-cgi/access/get-identity` needles are asserted
*positively*, so a comment naming a near-miss path fools the check rather than
breaking it. The template's own worked examples are from other repos and were
dropped.

**Cost, and it is real: `CLAUDE.md` went from 172 to 291 lines.** The
template's own advice is to target under ~150, and this file is preloaded into
every message and into every feature-dev subagent, so the cost is paid
continuously. It was accepted because the alternative on this stack has been
worse twice: one commit inlined the feature-risk examples here precisely
*because* a pointer to a skill reached nobody, since `CLAUDE.md` is the one
file subagents get. A rule that is not in this file does not exist for a
subagent. If it needs cutting later, the four omitted sections are the
precedent for how — judged out by name, in `TODO.md`, not silently dropped.

**The marker moved to `2026-09-09`, the template's date.** Not today's: it
records the version aligned to, which is the reading the entry below
establishes.

---

## 2026-09-10 — `CLAUDE.md`'s marker went back to 2026-09-06; it was asserting something false

Verified by: self-review.

**What happened.** One commit moved `CLAUDE.md`'s `template-version` from
`2026-09-06` to `2026-09-10` in the same commit as the CI work, because one
line of prose was added to the "Running it" section. That was wrong and is
reverted here.

**The marker records the date this file was last brought into line with
my shared project template deliberately.** It was not brought into line in that commit — the
eight-section delta against my shared project template's `2026-09-09` template was named and
deliberately *not* ported. So the file claimed an alignment that had not
happened.

**And the false claim was worse than cosmetic, because something reads it.**
`feature-dev-bridge` diffs these dates against my shared project template's `CHANGELOG.md` to
detect drift. `2026-09-10` against a `2026-09-09` template reads as "ahead of
the template, nothing to do" — so the marker was concealing the exact drift it
exists to reveal. A stale marker is visible; a marker that lies is not.

**Two rules collided, and following the first produced a false claim under the
second.** my shared project template's `HOW-TO-USE.md` says *"bump it in the same edit
whenever you change that file"*. The marker's meaning is *"last aligned with
the template deliberately"*. Those agree only when every edit to the file is an
alignment, and most edits are not — adding a repo-specific line about this
repo's own CI is not a template refresh. **The collision is a shared-project-template
finding and is being filed there; it is not solved here.** The local rule this
repo now follows: the marker moves when the file is reconciled against the
template, not when the file is merely edited.

**Note the earlier precedent this contradicts.** The `2026-09-02` entry below
bumped `DECISIONS.md`'s marker "per my shared project template's own bump-in-the-same-edit
rule" for an edit that was also not a template alignment. That entry stays as
written; this is the pointer back, and the newer reading governs.

**The same defect was in two more files, and it was mine.** That same commit bumped
`TODO.md` and `DECISIONS.md` to `2026-09-10` as well, and the first version of
this entry fixed only `CLAUDE.md` — the file the conversation happened to be
about. Both are now back at `2026-08-31` and `2026-09-02`. **A rule applied to
the file you were looking at is not a rule applied**; the check is `grep -n
template-version` across the repo, which is how these two were found.

**Those restored dates are inherited, not verified.** They come from the old
edit-date convention. Neither file has been diffed against
`templates/TODO.md` or `templates/DECISIONS.md` (both `2026-08-30`), and
`README.md` at `2026-08-31` has not either. Three markers therefore assert an
alignment nobody has checked — weaker than a lie, still not evidence. Named in
`TODO.md` as the next maintenance job rather than quietly left.

---

## 2026-09-10 — CI runs `npm run check`, and the gate needed no changes to run there

Verified by: self-review — plus a hermeticity simulation described below.
The risk question in `CLAUDE.md` derived **no**, so `code-reviewer` was not
run; this is a workflow file with no route, no embed change, no reporter-input
change and no data path.

**What happened.** `.github/workflows/gate.yml` now runs `npm run check` on
push to `main`, on every pull request, and on `workflow_dispatch`. Since 2026-08-31 this repo had a five-step gate
that nothing ran but a human — on a deployed Worker taking cross-origin POSTs
into D1.

**The one rule the file exists for: CI runs the same command a human types,
and nothing else.** The moment CI keeps its own list of checks, the two places
can disagree about what "the gate" means, and the disagreement is silent.
my shared project template and another app of mine are both shaped this way.

**The gate needed no changes, and that was proved rather than assumed.** The
expensive failure here would have been a step that quietly examines nothing in
CI while exiting 0 — this estate has shipped that twice. So before the workflow
was written, the gate was run in a fresh `git clone` of `HEAD` (no `.dev.vars`,
no `dist/`, no `node_modules/`) under `env -i` with a scrubbed `$HOME` and no
`CLOUDFLARE_*` variables. It exited 0 with **173 of 173 tests, the same count
as a local run** — not a smaller number that still looked green. Step by step:

- `check:toolchain` and `check:embed` read only `node_modules/` and `dist/`.
- `pretypecheck` → `wrangler types` generated types with no credentials at all.
- `test` needs no secret. `FEEDBACK_TOKEN` is a miniflare fixture binding in
  `vitest.config.ts` and D1 is local, so the gitignored `.dev.vars` — which
  miniflare does load locally, and prints that it is loading — is not what the
  tests are reading. That line in local output is the thing most likely to be
  mistaken for a dependency; it is not one.
- `lint` reads no environment.

**`fetch-depth: 0` is set although nothing reads git history today.** Checked,
not assumed: no `git log`/`rev-list`/`ls-files`/`rev-parse`/`blame`/`diff`
anywhere in `scripts/` or `src/`. It is set because the failure it prevents is
silent — a future doc check dating a `template-version` marker against its
file's last commit would, at the default depth of 1, either accuse every file
or examine none, and both look like a result rather than a failure. Cost:
seconds, on a repo this size.

**Two template steps were dropped, and dropping them is the same rule as
keeping `fetch-depth: 0`.** The shared project template's `gate.yml` ships a
`google-chrome --version` assertion and a coverage report/upload. This repo has
no browser tests and no `coverage` script, so the first asserts nothing and the
second is `--if-present`, a step that runs, prints nothing, uploads nothing and
exits 0. That is the empty box `CLAUDE.md` forbids. Removed rather than left to
look like coverage exists.

**The Node major is stated twice, so an assertion makes the drift loud.**
`node-version: '26'` in the workflow is a second copy of `engines.node`
(`>=26`) in `package.json`. A step between `npm ci` and the gate fails if the
running major is below the floor `package.json` declares — otherwise CI would
run the whole gate on whatever Node it happened to resolve, and most of it
would pass. It also fails if `engines.node` disappears, rather than silently
having nothing to compare against.

**Broken on purpose before it was trusted**, per this repo's own rule. The
step was extracted from the YAML and run against three doctored
`package.json` files: the real one (`node 26.7.0 satisfies engines.node
>=26`, exit 0), `engines.node` raised to `>=99` (`node 26.7.0 is below
engines.node >=99`, exit 1), and `engines` deleted (`package.json declares no
engines.node`, exit 1). An assertion that has only ever been watched to pass
is decoration.

**`permissions: contents: read`, and the workflow never deploys.**
`npm run deploy` is `npm run check && wrangler deploy` and needs Cloudflare
credentials; this workflow is given none. Checks only.

**The first run was green, and the number is the evidence, not the tick.**
The first CI run, 2026-09-10, 1m5s: **173 of 173 tests** — the same count as
locally and as the `env -i` simulation. A green tick over a suite that
silently ran fewer tests is the failure this repo has shipped twice, so the
log was read rather than the badge: `typescript 6.0.3, one resolved copy
across 9 consumer(s)`, `wrangler types` writing types with no credentials,
prettier clean, `embed: 6784 bytes, 1408 to spare`.

**The Node assertion earned itself on the first run.** The runner resolved
`26.8.1` where local is `26.7.0`. Both satisfy `>=26` and the step passed —
but that divergence, on run one, is exactly the drift the step exists to
make loud rather than let the gate absorb.

**One annotation, not acted on.** GitHub warns that `actions/checkout@v4` and
`actions/setup-node@v4` target Node.js 20 and are being forced onto Node.js
24 on the runner. That is about the Node the *actions themselves* run on, not
the Node the gate runs on — `engines.node` and the assertion above govern
that, and it reported 26.8.1. It becomes real work when v5 of those actions
is the settled default; pinning to a pre-release to silence a warning would
trade a working gate for a quiet one.

---

## 2026-09-05 — Reports have a `kind`, and a recommendation is untrusted input

**What happened.** `POST /report` accepts `kind` (`bug` | `recommend` |
`praise` | `complaint`) and an optional `subject`. Added for
`example-guides`, whose readers are people being handed a guide
rather than the people who wrote it — "you should add X" and "this was worth
it" are the messages that guide actually wants, and neither is a bug.

**`bug` is the default, and that is the compatibility hinge.** example-app's
embed is deployed and sends no `kind`. It keeps working untouched, because the
column defaults to the thing this service was built for. `DEFAULT 'bug'` is
also what makes the migration zero-backfill.

**`kind` and `status` are separate columns on purpose.** `status` is what
triage has done; `kind` is what the reporter said. `PATCH` sets the first and
must never touch the second — it is not ours to revise.

**The one new rule, and it is a security rule: a `recommend` row is untrusted
input and must never reach a build.** `POST /report` is deliberately not behind
Access — the whole design is a cross-origin POST from an app that is — and
`email` is self-reported and spoofable. So a recommendation is a stranger's
text in a database. It is read by a human and hand-written into
`content/guides/*.md`; there is no path from D1 into content, and there must
not be one. That is worth stating because the obvious next feature ("auto-draft
a place card from a recommendation") is precisely the thing that would break
it.

**Terminal safety, a pre-existing hole fixed here.** `scripts/lib/bugs.ts`
renders reports to a terminal and emits real ANSI escapes of its own through
`dim()`. Report text is written by whoever tapped the button, so a body
containing escape sequences was replayed straight into the operator's
terminal — able to erase lines, overwrite the report above it, or paint a fake
status. `safe()` now strips `\p{Cc}`/`\p{Cf}` from every reporter-controlled
field on the way **out**; the database still stores exactly what was typed,
because this is a rendering concern. Found while adding `subject`, and fixed
here rather than later because `subject` renders on the header line, which is
scanned rather than read. Verified by removing the strip and watching the test
fail.

**The embed's tag is unchanged.** A host page opts into a kind by putting
`data-feedback-kind` on a control of its own; one delegated listener picks it
up. example-app needed no edit at all. Placement is the host's decision
because an embed cannot guess where a "suggest a place" button belongs on a
page it has never seen. Cost: 6,784 bytes of an 8,192 budget, 1,408 to spare.

**Cost.** Three places now encode the kind list — the SQLite CHECK, `isKind()`,
and the embed's `COPY` table — and only a test against real D1 keeps them
honest. A fourth kind is a migration.

---

## 2026-09-02 — `deploy` now runs the gate first

**Found during example-app's v18 gold/v1 readiness audit, cross-repo
step.** `deploy` was bare `wrangler deploy` — it skipped `check:toolchain`,
`typecheck`, `lint`, `test` and `check:embed` entirely: the *whole* gate,
worse than example-app's own pre-v18 deploy path (which at least ran
`build`). This is the Worker whose script executes inside every
example-app page it's embedded on, so a broken or untested build going
live was the higher-leverage version of the same bug.

Fix: `"deploy": "npm run check && wrangler deploy"`. No new check added —
`check` already covers everything this repo gates on.

**The stale `template-version` marker** (2026-08-30, one day behind this
repo's other three root docs) is fixed in the same edit as this entry, per
my shared project template's own "bump the marker in the same edit" rule.

---

## 2026-08-31 — v15: `check-toolchain.ts`, ported from example-app

**Same gate as example-app's `DECISIONS.md`, "v15: two new gates" —
recorded here because it's a file that now lives in this repo.** Asserts
`typescript` resolves to exactly one version across the tree, and that
`npm ls` reports no unmet-peer problems — closing the same risk the previous
entry describes: an override or a lockfile drift resolving a `typescript`
version nobody chose, invisibly.

**Ported unmodified** — no repo-specific paths or hard-coded consumer list,
by design. It ran here with no edits and found nine consumers (vs. eleven
in example-app) purely from what's actually installed.

**One real fix found by actually running it here, not by inspection.** The
original used `fileURLToPath(new URL('..', import.meta.url))` for its root
path. That typechecks fine in example-app but fails in this repo:
`@cloudflare/vitest-pool-workers/types` redefines the global `URL` in a way
`node:url`'s `fileURLToPath` signature doesn't accept (`Property
'[Symbol.dispose]' is missing`). Fixed at the source (example-app) with
`import.meta.dirname`, which needs no `URL` type at all — confirmed clean in
both repos before this file was copied over.

**No `check-typecheck.ts` canary here.** This repo's typecheck is bare
`tsc --noEmit` (run twice, once per tsconfig) — no language-server path
exists that could go quiet while `tsc` itself kept running, so a canary
would be decoration.

**Verified by breaking it on purpose**: hand-planted a second
`typescript@7.0.2` package.json nested under
`node_modules/typescript-eslint/node_modules/` — the guard correctly
reported `multiple typescript versions resolved: 6.0.3, 7.0.2`, exit 1.
Removed; guard and full `npm run check` both pass clean.

Verified by: manual test — the breakage above, plus a full `npm run check`
pass with `check:toolchain` wired in first.

---

## 2026-08-31 — v15: TypeScript 6.0.3, not 7.0.2

**Decided and fully reasoned in `example-app`'s `DECISIONS.md` (2026-08-31,
"v15: TypeScript 6.0.3, not 7.0.2") — recorded here too because it's this
repo's own dependency and gate.** npm's `typescript` `latest` tag is 7.0.2,
the native Go port: no `tsserver`, no programmatic compiler API until 7.1.
`typescript-eslint` 8.67.0's peer range (`>=4.8.4 <6.1.0`) excludes it, which
would silently drop `npm run lint` from this repo's gate while `npm run
check` kept exiting 0. **6.0.3 satisfies the range and keeps the same type
system as 5.9.**

`typescript`: `^5.9.3` → `^6.0.3`. `typescript-eslint` stays `^8.67.0` — it
already accepts 6, no newer release needed.

**`typecheck` runs `tsc --noEmit` against both `tsconfig.json` and
`src/embed/tsconfig.json`.** Both pass clean on 6.0.3. The embed config's
`types: []` — set deliberately so a Worker-only global (`D1Database`,
`RateLimit`, etc.) can never be referenced from browser-shipped code — is
now also TypeScript 6's own default for `types`. **Left in place rather than
removed**: deleting it would make the file silently depend on a compiler
default instead of stating its intent, and a future TypeScript version could
default `types` differently again.

**`npm run build:embed`'s output byte-diffed before and after**
(`dist/embed.min.js.txt`, the md5 matched both times —
identical, 5945 bytes). `EXTERNAL_COST` in example-app's `scripts/audit.ts`
does not need re-measuring for this change.

**No CI to catch a regression here** — this repo has no `.github/workflows`,
so `npm run check` is local-only. Pre-existing, unrelated to this bump; noted
in `TODO.md`.

Full gate green: `npm run check` — both `tsc` runs, lint, 166 tests,
`check:embed`. `npm ls typescript` shows one resolved copy, 6.0.3.

Verified by: manual test — `npm run check` green, embed byte-diff confirmed
identical.

---

## 2026-08-31 — Open-sourcing declined; step 7 struck, not deferred

*Reversed 2026-12-20: see the entry "Open-sourced as a single cleaned commit" above.*

**Decided in `example-app`, recorded here because it's this repo's own
roadmap the decision changes.** The owner judged it too much effort for the value. This repo stays private, indefinitely, not "until the embed API
settles" — the gate step 7 in `TODO.md` was waiting on is no longer being
waited on.

**Why this belongs in this repo's own docs, not just example-app's.**
`example-app`'s `DECISIONS.md` (2026-08-30) and `TODO.md` both record
that open-sourcing `feedback` was considered and declined — but this
repo's own five documents (`TODO.md`, `CLAUDE.md`, `README.md`, this file,
and `PROMPT.md`) all still described step 7 as live, upcoming work, found
by a full-repo audit of `example-app` on 2026-08-31 (its F13). A
decision about a repo's roadmap recorded only in a *different* repo is
invisible to anyone reading this one cold.

**What actually changes.** Nothing in the running service. This is a
documentation-only correction: `TODO.md`'s step 7 section is marked
struck rather than removed — the scrub plan (the git-history squash
requirement, the naming-mismatch trap, the embed-copy design question) is
real analysis that would still apply if this were ever revisited, so it
stays, headed as declined rather than deleted. Same treatment `TODO.md`'s
own "Deliberately not built" section already gives other struck items.

**Cost.** None beyond the doc edit itself. No license file was ever
written, no scrub was ever started, no public commitment was ever made —
declining now costs nothing that wasn't already unstarted.

---

## 2026-08-22 — The success screen named a thing only I can see

The modal's confirmation read:

> **Thank you — that has been sent.**
> I will see it next time I look at the list.

It now reads:

> **Sent — thank you.**
> It's with me now.

The first walkthrough on a phone found it, and the objection was one
word: **what list?** There is a list — `npm run bugs` — and the reporter has
never seen it, never will, and has no reason to know a triage queue exists. The
sentence pointed at an internal artefact as though it were shared knowledge.

The second fault is timing. "Next time I look" promises nothing and quietly
admits it might be a while, to somebody who has just been interrupted by
whatever they were reporting. The replacement says the only two things the
reporter actually needs — it arrived, and a person has it — and then stops.

**This is the failure mode of writing copy for software you also operate.** Both
lines read as obviously fine to their author, because their author knows what the
list is. Nothing in the test suite could catch it: the tests assert the route
returns 201, and `test/embed.test.ts` asserts the bundle is served. Copy is
verified by a person reading it, which is the same argument the 2026-08-22 entry
makes about the browser, arriving at the same place from a different direction.

**Cost.** Two things, both small and both real. `GET /embed.js` is cached for
five minutes, so the old wording survives in already-loaded pages for that long —
expected, not a failed deploy. And the bundle changed size, which moved the
gzipped figure example-app's `scripts/audit.ts` pins in `EXTERNAL_COST` from
2,810 to 2,783 bytes; that repo's own entry predicted the drift and it arrived
within hours of being written down.

**Not fixed here, and it is the bigger one:** this copy is first-person singular.
"It comes straight to me." "It's with me now." That is correct for exactly one
deployer, and wrong for anybody else who ever runs this service — so it is a
blocker on the embed API settling, and it is written down as such in `TODO.md`
under step 7.

## 2026-08-22 — `npm run register` refuses a URL with a path, because it already accepted one

Registering the first app for real, the argument passed was the **git clone
URL**:

```
$ npm run register -- example-app https://github.com/example-owner/example-app.git --remote
registered example-app  https://github.com  (remote)
```

`normalizeOrigin` did exactly what it is written to do — reduce a URL to its
origin — and the result was a registry row authorising **every page on
github.com** to file reports as `example-app`, while the real site, whose
`Origin` no longer matched anything, would have had every report refused. It
was caught by the confirmation line echoing the canonical origin, which is the
one thing that entry got right; a CLI that had merely printed `registered
example-app` would have hidden it completely.

Path-stripping is still correct in `src/lib/apps.ts`. The Worker compares
`Origin` headers, which cannot carry a path, and that function is the abuse
gate — see the 2026-08-20 entry. **The guard therefore lives in the CLI**, in
`carriesMoreThanOrigin`, and refuses a path, query, fragment or credentials
while still accepting `https://App.Example:443/` — a trailing slash and a
default port are how an address bar writes an origin, and refusing those would
be pedantry, not safety. The message names the origin it *would* have
registered, because that is the sentence that makes the mistake obvious.

The general lesson, which is the reason this is an entry and not a commit
message: **a function that silently discards part of its input is safe where
the input is machine-generated and dangerous where a human types it.** The same
call was right in one place and wrong in the other, and nothing about the
function said so.

**Cost:** an app genuinely served from a path — `https://example.com/app` — is
not registrable, and would need this guard revisited. It is not a real case
here, because an `Origin` header cannot express it either: such an app would
send `https://example.com` and be indistinguishable from everything else on
that host. That is a limit of the origin-allowlist design, not of this check.

## 2026-08-22 — `npm run register` shells out to `wrangler`, and therefore quotes its own literals

The entry below says `npm run bugs` speaks HTTP and never touches D1 directly.
Registration goes the other way — `scripts/register-app.ts` spawns `wrangler d1
execute DB --local|--remote` — and the two are not in conflict, because the
argument that decided the CLI does not transfer.

Triage is a daily read of data the token already protects, and it had to work
before any Cloudflare account existed. Registration is the opposite on both
counts: it happens once per app, at deploy time, by somebody already holding
account credentials. Buying it an HTTP route would mean a fifth route the brief
does not list in §Shape, reachable from the internet, guarded by the same
bearer token that reads every report — turning the read token into a write
token so that a command run twice a year could avoid a subprocess. §Privacy
outranks the tidiness.

**What that costs, and it is the interesting part:** `wrangler d1 execute` takes
`--command` or `--file` and **no bound parameters** — checked against the
installed copy's `--help`, not assumed. So these statements carry their values
as SQL literals, and `quoteLiteral` doubling the apostrophe is the only thing
between the registry and a syntax error.

That is not theoretical. A canonical origin can contain an apostrophe:

```
> new URL("https://a'b.example").origin
"https://a'b.example"
> new URL("https://a%27b.example").origin   // decoded, not preserved
"https://a'b.example"
```

`normalizeOrigin` accepts both, so the hostile input is reachable through the
front door. `test/register-app.test.ts` runs the built statement against the
pool's real D1 — the same seam the test injects for `exec` — so removing the
escape turns the suite red rather than passing against a fake. It was removed
on purpose to check, along with four other sabotages: hardcoding the target to
`local`, dropping the already-registered check, storing the raw origin instead
of the canonical one, and ignoring `disabled_at` in `--list`. All five failed.

Two smaller choices inside it. The database is addressed as `DB`, the binding,
so its name lives only in `wrangler.jsonc` and cannot drift. And the default
target is `--local`: the same reasoning as `FEEDBACK_URL` defaulting to
localhost, plus one this CLI adds, which is that it writes — a bare run that
reached production would be the expensive kind of typo. Every line of output
names the target it used, for the reason the entry below gives about endpoints.

**Cost:** the subprocess layer — spawning wrangler, parsing its JSON, the exit
code — is untested, exactly like the `bugs` shell and for the same reason. It
was walked by hand instead: register, list, duplicate, bad id, bad origin, and
an origin containing an apostrophe, all the way through real wrangler to real
SQLite. Also, `--disable` and `--enable` do not exist yet, so `disabled_at` has
no operator path — `lookupActiveApp` honours it and `--list` shows it, but
setting it today means a hand-written `wrangler d1 execute`.

## 2026-08-22 — `npm run bugs` is a shell around a pure core, so triage is tested against the real Worker

`scripts/bugs.ts` touches `node:fs`, `process.argv`, `process.env` and
`process.exit`; `scripts/lib/bugs.ts` touches none of them. `run(argv, deps)`
takes its dependencies — `fetch`, the endpoint, the token, the clock — as
arguments, so `test/bugs.test.ts` can call it with `SELF.fetch` from
`cloudflare:test` and drive argument parsing, the query string, the real
`/reports` and `/reports/:id` routes, real auth and real D1, through to
rendering, in one assertion. The alternative — testing the shell script as a
subprocess — would mean spawning Node from Vitest and asserting on stdout
text, which is slower and cannot see inside the failure to say which layer
broke.

One piece of config plumbing was pulled into the pure core specifically to
keep this true: `resolveConfig`, which decides whether `process.env` or
`.dev.vars` wins for `FEEDBACK_TOKEN` and `FEEDBACK_URL`. It was nearly left
in the shell, as inline `??` chains — until writing the sabotage sweep asked
"prove `.dev.vars` cannot override `process.env`", and there was nothing in
`scripts/lib/` for a test to call. Reversing the precedence, tested this way,
does turn the suite red; left inline, it would not have.

**Cost, stated plainly:** the shell itself — the `readFile` call, `process.argv`
slicing, exit codes, whether `stdout.isTTY` turns colour on — is not covered
by any automated test. It is the part run daily against `wrangler dev`, so a
break there is loud rather than silent, but it is a real gap. If `npm run
bugs` works in `vitest run` and not in a terminal, this is where to look.

## 2026-08-22 — `npm run bugs` speaks HTTP, never D1 directly

The CLI calls `GET /reports` and `PATCH /reports/:id` with a bearer token —
the same interface any other client has. The alternative, `wrangler d1
execute --remote --command "SELECT …"`, would restate the query
`REPORT_COLUMNS`/`toReport` already own, need `CLOUDFLARE_ACCOUNT_ID` to read
anything at all, and drift from the Worker's own validation the first time
one of the two was edited and the other was not.

Going through the route means the CLI is authenticated exactly like a
hypothetical second client would be, and it works unchanged against `wrangler
dev` before any account exists — which is what let this whole step ship
before step 6 touches Cloudflare.

**Cost:** no offline triage. If the Worker is not running — locally or
deployed — `npm run bugs` has nothing to read, and says so (`could not reach
<endpoint> — is \`wrangler dev\` running?`) rather than falling back to a
local file.

## 2026-08-22 — `FEEDBACK_URL` defaults to `localhost:8787`, and every run prints where it read from

*Written while the repo was private. It is public since 2026-12-20; see that entry above.*

> **Pointer, 2026-08-23.** The first sentence below quotes CLAUDE.md saying
> "nothing deployed yet". CLAUDE.md no longer says that — v1 shipped on
> 2026-08-22. **The decision still stands**, on the second reason rather than
> the first: the default keeps the deployed hostname out of the repo, which is
> ground the pre-MIT scrub in `TODO.md` has to cover. Entry left as written.

The obvious alternative was to require the variable and exit 1 without it.
Rejected because the default account-touching state of this project, per
CLAUDE.md, is "nothing deployed yet" — a CLI that refuses to run without an
endpoint would be unusable for the entire span between step 4 and step 6, on
every fresh clone. It also keeps the deployed hostname out of the repo, the
same ground `check-embed.ts` already polices for the embed.

The header line — `feedback · 2 open · http://localhost:8787` — is the
mitigation for the failure mode this invites: a forgotten `FEEDBACK_URL`
reads an empty local database and looks exactly like "no reports", which for
a triage tool is the most misleading thing it could say. The endpoint is
therefore never left implicit in the output, on every single run, not only
when something goes wrong.

**Cost:** the two failure modes — "wrong endpoint" and "right endpoint,
nothing there" — both print `nothing open`, distinguished only by reading the
line above it. A misconfigured `FEEDBACK_URL` is a quiet bug, not a loud one.

## 2026-08-22 — The embed is verified in a browser, not by a DOM test runner

Every other part of this service is tested in real workerd against a real D1,
and each assertion is broken on purpose before it is trusted. The embed is not,
because workerd has no DOM. The alternatives were a dev dependency
(`happy-dom` or `jsdom`) plus a second vitest project, or a browser.

The browser won, and the reason is what it found. Opening the modal for the
first time showed it pinned to the top-left corner: `*{margin:0}` in the embed's
own reset had overridden the user-agent `margin:auto` that centres a modal
`<dialog>`. **A DOM runner would have passed that.** `happy-dom` does not lay
out or centre anything; the test would have asserted the dialog was open, which
it was. The bugs this code can have are layout, focus and cache bugs, and the
tool that finds those is a browser.

What holds automatically instead: `scripts/check-embed.ts` (size, no absolute
URLs, no dependencies, both paths still referenced) and `test/embed.test.ts` for
the route that serves it.

**Cost, stated plainly:** a regression in the modal — a failure that clears the
textarea, a send that no longer sends — is caught by me opening a page, not by
CI. That is a real gap and the walkthrough in `PROMPT.md`'s definition of done
is the mitigation, not a substitute. If the embed grows a second screen or any
branching logic worth the name, this is the entry to revisit first.

## 2026-08-22 — `<dialog>` and `showModal()`, the one place a platform feature beat hand-rolling

CLAUDE.md says hand-rolled over dependencies, and everything else here is. The
modal is not: it is a `<dialog>` opened with `showModal()`, which brings focus
trapping, Escape-to-close, an inert page behind it, and the top layer — so it
cannot be covered by a host app's `z-index` no matter what that app does.

Those four are what a hand-rolled modal gets wrong, and getting them wrong on
somebody else's page is worse than getting them wrong on mine. `<dialog>` is not
a dependency; it is the browser.

The catch is that its defaults are easy to destroy from a stylesheet, which is
how the centring was lost — see the entry above.

**Cost:** a browser without `HTMLDialogElement.prototype.showModal` gets no
button at all rather than a degraded one. That follows CLAUDE.md — missing data
disappears, it never renders an empty box — and it means the embed is gated on a
2022 baseline. Also, `<dialog>` and shadow DOM are now both load-bearing: the
feature gate in `refuse()` is the whole compatibility policy, in one place.

## 2026-08-22 — The embed learns where to send reports from its own `<script src>`

*Written while the repo was private. It is public since 2026-12-20; see that entry above.*

`new URL(script.src).origin` — never a compiled-in hostname. The alternative
was a constant, or a `data-endpoint` attribute.

Two reasons, and the second is the one that decided it. The same bundle then
works unchanged from `localhost:8787` during development and from the deployed
Worker, so what is tested is what ships. And **there is no hostname of mine
anywhere in the embed**, which is the ground the pre-MIT scrub in CLAUDE.md has
to cover; `check-embed.ts` fails the build on any absolute URL, so it stays that
way without anybody remembering to check.

**Cost:** the embed must be loaded as a classic script from the same origin that
receives the reports — no CDN copy, no bundling it into a host app's own build,
and `type="module"` would break it, because `document.currentScript` is null in
a module. That is a constraint on the public API, so it belongs in the README
before anyone copies the tag.

## 2026-08-22 — The embed ships inside the Worker as a text module

`src/routes/embed.ts` imports `dist/embed.min.js.txt` and serves the string.
One deploy, one artifact, no asset store holding a file that can drift from the
Worker that serves it — and `test/embed.test.ts` imports the same module, so the
test compares against the real bundle rather than a fixture of it.

The `.txt` extension is load-bearing: wrangler's default module rules map
`*.txt` to a Text module, checked against the installed copy rather than
assumed, and `@cloudflare/vitest-pool-workers` reads the same rules. Both were
spiked before any embed code was written, because the fallback — an explicit
`rules` entry, or generating a `.ts` string module — would have changed the
shape of the step.

Served with `cache-control: public, max-age=300` and a weak `ETag`. Five minutes
rather than a year because **this file runs in pages whose caches I cannot
purge**, so the TTL is how long I am willing to be wrong after shipping a fix.
`GET` and `HEAD` both answer; anything else is a 405. That is looser than the
other routes on purpose — this one behaves like a static asset, and a cache
asking for its headers should not be told the method is wrong.

**Cost:** the build now has to run before typecheck and before tests, since both
resolve that import — so `pretypecheck` and `pretest` invoke it, and `npm test`
silently rebuilds the embed. A fresh clone that runs `tsc` directly, outside
npm, sees a missing module and no explanation. And the five-minute TTL is long
enough to be confusing during development: the browser will keep serving the old
embed after a rebuild, which cost fifteen minutes of "the fix did not work"
during this very step.

## 2026-08-22 — A rate-limiter that fails lets the report through

`isOverLimit` catches everything and returns `false`. A limiter that throws —
the binding missing, the Durable Object unreachable — therefore admits the
report rather than refusing it.

The asymmetry is the whole reason it is written that way, and it is worth being
explicit because the reflex in a security-shaped code path is to fail closed.
**Refusing costs somebody the sentence they just typed, and they will not type
it again.** The button is for non-technical people on phones, who have already been
interrupted once by whatever they are reporting; a spurious "give it a minute"
is where that report ends. Accepting costs a row I can delete from the CLI in
five seconds.

Fail-closed is right when the thing behind the door is private. Here the door
leads to somebody being able to tell me something is broken, and the spam it
lets through is a nuisance I can see and clean.

**Cost:** if the limiter breaks, the spam gate is open and nothing announces it
— the Worker cannot log the failure, because `no-console` in `src/` is there to
stop private data reaching Cloudflare's observability, and a limiter error is
not worth an exception to that rule. The signal will be junk rows in
`npm run bugs`, which is a slow signal. Turnstile is still the escalation if it
ever matters.

## 2026-08-22 — Five reports a minute, because the platform offers 10 or 60 seconds

The brief asks for rate limiting without a number; the obvious human number is
something like "twenty an hour". **That is not expressible.** Cloudflare's
`ratelimits` binding takes a `period` of `10` or `60` seconds and nothing else —
checked against the installed config schema, which enumerates exactly those two
values, not inferred from documentation.

So the setting is `{ limit: 5, period: 60 }`, keyed `${appId}:${ip}`. Five in a
minute is the shape of a person double-tapping a button or a page in a retry
loop, and that is genuinely what it stops.

**What it does not stop, stated plainly:** 5/min is 7,200 a day from one
address. This is a burst brake, not a quota. Combined with the origin allowlist
— which DECISIONS.md already admits does not stop anybody with `curl` — the
honest summary is that this endpoint is protected against accidents and casual
abuse, and not against somebody who wants to fill the table.

**Cost:** a person who genuinely has six things to report in one minute is told
to wait, and the sixth report is lost unless they retry. The embed keeps what
they typed on a failure (step 4) so the retry is a tap rather than retyping,
which is the mitigation.

## 2026-08-22 — CORS is decided by the `Origin`, not by the app id in the payload

Two questions look like one and are not:

- *May this origin read our response?* — CORS.
- *May this app accept a report from this origin?* — the abuse gate, which is
  `originAllows` from step 2 and unchanged.

`allowedOrigin` answers the first by asking whether the origin belongs to **any**
enabled app, and it does so before the request body is read. The alternative —
deriving the CORS headers from the `app` field in the payload — sounds tidier
and breaks in a specific way: a report whose JSON does not parse has no app id,
so its 400 would carry no `Access-Control-Allow-Origin`, and a browser hides the
status of a response like that. The embed would show "something went wrong"
for a case where it could say what to fix. Every refusal has to survive the trip
back through the browser, or it may as well be a network error.

It scans the registry rather than matching in SQL, because a row written as
`https://Demo.example/` is a registration `originAllows` honours and
`WHERE origin = ?` would miss. The table holds one row per app I have ever
shipped.

**Cost:** one extra query on every `POST /report`, and a full scan of `apps` at
that. It is single-digit rows on a table with a primary key, and it buys
readable errors on the only route a non-technical user will ever hit. Revisit
if the registry ever grows past a page — which would mean this service is being
used by somebody other than me, and other things would need revisiting first.

## 2026-08-20 — Apps are registered as data, never seeded in a migration

*Written while the repo was private. It is public since 2026-12-20; see that entry above.*

The plan for this step said "`example-app` is seeded as the first row".
`migrations/0001_init.sql` creates tables and nothing else instead.

Seeding it would mean committing `example-app` **and** the origin it is served
from — a hostname and an allowlist, in a file, in the repo. CLAUDE.md says the
scrub before this goes MIT has to cover exactly that ground, and the cheapest
scrub is the one with nothing to find. A migration is also the wrong shape for
this: schema is code and belongs in git, but which apps exist is data that
changes without a deploy, and a seeded row would have to be edited by a later
migration rather than an UPDATE.

So the registry is populated at deploy time, and tests insert their own fixtures.

**Cost:** a fresh database is inert until somebody registers an app, and there is
no committed example of what a row looks like. `POST /report` returning 404 for
every app id is therefore the expected state of an unregistered deployment, not
a bug — which is worth knowing before debugging it as one.

## 2026-08-20 — Scripts import `.ts` directly, and there is no resolver hook

A sibling checkout of example-app carries `scripts/ts-resolve.mjs`, a
`registerHooks` shim that maps `./schema.js` back to `./schema.ts` so its scripts
can import `src/lib` unchanged. Copying it here was in the plan. It was dropped
after checking what it is actually for.

**2026-09-13 — that path has moved.** The sibling checkout was moved, so the address above is stale. The line above
is left as written because the decision it records is unchanged.

## 2026-08-20 — The embed has its own tsconfig, with DOM types and no Workers types

`src/embed/` is compiled for someone else's browser; `src/` is compiled for
workerd. Sharing one tsconfig means either the Worker can reference `document`
or the embed can reference `caches` — and both mistakes typecheck cleanly and
fail only in production, on a page belonging to an app that is not this one.

Two configs, two `lib` sets, and `npm run typecheck` runs `tsc` twice.

**Cost:** a second config file, and an import from `src/lib/` into `src/embed/`
will fail to typecheck. That last part is the feature: the embed is the public
API and every kilobyte is a cost a host app pays, so shared code must be a
deliberate act rather than an autocomplete.

## 2026-08-20 — `POST /report` is gated by a registered origin, not a key in the tag

*Written while the repo was private. It is public since 2026-12-20; see that entry above.*

§Abuse asks for "a per-app key plus Cloudflare rate limiting". Implemented as an
origin allowlist instead, and the embed tag stays exactly as §Shape specifies:

```html
<script src="…/embed.js" data-app="example-app" defer></script>
```

The reason is that **a key baked into a public `<script>` tag is readable in
view-source.** It cannot authenticate anything; it is a second identifier next to
`data-app`, and it buys no security that the app id does not already buy. Adding
it would put a parameter in the public embed API — the one interface §5 says must
settle before this repo goes MIT — that is hard to remove once other apps have
copied the tag.

So `apps(id, origin, …)` is the registry, and a report is refused unless the app
id is known, not disabled, and the `Origin` header matches what was registered.

**Cost, stated plainly rather than implied:** `Origin` is a request header, and a
non-browser client sets it to anything. This stops the embed being pointed at
this service from another site, and it stops casual abuse; it does not stop
somebody who has read this file and has `curl`. Rate limiting carries the rest,
and Turnstile remains the escalation §Abuse describes rather than the opening
move. Revisit if this is ever used somewhere that matters — the same caveat
§Identity already makes about self-reported identity.

## 2026-08-20 — `@cloudflare/vitest-pool-workers`, the one dev dependency of substance

CLAUDE.md: reach for a dependency only with a reason that survives being written
down. Here is the reason. The alternative is a hand-rolled D1 fake implementing
`prepare`/`bind`/`all`/`run` — perhaps eighty lines, zero dependencies, and a
green test proves the queries match **the fake**. The one query this service
exists to answer ("every open report for app X, newest first") would then never
be run against SQLite until it ran against production.

The pool runs tests inside real workerd with a real D1 and the real migrations
applied, so the SQL, the bindings and the status codes are exercised as shipped.

**Cost:** tests are bound to workerd's release cadence, and a runtime upgrade can
break the suite for reasons that have nothing to do with this code. Dev-only; it
never reaches the Worker or the embed, both of which have zero runtime
dependencies.

## 2026-08-20 — Access identity was verified before any code, and only the email is kept

CLAUDE.md and §Identity both make this the gate before writing anything, because
the fallback — an optional name field in the modal — is different work. Probed in
a signed-in browser session on a host app behind Access. A GET of
`/cdn-cgi/access/get-identity` returned a JSON object with these fields: `id`, `email` (the
signed-in user's address, non-empty), `groups`, `idp` (an object with its type), `geo`
(a country code), `user_uuid`, `account_id`, `ip`, `devicePosture`, `auth_status` (the string
`"NONE"`), `is_warp` (false) and `version`. The values are deliberately not quoted here.

**It returns an email, so the intended design holds:** the embed fetches this
same-origin on the host app and puts the email in the payload. Nobody types their
name. The anonymous path still ships, because an app not behind Access must work.

Two things in that response are not obvious and are the reason its shape is recorded
here:

- **It carries far more than an email** — IP, account id, user UUID, device
  posture, geo. Only `email` leaves the page. §Privacy makes this database as
  private as the trips it describes, and forwarding the blob would put a
  reporter's IP address and device posture in it for no benefit to triage.
- **`auth_status` reads `"NONE"` inside a perfectly valid session.** It looks
  exactly like the field you would branch on, and branching on it would send
  every report anonymously while appearing to work. The only test is a non-empty
  `email`.

**Cost:** the design rests on an endpoint Cloudflare documents lightly and could
change. The failure is visible rather than silent — reports arrive without an
email — and the fallback is still the name field, unbuilt but not foreclosed.
