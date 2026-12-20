<!-- template-version: 2026-09-23 -->

# Audit results — the standard

<!--
front-matter
slot: HISTORY
reader: anyone writing an audit report
cadence: when the report standard changes
last-reviewed: 2026-09-24
-->

`docs/AUDIT_PROMPT.md` is the prompt. This directory is where its answers
land.

An audit that lives only in a terminal scrollback has to be re-run to be read
twice, and the next auditor cannot see what the last one already looked at. So
every round writes its findings down, and the round is not finished until it
has. **Where they land is a choice, and the finding's own shape decides it:**

| The finding is | Channel | Because |
|---|---|---|
| evidence of what was true on one day, ranked, immutable | **a dated file here**, in the shape below | it is a record, and rewriting it destroys the evidence of what the code used to do |
| a piece of work needing a status, an owner and a thread | **the issue tracker** | a dated file carries none of the three, and copying the sequence into a second place is how it drifts |

**A round picks one channel and says which in its brief. Never both** — a
report *and* issues is two sources of truth for one sequence, which is what a
central review log was cut over on this stack.

**A tracker round writes no file here, and this README says so.** Add a
paragraph naming the round, its date and the tracking issue that indexes it,
then stop: *"a second index is how the sequence ends up in two places."*
Without that paragraph the directory's silence reads as a promise, and a
reader checking for the newest round concludes none happened. Measured
2026-09-11 on a repo where two rounds had run correctly to the tracker and
this file still promised a file per round.

**The adversarial round's file is not negotiable.** The channel follows from
the finding's shape, never from convenience.

## Naming

```
docs/audits/YYYY-MM-DD-adversarial-audit.md
```

One file per round, dated by the day the audit ran. Never edited after the
fact except to append an **Outcome** line to a finding — the file is a record
of what was true that day, and rewriting it destroys the only evidence of what
the code used to do.

## Required structure

Every file carries these sections, in this order, with these headings. A
section with nothing in it says so — **"nothing found" is a result and an
empty heading is not.**

1. **Front matter block** — commit audited, date, what was run, and the
   headline count.
2. **Confirmed** — findings reproduced by running the code, ranked by
   *whether the reader would make a different decision because of it*, not by
   how interesting they are. Each one carries the six fields below.
3. **Suspicions** — reasoned but not reproduced. Labelled as such, never mixed
   into Confirmed.
4. **Could not verify** — what was out of reach and why. A silent gap is worse
   than a stated one.
5. **Clean** — claims and areas checked that held. This is what stops the next
   round re-treading the same ground.
6. **Claims to disprove, next round** — the assertions *this* round is making,
   ready to be pasted into `docs/AUDIT_PROMPT.md`. The prompt's claims section
   decays as it ages; this is how it gets refreshed.

## The six fields, per confirmed finding

| Field | Why it is required |
|---|---|
| **Severity**, and explicitly whether it is user-visible harm | Ranking is the point of the report |
| **Where** — file and line, and the line must be the one that PRODUCES the behaviour | A finding nobody can find is a rumour. A short file, a symbol you did not find and a control's label are inferences, not citations — five findings passed the file-and-line bar on one round while being wrong about the behaviour |
| **The proof** — the input, the expected output, the actual output, **and the conditions it was taken under** | Verified before reported. No exceptions. A measurement nobody can reproduce is a rumour too: every measured claim carries its date, the commit **or the deployed build id**, the viewport, and the identity the session was authenticated as. A single header date cannot say which viewport a given number came from, and a round re-measuring everything because it cannot tell is the expensive answer |
| **The direction** — does this flatter the system or not? | Errors that all push one way are a pattern, not a coincidence |
| **Why no test caught it** | The most useful field. A finding without it teaches nothing |
| **Outcome** (appended later) | Fixed / accepted / superseded, with the commit |

## Data boundary

The real data lives only in the deployed D1 database: what reporters typed,
the page URLs they were on and their Cloudflare Access emails. `PROMPT.md`,
§Privacy, makes reports as private as the apps they come from, and the rule
binds a report here.

- **A value from the deployed database never appears.** Not rounded, not
  redacted, not "for illustration". Reproduce the finding against a local
  database with invented values; if it only reproduces on real data,
  describe the shape and quote nothing.
- **A value invented for a probe may be quoted exactly**, and its line says it
  is invented.
- **No email address, surname, booking reference, address or real page URL**,
  including inside quoted command output. Name the class of thing found,
  never the value.
- **This repo has no boundary check.** Nothing in the gate scans a report, so
  the rule rests on the author. That absence is a standing finding.

If this repo has no such check, say so here — and treat its absence as a
standing finding rather than a reason to skip the section.

**The boundary binds the CHANNEL, not the file — and the sentence above is
true only for a report in the tree.** A boundary check scans tracked plus
untracked-but-unignored files. An issue body, an issue comment, a PR
description and a PR title are in neither set, so **a tracker round routes
every finding around the only enforcement the rule has.** A tracker round on another project once
filed issues carrying personal details, and the gate stayed green throughout.
Issues are not in git history either, so a history rewrite would not reach
them.

**So write findings from the safe material rather than redacting the unsafe.**
Counts, screen heights, control counts, click counts, timings and shapes — *"a
large total"*, *"several headline figures"*, *"many sections"* — are what
a finding is built from. That is a stronger instruction than "redact", because
it says what to write instead of what to avoid.

**A screenshot never goes to the tracker.** An image cannot be reduced to a
shape, redaction is the only option, and a redacted screenshot carries no more
than the sentence would. Any instruction to screenshot every finding is unsafe
as written unless this clause sits beside it.

**A dated "accurate as of" note on a real value attests it rather than
softening it** — it confirms the figure is real rather than illustrative and
pins it to a date, which is the pairing that turns a number into a record. The
instinct is right for a *measurement* and wrong for a *value*; see the
conditions clause on **The proof** above for the half where dating is
mandatory.

## Retention

- **Keep the newest three reports, plus any report with a finding still open.**
  When several share the third-newest date, all of that date are kept.
- **A report may move only when every confirmed finding in it carries an
  Outcome line.** The Outcome field above is the closure mechanism; a report
  whose findings have no outcome keeps its place, because an unverified claim
  that a finding is closed is how a real one gets archived.
- **A moved report goes to `docs/audits/archive/` with `git mv`**, verbatim, so
  its history follows it, leaving a one-line pointer in this file. A document
  that is itself immutable and cites the old path keeps its text and gains an
  inline `docs-ok:` marker naming the move.
- **The Outcome line is a milestone closing step.** The milestone that acts on a
  finding appends it, in the report that raised it, so the reports drain as
  their findings are touched and nobody back-fills them as a project.

**`npm run doctor` D13 applies this**, per report: a report that should have
moved and has not fails, and so does an archived report with a finding still
open. It reads a confirmed finding as a `### ` under a `## ` opening with
*Confirmed* or *Findings*, and a report whose findings sit in another shape
reads as having none, which keeps it in place.

### The archive

*(No report has moved yet. Each one that does gets a line here.)*

## What the auditor does with the file

Writes it, commits it, and says the path. It is picked up cold by whoever acts
on it — usually a different session from the one that found the problems, and
that separation is deliberate: the session that wrote the code should not be
the one grading it.
