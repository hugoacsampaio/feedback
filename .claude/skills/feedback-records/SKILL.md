---
name: feedback-records
description: Load to file, label or close a GitHub issue, close a milestone, move a section to TODO-shipped.md, change a template-version marker, or hand Hugo a multi-step sequence
---
<!--
front-matter
slot: WORK
reader: a session that files an issue, closes a milestone or moves work between the tracker files
cadence: when a record rule changes
last-reviewed: 2026-11-11
-->

# Records and hand-offs in this repo

If the owner keeps a global rules file, its *Records* and *Talk to Hugo* sections apply. This file holds what is
specific to feedback.

## Bugs go to GitHub Issues; `TODO.md` holds planned work

| Goes to | What |
|---|---|
| **GitHub Issues** (`gh issue`) | Defects a reader can hit. A status comment on an existing issue is fine |
| **`TODO.md`** | Planned work, and every next action, in the file every session reads first |
| **`DECISIONS.md`** | Decisions, one line each with `Verified by:` |
| **memory** | How Hugo works, never project state |

- When a bug grows into larger work, the `TODO.md` entry cites the issue (`see #12`) and does not copy it.
- An issue in another repo is written `owner/repo#12`. A bare `#12` links to the repo you are reading.
- **Labels:** `triage` (the inbox state), `bug`, `enhancement`, `chore`, `needs-review` (auth, payments, external
  input or PII), `wontfix`.
- **Describe shapes in issue text, never values.** Reports carry page URLs, booking references and addresses; raw
  notes carry worse. Say *"a body containing terminal escape sequences"*, never the sequence. Issues are searchable and
  outlive the context that made them feel harmless.
- **Close from the commit** with `Closes #12`, which closes the issue on push to `main`.
- **Correct an issue by comment.** The body and title record what was believed on the day it was filed; labels and
  state change freely. The exception is a body carrying a real value, edited and announced in a comment.

**`TODO.md` points back whenever the tracker holds open work.** Without it, a repo whose milestones are all closed
reads as finished. The slot is a heading:

```
## Open bugs are in GitHub, not here

<how the bugs were found> — the open bugs are issues <owner/repo#n>,
<owner/repo#m>. Only a defect a reader can hit is an issue, so planned work
stays in the milestones below.

**Do not summarise any of that here.** This section is a pointer; the issues
are the record.

**Name only the class a cold session must know before trusting this file:**
which open bugs show a wrong figure rather than a layout fault, and any claim
in this file they put in doubt.
```

## Close a milestone with its boxes ticked, a push and one status line

A fresh session reads files only, so what it must know lands in a file:

- **`TODO.md`**: boxes checked, next milestone stated, `**Paused here —** <what's left>` if unfinished.
- **`DECISIONS.md`**: one line per decision, `Verified by:` enum first.
- **`CLAUDE.md`**: any new trap. It is the one file the owner's optional feature-dev subagents preload.
- **`docs/audits/`**: an Outcome line on every finding the milestone acted on. The doctor's D13 checks it (`npm run doctor`, optional).
- **The status line** cites the summary of
  the owner's optional milestone-status script over `TODO.md` and `TODO-shipped.md`.

`TODO.md` opens with exactly one *Start here* note; each close writes a new one that replaces the old (git keeps them).
When a milestone ships, move its whole section verbatim to `TODO-shipped.md`, boxes and all, and leave its one-line
row in the release table. A check that reads milestone boxes reads both files, and fails when `TODO-shipped.md` is
missing once a milestone has moved. Never read a log whole; the one exception is the owner's optional harvest tooling, which reads
every entry in batches and says why in its own text.

## Multi-step work is delivered as numbered blocks, each with one owner

When execution takes more than two or three steps or mixes your work with the user's, emit the sequence up front as
numbered blocks. Each names its owner: **ME (you approve)** for work the session does, or **YOU** with the reason it
cannot be delegated (a credential, a restart, a reserved authorization). A block mixing owners is two blocks. Stop
between blocks, report, and wait. Say which blocks are independent. A multi-line payload goes as `-F -` with a quoted
heredoc (`git commit -F - <<'MSG'`). Anything handed back for the user to complete is a `- [ ]` box first, in the
milestone that needs it: a request that lives only in a reply dies with the session. Verification stays automated,
never authorization; the manual exceptions are a physical device and a third-party dashboard with no API.

## The `template-version` marker records what you aligned to, not when you edited

On a copy the marker records the date of the template the file was last deliberately brought into line with. It moves
only on a sync; a local edit or a targeted port of one rule moves nothing. Which files carry one is the filesystem's answer:
`grep -rln '<!-- template-version:' --exclude-dir=node_modules .`. A marker dated before 2026-09-10 recorded an edit
date, so read one as unverified, never as evidence.

## A reviewing session audits and never instructs

The rule, the finding paste block and the reviewer's limits are in `docs/AUDIT_PROMPT.md`. Here the
reviewing session is `code-reviewer`, run whenever the risk gate in CLAUDE.md answers yes. Measured 2026-09-17:
`code-reviewer` reported three stale enumerations and a dangling `DECISIONS.md` pointer on M17; each was checked against
the file before being acted on, and each held. It also confirmed the migration clean, which is a finding too.
