---
paths:
  - "scripts/**"
  - "test/**"
  - "src/embed/**"
  - "eslint.config.js"
---
<!--
front-matter
slot: CONSTRAINTS
reader: a session that writes or edits a check, a test, a comment or the embed
cadence: when a check or comment rule changes
last-reviewed: 2026-11-11
-->

# Checks, tests and comments

Carried over from the example-app repo on purpose: this code is embedded in every app Hugo builds. The useful
comment records a failure that is invisible from the code. Prettier skips `*.md` because the prose is hand-wrapped.

## Stack-wide laws

- A check that asks the filesystem asks a different question in CI.
- A count assertion passes hardest when the thing under test produced nothing.
- Two defences against the same failure means neither one is tested.
- A total that reconciles proves nothing about the components under it.
- A checkbox state you invent is a task you retire.

## In a comment, describe the shape, never write an instance of it

A scanner cannot tell an explanation from the thing it explains. A comment that quotes a rejected value or a sample of
a pattern is matched by the check it warns about, and it bites in the comment because that is where you still hold the
value. Write "an absolute URL to the service origin", never the URL. Where a value must appear, use the repo's
exemption marker and say why on the same line.

Two live scanners here are of exactly that kind. `scripts/check-embed.ts` greps the built bundle for `http://` and
`https://`, so a comment in `src/embed/` illustrating a URL fails the build. And the `/report` and
`/cdn-cgi/access/get-identity` needles are asserted *positively*: a comment mentioning a near-miss path is how that
check gets fooled rather than broken.

## Evidence

- The owner's optional `security-guidance` hook is a `PostToolUse` hook, so its silence is evidence. This repo has no `.astro`, the one format
  both of its layers skip, so the evidence covers every file here.
- "The gate passed" means `npm run check` was run in this session and its output was read. If it was not, say so.
- **The test count goes stale every time tests are added**, so treat any quoted figure as "the count the last change
  measured", and re-measure before quoting it. A suite that silently ran fewer would still show green; the count in the
  CI log is the evidence, the tick is not. It was 173 before M15, 222 before M16, 244 before M17, and 252 after it
  (2026-09-17).
