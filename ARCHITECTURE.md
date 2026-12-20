# How Feedback is built

<!--
front-matter
slot: STRUCTURE
reader: a session changing a route, the embed, the schema or a CLI
cadence: when a route, a table, a CLI or the alert path changes
last-reviewed: 2026-09-24
-->

One Cloudflare Worker, one D1 database, one embedded script, three local CLIs
and one scheduled GitHub workflow. This file says where each part lives and how
a report moves through them. Why each part is this way is in `DECISIONS.md`;
what v1 had to do is in `PROMPT.md`.

## The Worker: `src/`

`src/index.ts` is a hand-rolled router, method plus pathname. Anything
unmatched is a bodyless 404.

| Route | File | Who calls it | Guard |
|---|---|---|---|
| `POST /report`, `OPTIONS /report` | `src/routes/report.ts` | the embed, cross-origin | registered app + matching `Origin` (`src/lib/apps.ts`), CORS (`src/lib/cors.ts`), the `RATE_LIMIT` binding |
| `GET /embed.js` | `src/routes/embed.ts` | a host page's `<script>` tag | none: it is public code |
| `GET /apps` | `src/routes/reports.ts` | `npm run bugs` | bearer token (`src/lib/auth.ts`) |
| `GET /reports`, `GET /reports/:id`, `PATCH /reports/:id` | `src/routes/reports.ts` | `npm run bugs` | bearer token |
| `GET /reports/summary` | `src/routes/reports.ts` | `npm run nag`, the alert workflow | bearer token; returns counts only |

`src/lib/schema.ts` is the only parser a report passes through: every field
is checked for type and length before anything reaches D1. `src/lib/http.ts`
holds the response helpers; everything the Worker sends is JSON or empty.

## The embed: `src/embed/`

`src/embed/embed.ts` is the button and its `<dialog>`. It has its own
`tsconfig.json`, because it runs in a browser and the Worker does not.

`scripts/build-embed.ts` bundles it with esbuild into a `.txt` text module
under `dist/`, which `src/routes/embed.ts` imports as a string. The embed ships
inside the Worker, so there is one deploy and no asset store. The bundle is
generated, never committed; `pretypecheck` and `pretest` build it.

`scripts/check-embed.ts` is the embed's budget: size, and no absolute URL
baked in. The embed finds the service from its own `src` and reads the
reporter's identity from the host page's Cloudflare Access endpoint.

## The database: `migrations/`

D1, bound as `DB`. Two tables: `apps` (the registry: id, origin, enabled, an
optional `repo`) and `reports`. Each numbered migration is applied with
`wrangler d1 migrations apply`, which `npm run deploy` does NOT run; `TODO.md`,
*Deploying a schema change*, has the order.

## The CLIs: `scripts/`

Each CLI is a thin shell over a pure core in `scripts/lib/`, and the core is
tested against the real Worker or a real D1.

| Command | Shell | Core | Talks to |
|---|---|---|---|
| `npm run bugs` | `scripts/bugs.ts` | `scripts/lib/bugs.ts` | the Worker, with `FEEDBACK_TOKEN` |
| `npm run register` | `scripts/register-app.ts` | `scripts/lib/register-app.ts` | D1 through `wrangler d1 execute`, `--local` by default |
| `npm run nag` | `scripts/nag.ts` | `scripts/lib/notify.ts` | `GET /reports/summary`; always exits 0 |

## The alert channel: `.github/workflows/alert.yml`

A scheduled workflow runs `scripts/notify.ts`, which reads
`GET /reports/summary` and keeps one GitHub issue in this repo in step with
the counts. A `bug` opens or updates the issue; everything else batches into a
weekly comment. The workflow never fetches a whole report. `CLAUDE.md`, under
*Traps*, says how GitHub throttles and disables the cron.

## The gate: `npm run check`

In order: the privacy check's selftest and the privacy check itself
(`scripts/check-private.mjs`), the CI-twin check's selftest and the check itself
(the gate steps in `gate.yml` and `check:ci` must match), the doctor's selftest,
the undeployed-screens check's selftest, the toolchain check,
typecheck (both tsconfigs), ESLint and Prettier, Vitest under
`@cloudflare/vitest-pool-workers`, the embed budget, and `npm audit`.
`.github/workflows/gate.yml` runs the same command. The ported
`scripts/check-toolchain.ts` is a copy of example-app's; its header says how it
is verified.
