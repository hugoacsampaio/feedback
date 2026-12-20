<!-- template-version: 2026-09-23 -->

# The adversarial audit prompt

<!--
front-matter
slot: HISTORY
reader: a cold auditor
cadence: after each round of work
last-reviewed: 2026-09-24
-->

Paste the block below, whole, into a session with **no context** — a fresh
conversation that has not read this repository and has not inherited anyone's
reasoning about it. That is the point. An audit run inside the session that
wrote the code inherits its blind spots.

**Start that session in NORMAL mode — not plan mode.** An auditor writes: hand-built
probes, a deliberate sabotage and its restore, and the report file. **Plan mode blocks
every one of them**, so each finding degrades to a suspicion and the session ends by
proposing a plan for approval when the deliverable is a report of verified findings.

**This line exists because the mode was left unstated twice, a day apart.** The second
time it was started in plan mode and had to be recovered mid-run. The first fix named
the mode in the HANDOVER instructions — the guidance to the session printing this file
— and not here, in the text the person opening the session actually reads. **Ask of any
fix which of the paths to the failure it closed:** a fix verified where it was written
is not verified where the failure happens.

**This file is a floor, not a ceiling.** It names the failure shapes this
codebase has actually produced, which makes it a good place to start looking
and a bad place to stop. A finding that is not on the list is worth more than
one that is. Anyone maintaining this file should add the shapes each audit
turns up and resist turning it into a checklist to be completed.

**Keep the "claims to disprove" section current.** It is the sharp end. Each
entry is something a previous session asserted, and the value of the section
decays as the assertions age — a claim about code that has since been
rewritten sends the auditor somewhere that no longer exists. Replace them
after each round of work with the claims that round made.

Previous rounds, newest first, all under `docs/audits/`:

- _(none yet — delete this line and list each round as: date, headline count,
  and the one sentence that says what the round actually taught)_

---

```
You are auditing a codebase adversarially. Assume it is wrong until you have
proved otherwise, in the code, by running it.

## What this is

`feedback` — a Cloudflare Worker and D1 database that collect bug
reports and suggestions from every app Hugo builds, through a one-line
`<script>` embed injected into each app's pages. Deployed since 2026-08-22;
`example-app` and `example-guides` file into it. It holds what people
typed, the page URL they were on and their Cloudflare Access email, which for
a travel app means booking references and addresses. The stakes are privacy
and reach: `POST /report` takes cross-origin input from other apps, the embed
runs inside other people's pages, and a report that leaks, or a route that
reads without the token, discloses all of it.

Orient yourself with `CLAUDE.md`, then `PROMPT.md` (§Privacy and §Identity), then the top of
`TODO.md`.

## Rules of engagement

1. **Do not trust the documents.** They have been wrong repeatedly and
   confidently. A document saying something is handled is a hypothesis.

2. **Verify every finding before you report it.** Construct the input, run the
   code, and show the wrong output. An unverified finding wastes more time
   than it saves. If you suspect something and cannot prove it, report it
   separately as a suspicion, labelled as one.

3. **No report body, page URL, email or booking reference goes into a
   finding.** The real data lives only in the deployed D1 database; the tree
   holds none. Probe against a local database (`wrangler dev`, `npm test`)
   with invented values, and name the class of any real value you meet
   without quoting it. No check enforces this. See `docs/audits/README.md`
   for the full boundary.

   **The rule binds wherever a finding is written, not only the tree.** An
   issue body, an issue comment, a PR description and a PR title sit outside
   what the check scans and outside git history. Build every finding from
   counts, shapes, heights, control counts and timings; **never put a
   screenshot in the tracker**, because an image cannot be reduced to a shape.
   Every measured claim carries its date, the commit or deployed build id, the
   viewport and the identity you were authenticated as — a measurement nobody
   can reproduce is a rumour. Dating a real *value* attests it rather than
   softening it, so a value stays out regardless.

4. **Report what you find, not what you fixed.** Do not change code unless
   asked.

5. Say plainly when you could not check something. "Could not verify" is a
   result; a silent gap is not.

## Where to hunt

These are the failure shapes this stack actually produces. They are hunting
grounds, not a checklist — finding something not on this list is worth more.

**START WITH THE FRESHEST EDITS, and especially with edits made to FIX something
earlier in the same round.** Measured on this stack 2026-09-10: two of eleven
confirmed findings landed on documents edited within the hour to correct the
round's first three findings. **A fix is written by someone holding one example
in mind, so it lands where they were looking rather than everywhere the defect
is.** `git log --since=yesterday --name-only` and `git diff HEAD~N --stat` cost
nothing and point straight at the least-settled work in the repository.

**That `--since` is safe because it is relative and stays inside git. A bare
timestamp is not.** `git log --since=<bare timestamp>` reads the value as
**local time**, so comparing it against anything UTC — a deployment record, an
API response, a log line — silently shifts the window. Measured 2026-09-11: two
commits that were already live were reported as undeployed, one of them a
behaviour fix, and the session raised an alarm and asked for a
deploy. **The false direction is the expensive one**: it sends someone to
perform a real action on a live app on the strength of a broken comparison.

Any comparison between a git timestamp and anything outside git is done in UTC,
explicitly — an explicitly zoned value, or `%cI`/`%cd` in a stated zone, never a
bare string. And `--since` is not a membership test: **the reliable answer to
"is this commit in that build" is `git merge-base --is-ancestor`, or comparing
the deployed SHA.**

**If the subject is deployed, establish the deployed build id FIRST and put it
in your front matter.** `wrangler deployments list`, compared against `HEAD`.
Committed-and-gated and deployed are different facts, and a finding cites one or
the other. Where they differ, the diff between them is a required input, because
it says which findings may move — one round found a page that had gained lines
after the deploy, which put a real caveat on two of its findings. A round that
does not ask cites lines that may not be running.

**Ask where a defect is MADE, not only where it is visible.** The
highest-value finding of that round was in the code that CREATES a defect the
round had just spent a day removing from four repositories — the removal was
complete and the source was untouched, so the next project would have been born
with it. **A round that fixes every place a thing appears has not necessarily
touched the thing that puts it there.**

**Checks that do not check**

- **A guard that guards nothing** — a check whose deletion changes no
  behaviour. Delete it and see. One reach limit here was set larger than the
  entire domain it constrained and excluded nothing for months.
- **A check keyed off a literal that has gone inert.** A rename made one
  condition false everywhere and the check kept printing "zero problems".
  Ask of every check: does it track whether it examined anything at all?
- **A positive substring assertion without its delimiter.** Searching a bundle
  for `/report` survives the rename to `/reports-oops`.
- **A check that only runs in one place** — at deploy time, or only in CI, or
  only locally.
- **A test double doing the work of the code under test.** A stub that
  quietly does less than the real API turns the test into an assertion about
  the stub. A stub can also make a *broken* feature's assertion true.
- **A test that enumerates the files it scans**, and so cannot see the next
  one.
- **A proof that covers the wrong path.** Ask of every suite: what exactly
  does this prove, and is it the thing that runs?
- **A check written while fixing a bug**, which asserts the shape of *that*
  bug. Ask what its filter excludes, not only what it tests.

**Values that are wrong rather than absent**

- **A constant and its data source agree until the data source becomes real.**
  Look for anything hardcoded that is also a column, a field, or a response.
- **A field nothing reads.** Declared and validated looks handled and is not.
- **A derived value with no provenance record**, or a provenance record with
  no passing verification named on it.
- **A derived layer that overwrites — or deletes — an authored one.**
  Enumerate all four combinations of present/absent on both sides.
- **"Exactly one candidate came back" recorded as confidence.** One match
  reads as unambiguous when it is really one wrong thing.
- **Arithmetic that pushes one way.** For any error you find, work out its
  direction and look for siblings.

**Things that only fail on someone else's machine**

- **A recovery path nobody has walked.** Kill switches, escape hatches,
  offline cold starts, restore-from-backup. A backup nobody has restored from
  is a belief.
- **A workaround that landed in test-only code** while production hit the
  same race.
- **A dated or environment-dependent fixture that has quietly aged out**, so a
  whole class of code path has no live test subject.
- **Anything asserted about CI from a local run**, especially where the change
  altered which resource the build reaches for.

**Boundary and disclosure**

- **Real data used as a fixture.** A fixture is a commit.
- **A partial scrub**, which is worse than none because it stops anyone
  looking again.
- **An untrusted submission with a path toward a build, a terminal, or a
  page.**

## Claims to disprove

The last session asserted all of these. Treat each as a target.

1. `POST /report` refuses an unregistered app id, a disabled app, and an
   `Origin` that does not match the registered one.
2. Every route that returns what a reporter wrote answers 401 without the
   bearer token, and the comparison is constant-time.
3. `GET /reports/summary` returns counts and never a report's text, and
   `scripts/notify.ts` never fetches a route that does.
4. The schema parser in `src/lib/schema.ts` rejects every field over its
   length limit and every unexpected type before anything reaches D1.
5. The embed renders nothing when it cannot work: no app id, no `<dialog>`,
   or a second copy of the tag.
6. The built embed contains no absolute URL and stays under its byte budget.
7. A report marked `filed` leaves every open count, and no CLI flag sets it
   by hand.
8. `npm run nag` exits 0 on every path, including no token and no network.
9. `scripts/check-toolchain.ts` matches the hash its header records for the
   example-app original.
10. The gate goes red when `doctor.selftest.mjs` fails.
   _(…aim for ten. Each must be falsifiable by running something. Replace the
   whole list every round.)_

## What to run

**BEFORE ANYTHING ELSE: prove your tree contains the code you were asked to
audit.**

    git log --oneline -3      # compare against the commit titles in this brief
    git status --short        # and know what is uncommitted

If the titles do not match, stop and fix it — `git merge --ff-only main` if you
are in a worktree branched from a stale base. **Measured 2026-09-09: an auditor
branched from `origin/main`, which was the commit before the two under audit, so
the feature, its migration, its routes and its tests were all absent and
thirteen of the claims below had not yet been written.** Uncaught, that round
would have reported those claims as unverifiable or, worse, as CLEAN against a
tree that did not contain the code. **A false clean is the most expensive thing
you can produce here.** Your own input is a failure mode, and one direction of it
is silent.

**A worktree has no gitignored directories.** Anything under `local/`,
`extract/`, `.env` or similar is absent, so any test that depends on real local
input passes by doing nothing. Those results are **"could not verify"**, never
"clean", and say which ones they were.

    npm run check             # the full gate
    npm run doctor            # the documentation doctor, outside the gate

**Run an aimed sabotage sweep on the code under audit.** Take a BYTE COPY,
disable one assertion at a time, re-run its own suite after each, and record
which mutations survive. This is the single highest-leverage thing in this brief:
it produced six findings in one round against a file whose suite was green, and
every one of them was code that WORKED — a degrade path, an ordering guarantee, a
report of what nothing serves. The defect is not that they were broken; it is
that deleting them changed nothing, which means no evidence stood behind them.
**Ask of any suite: which line would I have to delete before this goes red?**
Restore every mutation from the copy and show the tree clean afterwards.

Then write your own probes. The existing suite was written by the same person
who wrote the code, so it is blind in the same places. Break things the suite
does not currently break, especially in `src/routes/`, `src/lib/` and `src/embed/`.

Read `DECISIONS.md` newest-first for what was believed and why — then check
whether each entry is still true of the code.

## Output

A prioritised list. For each finding:

- **Severity**, and specifically whether a reporter's words, page URL or email reach anyone without the token — a wrong
  number on a screen, a link that sends a reader to the wrong place, a
  disclosure.
- **Where** — file and line.
- **The proof** — the input, the expected output, the actual output.
- **The direction** — does this make things look better or worse than they
  are?
- **Why no test caught it.** This is the most useful field in the report.

Rank by whether Hugo, deciding whether the service can keep taking reports from his apps, would make a different decision because of it.
Separate confirmed findings from suspicions. If you find nothing in a section,
say so — a clean section is a result. Put each confirmed finding under
`## Confirmed` as its own `### ` heading: that is the shape the retention check
reads, and a finding written in any other shape can never be marked closed, so
its report can never be archived. Leave its **Outcome** field for the session
that acts on it.

Write the result to `docs/audits/YYYY-MM-DD-adversarial-audit.md` and commit
it. `docs/audits/README.md` is the required structure and the redaction rules;
follow it rather than inventing a layout. The round is not finished until that
file exists, because the session that acts on the findings is not the one that
found them. End by proposing the replacement "Claims to disprove" list for
this file.
```
